import type {
  MeasurementRecord,
  PeriodSummary,
  ReportPeriod,
  SuggestionItem,
  UserProfile,
} from '../../types/pulso';

export interface SuggestionInput {
  bpm: number;
  hrvRmssd: number | null;
  respiratoryRate: number | null;
  perfusionIndex: number | null;
  stressIndex: number | null;
  signalQuality: number;
  rhythmRegularity: number | null;
}

export function generateMeasurementSuggestions(
  input: SuggestionInput,
  profile: Pick<UserProfile, 'age' | 'gender'>,
): SuggestionItem[] {
  const suggestions: SuggestionItem[] = [];
  const maxHr = Math.max(110, 220 - profile.age);
  const elevatedThreshold = profile.age < 15 ? 105 : 95;
  const lowThreshold = 52;

  if (input.bpm > elevatedThreshold) {
    suggestions.push({
      id: 'hr_elevated',
      severity: 'caution',
      titleKey: 'sugg_hr_elevated_title',
      bodyKey: 'sugg_hr_elevated_body',
      params: { bpm: Math.round(input.bpm), maxHr },
    });
  } else if (input.bpm < lowThreshold) {
    suggestions.push({
      id: 'hr_low',
      severity: 'attention',
      titleKey: 'sugg_hr_low_title',
      bodyKey: 'sugg_hr_low_body',
      params: { bpm: Math.round(input.bpm) },
    });
  } else {
    suggestions.push({
      id: 'hr_optimal',
      severity: 'optimal',
      titleKey: 'sugg_hr_optimal_title',
      bodyKey: 'sugg_hr_optimal_body',
      params: { bpm: Math.round(input.bpm), age: profile.age },
    });
  }

  if (input.hrvRmssd !== null) {
    const hrvLowCutoff = profile.age > 55 ? 18 : 24;
    const hrvGoodCutoff = profile.age > 55 ? 32 : 42;
    if (input.hrvRmssd >= hrvGoodCutoff) {
      suggestions.push({
        id: 'hrv_strong',
        severity: 'optimal',
        titleKey: 'sugg_hrv_strong_title',
        bodyKey: 'sugg_hrv_strong_body',
        params: { rmssd: Math.round(input.hrvRmssd) },
      });
    } else if (input.hrvRmssd < hrvLowCutoff) {
      suggestions.push({
        id: 'hrv_low',
        severity: 'attention',
        titleKey: 'sugg_hrv_low_title',
        bodyKey: 'sugg_hrv_low_body',
        params: { rmssd: Math.round(input.hrvRmssd) },
      });
    }
  }

  if (input.respiratoryRate !== null && input.respiratoryRate > 21) {
    suggestions.push({
      id: 'resp_elevated',
      severity: 'attention',
      titleKey: 'sugg_resp_elevated_title',
      bodyKey: 'sugg_resp_elevated_body',
      params: { rr: Number(input.respiratoryRate.toFixed(1)) },
    });
  }

  if (input.perfusionIndex !== null && input.perfusionIndex < 0.5) {
    suggestions.push({
      id: 'pi_low',
      severity: 'attention',
      titleKey: 'sugg_pi_low_title',
      bodyKey: 'sugg_pi_low_body',
      params: { pi: input.perfusionIndex.toFixed(2) },
    });
  }

  if (input.stressIndex !== null && input.stressIndex >= 70) {
    suggestions.push({
      id: 'stress_high',
      severity: 'caution',
      titleKey: 'sugg_stress_high_title',
      bodyKey: 'sugg_stress_high_body',
      params: { stress: input.stressIndex },
    });
  }

  if (input.signalQuality < 58) {
    suggestions.push({
      id: 'sqi_low',
      severity: 'attention',
      titleKey: 'sugg_sqi_low_title',
      bodyKey: 'sugg_sqi_low_body',
      params: { sqi: Math.round(input.signalQuality) },
    });
  }

  return suggestions;
}

