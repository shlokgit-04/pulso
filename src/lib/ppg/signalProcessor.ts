import type {
  BpmSeriesPoint,
  DiagnosticEventRecord,
  MeasurementMode,
  PpgLiveMetrics,
  RgbSample,
  SignalQualityState,
} from '../../types/pulso';

export const ANALYSIS_FS = 30;
export const MIN_BPM = 40;
export const MAX_BPM = 210;
const MIN_HZ = MIN_BPM / 60; // 0.667 Hz
const MAX_HZ = MAX_BPM / 60; // 3.50 Hz
const MAX_WINDOW_MS = 20_000;
const WAVEFORM_WINDOW_SAMPLES = 240; // 8s at 30Hz

export interface ResampleResult {
  timesMs: number[];
  values: number[];
  avgFps: number;
  maxGapMs: number;
}

export interface FftSpectrumResult {
  freqsHz: number[];
  power: number[];
  peakFreqHz: number;
  peakPower: number;
  snrDb: number;
  harmonicConfirmed: boolean;
}

export interface PeakAnalysisResult {
  peakIndices: number[];
  peakTimesSec: number[];
  ibisMs: number[];
  cleanIbisMs: number[];
  bpmMedian: number | null;
  rmssd: number | null;
  sdnn: number | null;
  regularityPct: number | null;
}

interface ChannelAnalysis {
  channel: 'red' | 'green' | 'blue' | 'pos-face';
  filtered: number[];
  bpm: number;
  spectralBpm: number;
  peakBpm: number | null;
  snrDb: number;
  sqi: number;
  peaks: PeakAnalysisResult;
  perfusionIndex: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i]!;
  return sum / arr.length;
}

function stdDev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i]! - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (arr.length - 1));
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

/**
 * Resamples unevenly timed camera frames onto a uniform sampling grid via linear interpolation.
 */
export function resampleUniform(
  timestampsMs: number[],
  values: number[],
  fs = ANALYSIS_FS,
): ResampleResult {
  const n = Math.min(timestampsMs.length, values.length);
  if (n === 0) {
    return { timesMs: [], values: [], avgFps: 0, maxGapMs: 0 };
  }
  if (n === 1) {
    return { timesMs: [timestampsMs[0]!], values: [values[0]!], avgFps: 0, maxGapMs: 0 };
  }

  // Filter strictly monotonic timestamps and track largest frame stall
  const cleanT: number[] = [timestampsMs[0]!];
  const cleanV: number[] = [values[0]!];
  let maxGapMs = 0;

  for (let i = 1; i < n; i++) {
    const t = timestampsMs[i]!;
    const prevT = cleanT[cleanT.length - 1]!;
    if (t > prevT) {
      const gap = t - prevT;
      if (gap > maxGapMs) maxGapMs = gap;
      cleanT.push(t);
      cleanV.push(values[i]!);
    }
  }

  if (cleanT.length < 2) {
    return { timesMs: cleanT, values: cleanV, avgFps: 0, maxGapMs };
  }

  const startMs = cleanT[0]!;
  const endMs = cleanT[cleanT.length - 1]!;
  const totalSec = Math.max(0.001, (endMs - startMs) / 1000);
  const avgFps = (cleanT.length - 1) / totalSec;

  const stepMs = 1000 / fs;
  const outTimes: number[] = [];
  const outVals: number[] = [];

  let srcIdx = 0;
  for (let t = startMs; t <= endMs + 1e-6; t += stepMs) {
    while (srcIdx < cleanT.length - 2 && cleanT[srcIdx + 1]! < t) {
      srcIdx++;
    }
    const t0 = cleanT[srcIdx]!;
    const t1 = cleanT[srcIdx + 1]!;
    const v0 = cleanV[srcIdx]!;
    const v1 = cleanV[srcIdx + 1]!;
    const alpha = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    outTimes.push(t);
    outVals.push(v0 + alpha * (v1 - v0));
  }

  return { timesMs: outTimes, values: outVals, avgFps, maxGapMs };
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designButterworthLowPass(cutoffHz: number, fs: number): BiquadCoeffs {
  const k = Math.tan((Math.PI * cutoffHz) / fs);
  const k2 = k * k;
  const norm = 1 / (1 + Math.SQRT2 * k + k2);
  return {
    b0: k2 * norm,
    b1: 2 * k2 * norm,
    b2: k2 * norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - Math.SQRT2 * k + k2) * norm,
  };
}

function designButterworthHighPass(cutoffHz: number, fs: number): BiquadCoeffs {
  const k = Math.tan((Math.PI * cutoffHz) / fs);
  const k2 = k * k;
  const norm = 1 / (1 + Math.SQRT2 * k + k2);
  return {
    b0: norm,
    b1: -2 * norm,
    b2: norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - Math.SQRT2 * k + k2) * norm,
  };
}

