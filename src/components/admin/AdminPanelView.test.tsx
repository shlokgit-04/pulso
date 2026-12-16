import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nContext';
import type { AdminDashboardData } from '../../types/pulso';
import { AdminPanelView } from './AdminPanelView';

const mockAdminData: AdminDashboardData = {
  admin_email: 'shlokvane04@gmail.com',
  stats: {
    total_users: 2,
    consented_users: 2,
    total_sessions: 2,
    live_sessions: 1,
    total_snapshots: 2,
  },
  users: [
    {
      user_id: 'u1',
      email: 'elder1@hospital.org',
      full_name: 'Ramesh Rao',
      age: 74,
      gender: 'male',
      preferred_language: 'en',
      terms_accepted: true,
      accepted_terms_at: '2026-12-16T08:00:00Z',
      terms_version: '2.1',
    },
    {
      user_id: 'u2',
      email: 'elder2@hospital.org',
      full_name: 'Meera Patel',
      age: 69,
      gender: 'female',
      preferred_language: 'en',
      terms_accepted: true,
      accepted_terms_at: '2026-12-16T08:10:00Z',
      terms_version: '2.1',
    },
  ],
  live_sessions: [
    {
      session_id: 'sess-live-1',
      user_id: 'u1',
      user_email: 'elder1@hospital.org',
      user_name: 'Ramesh Rao',
      user_age: 74,
      user_gender: 'male',
      mode: 'fingertip',
      live_bpm: 74,
      estimated_systolic: 128,
      estimated_diastolic: 81,
      bp_source: 'estimated',
      signal_quality: 92,
      started_at: '2026-12-16T09:00:00Z',
      last_heartbeat_at: '2026-12-16T09:00:04Z',
    },
  ],
  sessions: [
    {
      session_key: 'sess-live-1',
      session_id: 'sess-live-1',
      measurement_id: null,
      user_id: 'u1',
      user_email: 'elder1@hospital.org',
      user_name: 'Ramesh Rao',
      user_age: 74,
      user_gender: 'male',
      status: 'live',
      timestamp: '2026-12-16T09:00:00Z',
      mode: 'fingertip',
      bpm: 74,
      hrv_rmssd: null,
      hrv_sdnn: null,
      respiratory_rate: null,
      perfusion_index: null,
      stress_index: null,
      signal_quality: 92,
      rhythm_regularity: null,
      duration_seconds: 10,
      detected_pulses: 12,
      torch_used: true,
      snapshots: [
        {
          id: 'snap-1',
          session_id: 'sess-live-1',
          captured_at: '2026-12-16T09:00:00Z',
          mode: 'fingertip',
          bpm: 74,
          signal_quality: 92,
          byte_size: 14200,
          image_url: 'https://example.supabase.co/signed/snap1.jpg',
        },
      ],
    },
    {
      session_key: 'sess-done-2',
      session_id: 'sess-done-2',
      measurement_id: 'meas-2',
      user_id: 'u2',
      user_email: 'elder2@hospital.org',
      user_name: 'Meera Patel',
      user_age: 69,
      user_gender: 'female',
      status: 'completed',
      timestamp: '2026-12-16T08:40:00Z',
      mode: 'face',
      bpm: 68,
      hrv_rmssd: 41,
      hrv_sdnn: 49,
      respiratory_rate: 15,
      perfusion_index: 1.9,
      stress_index: 28,
      signal_quality: 89,
      rhythm_regularity: 95,
      duration_seconds: 22,
      detected_pulses: 25,
      torch_used: false,
      snapshots: [
        {
          id: 'snap-2',
          session_id: 'sess-done-2',
          captured_at: '2026-12-16T08:40:10Z',
          mode: 'face',
          bpm: 68,
          signal_quality: 89,
          byte_size: 16400,
          image_url: 'https://example.supabase.co/signed/snap2.jpg',
        },
      ],
    },
  ],
};

describe('AdminPanelView', () => {
  it('displays sessions feed, search filtering, 10s snapshot gallery, and lightbox modal', async () => {
    const loadSessions = vi.fn().mockResolvedValue(mockAdminData);
    const onBack = vi.fn();

    render(
      <I18nProvider>
        <AdminPanelView loadSessions={loadSessions} onBackToMonitor={onBack} />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('admin-dashboard-view')).toBeInTheDocument();
    });

    expect(screen.getByText('shlokvane04@gmail.com', { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId('live-active-cameras-section')).toBeInTheDocument();
    expect(screen.getByTestId('live-camera-card-sess-live-1')).toBeInTheDocument();
    const liveVideo = screen.getByTestId('admin-live-video');
    expect(liveVideo).toHaveAttribute('autoplay');
    expect(liveVideo).toHaveAttribute('playsinline');
    expect(screen.getByText(/Est\. 128\/81 mmHg/i)).toBeInTheDocument();
    expect(screen.getAllByText('Ramesh Rao').length).toBeGreaterThan(0);
    expect(screen.getAllByText('elder1@hospital.org').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Meera Patel').length).toBeGreaterThan(0);

    // Filter by Meera
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'elder2@hospital.org' } });
    expect(screen.queryByText('elder1@hospital.org')).not.toBeInTheDocument();
    expect(screen.getByText('elder2@hospital.org')).toBeInTheDocument();

    // Open snapshot lightbox
    const galleryImg = screen.getByTestId('admin-snapshot-gallery').querySelector('button');
    expect(galleryImg).toBeTruthy();
    fireEvent.click(galleryImg!);
    expect(screen.getByRole('dialog', { name: 'Diagnostic frame preview' })).toBeInTheDocument();
  });
});
