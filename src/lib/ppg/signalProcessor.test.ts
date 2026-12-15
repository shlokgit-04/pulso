import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_FS,
  PpgAnalyzer,
  biquadBandpassZeroPhase,
  computeFftPowerSpectrum,
  detectSystolicPeaks,
  estimateRespiratoryRate,
  resampleUniform,
} from './signalProcessor';
import type { RgbSample } from '../../types/pulso';

function makePulseSamples(options: {
  bpm: number;
  durationSec: number;
  fps?: number;
  jitterMs?: number;
  redDc?: number;
  redAc?: number;
  greenDc?: number;
  greenAc?: number;
  blueDc?: number;
  blueAc?: number;
  respRateBrpm?: number;
  noiseAmp?: number;
  clippedBrightPct?: number;
}): RgbSample[] {
  const fps = options.fps ?? 30;
  const dt = 1000 / fps;
  const totalFrames = Math.floor(options.durationSec * fps);
  const fHeart = options.bpm / 60;
  const fResp = (options.respRateBrpm ?? 15) / 60;
  const samples: RgbSample[] = [];

  for (let i = 0; i < totalFrames; i++) {
    const deterministicJitter =
      options.jitterMs && i > 0 ? Math.sin(i * 1.7) * options.jitterMs : 0;
    const tMs = i * dt + deterministicJitter;
    const tSec = tMs / 1000;

    // Asymmetric realistic arterial pulse (systolic peak + subtle dicrotic harmonic)
    const phase = 2 * Math.PI * fHeart * tSec;
    const pulseWave = Math.sin(phase) + 0.25 * Math.sin(2 * phase - 0.6);
    const respMod = 1 + 0.15 * Math.sin(2 * Math.PI * fResp * tSec);
    const baselineWander = 0.8 * Math.sin(2 * Math.PI * fResp * tSec);
    const noise = (options.noiseAmp ?? 0) * Math.sin(i * 12.9898) * Math.cos(i * 4.1414);

    const redDc = options.redDc ?? 195;
    const redAc = options.redAc ?? 3.2;
    const greenDc = options.greenDc ?? 88;
    const greenAc = options.greenAc ?? 2.4;
    const blueDc = options.blueDc ?? 45;
    const blueAc = options.blueAc ?? 0.6;

    const r = Math.min(255, Math.max(0, redDc + redAc * pulseWave * respMod + baselineWander + noise));
    const g = Math.min(255, Math.max(0, greenDc + greenAc * pulseWave * respMod + baselineWander * 0.5 + noise));
    const b = Math.min(255, Math.max(0, blueDc + blueAc * pulseWave * respMod + noise));

    samples.push({
      timeMs: tMs,
      r,
      g,
      b,
      clippedDarkPct: 0,
      clippedBrightPct: options.clippedBrightPct ?? (redDc >= 253 ? 0.92 : 0),
    });
  }

  return samples;
}