function runBiquad(x: number[], c: BiquadCoeffs): number[] {
  const y = new Array<number>(x.length);
  let x1 = x[0] ?? 0;
  let x2 = x1;
  let y1 = x1;
  let y2 = x1;
  // For high-pass initialize steady-state to 0 if input starts near constant
  const dcCheck = c.b0 + c.b1 + c.b2;
  if (Math.abs(dcCheck) < 1e-6) {
    y1 = 0;
    y2 = 0;
  }

  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    y[i] = yi;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = yi;
  }
  return y;
}

function filtfilt(signal: number[], coeffs: BiquadCoeffs): number[] {
  const n = signal.length;
  if (n < 6) return [...signal];

  const padLen = Math.min(24, n - 1);
  const padded: number[] = [];
  for (let i = padLen; i >= 1; i--) {
    padded.push(2 * signal[0]! - signal[i]!);
  }
  for (let i = 0; i < n; i++) {
    padded.push(signal[i]!);
  }
  for (let i = 1; i <= padLen; i++) {
    padded.push(2 * signal[n - 1]! - signal[n - 1 - i]!);
  }

  const fwd = runBiquad(padded, coeffs);
  const rev = fwd.reverse();
  const bwd = runBiquad(rev, coeffs);
  const out = bwd.reverse();
  return out.slice(padLen, padLen + n);
}

/**
 * Zero-phase 2nd-order Butterworth bandpass filter (forward-backward cascade).
 */
export function biquadBandpassZeroPhase(
  signal: number[],
  fs: number,
  lowCutHz = MIN_HZ,
  highCutHz = MAX_HZ,
): number[] {
  if (signal.length < 12) {
    const m = mean(signal);
    return signal.map((v) => v - m);
  }
  const m = mean(signal);
  const centered = signal.map((v) => v - m);
  const hp = designButterworthHighPass(lowCutHz, fs);
  const lp = designButterworthLowPass(highCutHz, fs);
  const highPassed = filtfilt(centered, hp);
  return filtfilt(highPassed, lp);
}

function nextPowerOf2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenCos = Math.cos(ang);
    const wlenSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wCos = 1;
      let wSin = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j]!;
        const uIm = im[i + j]!;
        const vRe = re[i + j + half]! * wCos - im[i + j + half]! * wSin;
        const vIm = re[i + j + half]! * wSin + im[i + j + half]! * wCos;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextCos = wCos * wlenCos - wSin * wlenSin;
        wSin = wCos * wlenSin + wSin * wlenCos;
        wCos = nextCos;
      }
    }
  }
}

/**
 * Computes Hann-windowed zero-padded FFT power spectrum with parabolic sub-bin interpolation
 * and fundamental-vs-harmonic disambiguation.
 */
