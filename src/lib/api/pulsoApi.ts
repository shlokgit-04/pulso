import type { BpSource } from '../health/bpEstimator';
import type {
  AdminDashboardData,
  GenderOption,
  LanguageCode,
  LiveTelehealthSession,
  MeasurementMode,
  MeasurementRecord,
  BpmSeriesPoint,
  SuggestionItem,
  UserProfile,
} from '../../types/pulso';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const API_BASE = `${SUPABASE_URL?.replace(/\/$/, '')}/functions/v1/pulso-api`;

export interface SaveProfileInput {
  full_name: string;
  age: number;
  gender: GenderOption;
  preferred_language: LanguageCode;
  accepted_terms: boolean;
  email?: string | null;
}

export interface SaveMeasurementInput {
  session_id?: string;
  mode: MeasurementMode;
  bpm: number;
  estimated_systolic?: number | null;
  estimated_diastolic?: number | null;
  bp_source?: BpSource | null;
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
  measured_at?: string;
}

export interface UploadDiagnosticFrameInput {
  sessionId: string;
  mode: MeasurementMode;
  bpm: number | null;
  signalQuality: number | null;
  capturedAt: string;
  frameBlob: Blob;
}

export interface LiveHeartbeatInput {
  session_id: string;
  mode: MeasurementMode;
  live_bpm: number | null;
  estimated_systolic: number | null;
  estimated_diastolic: number | null;
  bp_source: BpSource;
  signal_quality: number;
  started_at: string;
}

export interface PatientWatchState {
  watch_id: string;
  status: 'requested' | 'offering' | 'connected' | 'closed';
  answer_sdp: RTCSessionDescriptionInit | null;
  admin_ice: RTCIceCandidateInit[];
}

export interface AdminWatchState {
  watch_id: string;
  session_id: string;
  status: 'requested' | 'offering' | 'connected' | 'closed';
  offer_sdp: RTCSessionDescriptionInit | null;
  patient_ice: RTCIceCandidateInit[];
}

export type TokenGetter = () => Promise<string | null>;

