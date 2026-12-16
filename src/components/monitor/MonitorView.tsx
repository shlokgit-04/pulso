import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  FileText,
  Flame,
  Flashlight,
  HeartPulse,
  Play,
  Printer,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationDict } from '../../i18n/translations';
import { pulsoApi, type SaveMeasurementInput, type TokenGetter, type UploadDiagnosticFrameInput } from '../../lib/api/pulsoApi';
import { estimateOpticalBpTrend, type BpEstimateResult } from '../../lib/health/bpEstimator';
import { generateMeasurementSuggestions } from '../../lib/health/insights';
import { CameraPpgController, type CameraCapabilitiesInfo } from '../../lib/ppg/cameraController';
import { captureVideoFrameAsJpegBlob } from '../../lib/ppg/frameCapture';
import { playPulseBeep } from '../../lib/ppg/pulseAudio';
import { PpgAnalyzer } from '../../lib/ppg/signalProcessor';
import { DEFAULT_TORCH_LIMIT_SECONDS, TorchSafetyCoordinator } from '../../lib/ppg/torchSafety';
import { joinLiveVitalsRoom, type LiveRoomHandle } from '../../lib/realtime/liveVitalsRoom';
import { PatientWebRtcBroadcaster } from '../../lib/realtime/webrtcManager';
import {
  buildDiagnosticsCsv,
  buildSessionSummaryCsv,
  downloadSessionPdf,
  triggerTextDownload,
} from '../../lib/reports/exportReports';
import type {
  MeasurementMode,
  MeasurementRecord,
  PpgLiveMetrics,
  SignalQualityState,
  UserProfile,
} from '../../types/pulso';
import { HeartRateTrendChart } from '../charts/HeartRateTrendChart';
import { PulseWaveformCanvas } from '../charts/PulseWaveformCanvas';
import { RgbChannelsChart } from '../charts/RgbChannelsChart';

interface MonitorViewProps {
  profile: UserProfile;
  onSaveMeasurement: (input: SaveMeasurementInput) => Promise<MeasurementRecord>;
  onUploadDiagnosticFrame?: (input: UploadDiagnosticFrameInput) => Promise<void>;
  getToken?: TokenGetter;
  onRequestConsent?: () => void;
}