export function computeFftPowerSpectrum(
  signal: number[],
  fs: number,
  minHz = MIN_HZ,
  maxHz = MAX_HZ,
  fftSize = 1024,
): FftSpectrumResult {
  const size = Math.max(fftSize, nextPowerOf2(signal.length));
  const re = new Float64Array(size);
  const im = new Float64Array(size);

  const m = mean(signal);
  const len = signal.length;
  for (let i = 0; i < len; i++) {
    const hann = len > 1 ? 0.5 * (1 - Math.cos((2 * Math.PI * i) / (len - 1))) : 1;
    re[i] = (signal[i]! - m) * hann;
  }

  fftRadix2(re, im);

  const half = size >> 1;
  const df = fs / size;
  const freqsHz: number[] = [];
  const power: number[] = [];

  const minBin = Math.max(1, Math.floor(minHz / df));
  const maxBin = Math.min(half - 2, Math.ceil(maxHz / df));

  let bestBin = minBin;
  let bestPower = -1;

  for (let k = 0; k <= half; k++) {
    const p = re[k]! * re[k]! + im[k]! * im[k]!;
    freqsHz.push(k * df);
    power.push(p);
    if (k >= minBin && k <= maxBin && p > bestPower) {
      bestPower = p;
      bestBin = k;
    }
  }

  // Check if bestBin is actually a 2nd harmonic (e.g., strong dicrotic notch at 2*f)
  let selectedBin = bestBin;
  const halfBin = Math.round(bestBin / 2);
  if (halfBin >= minBin && bestBin * df > 1.55) {
    let localSubMax = 0;
    let subMaxBin = halfBin;
    for (let k = Math.max(minBin, halfBin - 2); k <= Math.min(maxBin, halfBin + 2); k++) {
      if (power[k]! > localSubMax) {
        localSubMax = power[k]!;
        subMaxBin = k;
      }
    }
    if (localSubMax >= bestPower * 0.62) {
      selectedBin = subMaxBin;
    }
  }

  // Parabolic peak interpolation for sub-BPM precision
  const pPrev = power[Math.max(0, selectedBin - 1)] ?? 0;
  const pCurr = power[selectedBin] ?? 0;
  const pNext = power[Math.min(power.length - 1, selectedBin + 1)] ?? 0;
  const denom = pPrev - 2 * pCurr + pNext;
  const delta = Math.abs(denom) > 1e-12 ? clamp((0.5 * (pPrev - pNext)) / denom, -0.5, 0.5) : 0;
  const peakFreqHz = (selectedBin + delta) * df;

  // Check 2nd harmonic presence (confirms physiological pulsatile waveform)
  const harmonicBin = Math.round(selectedBin * 2);
  let harmonicConfirmed = false;
  if (harmonicBin < power.length - 2) {
    const hPeak = Math.max(
      power[harmonicBin - 1] ?? 0,
      power[harmonicBin] ?? 0,
      power[harmonicBin + 1] ?? 0,
    );
    harmonicConfirmed = hPeak > pCurr * 0.03;
  }

  // Compute Spectral SNR (signal peak neighborhood vs median out-of-peak in-band floor)
  let sigEnergy = 0;
  const noisePowers: number[] = [];
  for (let k = minBin; k <= maxBin; k++) {
    const inMain = Math.abs(k - selectedBin) <= 2;
    const inHarmonic = Math.abs(k - harmonicBin) <= 2;
    if (inMain) {
      sigEnergy += power[k]!;
    } else if (!inHarmonic) {
      noisePowers.push(power[k]!);
    }
  }
  const noiseFloor = Math.max(1e-12, median(noisePowers) * 3);
  const snrDb = 10 * Math.log10(Math.max(1e-12, sigEnergy) / noiseFloor);

  return {
    freqsHz,
    power,
    peakFreqHz,
    peakPower: pCurr,
    snrDb,
    harmonicConfirmed,
  };
}

/**
 * Detects systolic peaks with refractory suppression, parabolic timing interpolation,
 * and robust outlier rejection for beat-to-beat IBI, RMSSD, and SDNN.
 */
export function detectSystolicPeaks(
  signal: number[],
  fs: number,
  minDistanceSec = 0.27,
): PeakAnalysisResult {
  if (signal.length < 10) {
    return {
      peakIndices: [],
      peakTimesSec: [],
      ibisMs: [],
      cleanIbisMs: [],
      bpmMedian: null,
      rmssd: null,
      sdnn: null,
      regularityPct: null,
    };
  }

  const sd = stdDev(signal);
  const threshold = sd * 0.25;
  const minSamples = Math.max(2, Math.round(minDistanceSec * fs));

  const candidates: Array<{ idx: number; val: number }> = [];
  for (let i = 1; i < signal.length - 1; i++) {
    const prev = signal[i - 1]!;
    const curr = signal[i]!;
    const next = signal[i + 1]!;
    if (curr > prev && curr >= next && curr > threshold) {
      candidates.push({ idx: i, val: curr });
    }
  }

  // Sort by amplitude descending to suppress smaller secondary notches within refractory window
  const kept: Array<{ idx: number; val: number }> = [];
  const sortedByHeight = [...candidates].sort((a, b) => b.val - a.val);
  for (const cand of sortedByHeight) {
    const tooClose = kept.some((k) => Math.abs(k.idx - cand.idx) < minSamples);
    if (!tooClose) kept.push(cand);
  }
  kept.sort((a, b) => a.idx - b.idx);

  const peakIndices = kept.map((k) => k.idx);
  const peakTimesSec = kept.map(({ idx }) => {
    const y0 = signal[idx - 1]!;
    const y1 = signal[idx]!;
    const y2 = signal[idx + 1]!;
    const denom = y0 - 2 * y1 + y2;
    const offset = Math.abs(denom) > 1e-12 ? clamp((0.5 * (y0 - y2)) / denom, -0.5, 0.5) : 0;
    return (idx + offset) / fs;
  });

  const ibisMs: number[] = [];
  const rawPairs: Array<{ idx: number; ibi: number }> = [];
  for (let i = 1; i < peakTimesSec.length; i++) {
    const ibi = (peakTimesSec[i]! - peakTimesSec[i - 1]!) * 1000;
    if (ibi >= 285 && ibi <= 1500) {
      ibisMs.push(ibi);
      rawPairs.push({ idx: i, ibi });
    }
  }

  if (ibisMs.length < 3) {
    return {
      peakIndices,
      peakTimesSec,
      ibisMs,
      cleanIbisMs: ibisMs,
      bpmMedian: ibisMs.length > 0 ? 60000 / median(ibisMs) : null,
      rmssd: null,
      sdnn: null,
      regularityPct: null,
    };
  }

  const medIbi = median(ibisMs);
  const cleanPairs = rawPairs.filter(
    (p) => Math.abs(p.ibi - medIbi) <= medIbi * 0.25,
  );
  const cleanIbisMs = cleanPairs.map((p) => p.ibi);

  if (cleanIbisMs.length < 3) {
    return {
      peakIndices,
      peakTimesSec,
      ibisMs,
      cleanIbisMs,
      bpmMedian: 60000 / medIbi,
      rmssd: null,
      sdnn: null,
      regularityPct: null,
    };
  }

  const bpmMedian = 60000 / median(cleanIbisMs);
  const sdnnVal = cleanIbisMs.length >= 4 ? stdDev(cleanIbisMs) : null;

  // Compute RMSSD only across truly adjacent clean beat intervals
  const diffSq: number[] = [];
  for (let i = 1; i < cleanPairs.length; i++) {
    if (cleanPairs[i]!.idx === cleanPairs[i - 1]!.idx + 1) {
      const d = cleanPairs[i]!.ibi - cleanPairs[i - 1]!.ibi;
      diffSq.push(d * d);
    }
  }
  const rmssdVal = diffSq.length >= 3 ? Math.sqrt(mean(diffSq)) : null;

  const cv = sdnnVal !== null ? sdnnVal / Math.max(1, median(cleanIbisMs)) : 0;
  const regularityPct = sdnnVal !== null ? clamp(100 - cv * 220, 0, 100) : null;

  return {
    peakIndices,
    peakTimesSec,
    ibisMs,
    cleanIbisMs,
    bpmMedian,
    rmssd: rmssdVal !== null ? Number(rmssdVal.toFixed(1)) : null,
    sdnn: sdnnVal !== null ? Number(sdnnVal.toFixed(1)) : null,
    regularityPct: regularityPct !== null ? Number(regularityPct.toFixed(1)) : null,
  };
}

