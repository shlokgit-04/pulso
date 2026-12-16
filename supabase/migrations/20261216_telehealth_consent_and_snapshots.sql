alter table public.user_profiles
  alter column full_name drop not null,
  alter column age drop not null,
  alter column gender drop not null;

alter table public.user_profiles
  add column if not exists terms_accepted boolean not null default false;

alter table public.measurements
  add column if not exists session_id uuid;

create table if not exists public.diagnostic_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.user_profiles(user_id) on delete cascade,
  session_id uuid not null,
  measurement_id uuid references public.measurements(id) on delete set null,
  captured_at timestamptz not null default now(),
  mode text not null check (mode in ('fingertip', 'face')),
  bpm numeric(5,1) check (bpm is null or (bpm >= 30 and bpm <= 240)),
  signal_quality integer check (signal_quality is null or (signal_quality >= 0 and signal_quality <= 100)),
  storage_path text not null,
  byte_size integer not null check (byte_size > 0 and byte_size <= 2000000),
  created_at timestamptz not null default now()
);

create index if not exists idx_diagnostic_snapshots_session_captured
  on public.diagnostic_snapshots (session_id, captured_at asc);

create index if not exists idx_diagnostic_snapshots_user_captured
  on public.diagnostic_snapshots (user_id, captured_at desc);

create index if not exists idx_measurements_session_id
  on public.measurements (session_id);

alter table public.diagnostic_snapshots enable row level security;
revoke all on public.diagnostic_snapshots from anon, authenticated;

create policy "Deny direct access to diagnostic_snapshots"
  on public.diagnostic_snapshots
  for all
  to anon, authenticated
  using (false)
  with check (false);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('diagnostic-frames', 'diagnostic-frames', false, 1500000, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = 1500000,
      allowed_mime_types = array['image/jpeg'];
