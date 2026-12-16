import type { MeasurementMode, RgbSample } from '../../types/pulso';

export interface CameraCapabilitiesInfo {
  torchSupported: boolean;
  torchActive: boolean;
  exposureInfo: string;
}

export interface CameraStartOptions {
  mode: MeasurementMode;
  videoEl: HTMLVideoElement;
  enableTorchWithCamera: boolean;
  onSample: (sample: RgbSample) => void;
  onCapabilitiesChange: (info: CameraCapabilitiesInfo) => void;
  onError: (message: string) => void;
}

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  exposureMode?: string[];
  whiteBalanceMode?: string[];
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  exposureMode?: string;
  whiteBalanceMode?: string;
}

// Video frame callback types are included in modern TypeScript DOM libs; guard at runtime via typeof checks.

function summarizePatch(
  data: Uint8ClampedArray,
  pixelCount: number,
): { r: number; g: number; b: number; clippedDarkPct: number; clippedBrightPct: number } {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let dark = 0;
  let bright = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    rSum += r;
    gSum += g;
    bSum += b;
    if (r <= 4 && g <= 4 && b <= 4) dark++;
    if (r >= 252 && g >= 252 && b >= 252) bright++;
  }

  const denom = Math.max(1, pixelCount);
  return {
    r: rSum / denom,
    g: gSum / denom,
    b: bSum / denom,
    clippedDarkPct: dark / denom,
    clippedBrightPct: bright / denom,
  };
}