/**
 * Estimates respiratory rate (breaths/min) from slow respiratory-induced intensity baseline wander (0.12 - 0.45 Hz).
 */
export function estimateRespiratoryRate(rawSignal: number[], fs: number): number | null {
  if (rawSignal.length < fs * 12) return null;
  const respFiltered = biquadBandpassZeroPhase(rawSignal, fs, 0.12, 0.45);
  const trim = Math.min(30, Math.floor(respFiltered.length * 0.08));
  const core = respFiltered.slice(trim, respFiltered.length - trim);
  if (core.length < fs * 8) return null;

  const spec = computeFftPowerSpectrum(core, fs, 0.12, 0.45, 1024);
  if (spec.snrDb < 2.2) return null;
  const brpm = spec.peakFreqHz * 60;
  if (brpm < 7 || brpm > 28) return null;
  return Number(brpm.toFixed(1));
}

/**
 * Wang et al. (2017) Plane-Orthogonal-to-Skin (POS) projection for remote facial PPG.
 */
export function computePosSignal(r: number[], g: number[], b: number[]): number[] {
  const n = Math.min(r.length, g.length, b.length);
  if (n < 8) return [];
  const mr = Math.max(5, mean(r));
  const mg = Math.max(5, mean(g));
  const mb = Math.max(5, mean(b));

  const s1 = new Array<number>(n);
  const s2 = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const rn = r[i]! / mr;
    const gn = g[i]! / mg;
    const bn = b[i]! / mb;
    s1[i] = gn - bn;
    s2[i] = gn + bn - 2 * rn;
  }

  const sd1 = stdDev(s1);
  const sd2 = Math.max(1e-6, stdDev(s2));
  const alpha = sd1 / sd2;

  const pos = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    pos[i] = s1[i]! + alpha * s2[i]!;
  }
  return pos;
}

