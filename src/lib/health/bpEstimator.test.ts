import { describe, expect, it } from 'vitest';
import { estimateOpticalBpTrend } from './bpEstimator';

describe('Optical BP Trend Estimator', () => {
  it('returns null when live BPM is unavailable', () => {
    expect(
      estimateOpticalBpTrend({
        bpm: null,
        hrvRmssd: 42,
        stressIndex: 30,
        perfusionIndex: 2.0,
        age: 65,
      }),
    ).toBeNull();
  });

  it('produces bounded estimated trend when BPM is available', () => {
    const res = estimateOpticalBpTrend({
      bpm: 72,
      hrvRmssd: 38,
      stressIndex: 35,
      perfusionIndex: 2.2,
      age: 40,
    });
    expect(res).not.toBeNull();
    expect(res!.source).toBe('estimated');
    expect(res!.systolic).toBeGreaterThanOrEqual(90);
    expect(res!.systolic).toBeLessThanOrEqual(175);
    expect(res!.diastolic).toBeGreaterThanOrEqual(58);
    expect(res!.diastolic).toBeLessThanOrEqual(110);
  });
});
