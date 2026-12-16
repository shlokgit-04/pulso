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
  full_name: string | null;
  age: number | null;
  gender: GenderOption | null;
  preferred_language: LanguageCode;
  terms_accepted: boolean;
  accepted_terms_at: string;
  terms_version: string;
  created_at?: string;
  updated_at?: string;
}

export function isProfileComplete(profile: UserProfile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.terms_accepted &&
      profile.full_name &&
      profile.full_name.trim().length > 0 &&
      typeof profile.age === 'number' &&
      profile.gender !== null,
  );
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
  session_id?: string | null;
  measured_at: string;
  mode: MeasurementMode;
  bpm: number;
  estimated_systolic?: number | null;
  estimated_diastolic?: number | null;
  bp_source?: 'estimated' | 'self_reported' | null;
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

export interface DiagnosticSnapshotRecord {
  id: string;
  session_id: string;
  captured_at: string;
  mode: MeasurementMode;
  bpm: number | null;
  signal_quality: number | null;
  byte_size: number;
  image_url: string | null;
}

export interface LiveTelehealthSession {
  session_id: string;
  user_id: string;
  user_email: string | null;
  user_name: string | null;
  user_age: number | null;
  user_gender: GenderOption | null;
  mode: MeasurementMode;
  live_bpm: number | null;
  estimated_systolic: number | null;
  estimated_diastolic: number | null;
  bp_source: 'estimated' | 'self_reported';
  signal_quality: number;
  started_at: string;
  last_heartbeat_at: string;
}

export interface AdminSessionRecord {
  session_key: string;
  session_id: string | null;
  measurement_id: string | null;
  user_id: string;
  user_email: string | null;
  user_name: string | null;
  user_age: number | null;
  user_gender: GenderOption | null;
  status: 'live' | 'in_progress' | 'completed';
  timestamp: string;
  mode: MeasurementMode;
  bpm: number | null;
  estimated_systolic?: number | null;
  estimated_diastolic?: number | null;
  bp_source?: 'estimated' | 'self_reported' | null;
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
  snapshots: DiagnosticSnapshotRecord[];
}

export interface AdminDashboardData {
  admin_email: string;
  stats: {
    total_users: number;
    consented_users: number;
    total_sessions: number;
    live_sessions: number;
    total_snapshots: number;
  };
  users: UserProfile[];
  live_sessions: LiveTelehealthSession[];
  sessions: AdminSessionRecord[];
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
