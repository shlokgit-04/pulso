import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  HeartPulse,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { pulsoApi, type TokenGetter } from '../../lib/api/pulsoApi';
import { joinLiveVitalsRoom, type LiveRoomHandle } from '../../lib/realtime/liveVitalsRoom';
import { AdminWebRtcViewer } from '../../lib/realtime/webrtcManager';
import type {
  AdminDashboardData,
  AdminSessionRecord,
  DiagnosticSnapshotRecord,
  LiveTelehealthSession,
} from '../../types/pulso';

interface AdminPanelViewProps {
  loadSessions: () => Promise<AdminDashboardData>;
  getToken?: TokenGetter;
  onBackToMonitor: () => void;
}

export function AdminPanelView({ loadSessions, getToken, onBackToMonitor }: AdminPanelViewProps) {
  const { t } = useI18n();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveTelehealthSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSessionKey, setSelectedSessionKey] = useState<string | null>(null);
  const [lightboxSnap, setLightboxSnap] = useState<DiagnosticSnapshotRecord | null>(null);

  const roomRef = useRef<LiveRoomHandle | null>(null);
  const viewersRef = useRef<Map<string, AdminWebRtcViewer>>(new Map());
  const getTokenRef = useRef(getToken);

  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const fetchFeed = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await loadSessions();
        setData(res);
        setLiveSessions(res.live_sessions ?? []);
        setError(null);
        setSelectedSessionKey((prev) => {
          if (prev && res.sessions.some((s) => s.session_key === prev)) return prev;
          const withSnapshots = res.sessions.find((s) => s.snapshots.length > 0);
          return withSnapshots?.session_key ?? res.sessions[0]?.session_key ?? null;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load clinical admin feed');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadSessions],
  );

  const fetchLiveOnly = useCallback(async () => {
    const getter = getTokenRef.current;
    if (!getter) return;
    try {
      const live = await pulsoApi.getAdminLiveSessions(getter);
      setLiveSessions(live);
    } catch {
      // Fallback handled by 5s full feed refresh
    }
  }, []);

  useEffect(() => {
    void fetchFeed(false);

    const room = joinLiveVitalsRoom({
      presenceKey: 'clinician-admin',
      onPresenceSync: () => {
        void fetchLiveOnly();
      },
      onBroadcast: (msg) => {
        if (msg.type === 'telemetry-tick' || msg.type === 'session-ended') {
          void fetchLiveOnly();
        } else if (msg.type === 'webrtc-signal' && msg.watch_id) {
          for (const viewer of viewersRef.current.values()) {
            if (viewer.getWatchId() === msg.watch_id) {
              void viewer.pullSignal();
            }
          }
        }
      },
    });
    roomRef.current = room;

    const liveIntervalId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchLiveOnly();
      }
    }, 2000);

    const fullIntervalId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchFeed(true);
      }
    }, 5000);

    return () => {
      window.clearInterval(liveIntervalId);
      window.clearInterval(fullIntervalId);
      const r = roomRef.current;
      roomRef.current = null;
      void r?.close();
    };
  }, [fetchFeed, fetchLiveOnly]);

  useEffect(() => {
    if (!lightboxSnap) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxSnap(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxSnap]);

  const filteredLiveSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return liveSessions;
    return liveSessions.filter(
      (s) =>
        (s.user_email ?? '').toLowerCase().includes(q) ||
        (s.user_name ?? '').toLowerCase().includes(q) ||
        s.user_id.toLowerCase().includes(q),
    );
  }, [liveSessions, searchQuery]);

  const filteredSessions = useMemo(() => {
    const all = data?.sessions ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (s) =>
        (s.user_email ?? '').toLowerCase().includes(q) ||
        (s.user_name ?? '').toLowerCase().includes(q) ||
        s.user_id.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  const selectedSession: AdminSessionRecord | null = useMemo(() => {
    if (!filteredSessions.length) return null;
    return (
      filteredSessions.find((s) => s.session_key === selectedSessionKey) ??
      filteredSessions[0] ??
      null
    );
  }, [filteredSessions, selectedSessionKey]);

  const registerViewer = useCallback((sessionId: string, viewer: AdminWebRtcViewer | null) => {
    if (viewer) {
      viewersRef.current.set(sessionId, viewer);
    } else {
      viewersRef.current.delete(sessionId);
    }
  }, []);

  if (loading && !data) {
    return (
      <div className="flex min-h-[50dvh] items-center justify-center">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <HeartPulse className="size-5 text-red-600" strokeWidth={1.75} aria-hidden="true" />
          <span className="text-sm font-medium text-slate-700">Loading clinical dashboard...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="admin-dashboard-view">
      {/* Header Bar */}
      <section className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-xl bg-red-600 text-white">
              <Activity className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-slate-900 text-balance">
                {t('adminTitle')}
              </h1>
              <p className="text-xs text-slate-600 sm:text-sm">
                {t('adminSubtitle', { email: data?.admin_email ?? 'shlokvane04@gmail.com' })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
              <span>{t('adminLiveFeedLabel')}</span>
            </span>

            <button
              type="button"
              onClick={() => void fetchFeed(false)}
              disabled={refreshing}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t('adminRefresh')}</span>
            </button>

            <button
              type="button"
              onClick={onBackToMonitor}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-red-600 px-4 text-xs font-medium text-white transition-colors hover:bg-red-700"
            >
              <ArrowLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t('adminBackToMonitor')}</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 sm:text-sm"
          >
            <ShieldAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Live Active Cameras WebRTC Grid */}
      <section
        data-testid="live-active-cameras-section"
        className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <Video className="size-5 text-red-600" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              {t('adminLiveCamerasTitle')}
            </h2>
          </div>
          <span className="rounded-full border border-red-200 bg-red-50 px-3 py-0.5 font-mono-telemetry text-xs font-semibold text-red-800 tabular-nums">
            {filteredLiveSessions.length} {t('adminLiveBadge')}
          </span>
        </div>

        {filteredLiveSessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center">
            <Video className="mx-auto size-8 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-slate-600">
              {t('adminNoLiveCameras')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredLiveSessions.map((live) => (
              <LiveVideoCard
                key={live.session_id}
                session={live}
                getToken={getToken}
                room={roomRef.current}
                onRegisterViewer={registerViewer}
              />
            ))}
          </div>
        )}
      </section>

      {/* Summary Stats */}
      {data && (
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={Users}
            label={t('adminStatUsers')}
            value={String(data.stats.total_users)}
          />
          <StatCard
            icon={CheckCircle2}
            label={t('adminStatConsented')}
            value={String(data.stats.consented_users)}
          />
          <StatCard
            icon={HeartPulse}
            label={t('adminStatSessions')}
            value={String(data.stats.total_sessions)}
            highlight={liveSessions.length > 0}
            badge={
              liveSessions.length > 0
                ? `${liveSessions.length} ${t('adminLiveBadge')}`
                : undefined
            }
          />
          <StatCard
            icon={Camera}
            label={t('adminStatSnapshots')}
            value={String(data.stats.total_snapshots)}
          />
        </section>
      )}

      {/* Search & Registered Users Quick Filter */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
            <label htmlFor="admin-session-search" className="sr-only">
              {t('adminSearchPlaceholder')}
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              id="admin-session-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('adminSearchPlaceholder')}
              className="min-h-10 w-full rounded-[10px] border border-slate-300 bg-white pl-9 pr-3.5 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
            />
          </div>

          {data && data.users.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                >
                  All ({data.users.length})
                </button>
              )}
              {data.users.slice(0, 6).map((u) => {
                const emailOrName = u.email ?? u.full_name ?? u.user_id;
                const active = searchQuery.toLowerCase() === emailOrName.toLowerCase();
                return (
                  <button
                    key={u.user_id}
                    type="button"
                    onClick={() => setSearchQuery(active ? '' : emailOrName)}
                    className={`max-w-[200px] truncate rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-red-600 bg-red-50 text-red-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                    title={`${u.full_name ?? 'User'} (${u.email ?? u.user_id})`}
                  >
                    {u.full_name || u.email || u.user_id}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Historical Sessions Table & 10-second Snapshot Gallery */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-7">
          {filteredSessions.length === 0 ? (
            <div className="py-12 text-center">
              <HeartPulse className="mx-auto size-8 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-700">{t('adminNoSessions')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-500">
                    <th className="py-2.5 pr-3">Patient / User</th>
                    <th className="py-2.5 pr-3">Time & Status</th>
                    <th className="py-2.5 pr-3">Heart Rate & BP</th>
                    <th className="py-2.5 text-right">Snapshots</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSessions.map((session) => {
                    const selected = selectedSession?.session_key === session.session_key;
                    const isLive = session.status === 'live';
                    return (
                      <tr
                        key={session.session_key}
                        onClick={() => setSelectedSessionKey(session.session_key)}
                        className={`cursor-pointer transition-colors ${
                          selected ? 'bg-red-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 pr-3 align-top">
                          <div className="font-semibold text-slate-900">
                            {session.user_name ?? 'Onboarding Pending'}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {session.user_email ?? session.user_id}
                          </div>
                          {session.user_age !== null && (
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {session.user_age}y • {session.user_gender ?? '—'}
                            </div>
                          )}
                        </td>

                        <td className="py-3 pr-3 align-top tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isLive
                                ? 'border border-red-200 bg-red-100 text-red-800'
                                : 'border border-slate-200 bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isLive && (
                              <span className="size-1.5 rounded-full bg-red-600" aria-hidden="true" />
                            )}
                            <span>{isLive ? t('adminStatusLive') : t('adminStatusCompleted')}</span>
                          </span>
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-600">
                            <Clock className="size-3 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                            <span>{new Date(session.timestamp).toLocaleString()}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] uppercase text-slate-400">
                            {session.mode} • {session.duration_seconds}s
                          </div>
                        </td>

                        <td className="py-3 pr-3 align-top tabular-nums">
                          <div className="flex items-baseline gap-2">
                            <span>
                              <strong className="font-mono-telemetry text-base font-semibold text-red-600">
                                {session.bpm !== null ? session.bpm : '---'}
                              </strong>{' '}
                              <span className="text-[11px] text-slate-500">BPM</span>
                            </span>
                            {session.estimated_systolic && session.estimated_diastolic && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-telemetry text-[11px] font-medium text-slate-800">
                                {session.bp_source === 'self_reported' ? 'Cuff ' : 'Est. '}
                                {session.estimated_systolic}/{session.estimated_diastolic}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            SQI {session.signal_quality}%
                            {session.hrv_rmssd !== null ? ` • HRV ${session.hrv_rmssd}ms` : ''}
                          </div>
                        </td>

                        <td className="py-3 text-right align-top">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedSessionKey(session.session_key);
                            }}
                            className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'border-red-600 bg-red-600 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Eye className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span className="tabular-nums">{session.snapshots.length}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Snapshot Gallery Viewer */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Camera className="size-4 text-red-600" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                {t('adminSnapshotsTitle')}
              </h2>
            </div>
            {selectedSession && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono-telemetry text-[11px] text-slate-700">
                {selectedSession.snapshots.length} frames
              </span>
            )}
          </div>

          {!selectedSession ? (
            <p className="py-10 text-center text-xs text-slate-500">
              {t('adminSelectSession')}
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div className="font-semibold text-slate-900">
                  {selectedSession.user_name ?? 'User'} ({selectedSession.user_email ?? selectedSession.user_id})
                </div>
                <div className="mt-1 flex flex-wrap gap-3 text-slate-600 tabular-nums">
                  <span>
                    BPM: <strong className="text-red-700">{selectedSession.bpm ?? '---'}</strong>
                  </span>
                  {selectedSession.estimated_systolic && selectedSession.estimated_diastolic && (
                    <span>
                      BP ({selectedSession.bp_source === 'self_reported' ? 'Cuff' : 'Est.'}):{' '}
                      <strong>
                        {selectedSession.estimated_systolic}/{selectedSession.estimated_diastolic} mmHg
                      </strong>
                    </span>
                  )}
                  <span>SQI: {selectedSession.signal_quality}%</span>
                </div>
              </div>

              {selectedSession.snapshots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                  No 10-second diagnostic frames captured for this session yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3" data-testid="admin-snapshot-gallery">
                  {selectedSession.snapshots.map((snap, idx) => (
                    <button
                      key={snap.id}
                      type="button"
                      onClick={() => setLightboxSnap(snap)}
                      className="group overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition-colors hover:border-red-300"
                    >
                      <div className="relative aspect-[4/3] w-full bg-slate-900">
                        {snap.image_url ? (
                          <img
                            src={snap.image_url}
                            alt={`Diagnostic frame ${idx + 1} captured at ${new Date(snap.captured_at).toLocaleTimeString()}`}
                            className="size-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-xs text-slate-400">
                            Unavailable
                          </div>
                        )}
                        <span className="absolute left-2 top-2 rounded bg-slate-900/75 px-1.5 py-0.5 font-mono-telemetry text-[10px] text-white">
                          #{idx + 1}
                        </span>
                        {snap.bpm !== null && (
                          <span className="absolute bottom-2 right-2 rounded bg-red-600/90 px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold text-white">
                            {snap.bpm} BPM
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between px-2.5 py-2 text-[11px] text-slate-600 tabular-nums">
                        <span>{new Date(snap.captured_at).toLocaleTimeString()}</span>
                        <span>{snap.signal_quality !== null ? `${snap.signal_quality}%` : '—'}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Lightbox Dialog */}
      {lightboxSnap && (
        <div
          className="fixed inset-0 z-[50] flex items-center justify-center bg-slate-900/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Diagnostic frame preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxSnap(null);
          }}
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="text-xs text-slate-700 tabular-nums">
                <strong className="text-slate-900">
                  {new Date(lightboxSnap.captured_at).toLocaleString()}
                </strong>{' '}
                • BPM: {lightboxSnap.bpm ?? '---'} • SQI: {lightboxSnap.signal_quality ?? '--'}%
              </div>
              <button
                type="button"
                aria-label="Close snapshot preview"
                onClick={() => setLightboxSnap(null)}
                className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <div className="bg-slate-950 p-3">
              {lightboxSnap.image_url && (
                <img
                  src={lightboxSnap.image_url}
                  alt={`Diagnostic snapshot at ${new Date(lightboxSnap.captured_at).toLocaleString()}`}
                  className="mx-auto max-h-[70dvh] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LiveVideoCard({
  session,
  getToken,
  room,
  onRegisterViewer,
}: {
  session: LiveTelehealthSession;
  getToken?: TokenGetter;
  room: LiveRoomHandle | null;
  onRegisterViewer: (sessionId: string, viewer: AdminWebRtcViewer | null) => void;
}) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewerRef = useRef<AdminWebRtcViewer | null>(null);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'connected' | 'ended'>('connecting');
  const [reconnectNonce, setReconnectNonce] = useState(0);

  useEffect(() => {
    if (!getToken) return;

    const viewer = new AdminWebRtcViewer({
      sessionId: session.session_id,
      getToken,
      room,
      onStream: (remoteStream) => {
        if (videoRef.current) {
          videoRef.current.srcObject = remoteStream;
          void videoRef.current.play().catch(() => {});
        }
      },
      onStatus: setStreamStatus,
    });
    viewerRef.current = viewer;
    onRegisterViewer(session.session_id, viewer);
    void viewer.start();

    return () => {
      onRegisterViewer(session.session_id, null);
      viewer.stop();
      viewerRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [getToken, onRegisterViewer, reconnectNonce, room, session.session_id]);

  return (
    <article
      data-testid={`live-camera-card-${session.session_id}`}
      className="overflow-hidden rounded-2xl border border-red-200 bg-slate-50/50 shadow-xs"
    >
      <div className="relative aspect-[4/3] w-full bg-slate-950">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          data-testid="admin-live-video"
          className="size-full object-cover"
        />

        {streamStatus !== 'connected' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-white">
            <Video className="size-6 text-red-400" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-xs font-medium">{t('adminConnectingStream')}</span>
            {streamStatus === 'ended' && (
              <button
                type="button"
                onClick={() => setReconnectNonce((n) => n + 1)}
                className="mt-1 rounded-lg bg-red-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-red-700"
              >
                {t('adminWatchLive')}
              </button>
            )}
          </div>
        )}

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-white">
            <span className="size-1.5 rounded-full bg-white" aria-hidden="true" />
            <span>{t('adminLiveBadge')}</span>
          </span>
          <span className="rounded-full bg-slate-900/75 px-2 py-0.5 text-[10px] font-medium uppercase text-white">
            {session.mode}
          </span>
        </div>

        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2">
          <div className="rounded-xl bg-slate-950/80 px-3 py-1.5 text-white backdrop-blur-xs">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="font-mono-telemetry text-2xl font-semibold text-red-400">
                {session.live_bpm !== null ? session.live_bpm.toFixed(0) : '---'}
              </span>
              <span className="text-[11px] text-slate-300">BPM</span>
            </div>
            {session.estimated_systolic && session.estimated_diastolic && (
              <div className="font-mono-telemetry text-[11px] text-slate-200 tabular-nums">
                {session.bp_source === 'self_reported' ? 'Cuff: ' : 'Est. '}
                {session.estimated_systolic}/{session.estimated_diastolic} mmHg
              </div>
            )}
          </div>

          <span className="rounded-lg bg-slate-950/80 px-2 py-1 font-mono-telemetry text-[11px] text-slate-200 tabular-nums">
            SQI {session.signal_quality}%
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-slate-900">
            {session.user_name ?? 'Patient'}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {session.user_email ?? session.user_id}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReconnectNonce((n) => n + 1)}
          aria-label="Reconnect live video stream"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  highlight = false,
  badge,
}: {
  icon: typeof Activity;
  label: string;
  value: string;
  highlight?: boolean;
  badge?: string;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        highlight ? 'border-red-200 bg-red-50/40' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        <Icon
          className={`size-4 ${highlight ? 'text-red-600' : 'text-slate-400'}`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="font-mono-telemetry text-2xl font-semibold text-slate-900 tabular-nums">
          {value}
        </span>
        {badge && (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800">
            {badge}
          </span>
        )}
      </div>
    </div>
  );
}