export class CameraPpgController {
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private running = false;
  private rafId: number | null = null;
  private rvfcId: number | null = null;
  private torchSupported = false;
  private torchActive = false;
  private mode: MeasurementMode = 'fingertip';
  private onCapabilitiesChange?: (info: CameraCapabilitiesInfo) => void;
  private lastSampleTimeMs = -1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 48;
    this.canvas.height = 48;
    const context = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('Canvas 2D context unavailable');
    }
    this.ctx = context;
  }

  public async start(options: CameraStartOptions): Promise<CameraCapabilitiesInfo> {
    this.stop();
    this.mode = options.mode;
    this.videoEl = options.videoEl;
    this.onCapabilitiesChange = options.onCapabilitiesChange;
    this.lastSampleTimeMs = -1;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API requires a secure HTTPS context or compatible browser.');
    }

    const facingMode = options.mode === 'fingertip' ? 'environment' : 'user';

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 60 },
        },
      });
    } catch {
      // Fallback without facingMode constraint for desktop webcams
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    }

    const tracks = this.stream.getVideoTracks();
    this.track = tracks[0] ?? null;
    if (!this.track) {
      this.stop();
      throw new Error('No video camera track found on this device.');
    }

    options.videoEl.srcObject = this.stream;
    options.videoEl.playsInline = true;
    options.videoEl.muted = true;
    await options.videoEl.play();

    // Inspect track capabilities and lock exposure / white balance / torch when available
    const caps = (
      typeof this.track.getCapabilities === 'function' ? this.track.getCapabilities() : {}
    ) as ExtendedMediaTrackCapabilities;

    this.torchSupported = Boolean(caps.torch);
    this.torchActive = false;

    const advancedConstraints: ExtendedConstraintSet = {};
    if (options.mode === 'fingertip' && options.enableTorchWithCamera && this.torchSupported) {
      advancedConstraints.torch = true;
    }
    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('single-shot')) {
      advancedConstraints.exposureMode = 'single-shot';
    }
    if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('single-shot')) {
      advancedConstraints.whiteBalanceMode = 'single-shot';
    }

    if (Object.keys(advancedConstraints).length > 0 && typeof this.track.applyConstraints === 'function') {
      try {
        await this.track.applyConstraints({
          advanced: [advancedConstraints as MediaTrackConstraintSet],
        });
        if (advancedConstraints.torch) {
          this.torchActive = true;
        }
      } catch {
        // Fallback: try setting torch alone if exposure/whiteBalance rejected
        if (options.mode === 'fingertip' && options.enableTorchWithCamera && this.torchSupported) {
          try {
            await this.track.applyConstraints({
              advanced: [{ torch: true } as MediaTrackConstraintSet],
            });
            this.torchActive = true;
          } catch {
            this.torchActive = false;
          }
        }
      }
    }

    const capInfo = this.buildCapabilitiesInfo();
    this.onCapabilitiesChange?.(capInfo);

    this.running = true;
    this.scheduleFrameLoop(options.onSample, options.onError);
    return capInfo;
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public async setTorch(enabled: boolean): Promise<boolean> {
    if (!this.track || !this.torchSupported || typeof this.track.applyConstraints !== 'function') {
      this.torchActive = false;
      this.onCapabilitiesChange?.(this.buildCapabilitiesInfo());
      return false;
    }
    try {
      await this.track.applyConstraints({
        advanced: [{ torch: enabled } as MediaTrackConstraintSet],
      });
      this.torchActive = enabled;
    } catch {
      this.torchActive = false;
    }
    this.onCapabilitiesChange?.(this.buildCapabilitiesInfo());
    return this.torchActive;
  }

  private buildCapabilitiesInfo(): CameraCapabilitiesInfo {
    const settings =
      this.track && typeof this.track.getSettings === 'function'
        ? (this.track.getSettings() as MediaTrackSettings & {
            exposureMode?: string;
            whiteBalanceMode?: string;
          })
        : undefined;
    const exp = settings?.exposureMode ?? 'auto';
    const wb = settings?.whiteBalanceMode ?? 'auto';
    return {
      torchSupported: this.torchSupported,
      torchActive: this.torchActive,
      exposureInfo: `${exp} / ${wb}`,
    };
  }

  private scheduleFrameLoop(
    onSample: (sample: RgbSample) => void,
    onError: (message: string) => void,
  ): void {
    const video = this.videoEl;
    if (!video) return;

    const processFrame = (timestampMs: number) => {
      if (!this.running || !this.videoEl) return;
      try {
        if (this.videoEl.readyState >= 2 && this.videoEl.videoWidth > 0 && this.videoEl.videoHeight > 0) {
          if (timestampMs > this.lastSampleTimeMs) {
            this.lastSampleTimeMs = timestampMs;
            const sample = this.extractSample(this.videoEl, timestampMs);
            onSample(sample);
          }
        }
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Frame sampling failed');
      }

      if (!this.running) return;
      if (typeof video.requestVideoFrameCallback === 'function') {
        this.rvfcId = video.requestVideoFrameCallback((_now, meta) => {
          const mediaMs = meta?.mediaTime ? meta.mediaTime * 1000 : performance.now();
          processFrame(mediaMs > this.lastSampleTimeMs ? mediaMs : performance.now());
        });
      } else {
        this.rafId = requestAnimationFrame((ts) => processFrame(ts));
      }
    };

    if (typeof video.requestVideoFrameCallback === 'function') {
      this.rvfcId = video.requestVideoFrameCallback((_now, meta) => {
        const mediaMs = meta?.mediaTime ? meta.mediaTime * 1000 : performance.now();
        processFrame(mediaMs > 0 ? mediaMs : performance.now());
      });
    } else {
      this.rafId = requestAnimationFrame((ts) => processFrame(ts));
    }
  }

  private extractSample(video: HTMLVideoElement, timeMs: number): RgbSample {
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (this.mode === 'fingertip') {
      const size = 48;
      if (this.canvas.width !== size || this.canvas.height !== size) {
        this.canvas.width = size;
        this.canvas.height = size;
      }
      const patchW = Math.max(16, Math.floor(vw * 0.36));
      const patchH = Math.max(16, Math.floor(vh * 0.36));
      const sx = Math.floor((vw - patchW) / 2);
      const sy = Math.floor((vh - patchH) / 2);
      this.ctx.drawImage(video, sx, sy, patchW, patchH, 0, 0, size, size);
      const img = this.ctx.getImageData(0, 0, size, size);
      const stats = summarizePatch(img.data, size * size);
      return { timeMs, ...stats };
    }

    // Face Camera mode: 3 facial patches (forehead center, left cheek, right cheek)
    const roiSize = 32;
    if (this.canvas.width !== roiSize || this.canvas.height !== roiSize) {
      this.canvas.width = roiSize;
      this.canvas.height = roiSize;
    }

    const rois: Array<{ xRatio: number; yRatio: number; wRatio: number; hRatio: number }> = [
      { xRatio: 0.42, yRatio: 0.22, wRatio: 0.16, hRatio: 0.12 }, // Forehead
      { xRatio: 0.31, yRatio: 0.50, wRatio: 0.14, hRatio: 0.12 }, // Left cheek
      { xRatio: 0.55, yRatio: 0.50, wRatio: 0.14, hRatio: 0.12 }, // Right cheek
    ];

    const regionStats = rois.map((roi) => {
      const sx = Math.floor(vw * roi.xRatio);
      const sy = Math.floor(vh * roi.yRatio);
      const sw = Math.max(8, Math.floor(vw * roi.wRatio));
      const sh = Math.max(8, Math.floor(vh * roi.hRatio));
      this.ctx.drawImage(video, sx, sy, sw, sh, 0, 0, roiSize, roiSize);
      const img = this.ctx.getImageData(0, 0, roiSize, roiSize);
      return summarizePatch(img.data, roiSize * roiSize);
    }) as RgbSample['regions'];

    const rAvg = (regionStats![0].r + regionStats![1].r + regionStats![2].r) / 3;
    const gAvg = (regionStats![0].g + regionStats![1].g + regionStats![2].g) / 3;
    const bAvg = (regionStats![0].b + regionStats![1].b + regionStats![2].b) / 3;

    return {
      timeMs,
      r: rAvg,
      g: gAvg,
      b: bAvg,
      clippedDarkPct: (regionStats![0].clippedDarkPct + regionStats![1].clippedDarkPct + regionStats![2].clippedDarkPct) / 3,
      clippedBrightPct: (regionStats![0].clippedBrightPct + regionStats![1].clippedBrightPct + regionStats![2].clippedBrightPct) / 3,
      regions: regionStats,
    };
  }

  public stop(): void {
    this.running = false;
    const video = this.videoEl;
    if (this.rvfcId !== null && video && typeof video.cancelVideoFrameCallback === 'function') {
      try {
        video.cancelVideoFrameCallback(this.rvfcId);
      } catch {
        // ignore cleanup errors
      }
    }
    this.rvfcId = null;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.track && this.torchActive && typeof this.track.applyConstraints === 'function') {
      this.track
        .applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] })
        .catch(() => {});
    }
    this.torchActive = false;
    this.torchSupported = false;

    if (this.stream) {
      for (const t of this.stream.getTracks()) {
        t.stop();
      }
      this.stream = null;
    }
    this.track = null;
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
  }
}