const INITIAL_METRICS: PpgLiveMetrics = {
  state: 'standby',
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

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function MonitorView({
  profile,
  onSaveMeasurement,
  onUploadDiagnosticFrame,
  getToken,
  onRequestConsent,
}: MonitorViewProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<MeasurementMode>('fingertip');
  const [torchWithCamera, setTorchWithCamera] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [recordDiagnostics, setRecordDiagnostics] = useState(false);
  const [manualSys, setManualSys] = useState('');
  const [manualDia, setManualDia] = useState('');
  const [isMeasuring, setIsMeasuring] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [torchRemainingSec, setTorchRemainingSec] = useState(DEFAULT_TORCH_LIMIT_SECONDS);
  const [snapshotsSentCount, setSnapshotsSentCount] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [savingScan, setSavingScan] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<PpgLiveMetrics>(INITIAL_METRICS);
  const [cameraInfo, setCameraInfo] = useState<CameraCapabilitiesInfo>({
    torchSupported: false,
    torchActive: false,
    exposureInfo: '---',
  });
  const [completedScan, setCompletedScan] = useState<MeasurementRecord | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analyzerRef = useRef<PpgAnalyzer>(new PpgAnalyzer('fingertip'));
  const cameraRef = useRef<CameraPpgController | null>(null);
  const torchCoordRef = useRef<TorchSafetyCoordinator | null>(null);
  const timerRef = useRef<number | null>(null);
  const snapshotIntervalRef = useRef<number | null>(null);
  const heartbeatIntervalRef = useRef<number | null>(null);
  const roomRef = useRef<LiveRoomHandle | null>(null);
  const webrtcRef = useRef<PatientWebRtcBroadcaster | null>(null);
  const getTokenRef = useRef<TokenGetter | undefined>(getToken);
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionStartedAtRef = useRef<string | null>(null);
  const activeModeRef = useRef<MeasurementMode>('fingertip');
  const captureGenerationRef = useRef(0);
  const latestMetricsRef = useRef<PpgLiveMetrics>(INITIAL_METRICS);
  const bpRef = useRef<BpEstimateResult | null>(null);
  const lastBeepedBeatRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const torchUsedRef = useRef(false);
  const isMeasuringRef = useRef(false);
  const completedReportRef = useRef<HTMLElement | null>(null);
  const stopHandlerRef = useRef<(reason: 'manual' | 'thermal_limit' | 'remote_claim' | 'unmount') => Promise<void>>(async () => {});

  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const activeBp = useMemo<BpEstimateResult | null>(() => {
    const sysNum = Number(manualSys);
    const diaNum = Number(manualDia);
    if (
      manualSys.trim() !== '' &&
      manualDia.trim() !== '' &&
      Number.isInteger(sysNum) &&
      Number.isInteger(diaNum) &&
      sysNum >= 60 &&
      sysNum <= 240 &&
      diaNum >= 40 &&
      diaNum <= 150 &&
      sysNum > diaNum
    ) {
      return {
        systolic: sysNum,
        diastolic: diaNum,
        source: 'self_reported',
        formatted: `${sysNum}/${diaNum} mmHg`,
      };
    }
    return estimateOpticalBpTrend({
      bpm: metrics.bpm,
      hrvRmssd: metrics.hrvRmssd,
      stressIndex: metrics.stressIndex,
      perfusionIndex: metrics.perfusionIndex,
      age: profile.age,
    });
  }, [
    manualDia,
    manualSys,
    metrics.bpm,
    metrics.hrvRmssd,
    metrics.perfusionIndex,
    metrics.stressIndex,
    profile.age,
  ]);

  useEffect(() => {
    bpRef.current = activeBp;
  }, [activeBp]);

  const stopLiveBroadcast = useCallback((notifyServer: boolean): Promise<void> => {
    if (heartbeatIntervalRef.current !== null) {
      window.clearInterval(heartbeatIntervalRef.current);
      heartbeatIntervalRef.current = null;
    }
    if (webrtcRef.current) {
      webrtcRef.current.stopAll();
      webrtcRef.current = null;
    }
    const endingSid = activeSessionIdRef.current;
    if (roomRef.current) {
      const room = roomRef.current;
      roomRef.current = null;
      if (endingSid) {
        void room.notify({ type: 'session-ended', session_id: endingSid });
      }
      void room.close();
    }
    if (notifyServer && endingSid && getTokenRef.current) {
      return pulsoApi.stopLiveSession(getTokenRef.current, endingSid);
    }
    return Promise.resolve();
  }, []);

  const stopTimers = useCallback((): Promise<void> => {
    captureGenerationRef.current += 1;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (snapshotIntervalRef.current !== null) {
      window.clearInterval(snapshotIntervalRef.current);
      snapshotIntervalRef.current = null;
    }
    return stopLiveBroadcast(true);
  }, [stopLiveBroadcast]);

  const stopCameraAndFinalize = useCallback(
    async (reason: 'manual' | 'thermal_limit' | 'remote_claim' | 'unmount') => {
      const stopLivePromise = stopTimers();
      isMeasuringRef.current = false;
      cameraRef.current?.stop();
      torchCoordRef.current?.releaseTorchSession();
      setIsMeasuring(false);
      setCameraInfo((prev) => ({ ...prev, torchActive: false }));

      const currentSessionId = activeSessionIdRef.current;
      activeSessionIdRef.current = null;

      if (reason === 'unmount') return;

      const summary = analyzerRef.current.getFinalSummary();
      if (summary && elapsedRef.current >= 5) {
        const suggestions = generateMeasurementSuggestions(
          {
            bpm: summary.bpm,
            hrvRmssd: summary.hrvRmssd,
            respiratoryRate: summary.respiratoryRate,
            perfusionIndex: summary.perfusionIndex,
            stressIndex: summary.stressIndex,
            signalQuality: summary.signalQuality,
            rhythmRegularity: summary.rhythmRegularity,
          },
          profile,
        );

        const bpAtFinish = bpRef.current;
        const payload: SaveMeasurementInput = {
          session_id: currentSessionId ?? undefined,
          mode,
          bpm: summary.bpm,
          estimated_systolic: bpAtFinish?.systolic ?? null,
          estimated_diastolic: bpAtFinish?.diastolic ?? null,
          bp_source: bpAtFinish?.source ?? null,
          hrv_rmssd: summary.hrvRmssd,
          hrv_sdnn: summary.hrvSdnn,
          respiratory_rate: summary.respiratoryRate,
          perfusion_index: summary.perfusionIndex,
          stress_index: summary.stressIndex,
          signal_quality: summary.signalQuality,
          rhythm_regularity: summary.rhythmRegularity,
          duration_seconds: Math.max(1, elapsedRef.current),
          detected_pulses: summary.detectedPulses,
          torch_used: torchUsedRef.current,
          avg_fps: summary.avgFps,
          dominant_channel: summary.dominantChannel,
          bpm_series: summary.bpmSeries,
          waveform_snapshot: summary.waveformSnapshot,
          suggestions,
          measured_at: new Date().toISOString(),
        };

        setSavingScan(true);
        try {
          const [saved] = await Promise.all([onSaveMeasurement(payload), stopLivePromise]);
          setCompletedScan(saved);
          setSaveNotice(
            reason === 'thermal_limit'
              ? 'Flashlight reached 25s thermal limit and saved your scan.'
              : null,
          );
        } catch {
          // Display local report even if cloud save fails transiently
          setCompletedScan({
            id: crypto.randomUUID(),
            user_id: profile.user_id,
            measured_at: payload.measured_at ?? new Date().toISOString(),
            ...payload,
          });
          setSaveNotice('Report ready locally (cloud sync retry unavailable right now).');
        } finally {
          setSavingScan(false);
        }
      } else {
        await stopLivePromise;
      }
    },
    [mode, onSaveMeasurement, profile, stopTimers],
  );

  useEffect(() => {
    isMeasuringRef.current = isMeasuring;
  }, [isMeasuring]);

  useEffect(() => {
    stopHandlerRef.current = stopCameraAndFinalize;
  }, [stopCameraAndFinalize]);

  useEffect(() => {
    cameraRef.current = new CameraPpgController();
    torchCoordRef.current = new TorchSafetyCoordinator(() => {
      void stopHandlerRef.current('remote_claim');
    });

    const handleVisibility = () => {
      if (document.hidden && isMeasuringRef.current) {
        void stopHandlerRef.current('manual');
      }
    };
    const handlePageHide = () => {
      if (isMeasuringRef.current) {
        void stopHandlerRef.current('unmount');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      stopTimers();
      cameraRef.current?.stop();
      torchCoordRef.current?.dispose();
    };
  }, [stopTimers]);

  useEffect(() => {
    if (
      audioEnabled &&
      isMeasuring &&
      metrics.lastBeatTimeMs !== null &&
      metrics.lastBeatTimeMs !== lastBeepedBeatRef.current
    ) {
      lastBeepedBeatRef.current = metrics.lastBeatTimeMs;
      playPulseBeep();
    }
  }, [audioEnabled, isMeasuring, metrics.lastBeatTimeMs]);

  useEffect(() => {
    if (completedScan && completedReportRef.current) {
      completedReportRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [completedScan]);

  const handleModeChange = (nextMode: MeasurementMode) => {
    if (isMeasuring) return;
    setMode(nextMode);
    analyzerRef.current.setMode(nextMode);
    setMetrics(INITIAL_METRICS);
  };

  const handleStart = async () => {
    if (!profile.terms_accepted) {
      setCameraError(t('consentRequiredError'));
      onRequestConsent?.();
      return;
    }
    if (!videoRef.current || !cameraRef.current) return;
    stopTimers();
    setCameraError(null);
    setSaveNotice(null);
    setCompletedScan(null);
    analyzerRef.current.setMode(mode);
    analyzerRef.current.reset();
    lastBeepedBeatRef.current = null;
    elapsedRef.current = 0;
    torchUsedRef.current = mode === 'fingertip' && torchWithCamera;
    const sessionId = crypto.randomUUID();
    activeSessionIdRef.current = sessionId;
    activeModeRef.current = mode;
    captureGenerationRef.current += 1;
    const generation = captureGenerationRef.current;

    setElapsedSec(0);
    setSnapshotsSentCount(0);
    setTorchRemainingSec(DEFAULT_TORCH_LIMIT_SECONDS);
    const initialCalib = { ...INITIAL_METRICS, state: 'calibrating' as const };
    latestMetricsRef.current = initialCalib;
    setMetrics(initialCalib);

    if (mode === 'fingertip' && torchWithCamera) {
      torchCoordRef.current?.claimTorchSession();
    }

    try {
      const capInfo = await cameraRef.current.start({
        mode,
        videoEl: videoRef.current,
        enableTorchWithCamera: mode === 'fingertip' && torchWithCamera,
        onCapabilitiesChange: (info) => {
          setCameraInfo(info);
          if (info.torchActive) torchUsedRef.current = true;
        },
        onSample: (sample) => {
          const next = analyzerRef.current.pushSample(sample);
          latestMetricsRef.current = next;
          setMetrics(next);
        },
        onError: (msg) => setCameraError(msg),
      });

      setCameraInfo(capInfo);
      isMeasuringRef.current = true;
      setIsMeasuring(true);

      const startedAtIso = new Date().toISOString();
      sessionStartedAtRef.current = startedAtIso;

      const tokenGetter = getTokenRef.current;
      const activeStream = cameraRef.current.getStream();
      let roomHandle: LiveRoomHandle | null = null;

      if (tokenGetter) {
        roomHandle = joinLiveVitalsRoom({
          presenceKey: sessionId,
          initialPresence: {
            session_id: sessionId,
            mode,
            active: true,
            started_at: startedAtIso,
          },
          onBroadcast: (msg) => {
            if (msg.session_id !== activeSessionIdRef.current) return;
            if (msg.type === 'watch-ping') {
              void pushLiveHeartbeat();
            } else if (msg.type === 'webrtc-signal' && msg.watch_id) {
              void webrtcRef.current?.refreshSignal(msg.watch_id);
            }
          },
        });
        roomRef.current = roomHandle;

        if (activeStream) {
          webrtcRef.current = new PatientWebRtcBroadcaster({
            sessionId,
            stream: activeStream,
            getToken: tokenGetter,
            room: roomHandle,
          });
        }
      }

      const pushLiveHeartbeat = async () => {
        const getter = getTokenRef.current;
        if (
          !getter ||
          generation !== captureGenerationRef.current ||
          !isMeasuringRef.current ||
          !profile.terms_accepted ||
          !activeSessionIdRef.current ||
          !sessionStartedAtRef.current
        ) {
          return;
        }
        const currMetrics = latestMetricsRef.current;
        const currBp = bpRef.current;
        try {
          const res = await pulsoApi.sendLiveHeartbeat(getter, {
            session_id: activeSessionIdRef.current,
            mode: activeModeRef.current,
            live_bpm: currMetrics.bpm,
            estimated_systolic: currBp?.systolic ?? null,
            estimated_diastolic: currBp?.diastolic ?? null,
            bp_source: currBp?.source ?? 'estimated',
            signal_quality: currMetrics.signalQuality,
            started_at: sessionStartedAtRef.current,
          });
          if (generation !== captureGenerationRef.current || !isMeasuringRef.current) return;
          await roomRef.current?.notify({
            type: 'telemetry-tick',
            session_id: activeSessionIdRef.current,
          });
          await webrtcRef.current?.syncWatches(res.watches);
        } catch {
          // Keep local heart rate running smoothly on transient telemetry errors
        }
      };

      if (tokenGetter) {
        void pushLiveHeartbeat();
        heartbeatIntervalRef.current = window.setInterval(() => {
          void pushLiveHeartbeat();
        }, 2000);
      }

      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        elapsedRef.current = sec;
        setElapsedSec(sec);
        if (mode === 'fingertip' && capInfo.torchActive) {
          const rem = Math.max(0, DEFAULT_TORCH_LIMIT_SECONDS - sec);
          setTorchRemainingSec(rem);
          if (rem === 0) {
            void stopCameraAndFinalize('thermal_limit');
          }
        }
      }, 250);

      // Capture compressed diagnostic frame every 10 seconds strictly during an active consented session
      snapshotIntervalRef.current = window.setInterval(() => {
        if (
          generation !== captureGenerationRef.current ||
          !isMeasuringRef.current ||
          !profile.terms_accepted ||
          !videoRef.current ||
          !activeSessionIdRef.current ||
          !onUploadDiagnosticFrame
        ) {
          return;
        }
        const capturedAt = new Date().toISOString();
        const snapBpm = latestMetricsRef.current.bpm;
        const snapSqi = latestMetricsRef.current.signalQuality;
        const currentSid = activeSessionIdRef.current;
        const currentMode = activeModeRef.current;

        void captureVideoFrameAsJpegBlob(videoRef.current, 480, 0.72)
          .then(async (frameBlob) => {
            if (
              !frameBlob ||
              generation !== captureGenerationRef.current ||
              !isMeasuringRef.current
            ) {
              return;
            }
            await onUploadDiagnosticFrame({
              sessionId: currentSid,
              mode: currentMode,
              bpm: snapBpm,
              signalQuality: snapSqi,
              capturedAt,
              frameBlob,
            });
            if (generation === captureGenerationRef.current) {
              setSnapshotsSentCount((prev) => prev + 1);
            }
          })
          .catch(() => {
            // Keep optical PPG monitoring resilient on transient snapshot upload failures
          });
      }, 10_000);
    } catch (err) {
      stopTimers();
      isMeasuringRef.current = false;
      activeSessionIdRef.current = null;
      setIsMeasuring(false);
      setCameraError(err instanceof Error ? err.message : 'Unable to start camera');
    }
  };

  const handleToggleTorchLive = async () => {
    if (!cameraRef.current || !isMeasuring || mode !== 'fingertip') return;
    const nextState = await cameraRef.current.setTorch(!cameraInfo.torchActive);
    if (nextState) torchUsedRef.current = true;
  };

  const handleReset = () => {
    stopTimers();
    isMeasuringRef.current = false;
    activeSessionIdRef.current = null;
    cameraRef.current?.stop();
    torchCoordRef.current?.releaseTorchSession();
    analyzerRef.current.reset();
    elapsedRef.current = 0;
    setIsMeasuring(false);
    setElapsedSec(0);
    setSnapshotsSentCount(0);
    setTorchRemainingSec(DEFAULT_TORCH_LIMIT_SECONDS);
    setCameraError(null);
    setSaveNotice(null);
    setCompletedScan(null);
    latestMetricsRef.current = INITIAL_METRICS;
    setMetrics(INITIAL_METRICS);
  };

  const statusLabelMap: Record<SignalQualityState, string> = {
    standby: t('statusStandby'),
    calibrating: t('statusCalibrating'),
    no_contact: t('statusNoContact'),
    clipped: t('statusClipped'),
    motion: t('statusMotion'),
    low_light: t('statusLowLight'),
    preliminary: t('statusPreliminary'),
    locked: t('statusLocked'),
  };

  const liveTrendPoints = useMemo(
    () =>
      metrics.bpmSeries.map((pt) => ({
        label: `${pt.t.toFixed(0)}s`,
        bpm: pt.bpm,
        meta: `${pt.sqi}% SQI`,
      })),
    [metrics.bpmSeries],
  );

  const completedTrendPoints = useMemo(
    () =>
      (completedScan?.bpm_series ?? []).map((pt) => ({
        label: `${pt.t.toFixed(0)}s`,
        bpm: pt.bpm,
        meta: `${pt.sqi}% SQI`,
      })),
    [completedScan],
  );

  const isHealthyLock = metrics.state === 'locked';
  const isWarningState =
    metrics.state === 'no_contact' ||
    metrics.state === 'clipped' ||
    metrics.state === 'motion' ||
    metrics.state === 'low_light';

  return (
    <div className="space-y-5 lg:space-y-6">
      {!profile.terms_accepted && (
        <div
          role="alert"
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-900 sm:text-sm"
        >
          <span>{t('consentRequiredError')}</span>
          {onRequestConsent && (
            <button
              type="button"
              onClick={onRequestConsent}
              className="min-h-9 rounded-[10px] bg-red-600 px-3.5 text-xs font-medium text-white hover:bg-red-700"
            >
              {t('consentAcceptContinue')}
            </button>
          )}
        </div>
      )}

      {/* Sticky Mobile Live Vitals & Camera/Flashlight Control HUD (zero scroll on phone) */}
      <div className="no-print sticky top-[61px] z-[10] -mx-4 border-b border-red-200 bg-white/95 px-4 py-3 shadow-xs backdrop-blur-xs lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="mobile-live-bpm-value"
                className={`font-mono-telemetry text-3xl font-semibold tracking-tight ${
                  metrics.bpm !== null ? 'text-red-600' : 'text-slate-300'
                }`}
              >
                {metrics.bpm !== null ? metrics.bpm.toFixed(0) : '---'}
              </span>
              <span className="text-xs font-medium text-slate-500">{t('unitBpm')}</span>
              {isMeasuring && (
                <span className="ml-1 font-mono-telemetry text-[11px] text-slate-500">
                  {formatDuration(elapsedSec)}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  isHealthyLock
                    ? 'text-emerald-700'
                    : isWarningState
                      ? 'text-amber-700'
                      : isMeasuring
                        ? 'text-red-700'
                        : 'text-slate-500'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    isHealthyLock
                      ? 'bg-emerald-600'
                      : isWarningState
                        ? 'bg-amber-600'
                        : isMeasuring
                          ? 'bg-red-600'
                          : 'bg-slate-400'
                  }`}
                />
                <span className="truncate">{statusLabelMap[metrics.state]}</span>
              </span>
              <span className="font-mono-telemetry text-slate-400">•</span>
              <span className="font-mono-telemetry text-slate-600">{metrics.signalQuality}%</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isMeasuring && mode === 'fingertip' && cameraInfo.torchSupported && (
              <button
                type="button"
                aria-label={cameraInfo.torchActive ? t('torchOn') : t('torchOff')}
                onClick={handleToggleTorchLive}
                className={`flex size-11 items-center justify-center rounded-[10px] border transition-colors ${
                  cameraInfo.torchActive
                    ? 'border-red-600 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <Flashlight className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}

            {!isMeasuring ? (
              <button
                type="button"
                data-testid="mobile-start-btn"
                disabled={!profile.terms_accepted}
                onClick={handleStart}
                className="flex min-h-11 items-center gap-1.5 rounded-[10px] bg-red-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {mode === 'fingertip' ? t('mobileStartShort') : t('mobileStartFaceShort')}
                </span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="mobile-stop-btn"
                onClick={() => void stopCameraAndFinalize('manual')}
                className="flex min-h-11 items-center gap-1.5 rounded-[10px] bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800"
              >
                <Square className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t('mobileStopShort')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Quick Mode Switcher + Thermal Alert */}
        {!isMeasuring ? (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => handleModeChange('fingertip')}
                className={`min-h-8 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  mode === 'fingertip' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('modeFingertip')}
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('face')}
                className={`min-h-8 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  mode === 'face' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('modeFace')}
              </button>
            </div>
            {mode === 'fingertip' && (
              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={torchWithCamera}
                  onChange={(e) => setTorchWithCamera(e.target.checked)}
                  className="size-3.5 accent-red-600"
                />
                <Flashlight className="size-3.5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
                <span>Flash</span>
              </label>
            )}
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            <div
              data-testid="mobile-telehealth-active-badge"
              className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-800"
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-red-600" aria-hidden="true" />
                <span>{t('telehealthActiveBadge')}</span>
              </span>
              <span className="font-mono-telemetry tabular-nums">#{snapshotsSentCount}</span>
            </div>
            {cameraInfo.torchActive && (
              <button
                type="button"
                onClick={() => void stopCameraAndFinalize('manual')}
                className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-[11px] font-medium text-amber-900"
              >
                <Flame className="size-3.5 text-amber-700" strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {t('tooWarmStop')} ({torchRemainingSec}s)
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Top Grid: Live BPM + Waveform on Left, Camera & Controls on Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Telemetry + Graphs */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Primary Heart Rate & Live Pulse Waveform Card */}
          <section className="order-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="hidden flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5 lg:flex">
              <div className="flex items-center gap-4">
                <div
                  className={`flex size-14 items-center justify-center rounded-2xl border ${
                    isMeasuring
                      ? 'border-red-200 bg-red-50 text-red-600'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <HeartPulse className="size-7" strokeWidth={1.6} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">{t('metricHeartRate')}</p>
                  <div className="flex items-baseline gap-2">
                    <span
                      data-testid="live-bpm-value"
                      className={`font-mono-telemetry text-5xl font-semibold tracking-tight ${
                        metrics.bpm !== null ? 'text-red-600' : 'text-slate-300'
                      }`}
                    >
                      {metrics.bpm !== null ? metrics.bpm.toFixed(0) : '---'}
                    </span>
                    <span className="text-sm font-medium text-slate-500">{t('unitBpm')}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-start gap-2 sm:items-end">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {isMeasuring && (
                    <div
                      data-testid="telehealth-active-badge"
                      className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-800"
                    >
                      <span className="size-2 rounded-full bg-red-600" aria-hidden="true" />
                      <span>{t('telehealthActiveBadge')}</span>
                    </div>
                  )}
                  <div
                    data-testid="signal-status-badge"
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                      isHealthyLock
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : isWarningState
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : isMeasuring
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    <span
                      className={`size-2 rounded-full ${
                        isHealthyLock
                          ? 'bg-emerald-600'
                          : isWarningState
                            ? 'bg-amber-600'
                            : isMeasuring
                              ? 'bg-red-600'
                              : 'bg-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{statusLabelMap[metrics.state]}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span>
                    {t('metricSignalQuality')}:{' '}
                    <strong className="font-mono-telemetry text-slate-900">
                      {metrics.signalQuality}%
                    </strong>
                  </span>
                  {metrics.dominantChannel && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-telemetry text-[11px] uppercase text-slate-700">
                      {metrics.dominantChannel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {metrics.warningKey && (
              <div
                role="status"
                className="mb-3 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 sm:text-sm lg:mt-4"
              >
                <AlertTriangle className="size-4 shrink-0 text-amber-700" strokeWidth={1.5} aria-hidden="true" />
                <span>{t(metrics.warningKey as keyof TranslationDict)}</span>
              </div>
            )}

            {/* Live Pulse Waveform */}
            <div className="lg:mt-5">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  {t('panelPulseWaveform')}
                </h2>
                <span className="font-mono-telemetry text-xs text-slate-500">
                  {metrics.fps > 0 ? `${metrics.fps.toFixed(1)} FPS` : '--- FPS'}
                </span>
              </div>
              <PulseWaveformCanvas
                samples={metrics.filteredWaveform}
                isActive={isMeasuring}
                waitingLabel={isMeasuring ? t('statusCalibrating') : t('statusStandby')}
                ariaLabel={`${t('panelPulseWaveform')}: ${metrics.bpm ?? '---'} ${t('unitBpm')}`}
              />
            </div>
          </section>

          {/* Extended Metrics Grid (Placed after both live charts on mobile so charts stay visible at top) */}
          <section className="order-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:order-2">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:gap-3">
              <MetricTile
                label={t('metricHrvRmssd')}
                value={metrics.hrvRmssd !== null ? `${metrics.hrvRmssd}` : '---'}
                unit={t('unitMs')}
              />
              <MetricTile
                label={t('metricHrvSdnn')}
                value={metrics.hrvSdnn !== null ? `${metrics.hrvSdnn}` : '---'}
                unit={t('unitMs')}
              />
              <MetricTile
                label={t('metricRespRate')}
                value={metrics.respiratoryRate !== null ? `${metrics.respiratoryRate}` : '---'}
                unit={t('unitBrpm')}
              />
              <MetricTile
                label={t('metricPerfusion')}
                value={metrics.perfusionIndex !== null ? `${metrics.perfusionIndex}` : '---'}
                unit={t('unitPct')}
              />
              <MetricTile
                label={t('metricStress')}
                value={metrics.stressIndex !== null ? `${metrics.stressIndex}` : '---'}
                unit="/100"
              />
              <MetricTile
                label={t('metricRegularity')}
                value={metrics.rhythmRegularity !== null ? `${metrics.rhythmRegularity}` : '---'}
                unit={t('unitPct')}
              />
              <MetricTile
                label={activeBp?.source === 'self_reported' ? t('bpSelfReportedBadge') : t('metricBpTrend')}
                value={activeBp ? `${activeBp.systolic}/${activeBp.diastolic}` : '---'}
                unit="mmHg"
              />
            </div>
            {activeBp && (
              <p className="mt-2.5 text-[11px] text-slate-500">
                {activeBp.source === 'self_reported' ? t('bpSelfReportedBadge') : t('bpDisclaimerShort')}
              </p>
            )}
          </section>

          {/* Live Heart Rate Trend & Raw RGB Row (Immediately below Pulse Waveform on mobile!) */}
          <div className="order-2 grid grid-cols-1 gap-5 xl:grid-cols-2 lg:order-3 lg:gap-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">{t('panelHrTrend')}</h2>
              <HeartRateTrendChart
                points={liveTrendPoints}
                emptyText={t('statusCalibrating')}
                unitLabel={t('unitBpm')}
                height={155}
              />
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">{t('panelRawRgb')}</h2>
              <RgbChannelsChart
                history={metrics.rawRgbHistory}
                dominantChannel={metrics.dominantChannel}
              />
            </section>
          </div>
        </div>

        {/* Right Column: Camera Preview + Flashlight & Controls + Session Telemetry */}
        <div className="space-y-6 lg:col-span-4">
          {/* Camera Preview */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">{t('panelCameraPreview')}</h2>
              <span className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                {mode === 'fingertip' ? t('modeFingertip') : t('modeFace')}
              </span>
            </div>

            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`size-full object-cover ${isMeasuring ? 'opacity-100' : 'opacity-0'}`}
              />

              {!isMeasuring && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50 text-slate-500">
                  <CameraOff className="size-8 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                  <span className="text-xs font-medium">{t('statusStandby')}</span>
                </div>
              )}

              {isMeasuring && mode === 'fingertip' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="size-24 rounded-xl border-2 border-dashed border-red-400 bg-red-500/10" />
                </div>
              )}

              {isMeasuring && mode === 'face' && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute left-[42%] top-[22%] h-[12%] w-[16%] rounded border border-red-400 bg-red-500/10" />
                  <div className="absolute left-[31%] top-[50%] h-[12%] w-[14%] rounded border border-red-400 bg-red-500/10" />
                  <div className="absolute left-[55%] top-[50%] h-[12%] w-[14%] rounded border border-red-400 bg-red-500/10" />
                </div>
              )}
            </div>
          </section>

          {/* Controls Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">{t('panelControls')}</h2>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 rounded-[10px] bg-slate-100 p-1">
              <button
                type="button"
                disabled={isMeasuring}
                onClick={() => handleModeChange('fingertip')}
                className={`min-h-10 rounded-lg px-2 text-xs font-medium transition-colors ${
                  mode === 'fingertip'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-60`}
              >
                {t('modeFingertip')}
              </button>
              <button
                type="button"
                disabled={isMeasuring}
                onClick={() => handleModeChange('face')}
                className={`min-h-10 rounded-lg px-2 text-xs font-medium transition-colors ${
                  mode === 'face'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-60`}
              >
                {t('modeFace')}
              </button>
            </div>

            {/* Camera + Flashlight Combined Option */}
            {mode === 'fingertip' && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={torchWithCamera}
                    disabled={isMeasuring}
                    onChange={(e) => setTorchWithCamera(e.target.checked)}
                    className="size-4 accent-red-600"
                  />
                  <Flashlight className="size-4 text-red-600" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('torchToggleLabel')}</span>
                </label>
                {isMeasuring && cameraInfo.torchSupported && (
                  <button
                    type="button"
                    onClick={handleToggleTorchLive}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      cameraInfo.torchActive
                        ? 'bg-red-600 text-white'
                        : 'border border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {cameraInfo.torchActive ? t('torchOn') : t('torchOff')}
                  </button>
                )}
              </div>
            )}

            {cameraError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {cameraError}
              </div>
            )}

            {/* Primary Start / Stop Action */}
            <div className="mt-4 space-y-2.5">
              {!isMeasuring ? (
                <button
                  type="button"
                  data-testid="start-measurement-btn"
                  disabled={!profile.terms_accepted}
                  onClick={handleStart}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  <Camera className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {mode === 'fingertip' ? t('startCameraAndFlash') : t('startFaceCamera')}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="stop-measurement-btn"
                  onClick={() => void stopCameraAndFinalize('manual')}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
                >
                  <Square className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t('stopMeasurement')}</span>
                </button>
              )}

              {isMeasuring && cameraInfo.torchActive && (
                <button
                  type="button"
                  onClick={() => void stopCameraAndFinalize('manual')}
                  className="flex min-h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100"
                >
                  <Flame className="size-4 text-amber-700" strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {t('tooWarmStop')} ({torchRemainingSec}s)
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex min-h-10 items-center justify-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('resetSession')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAudioEnabled((prev) => !prev)}
                  className={`flex min-h-10 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium transition-colors ${
                    audioEnabled
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {audioEnabled ? (
                    <Volume2 className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <VolumeX className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{t('audioPulseLabel')}</span>
                </button>
              </div>
            </div>

            {/* Optional Self-Reported Cuff BP (mmHg) */}
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">{t('bpOptionalHeading')}</span>
                {(manualSys || manualDia) && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualSys('');
                      setManualDia('');
                    }}
                    className="text-[11px] font-medium text-red-700 hover:underline"
                  >
                    {t('bpClearButton')}
                  </button>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={60}
                  max={240}
                  value={manualSys}
                  aria-label={t('bpSystolicPlaceholder')}
                  placeholder={t('bpSystolicPlaceholder')}
                  onChange={(e) => setManualSys(e.target.value)}
                  className="min-h-9 w-full rounded-[8px] border border-slate-300 bg-white px-2.5 text-xs text-slate-900 tabular-nums focus:border-red-600 focus:outline-none"
                />
                <input
                  type="number"
                  min={40}
                  max={150}
                  value={manualDia}
                  aria-label={t('bpDiastolicPlaceholder')}
                  placeholder={t('bpDiastolicPlaceholder')}
                  onChange={(e) => setManualDia(e.target.value)}
                  className="min-h-9 w-full rounded-[8px] border border-slate-300 bg-white px-2.5 text-xs text-slate-900 tabular-nums focus:border-red-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Diagnostic Recording Checkbox */}
            <div className="mt-4 border-t border-slate-100 pt-3">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={recordDiagnostics}
                  onChange={(e) => setRecordDiagnostics(e.target.checked)}
                  className="size-4 accent-red-600"
                />
                <span>{t('recordDiagnosticsLabel')}</span>
              </label>

              {recordDiagnostics && (
                <button
                  type="button"
                  onClick={() =>
                    triggerTextDownload(
                      `pulso-diagnostics-${new Date().toISOString().slice(0, 10)}.csv`,
                      buildDiagnosticsCsv(analyzerRef.current.getDiagnostics()),
                      'text/csv;charset=utf-8',
                    )
                  }
                  className="mt-2.5 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <Download className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('downloadDiagnosticsCsv')}</span>
                </button>
              )}
            </div>
          </section>

          {/* Session Telemetry Table */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              {t('panelSessionTelemetry')}
            </h2>
            <dl className="divide-y divide-slate-100 text-xs">
              <TelemetryRow
                label={t('labelFps')}
                value={metrics.fps > 0 ? `${metrics.fps.toFixed(1)} FPS` : '---'}
              />
              <TelemetryRow
                label={t('labelFlashlight')}
                value={
                  mode === 'face'
                    ? 'N/A'
                    : cameraInfo.torchActive
                      ? t('torchOn')
                      : isMeasuring && !cameraInfo.torchSupported
                        ? t('torchUnsupported')
                        : t('torchOff')
                }
              />
              <TelemetryRow
                label={t('labelTorchTimer')}
                value={
                  cameraInfo.torchActive
                    ? `${torchRemainingSec}s / ${DEFAULT_TORCH_LIMIT_SECONDS}s`
                    : `${DEFAULT_TORCH_LIMIT_SECONDS}s`
                }
              />
              <TelemetryRow label={t('labelExposure')} value={cameraInfo.exposureInfo} />
              <TelemetryRow label={t('labelDuration')} value={formatDuration(elapsedSec)} />
              <TelemetryRow label={t('labelPulses')} value={String(metrics.detectedPulses)} />
              <TelemetryRow label={t('telehealthSnapshotSent')} value={String(snapshotsSentCount)} />
            </dl>
          </section>
        </div>
      </div>

      {/* Completed Scan Report Card with Suggestions, Print, PDF, and CSV Download */}
      {(completedScan || savingScan) && (
        <section
          ref={completedReportRef}
          data-testid="completed-scan-report"
          className="print-surface rounded-2xl border border-red-200 bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-red-600 text-white">
                <CheckCircle2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{t('panelResultsTitle')}</h2>
                <p className="text-xs text-slate-500">
                  {profile.full_name} • {profile.age}y •{' '}
                  {completedScan
                    ? new Date(completedScan.measured_at).toLocaleString()
                    : t('saving')}
                </p>
              </div>
            </div>

            {completedScan && (
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Printer className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('printReport')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void downloadSessionPdf(completedScan, profile)}
                  className="flex min-h-10 items-center gap-1.5 rounded-[10px] bg-red-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-red-700"
                >
                  <FileText className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('downloadSessionPdf')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerTextDownload(
                      `pulso-session-${completedScan.measured_at.slice(0, 10)}.csv`,
                      buildSessionSummaryCsv(completedScan),
                      'text/csv;charset=utf-8',
                    )
                  }
                  className="flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Download className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('downloadSessionCsv')}</span>
                </button>
              </div>
            )}
          </div>

          {saveNotice && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {saveNotice}
            </p>
          )}

          {completedScan && (
            <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <MetricTile
                    label={t('metricHeartRate')}
                    value={`${completedScan.bpm}`}
                    unit={t('unitBpm')}
                    highlight
                  />
                  <MetricTile
                    label={t('metricHrvRmssd')}
                    value={completedScan.hrv_rmssd !== null ? `${completedScan.hrv_rmssd}` : '---'}
                    unit={t('unitMs')}
                  />
                  <MetricTile
                    label={t('metricRespRate')}
                    value={
                      completedScan.respiratory_rate !== null
                        ? `${completedScan.respiratory_rate}`
                        : '---'
                    }
                    unit={t('unitBrpm')}
                  />
                  <MetricTile
                    label={t('metricPerfusion')}
                    value={
                      completedScan.perfusion_index !== null
                        ? `${completedScan.perfusion_index}`
                        : '---'
                    }
                    unit={t('unitPct')}
                  />
                  <MetricTile
                    label={t('metricStress')}
                    value={
                      completedScan.stress_index !== null ? `${completedScan.stress_index}` : '---'
                    }
                    unit="/100"
                  />
                  <MetricTile
                    label={t('metricSignalQuality')}
                    value={`${completedScan.signal_quality}`}
                    unit={t('unitPct')}
                  />
                  {completedScan.estimated_systolic && completedScan.estimated_diastolic && (
                    <MetricTile
                      label={
                        completedScan.bp_source === 'self_reported'
                          ? t('bpSelfReportedBadge')
                          : t('metricBpTrend')
                      }
                      value={`${completedScan.estimated_systolic}/${completedScan.estimated_diastolic}`}
                      unit="mmHg"
                    />
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-700">{t('panelHrTrend')}</h3>
                  <HeartRateTrendChart
                    points={completedTrendPoints}
                    emptyText={t('statusCalibrating')}
                    unitLabel={t('unitBpm')}
                    height={150}
                  />
                </div>
              </div>

              <div className="lg:col-span-6">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Activity className="size-4 text-red-600" strokeWidth={1.5} aria-hidden="true" />
                  <span>{t('personalizedSuggestions')}</span>
                </h3>
                <div className="space-y-3">
                  {completedScan.suggestions.map((s) => (
                    <div
                      key={s.id}
                      className={`rounded-xl border p-3.5 ${
                        s.severity === 'caution'
                          ? 'border-red-200 bg-red-50/70'
                          : s.severity === 'attention'
                            ? 'border-amber-200 bg-amber-50/70'
                            : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <p className="text-sm font-semibold text-slate-900">
                        {t(s.titleKey as keyof TranslationDict, s.params)}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {t(s.bodyKey as keyof TranslationDict, s.params)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function MetricTile({
  label,
  value,
  unit,
  highlight = false,
}: {
  label: string;
  value: string;
  unit: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 ${
        highlight ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-slate-50/50'
      }`}
    >
      <p className="truncate text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 flex items-baseline gap-1">
        <span
          className={`font-mono-telemetry text-lg font-semibold ${
            highlight ? 'text-red-700' : 'text-slate-900'
          }`}
        >
          {value}
        </span>
        <span className="text-[11px] text-slate-500">{unit}</span>
      </p>
    </div>
  );
}

function TelemetryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-mono-telemetry font-medium text-slate-900">{value}</dd>
    </div>
  );
}