function analyzeSingleSeries(
  channel: ChannelAnalysis['channel'],
  rawValues: number[],
  timestampsMs: number[],
): ChannelAnalysis | null {
  const resampled = resampleUniform(timestampsMs, rawValues, ANALYSIS_FS);
  if (resampled.values.length < ANALYSIS_FS * 3.5) return null;

  // Normalize relative pulsatile modulation around DC mean
  const dcMean = Math.max(5, mean(resampled.values));
  const normalized = resampled.values.map((v) => v / dcMean - 1);

  const filtered = biquadBandpassZeroPhase(normalized, ANALYSIS_FS, MIN_HZ, MAX_HZ);
  const trim = Math.min(18, Math.floor(filtered.length * 0.08));
  const core = filtered.slice(trim, Math.max(trim + 10, filtered.length - trim));
  if (core.length < ANALYSIS_FS * 2.5) return null;

  const fft = computeFftPowerSpectrum(core, ANALYSIS_FS, MIN_HZ, MAX_HZ, 1024);
  const spectralBpm = fft.peakFreqHz * 60;
  const peaks = detectSystolicPeaks(core, ANALYSIS_FS, 0.27);

  // Check spectral-vs-peak agreement
  const peakBpm = peaks.bpmMedian;
  let bpm = spectralBpm;
  let agreementScore = 15;

  if (peakBpm !== null) {
    const diff = Math.abs(spectralBpm - peakBpm);
    if (diff <= 4) {
      // Weighted fusion: FFT is super accurate on periodic signals; IBI captures real beat spacing
      bpm = 0.65 * spectralBpm + 0.35 * peakBpm;
      agreementScore = 30;
    } else if (diff <= 9) {
      bpm = fft.snrDb >= 8 ? 0.8 * spectralBpm + 0.2 * peakBpm : 0.55 * spectralBpm + 0.45 * peakBpm;
      agreementScore = 18;
    } else {
      agreementScore = 4;
    }
  }

  // Perfusion index: peak-to-peak AC amplitude relative to DC mean (%)
  const sortedCore = [...core].sort((a, b) => a - b);
  const p10 = sortedCore[Math.floor(sortedCore.length * 0.1)] ?? 0;
  const p90 = sortedCore[Math.floor(sortedCore.length * 0.9)] ?? 0;
  const perfusionIndex = Number(clamp((p90 - p10) * 100, 0, 25).toFixed(2));

  // Motion artifact penalty: extreme outliers relative to MAD
  const absVals = core.map((v) => Math.abs(v));
  const medAbs = Math.max(1e-5, median(absVals));
  const maxAbs = Math.max(...absVals);
  const spikeRatio = maxAbs / medAbs;
  const motionPenalty = spikeRatio > 7 ? clamp((spikeRatio - 7) * 5, 0, 35) : 0;

  // Signal Quality Index (0 - 100)
  const snrScore = clamp((fft.snrDb + 1) * 4.5, 0, 55);
  const harmonicBonus = fft.harmonicConfirmed ? 10 : 0;
  const fpsPenalty = resampled.avgFps < 15 ? 20 : resampled.maxGapMs > 300 ? 10 : 0;
  const sqi = Math.round(clamp(snrScore + agreementScore + harmonicBonus - motionPenalty - fpsPenalty, 0, 100));

  return {
    channel,
    filtered,
    bpm,
    spectralBpm,
    peakBpm,
    snrDb: fft.snrDb,
    sqi,
    peaks,
    perfusionIndex,
  };
}

function computeStressIndex(bpm: number | null, rmssd: number | null): number | null {
  if (bpm === null) return null;
  // Combine autonomic parasympathetic tone (RMSSD) and sympathetic rate load (BPM)
  const hrComponent = clamp(((bpm - 52) / 58) * 100, 5, 95);
  if (rmssd === null) return Math.round(hrComponent);
  const hrvComponent = clamp((1 - (rmssd - 12) / 70) * 100, 5, 95);
  return Math.round(clamp(0.45 * hrComponent + 0.55 * hrvComponent, 5, 98));
}

export class PpgAnalyzer {
  private mode: MeasurementMode;
  private samples: RgbSample[] = [];
  private bpmSeries: BpmSeriesPoint[] = [];
  private lastComputeSampleCount = 0;
  private diagnostics: DiagnosticEventRecord[] = [];
  private totalDetectedPulses = 0;
  private lastPeakTimestampSec = -1;
  private startTimeMs: number | null = null;
  private latestMetrics: PpgLiveMetrics;
  private smoothedBpm: number | null = null;
  private bestChannelHistory: number[] = [];

  constructor(mode: MeasurementMode = 'fingertip') {
    this.mode = mode;
    this.latestMetrics = this.createEmptyMetrics('standby');
  }

  public setMode(mode: MeasurementMode): void {
    if (this.mode !== mode) {
      this.mode = mode;
      this.reset();
    }
  }

  public reset(): void {
    this.samples = [];
    this.bpmSeries = [];
    this.lastComputeSampleCount = 0;
    this.diagnostics = [];
    this.totalDetectedPulses = 0;
    this.lastPeakTimestampSec = -1;
    this.startTimeMs = null;
    this.smoothedBpm = null;
    this.bestChannelHistory = [];
    this.latestMetrics = this.createEmptyMetrics('standby');
  }

