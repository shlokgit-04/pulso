import { describe, expect, it } from 'vitest';
import { aggregatePeriodReport, generateMeasurementSuggestions } from './insights';
import type { MeasurementRecord, UserProfile } from '../../types/pulso';

const profile30M: UserProfile = {
  user_id: 'user_test_1',
  email: 'alex@example.com',
  full_name: 'Alex Rivera',
  age: 30,
  gender: 'male',
  preferred_language: 'en',
  terms_accepted: true,
  accepted_terms_at: '2026-12-01T10:00:00Z',
  terms_version: '2.0',
};

function makeMeasurement(overrides: Partial<MeasurementRecord> = {}): MeasurementRecord {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    user_id: 'user_test_1',
    measured_at: overrides.measured_at ?? '2026-12-15T10:00:00Z',
    mode: 'fingertip',
    bpm: 70,
    hrv_rmssd: 46,
    hrv_sdnn: 52,
    respiratory_rate: 15,
    perfusion_index: 2.1,
    stress_index: 34,
    signal_quality: 88,
    rhythm_regularity: 94,
    duration_seconds: 25,
    detected_pulses: 29,
    torch_used: true,
    avg_fps: 30,
    dominant_channel: 'red',
    bpm_series: [],
    waveform_snapshot: [],
    suggestions: [],
    ...overrides,
  };
}

describe('Health Insights & Period Aggregation', () => {
  it('generates optimal resting guidance for healthy vitals', () => {
    const suggestions = generateMeasurementSuggestions(
      {
        bpm: 66,
        hrvRmssd: 54,
        respiratoryRate: 14,
        perfusionIndex: 2.5,
        stressIndex: 28,
        signalQuality: 90,
        rhythmRegularity: 95,
      },
      profile30M,
    );
    expect(suggestions.length).toBeGreaterThanOrEqual(2);
    expect(suggestions.some((s) => s.id === 'hr_optimal')).toBe(true);
    expect(suggestions.some((s) => s.id === 'hrv_strong')).toBe(true);
  });

  it('flags elevated heart rate and low perfusion with actionable guidance', () => {
    const suggestions = generateMeasurementSuggestions(
      {
        bpm: 112,
        hrvRmssd: 18,
        respiratoryRate: 24,
        perfusionIndex: 0.3,
        stressIndex: 82,
        signalQuality: 78,
        rhythmRegularity: 88,
      },
      profile30M,
    );
    expect(suggestions.some((s) => s.id === 'hr_elevated')).toBe(true);
    expect(suggestions.some((s) => s.id === 'pi_low')).toBe(true);
    expect(suggestions.some((s) => s.id === 'stress_high')).toBe(true);
  });

  it('aggregates daily, weekly, and monthly periods accurately around reference date', () => {
    const refDate = new Date('2026-12-15T18:00:00Z');
    const records: MeasurementRecord[] = [
      makeMeasurement({ id: 'today-1', measured_at: '2026-12-15T09:00:00Z', bpm: 64, hrv_rmssd: 50 }),
      makeMeasurement({ id: 'today-2', measured_at: '2026-12-15T15:00:00Z', bpm: 76, hrv_rmssd: 42 }),
      makeMeasurement({ id: 'week-1', measured_at: '2026-12-11T11:00:00Z', bpm: 70, hrv_rmssd: 46 }),
      makeMeasurement({ id: 'month-1', measured_at: '2026-11-25T11:00:00Z', bpm: 80, hrv_rmssd: 38 }),
      makeMeasurement({ id: 'old-1', measured_at: '2026-10-10T11:00:00Z', bpm: 95, hrv_rmssd: 25 }),
    ];

    const daily = aggregatePeriodReport(records, 'daily', profile30M, refDate);
    expect(daily.sessionCount).toBe(2);
    expect(daily.avgBpm).toBe(70);
    expect(daily.minBpm).toBe(64);
    expect(daily.maxBpm).toBe(76);

    const weekly = aggregatePeriodReport(records, 'weekly', profile30M, refDate);
    expect(weekly.sessionCount).toBe(3);
    expect(weekly.avgBpm).toBe(70);

    const monthly = aggregatePeriodReport(records, 'monthly', profile30M, refDate);
    expect(monthly.sessionCount).toBe(4);
    expect(monthly.avgBpm).toBe(72.5);
  });
});
