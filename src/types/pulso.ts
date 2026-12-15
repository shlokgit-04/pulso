export type MeasurementMode = 'fingertip' | 'face';
export type GenderOption = 'male' | 'female' | 'non_binary' | 'prefer_not_to_say';
export type LanguageCode = 'en' | 'hi' | 'es' | 'fr' | 'de' | 'ar';
export type ReportPeriod = 'daily' | 'weekly' | 'monthly';

export type SignalQualityState =
  | 'standby'
  | 'calibrating'
  | 'no_contact'
  | 'clipped'
  | 'motion'
  | 'low_light'
  | 'preliminary'
  | 'locked';

export interface UserProfile {
  user_id: string;
  email: string | null;
  full_name: string;
  age: number;
  gender: GenderOption;
  preferred_language: LanguageCode;
  accepted_terms_at: string;
  terms_version: string;
  created_at?: string;
  updated_at?: string;
}

export interface SuggestionItem {
  id: string;
  severity: 'optimal' | 'attention' | 'caution';
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number>;
}

export interface BpmSeriesPoint {
  t: number; // seconds since measurement start
  bpm: number;
  sqi: number;
}

export interface RgbSample {
  timeMs: number;
  r: number;
  g: number;
  b: number;
  clippedDarkPct: number;
  clippedBrightPct: number;
  regions?: [
    { r: number; g: number; b: number; clippedDarkPct: number; clippedBrightPct: number },
    { r: number; g: number; b: number; clippedDarkPct: number; clippedBrightPct: number },
    { r: number; g: number; b: number; clippedDarkPct: number; clippedBrightPct: number },
  ];
}

export interface PpgLiveMetrics {
  state: SignalQualityState;
  bpm: number | null;
  confidencePct: number;
  signalQuality: number;
  hrvRmssd: number | null;
  hrvSdnn: number | null;
  respiratoryRate: number | null;
  perfusionIndex: number | null;
  stressIndex: number | null;
  rhythmRegularity: number | null;
  detectedPulses: number;
  dominantChannel: 'red' | 'green' | 'blue' | 'pos-face' | null;
  fps: number;
  filteredWaveform: number[]; // recent 8 seconds normalized [-1, 1]
  rawRgbHistory: Array<{ r: number; g: number; b: number; t: number }>;
  bpmSeries: BpmSeriesPoint[];
  lastBeatTimeMs: number | null;
  warningKey: string | null;
}

export interface MeasurementRecord {
  id: string;
  user_id: string;
  measured_at: string;
  mode: MeasurementMode;
  bpm: number;
  hrv_rmssd: number | null;
  hrv_sdnn: number | null;
  respiratory_rate: number | null;
  perfusion_index: number | null;
  stress_index: number | null;
  signal_quality: number;
  rhythm_regularity: number | null;
  duration_seconds: number;
  detected_pulses: number;
  torch_used: boolean;
  avg_fps: number | null;
  dominant_channel: string | null;
  bpm_series: BpmSeriesPoint[];
  waveform_snapshot: number[];
  suggestions: SuggestionItem[];
}

export interface DiagnosticEventRecord {
  kind: 'frame' | 'window' | 'peak' | 'camera' | 'event';
  media_time_s: number;
  detail: Record<string, string | number | boolean | null>;
}

export interface PeriodSummary {
  period: ReportPeriod;
  startIso: string;
  endIso: string;
  sessionCount: number;
  avgBpm: number | null;
  minBpm: number | null;
  maxBpm: number | null;
  avgRmssd: number | null;
  avgSdnn: number | null;
  avgRespiratoryRate: number | null;
  avgPerfusionIndex: number | null;
  avgStressIndex: number | null;
  avgSignalQuality: number | null;
  suggestions: SuggestionItem[];
  measurements: MeasurementRecord[];
}