  private createEmptyMetrics(state: SignalQualityState): PpgLiveMetrics {
    return {
      state,
      bpm: null,
      confidencePct: 0,
      signalQuality: 0,
      hrvRmssd: null,
      hrvSdnn: null,
      respiratoryRate: null,
      perfusionIndex: null,
      stressIndex: null,
      rhythmRegularity: null,
      detectedPulses: 0,
      dominantChannel: null,
      fps: 0,
      filteredWaveform: [],
      rawRgbHistory: [],
      bpmSeries: [],
      lastBeatTimeMs: null,
      warningKey: null,
    };
  }

  public getDiagnostics(): DiagnosticEventRecord[] {
    return this.diagnostics;
  }

  public pushSample(sample: RgbSample): PpgLiveMetrics {
    if (this.startTimeMs === null) {
      this.startTimeMs = sample.timeMs;
    }

    this.samples.push(sample);

    // Prune samples older than 20s sliding window
    const cutoffMs = sample.timeMs - MAX_WINDOW_MS;
    while (this.samples.length > 0 && this.samples[0]!.timeMs < cutoffMs) {
      this.samples.shift();
    }

    if (this.diagnostics.length < 36_000) {
      this.diagnostics.push({
        kind: 'frame',
        media_time_s: Number(((sample.timeMs - this.startTimeMs) / 1000).toFixed(4)),
        detail: {
          r: Number(sample.r.toFixed(2)),
          g: Number(sample.g.toFixed(2)),
          b: Number(sample.b.toFixed(2)),
          clipped_dark: Number(sample.clippedDarkPct.toFixed(3)),
          clipped_bright: Number(sample.clippedBrightPct.toFixed(3)),
        },
      });
    }

    const rawRgbHistory = this.samples.slice(-180).map((s) => ({
      r: s.r,
      g: s.g,
      b: s.b,
      t: (s.timeMs - (this.startTimeMs ?? s.timeMs)) / 1000,
    }));

    const firstMs = this.samples[0]!.timeMs;
    const windowDurationSec = (sample.timeMs - firstMs) / 1000;
    const recentSamples = this.samples.slice(-20);
    const avgDark = mean(recentSamples.map((s) => s.clippedDarkPct));
    const avgBright = mean(recentSamples.map((s) => s.clippedBrightPct));
    const avgR = mean(recentSamples.map((s) => s.r));
    const avgG = mean(recentSamples.map((s) => s.g));
    const avgB = mean(recentSamples.map((s) => s.b));
    const fps = windowDurationSec > 0.25 ? (this.samples.length - 1) / windowDurationSec : 0;

    // Immediate optical contact & exposure checks
    if (this.mode === 'fingertip') {
      const noContact = avgDark > 0.85 || (avgR < 45 && avgG < 45 && avgB < 45);
      const nonSkin = avgR < 65 || (avgR < avgB * 1.1 && avgG < 180);
      if (noContact || (this.samples.length >= 15 && nonSkin)) {
        this.latestMetrics = {
          ...this.createEmptyMetrics('no_contact'),
          fps: Number(fps.toFixed(1)),
          rawRgbHistory,
          bpmSeries: [...this.bpmSeries],
          detectedPulses: this.totalDetectedPulses,
          warningKey: 'warn_no_contact',
        };
        return this.latestMetrics;
      }

      if (avgBright > 0.9 && avgG > 250 && avgB > 245) {
        this.latestMetrics = {
          ...this.createEmptyMetrics('clipped'),
          fps: Number(fps.toFixed(1)),
          rawRgbHistory,
          bpmSeries: [...this.bpmSeries],
          detectedPulses: this.totalDetectedPulses,
          warningKey: 'warn_clipped',
        };
        return this.latestMetrics;
      }
    } else if (avgR < 35 && avgG < 35 && avgB < 35) {
      this.latestMetrics = {
        ...this.createEmptyMetrics('low_light'),
        fps: Number(fps.toFixed(1)),
        rawRgbHistory,
        bpmSeries: [...this.bpmSeries],
        detectedPulses: this.totalDetectedPulses,
        warningKey: 'warn_low_light',
      };
      return this.latestMetrics;
    }

    if (windowDurationSec < 4.0 || this.samples.length < 40) {
      const quickWave = this.computeQuickWaveformPreview();
      this.latestMetrics = {
        ...this.createEmptyMetrics('calibrating'),
        fps: Number(fps.toFixed(1)),
        filteredWaveform: quickWave,
        rawRgbHistory,
        bpmSeries: [...this.bpmSeries],
        detectedPulses: this.totalDetectedPulses,
      };
      return this.latestMetrics;
    }

    // Throttle heavy FFT+peak pass to every ~6 frames (~5x/sec) for smooth 60fps UI
    if (this.samples.length - this.lastComputeSampleCount < 6 && this.latestMetrics.filteredWaveform.length > 0) {
      this.latestMetrics = {
        ...this.latestMetrics,
        fps: Number(fps.toFixed(1)),
        rawRgbHistory,
      };
      return this.latestMetrics;
    }
    this.lastComputeSampleCount = this.samples.length;

    const timesMs = this.samples.map((s) => s.timeMs);
    let best: ChannelAnalysis | null = null;
    let rawForResp: number[] = [];

    if (this.mode === 'fingertip') {
      const candidates: ChannelAnalysis[] = [];
      const rVals = this.samples.map((s) => s.r);
      const gVals = this.samples.map((s) => s.g);
      const bVals = this.samples.map((s) => s.b);

      // Only score channels that aren't severely saturated
      const rSat = avgR > 251;
      const gSat = avgG > 251;
      const bSat = avgB > 251;

      if (!rSat) {
        const res = analyzeSingleSeries('red', rVals, timesMs);
        if (res) candidates.push(res);
      }
      if (!gSat) {
        const res = analyzeSingleSeries('green', gVals, timesMs);
        if (res) candidates.push(res);
      }
      if (!bSat) {
        const res = analyzeSingleSeries('blue', bVals, timesMs);
        if (res) candidates.push(res);
      }
      if (candidates.length === 0) {
        const fallback = analyzeSingleSeries('green', gVals, timesMs);
        if (fallback) candidates.push(fallback);
      }

      // Rank candidates by SNR + SQI (solving red-channel clipping automatically)
      candidates.sort((a, b) => b.sqi + b.snrDb * 2 - (a.sqi + a.snrDb * 2));
      best = candidates[0] ?? null;
      if (best) {
        rawForResp =
          best.channel === 'red' ? rVals : best.channel === 'green' ? gVals : bVals;
      }
    } else {
      // Face Camera mode: 3-ROI POS rPPG
      const hasThreeRois = this.samples.every((s) => s.regions && s.regions.length === 3);
      if (hasThreeRois) {
        const roiResults: ChannelAnalysis[] = [];
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const rArr = this.samples.map((s) => s.regions![rIdx]!.r);
          const gArr = this.samples.map((s) => s.regions![rIdx]!.g);
          const bArr = this.samples.map((s) => s.regions![rIdx]!.b);
          const pos = computePosSignal(rArr, gArr, bArr);
          const analyzed = analyzeSingleSeries('pos-face', pos, timesMs);
          if (analyzed) roiResults.push(analyzed);
        }
        // Find agreeing cluster (within 6 BPM) or pick best SNR region
        if (roiResults.length > 0) {
          roiResults.sort((a, b) => b.sqi + b.snrDb * 2 - (a.sqi + a.snrDb * 2));
          const top = roiResults[0]!;
          const agreeing = roiResults.filter((r) => Math.abs(r.bpm - top.bpm) <= 6);
          if (agreeing.length >= 2) {
            const fusedBpm = mean(agreeing.map((a) => a.bpm));
            best = { ...top, bpm: fusedBpm, sqi: Math.min(100, top.sqi + 8) };
          } else {
            best = top;
          }
          rawForResp = this.samples.map((s) => s.g);
        }
      } else {
        const pos = computePosSignal(
          this.samples.map((s) => s.r),
          this.samples.map((s) => s.g),
          this.samples.map((s) => s.b),
        );
        best = analyzeSingleSeries('pos-face', pos, timesMs);
        rawForResp = this.samples.map((s) => s.g);
      }
    }