async function requestJson<T>(
  path: string,
  getToken: TokenGetter,
  init: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  if (!token) {
    throw new Error('Authentication session unavailable');
  }

  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const baseHeaders: Record<string, string> = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${token}`,
  };
  if (!isFormData) {
    baseHeaders['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...baseHeaders,
      ...(init.headers ?? {}),
    },
  });

  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return payload;
}

export const pulsoApi = {
  async getMe(getToken: TokenGetter): Promise<{ profile: UserProfile | null; is_admin: boolean }> {
    const data = await requestJson<{ profile: UserProfile | null; is_admin?: boolean }>(
      '/me',
      getToken,
      { method: 'GET' },
    );
    return {
      profile: data.profile,
      is_admin: Boolean(data.is_admin),
    };
  },

  async acceptConsent(
    getToken: TokenGetter,
    input: { preferred_language: LanguageCode; email?: string | null },
  ): Promise<{ profile: UserProfile; is_admin: boolean }> {
    const data = await requestJson<{ profile: UserProfile; is_admin?: boolean }>(
      '/consent',
      getToken,
      {
        method: 'POST',
        body: JSON.stringify({
          accepted_terms: true,
          preferred_language: input.preferred_language,
          email: input.email ?? null,
        }),
      },
    );
    return {
      profile: data.profile,
      is_admin: Boolean(data.is_admin),
    };
  },

  async saveProfile(getToken: TokenGetter, input: SaveProfileInput): Promise<UserProfile> {
    const data = await requestJson<{ profile: UserProfile }>('/profile', getToken, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
    return data.profile;
  },

  async updateLanguage(
    getToken: TokenGetter,
    preferredLanguage: LanguageCode,
  ): Promise<UserProfile | null> {
    const data = await requestJson<{ profile: UserProfile | null }>('/settings', getToken, {
      method: 'PATCH',
      body: JSON.stringify({ preferred_language: preferredLanguage }),
    });
    return data.profile;
  },

  async sendLiveHeartbeat(
    getToken: TokenGetter,
    input: LiveHeartbeatInput,
  ): Promise<{ watches: PatientWatchState[] }> {
    const data = await requestJson<{ ok: boolean; watches?: PatientWatchState[] }>(
      '/live/heartbeat',
      getToken,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return { watches: data.watches ?? [] };
  },

  async stopLiveSession(getToken: TokenGetter, sessionId?: string): Promise<void> {
    await requestJson<{ stopped: boolean }>('/live/stop', getToken, {
      method: 'POST',
      keepalive: true,
      body: JSON.stringify({ session_id: sessionId ?? null }),
    }).catch(() => {});
  },

  async getPatientWebRtcSignal(getToken: TokenGetter, watchId: string): Promise<PatientWatchState> {
    const data = await requestJson<{ watch: PatientWatchState }>(
      `/live/webrtc/signal?watch_id=${encodeURIComponent(watchId)}`,
      getToken,
      { method: 'GET' },
    );
    return data.watch;
  },

  async postPatientWebRtcSignal(
    getToken: TokenGetter,
    input: {
      watch_id: string;
      offer_sdp?: RTCSessionDescriptionInit;
      ice_candidates?: RTCIceCandidateInit[];
    },
  ): Promise<void> {
    await requestJson<{ ok: boolean }>('/live/webrtc/signal', getToken, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async listMeasurements(
    getToken: TokenGetter,
    params?: { from?: string; to?: string; limit?: number },
  ): Promise<MeasurementRecord[]> {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.limit) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const data = await requestJson<{ measurements: MeasurementRecord[] }>(
      `/measurements${queryStr ? `?${queryStr}` : ''}`,
      getToken,
      { method: 'GET' },
    );
    return data.measurements;
  },

  async saveMeasurement(
    getToken: TokenGetter,
    input: SaveMeasurementInput,
  ): Promise<MeasurementRecord> {
    const data = await requestJson<{ measurement: MeasurementRecord }>(
      '/measurements',
      getToken,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return data.measurement;
  },

  async uploadDiagnosticFrame(
    getToken: TokenGetter,
    input: UploadDiagnosticFrameInput,
  ): Promise<{ id: string; session_id: string; captured_at: string }> {
    const form = new FormData();
    form.append('frame', input.frameBlob, 'diagnostic-frame.jpg');
    form.append('session_id', input.sessionId);
    form.append('mode', input.mode);
    form.append('captured_at', input.capturedAt);
    if (input.bpm !== null && Number.isFinite(input.bpm)) {
      form.append('bpm', String(Number(input.bpm.toFixed(1))));
    }
    if (input.signalQuality !== null && Number.isFinite(input.signalQuality)) {
      form.append('signal_quality', String(Math.round(input.signalQuality)));
    }

    const data = await requestJson<{
      snapshot: { id: string; session_id: string; captured_at: string };
    }>('/diagnostic-frames', getToken, {
      method: 'POST',
      body: form,
    });
    return data.snapshot;
  },

  async deleteMeasurement(getToken: TokenGetter, id: string): Promise<void> {
    await requestJson<{ deleted: boolean }>(`/measurements/${encodeURIComponent(id)}`, getToken, {
      method: 'DELETE',
    });
  },

  async clearMeasurements(getToken: TokenGetter): Promise<void> {
    await requestJson<{ cleared: boolean }>('/measurements', getToken, {
      method: 'DELETE',
    });
  },

  async getAdminSessions(getToken: TokenGetter): Promise<AdminDashboardData> {
    return await requestJson<AdminDashboardData>('/admin/sessions', getToken, {
      method: 'GET',
    });
  },

  async getAdminLiveSessions(getToken: TokenGetter): Promise<LiveTelehealthSession[]> {
    const data = await requestJson<{ live_sessions: LiveTelehealthSession[] }>(
      '/admin/live',
      getToken,
      { method: 'GET' },
    );
    return data.live_sessions ?? [];
  },

  async requestAdminWatch(getToken: TokenGetter, sessionId: string): Promise<AdminWatchState> {
    const data = await requestJson<{ watch: AdminWatchState }>('/admin/webrtc/watch', getToken, {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionId }),
    });
    return data.watch;
  },

  async getAdminWebRtcSignal(getToken: TokenGetter, watchId: string): Promise<AdminWatchState> {
    const data = await requestJson<{ watch: AdminWatchState }>(
      `/admin/webrtc/signal?watch_id=${encodeURIComponent(watchId)}`,
      getToken,
      { method: 'GET' },
    );
    return data.watch;
  },

  async postAdminWebRtcSignal(
    getToken: TokenGetter,
    input: {
      watch_id: string;
      answer_sdp?: RTCSessionDescriptionInit;
      ice_candidates?: RTCIceCandidateInit[];
      close?: boolean;
    },
  ): Promise<void> {
    await requestJson<{ ok: boolean }>('/admin/webrtc/signal', getToken, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};
