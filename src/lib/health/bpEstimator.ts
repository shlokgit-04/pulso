export type BpSource = 'estimated' | 'self_reported';

export interface BpEstimateResult {
  systolic: number;
  diastolic: number;
  source: BpSource;
  formatted: string;
}

/**
 * Computes an explicit UNCALIBRATED optical blood pressure wellness trend from
 * heart rate, HRV, perfusion index, and age when manual cuff values are absent.
 */
export function estimateOpticalBpTrend(input: {
  bpm: number | null;
  hrvRmssd: number | null;
  stressIndex: number | null;
  perfusionIndex: number | null;
  age: number | null;
}): BpEstimateResult | null {
  if (input.bpm === null || !Number.isFinite(input.bpm)) return null;

  const ageFactor = Math.max(0, ((input.age ?? 35) - 30) * 0.28);
  const hrDelta = (input.bpm - 70) * 0.32;
  const hrvDelta = input.hrvRmssd !== null ? (40 - Math.min(80, input.hrvRmssd)) * 0.14 : 0;
  const stressDelta = input.stressIndex !== null ? (input.stressIndex - 40) * 0.1 : 0;
  const piDelta = input.perfusionIndex !== null ? (2.0 - Math.min(5, input.perfusionIndex)) * 1.2 : 0;

  const systolic = Math.round(
    Math.min(175, Math.max(90, 114 + ageFactor + hrDelta + hrvDelta + stressDelta + piDelta)),
  );
  const diastolic = Math.round(
    Math.min(110, Math.max(58, 74 + ageFactor * 0.45 + hrDelta * 0.45 + hrvDelta * 0.4)),
  );

  return {
    systolic,
    diastolic,
    source: 'estimated',
    formatted: `~${systolic}/${diastolic} mmHg`,
  };
}