function avgOrNull(values: Array<number | null | undefined>): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  const total = valid.reduce((acc, v) => acc + v, 0);
  return Number((total / valid.length).toFixed(1));
}

export function getPeriodBounds(period: ReportPeriod, referenceDate = new Date()): { start: Date; end: Date } {
  const end = new Date(referenceDate);
  const start = new Date(referenceDate);

  if (period === 'daily') {
    start.setUTCHours(0, 0, 0, 0);
    end.setUTCHours(23, 59, 59, 999);
  } else if (period === 'weekly') {
    start.setTime(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else {
    start.setTime(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
  return { start, end };
}

export function aggregatePeriodReport(
  measurements: MeasurementRecord[],
  period: ReportPeriod,
  profile: Pick<UserProfile, 'age' | 'gender'>,
  referenceDate = new Date(),
): PeriodSummary {
  const { start, end } = getPeriodBounds(period, referenceDate);
  const filtered = measurements
    .filter((m) => {
      const ts = Date.parse(m.measured_at);
      return !Number.isNaN(ts) && ts >= start.getTime() && ts <= end.getTime();
    })
    .sort((a, b) => Date.parse(b.measured_at) - Date.parse(a.measured_at));

  if (filtered.length === 0) {
    return {
      period,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      sessionCount: 0,
      avgBpm: null,
      minBpm: null,
      maxBpm: null,
      avgRmssd: null,
      avgSdnn: null,
      avgRespiratoryRate: null,
      avgPerfusionIndex: null,
      avgStressIndex: null,
      avgSignalQuality: null,
      suggestions: [],
      measurements: [],
    };
  }

  const bpms = filtered.map((m) => m.bpm);
  const avgBpm = avgOrNull(bpms);
  const minBpm = Number(Math.min(...bpms).toFixed(1));
  const maxBpm = Number(Math.max(...bpms).toFixed(1));
  const avgRmssd = avgOrNull(filtered.map((m) => m.hrv_rmssd));
  const avgSdnn = avgOrNull(filtered.map((m) => m.hrv_sdnn));
  const avgRespiratoryRate = avgOrNull(filtered.map((m) => m.respiratory_rate));
  const avgPerfusionIndex = avgOrNull(filtered.map((m) => m.perfusion_index));
  const avgStressIndex = avgOrNull(filtered.map((m) => m.stress_index));
  const avgSignalQuality = avgOrNull(filtered.map((m) => m.signal_quality));

  const suggestions = generateMeasurementSuggestions(
    {
      bpm: avgBpm ?? 70,
      hrvRmssd: avgRmssd,
      respiratoryRate: avgRespiratoryRate,
      perfusionIndex: avgPerfusionIndex,
      stressIndex: avgStressIndex,
      signalQuality: avgSignalQuality ?? 80,
      rhythmRegularity: avgOrNull(filtered.map((m) => m.rhythm_regularity)),
    },
    profile,
  );

  if (maxBpm - minBpm >= 25 && filtered.length >= 2) {
    suggestions.push({
      id: 'period_varied',
      severity: 'attention',
      titleKey: 'sugg_period_varied_title',
      bodyKey: 'sugg_period_varied_body',
      params: { minBpm, maxBpm, count: filtered.length },
    });
  } else if (filtered.length >= 2) {
    suggestions.push({
      id: 'period_steady',
      severity: 'optimal',
      titleKey: 'sugg_period_steady_title',
      bodyKey: 'sugg_period_steady_body',
      params: { avgBpm: avgBpm ?? 0, minBpm, maxBpm, count: filtered.length },
    });
  }

  return {
    period,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    sessionCount: filtered.length,
    avgBpm,
    minBpm,
    maxBpm,
    avgRmssd,
    avgSdnn,
    avgRespiratoryRate,
    avgPerfusionIndex,
    avgStressIndex,
    avgSignalQuality,
    suggestions,
    measurements: filtered,
  };
}
