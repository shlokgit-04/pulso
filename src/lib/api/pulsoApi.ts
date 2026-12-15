import type {
  GenderOption,
  LanguageCode,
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
  measured_at?: string;
}

type TokenGetter = () => Promise<string | null>;

async function requestJson<T>(
  path: string,
  getToken: TokenGetter,
  init: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  if (!token) {
    throw new Error('Authentication session unavailable');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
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
  async getMe(getToken: TokenGetter): Promise<UserProfile | null> {
    const data = await requestJson<{ profile: UserProfile | null }>('/me', getToken, {
      method: 'GET',
    });
    return data.profile;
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
};