    if (!best) {
      return this.latestMetrics;
    }

    // Exponential smoothing for stable live BPM display without losing genuine shifts
    if (this.smoothedBpm === null) {
      this.smoothedBpm = best.bpm;
    } else {
      const jump = Math.abs(best.bpm - this.smoothedBpm);
      const alpha = jump > 12 && best.sqi < 55 ? 0.15 : 0.35;
      this.smoothedBpm = this.smoothedBpm * (1 - alpha) + best.bpm * alpha;
    }

    const displayBpm = Number(clamp(this.smoothedBpm, MIN_BPM, MAX_BPM).toFixed(1));

    // Track newly detected pulses monotonically across sliding windows
    let lastBeatTimeMs: number | null = this.latestMetrics.lastBeatTimeMs;
    const latestPeakSec =
      best.peaks.peakTimesSec.length > 0
        ? best.peaks.peakTimesSec[best.peaks.peakTimesSec.length - 1]!
        : -1;
    const absPeakSec = firstMs / 1000 + latestPeakSec;
    if (latestPeakSec > 0 && absPeakSec > this.lastPeakTimestampSec + 0.25) {
      if (this.lastPeakTimestampSec < 0) {
        this.totalDetectedPulses += best.peaks.peakTimesSec.length;
      } else {
        this.totalDetectedPulses += 1;
      }
      this.lastPeakTimestampSec = absPeakSec;
      lastBeatTimeMs = sample.timeMs;
    }

