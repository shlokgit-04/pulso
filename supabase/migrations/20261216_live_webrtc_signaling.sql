alter table public.measurements
  add column if not exists estimated_systolic integer,
  add column if not exists estimated_diastolic integer,
  add column if not exists bp_source text;

create table if not exists public.live_telehealth_sessions (
  session_id uuid primary key,
  user_id text not null references public.user_profiles(user_id) on delete cascade,
  mode text not null check (mode in ('fingertip', 'face')),
  live_bpm numeric(5,1) check (live_bpm is null or (live_bpm >= 30 and live_bpm <= 240)),
  estimated_systolic integer check (estimated_systolic is null or (estimated_systolic >= 60 and estimated_systolic <= 240)),
  estimated_diastolic integer check (estimated_diastolic is null or (estimated_diastolic >= 40 and estimated_diastolic <= 150)),
  bp_source text not null default 'estimated' check (bp_source in ('estimated', 'self_reported')),
  signal_quality integer not null default 0 check (signal_quality >= 0 and signal_quality <= 100),
  started_at timestamptz not null default now(),
  last_heartbeat_at timestamptz not null default now(),
  is_active boolean not null default true
);

create index if not exists idx_live_telehealth_active_hb
  on public.live_telehealth_sessions (is_active, last_heartbeat_at desc);

create table if not exists public.webrtc_watches (
  watch_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_telehealth_sessions(session_id) on delete cascade,
  patient_user_id text not null references public.user_profiles(user_id) on delete cascade,
  admin_user_id text not null,
  status text not null default 'requested' check (status in ('requested', 'offering', 'connected', 'closed')),
  offer_sdp jsonb,
  answer_sdp jsonb,
  patient_ice jsonb not null default '[]'::jsonb,
  admin_ice jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_webrtc_watches_session_status
  on public.webrtc_watches (session_id, status, updated_at desc);

alter table public.live_telehealth_sessions enable row level security;
alter table public.webrtc_watches enable row level security;

revoke all on public.live_telehealth_sessions from anon, authenticated;
revoke all on public.webrtc_watches from anon, authenticated;

create policy "Deny direct access to live_telehealth_sessions"
  on public.live_telehealth_sessions
  for all
  to anon, authenticated
  using (false)
  with check (false);

create policy "Deny direct access to webrtc_watches"
  on public.webrtc_watches
  for all
  to anon, authenticated
  using (false)
  with check (false);