describe('PPG Signal Processing Engine', () => {
  it('resamples unevenly spaced frame timestamps to uniform 30Hz grid', () => {
    const timestamps = [0, 31, 68, 99, 134, 166, 201];
    const values = timestamps.map((t) => Math.sin((2 * Math.PI * 1.2 * t) / 1000));
    const resampled = resampleUniform(timestamps, values, ANALYSIS_FS);
    expect(resampled.values.length).toBeGreaterThanOrEqual(6);
    expect(resampled.avgFps).toBeGreaterThan(25);
    expect(resampled.avgFps).toBeLessThan(35);
  });

  it('bandpass filter attenuates DC drift and high-frequency noise while preserving 75 BPM (1.25 Hz)', () => {
    const n = 30 * 15;
    const raw: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / 30;
      const dcDrift = 100 + 8 * Math.sin(2 * Math.PI * 0.12 * t);
      const heart = 2.0 * Math.sin(2 * Math.PI * 1.25 * t);
      const hfNoise = 1.5 * Math.sin(2 * Math.PI * 9.0 * t);
      raw.push(dcDrift + heart + hfNoise);
    }

    const filtered = biquadBandpassZeroPhase(raw, 30, 0.67, 3.5);
    const spectrum = computeFftPowerSpectrum(filtered.slice(60, -60), 30);
    expect(spectrum.peakFreqHz * 60).toBeGreaterThan(73.5);
    expect(spectrum.peakFreqHz * 60).toBeLessThan(76.5);
    expect(spectrum.snrDb).toBeGreaterThan(6);
  });

  it('detects systolic peaks and computes clean IBI, RMSSD, SDNN, and regularity', () => {
    const fs = 30;
    const signal: number[] = [];
    let phase = 0;
    for (let i = 0; i < fs * 16; i++) {
      const t = i / fs;
      // Physiological sinus arrhythmia around 72 BPM (1.2 Hz +- 0.04 Hz integrated phase)
      const instantFreq = 1.2 + 0.04 * Math.sin(2 * Math.PI * 0.2 * t);
      phase += (2 * Math.PI * instantFreq) / fs;
      signal.push(Math.sin(phase));
    }
    const peaks = detectSystolicPeaks(signal, fs, 0.27);
    expect(peaks.cleanIbisMs.length).toBeGreaterThanOrEqual(10);
    expect(peaks.bpmMedian).not.toBeNull();
    expect(peaks.bpmMedian!).toBeGreaterThan(68);
    expect(peaks.bpmMedian!).toBeLessThan(76);
    expect(peaks.rmssd).not.toBeNull();
    expect(peaks.sdnn).not.toBeNull();
    expect(peaks.regularityPct).toBeGreaterThan(70);
  });

  it('estimates respiratory rate from slow PPG baseline modulation', () => {
    const fs = 30;
    const raw: number[] = [];
    for (let i = 0; i < fs * 24; i++) {
      const t = i / fs;
      // 16 breaths per minute = 0.2667 Hz
      raw.push(180 + 2.5 * Math.sin(2 * Math.PI * (16 / 60) * t) + 1.5 * Math.sin(2 * Math.PI * 1.2 * t));
    }
    const rr = estimateRespiratoryRate(raw, fs);
    expect(rr).not.toBeNull();
    expect(rr!).toBeGreaterThan(13);
    expect(rr!).toBeLessThan(19);
  });

  it('PpgAnalyzer recovers 76 BPM in Fingertip mode with frame jitter and respiratory drift', () => {
    const analyzer = new PpgAnalyzer('fingertip');
    const samples = makePulseSamples({
      bpm: 76,
      durationSec: 18,
      fps: 30,
      jitterMs: 6,
      respRateBrpm: 15,
      noiseAmp: 0.25,
    });

    let latest = analyzer.pushSample(samples[0]!);
    for (let i = 1; i < samples.length; i++) {
      latest = analyzer.pushSample(samples[i]!);
    }

    expect(latest.state).toBe('locked');
    expect(latest.bpm).not.toBeNull();
    expect(Math.abs(latest.bpm! - 76)).toBeLessThanOrEqual(2.5);
    expect(latest.signalQuality).toBeGreaterThanOrEqual(60);
    expect(latest.perfusionIndex).not.toBeNull();
    expect(latest.perfusionIndex!).toBeGreaterThan(0.2);
    expect(latest.hrvRmssd).not.toBeNull();
    expect(latest.respiratoryRate).not.toBeNull();
    expect(latest.filteredWaveform.length).toBeGreaterThan(30);
    expect(latest.bpmSeries.length).toBeGreaterThan(3);
  });

  it('PpgAnalyzer falls back to Green channel when Red channel is flash-saturated (clipped at 255)', () => {
    const analyzer = new PpgAnalyzer('fingertip');
    const samples = makePulseSamples({
      bpm: 84,
      durationSec: 16,
      redDc: 255,
      redAc: 0, // clipped flat red!
      greenDc: 112,
      greenAc: 2.8,
      blueDc: 48,
      blueAc: 0.7,
      clippedBrightPct: 0.4, // partial clipping on red, green stays clean
    });

    let latest = analyzer.pushSample(samples[0]!);
    for (let i = 1; i < samples.length; i++) {
      latest = analyzer.pushSample(samples[i]!);
    }

    expect(latest.bpm).not.toBeNull();
    expect(Math.abs(latest.bpm! - 84)).toBeLessThanOrEqual(3);
    expect(latest.dominantChannel).toBe('green');
  });

  it('PpgAnalyzer provides early preliminary BPM readout around 5-6 seconds during live testing', () => {
    const analyzer = new PpgAnalyzer('fingertip');
    const samples = makePulseSamples({
      bpm: 68,
      durationSec: 6.5,
      fps: 30,
    });

    let latest = analyzer.pushSample(samples[0]!);
    for (let i = 1; i < samples.length; i++) {
      latest = analyzer.pushSample(samples[i]!);
    }

    expect(['preliminary', 'locked']).toContain(latest.state);
    expect(latest.bpm).not.toBeNull();
    expect(Math.abs(latest.bpm! - 68)).toBeLessThanOrEqual(4);
  });

  it('PpgAnalyzer recovers 81 BPM in Face Camera mode via 3-ROI POS rPPG', () => {
    const analyzer = new PpgAnalyzer('face');
    const fps = 30;
    const totalFrames = 18 * fps;
    const fHeart = 81 / 60;
    let latest;

    for (let i = 0; i < totalFrames; i++) {
      const tSec = i / fps;
      const ambientFlicker = 12 * Math.sin(2 * Math.PI * 0.4 * tSec);
      const pulse = Math.sin(2 * Math.PI * fHeart * tSec);

      // Skin reflection: green has strongest hemoglobin pulse absorption
      const mkRegion = (offset: number) => ({
        r: 175 + ambientFlicker + 0.5 * pulse + offset,
        g: 132 + ambientFlicker * 0.95 + 1.4 * pulse + offset,
        b: 108 + ambientFlicker * 0.9 + 0.4 * pulse + offset,
        clippedDarkPct: 0,
        clippedBrightPct: 0,
      });

      const regions: RgbSample['regions'] = [mkRegion(0), mkRegion(3), mkRegion(-2)];
      latest = analyzer.pushSample({
        timeMs: tSec * 1000,
        r: regions[0].r,
        g: regions[0].g,
        b: regions[0].b,
        clippedDarkPct: 0,
        clippedBrightPct: 0,
        regions,
      });
    }

    expect(latest).toBeDefined();
    expect(latest!.bpm).not.toBeNull();
    expect(Math.abs(latest!.bpm! - 81)).toBeLessThanOrEqual(3);
    expect(latest!.dominantChannel).toBe('pos-face');
  });

  it('detects missing finger contact when dark or non-skin frame occurs', () => {
    const analyzer = new PpgAnalyzer('fingertip');
    let latest;
    for (let i = 0; i < 60; i++) {
      latest = analyzer.pushSample({
        timeMs: (i * 1000) / 30,
        r: 12,
        g: 14,
        b: 15,
        clippedDarkPct: 0.96,
        clippedBrightPct: 0,
      });
    }
    expect(latest!.state).toBe('no_contact');
    expect(latest!.bpm).toBeNull();
  });
});