    // Respiratory rate on uniform resampled baseline
    const respUniform = resampleUniform(timesMs, rawForResp, ANALYSIS_FS);
    const respiratoryRate = estimateRespiratoryRate(respUniform.values, ANALYSIS_FS);

    const stressIndex = computeStressIndex(displayBpm, best.peaks.rmssd);
    const elapsedSec = Number(((sample.timeMs - (this.startTimeMs ?? sample.timeMs)) / 1000).toFixed(1));

    if (
      this.bpmSeries.length === 0 ||
      elapsedSec - this.bpmSeries[this.bpmSeries.length - 1]!.t >= 0.8
    ) {
      this.bpmSeries.push({
        t: elapsedSec,
        bpm: displayBpm,
        sqi: best.sqi,
      });
    }

    // Normalize recent 8s filtered waveform to [-1, 1] for crisp oscilloscope plotting
    const recentWave = best.filtered.slice(-WAVEFORM_WINDOW_SAMPLES);
    const maxAmp = Math.max(1e-5, ...recentWave.map((v) => Math.abs(v)));
    const normalizedWave = recentWave.map((v) => clamp(v / maxAmp, -1, 1));
    this.bestChannelHistory = normalizedWave;

    let state: SignalQualityState = 'preliminary';
    let warningKey: string | null = null;
    if (best.sqi < 32) {
      state = 'motion';
      warningKey = 'warn_motion';
    } else if (windowDurationSec >= 12 && best.sqi >= 50) {
      state = 'locked';
    }

    if (this.diagnostics.length < 36_000) {
      this.diagnostics.push({
        kind: 'window',
        media_time_s: elapsedSec,
        detail: {
          bpm: displayBpm,
          spectral_bpm: Number(best.spectralBpm.toFixed(1)),
          peak_bpm: best.peakBpm !== null ? Number(best.peakBpm.toFixed(1)) : null,
          sqi: best.sqi,
          snr_db: Number(best.snrDb.toFixed(2)),
          channel: best.channel,
          state,
        },
      });
    }

    this.latestMetrics = {
      state,
      bpm: state === 'motion' && this.smoothedBpm === null ? null : displayBpm,
      confidencePct: best.sqi,
      signalQuality: best.sqi,
      hrvRmssd: best.peaks.rmssd,
      hrvSdnn: best.peaks.sdnn,
      respiratoryRate,
      perfusionIndex: best.perfusionIndex,
      stressIndex,
      rhythmRegularity: best.peaks.regularityPct,
      detectedPulses: this.totalDetectedPulses,
      dominantChannel: best.channel,
      fps: Number(fps.toFixed(1)),
      filteredWaveform: normalizedWave,
      rawRgbHistory,
      bpmSeries: [...this.bpmSeries],
      lastBeatTimeMs,
      warningKey,
    };

    return this.latestMetrics;
  }

  private computeQuickWaveformPreview(): number[] {
    if (this.samples.length < 15) return [];
    const vals = this.samples.map((s) => (this.mode === 'fingertip' ? s.g : s.g));
    const m = mean(vals);
    const centered = vals.map((v) => v - m);
    const maxA = Math.max(0.5, ...centered.map((v) => Math.abs(v)));
    return centered.slice(-WAVEFORM_WINDOW_SAMPLES).map((v) => clamp(v / maxA, -1, 1));
  }

  public getFinalSummary() {
    if (this.latestMetrics.bpm === null) return null;
    return {
      bpm: this.latestMetrics.bpm,
      hrvRmssd: this.latestMetrics.hrvRmssd,
      hrvSdnn: this.latestMetrics.hrvSdnn,
      respiratoryRate: this.latestMetrics.respiratoryRate,
      perfusionIndex: this.latestMetrics.perfusionIndex,
      stressIndex: this.latestMetrics.stressIndex,
      signalQuality: this.latestMetrics.signalQuality,
      rhythmRegularity: this.latestMetrics.rhythmRegularity,
      detectedPulses: this.latestMetrics.detectedPulses,
      dominantChannel: this.latestMetrics.dominantChannel,
      avgFps: this.latestMetrics.fps,
      bpmSeries: [...this.bpmSeries],
      waveformSnapshot: this.bestChannelHistory.slice(-160),
    };
  }
}
