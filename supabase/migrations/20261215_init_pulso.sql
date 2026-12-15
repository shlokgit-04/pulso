create table if not exists public.user_profiles (
  user_id text primary key,
  email text,
  full_name text not null,
  age integer not null check (age >= 5 and age <= 120),
  gender text not null check (gender in ('male', 'female', 'non_binary', 'prefer_not_to_say')),
  preferred_language text not null default 'en' check (preferred_language in ('en', 'hi', 'es', 'fr', 'de', 'ar')),
  accepted_terms_at timestamptz not null,
  terms_version text not null default '1.0',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.measurements (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.user_profiles(user_id) on delete cascade,
  measured_at timestamptz not null default now(),
  mode text not null check (mode in ('fingertip', 'face')),
  bpm numeric(5,1) not null check (bpm >= 30 and bpm <= 240),
  hrv_rmssd numeric(6,2),
  hrv_sdnn numeric(6,2),
  respiratory_rate numeric(4,1),
  perfusion_index numeric(5,2),
  stress_index integer check (stress_index >= 0 and stress_index <= 100),
  signal_quality integer not null check (signal_quality >= 0 and signal_quality <= 100),
  rhythm_regularity numeric(5,2),
  duration_seconds integer not null check (duration_seconds >= 1),
  detected_pulses integer not null default 0,
  torch_used boolean not null default false,
  avg_fps numeric(5,2),
  dominant_channel text,
  bpm_series jsonb not null default '[]'::jsonb,
  waveform_snapshot jsonb not null default '[]'::jsonb,
  suggestions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_measurements_user_measured_at
  on public.measurements (user_id, measured_at desc);

alter table public.user_profiles enable row level security;
alter table public.measurements enable row level security;

revoke all on public.user_profiles from anon, authenticated;
revoke all on public.measurements from anon, authenticated;

create policy "Deny direct access to user_profiles"
  on public.user_profiles
  for all
  to anon, authenticated
  using (false)
  with check (false);

create policy "Deny direct access to measurements"
  on public.measurements
  for all
  to anon, authenticated
  using (false)
  with check (false);
