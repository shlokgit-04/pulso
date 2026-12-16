import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nContext';
import type { UserProfile } from '../../types/pulso';
import * as frameCapture from '../../lib/ppg/frameCapture';
import { MonitorView } from './MonitorView';

vi.mock('../charts/HeartRateTrendChart', () => ({
  HeartRateTrendChart: () => <div data-testid="mock-hr-chart" />,
}));
vi.mock('../charts/PulseWaveformCanvas', () => ({
  PulseWaveformCanvas: () => <div data-testid="mock-waveform" />,
}));
vi.mock('../charts/RgbChannelsChart', () => ({
  RgbChannelsChart: () => <div data-testid="mock-rgb-chart" />,
}));

function makeProfile(termsAccepted: boolean): UserProfile {
  return {
    user_id: 'user_1',
    email: 'patient@example.com',
    full_name: 'Patient One',
    age: 68,
    gender: 'male',
    preferred_language: 'en',
    terms_accepted: termsAccepted,
    accepted_terms_at: '2026-12-16T08:00:00Z',
    terms_version: '2.0',
  };
}

describe('MonitorView Consent & 10-second Diagnostic Frame Capture', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue({ data: new Uint8ClampedArray(48 * 48 * 4) }),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('blocks camera startup when terms_accepted is false', () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    render(
      <I18nProvider>
        <MonitorView
          profile={makeProfile(false)}
          onSaveMeasurement={vi.fn()}
          onUploadDiagnosticFrame={vi.fn()}
        />
      </I18nProvider>,
    );

    const startBtn = screen.getByTestId('start-measurement-btn');
    expect(startBtn).toBeDisabled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('shows Telehealth Monitoring Active badge, uploads 10s JPEG frames while running, and clears interval on Stop', async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
      getVideoTracks: () => [
        {
          stop: stopTrack,
          getCapabilities: () => ({ torch: false }),
          getSettings: () => ({}),
        },
      ],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    vi.spyOn(frameCapture, 'captureVideoFrameAsJpegBlob').mockResolvedValue(
      new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' }),
    );

    const onUploadDiagnosticFrame = vi.fn().mockResolvedValue(undefined);

    render(
      <I18nProvider>
        <MonitorView
          profile={makeProfile(true)}
          onSaveMeasurement={vi.fn()}
          onUploadDiagnosticFrame={onUploadDiagnosticFrame}
        />
      </I18nProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('start-measurement-btn'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('telehealth-active-badge')).toHaveTextContent(
      'Telehealth Monitoring Active',
    );
    expect(onUploadDiagnosticFrame).not.toHaveBeenCalled();

    // Advance 10 seconds -> first periodic frame capture runs
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(onUploadDiagnosticFrame).toHaveBeenCalledTimes(1);

    // Click Stop -> clears 10s interval and releases camera track
    await act(async () => {
      fireEvent.click(screen.getByTestId('stop-measurement-btn'));
      await Promise.resolve();
    });

    expect(stopTrack).toHaveBeenCalled();
    expect(screen.queryByTestId('telehealth-active-badge')).not.toBeInTheDocument();

    // Advance another 30 seconds -> no further frames uploaded after Stop
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(onUploadDiagnosticFrame).toHaveBeenCalledTimes(1);
  });
});
