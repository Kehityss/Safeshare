-- Drive-style Share & Access + Email Invites migration (idempotent)

alter table public.events
  add column if not exists share_mode text not null default 'upload_only'
    check (share_mode in ('upload_only', 'viewer', 'editor'));

alter table public.events
  add column if not exists allow_download boolean not null default true;

alter table public.events
  add column if not exists share_token text;

update public.events
set share_token = encode(gen_random_bytes(12), 'hex')
where share_token is null;

create unique index if not exists idx_events_share_token on public.events(share_token);

create table if not exists public.folder_invites (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  unique(event_id, email)
);

alter table public.folder_invites enable row level security;
