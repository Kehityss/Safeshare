-- Run this in Supabase SQL Editor before deploying to Vercel / Amplify

create extension if not exists "pgcrypto";

create table if not exists public.storage_targets (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('supabase', 'gdrive', 'onedrive_graph', 'telegram')),
  is_default boolean not null default false,
  config_json_enc text not null,
  public_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.storage_connections (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('gdrive', 'onedrive', 's3', 'manual_api')),
  account_email text not null default '',
  refresh_token_encrypted text not null default '',
  selected_folders_json jsonb not null default '[]'::jsonb,
  default_folder_id text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  folder_name text not null,
  description text not null default '',
  storage_target_id uuid references public.storage_targets(id) on delete set null,
  storage_connection_id uuid references public.storage_connections(id) on delete set null,
  destination_folder_id text,
  destination_folder_name text,
  access_code_hash text,
  moderation_mode text not null default 'auto_approve' check (moderation_mode in ('auto_approve', 'require_approval')),
  duplicate_mode text not null default 'flag' check (duplicate_mode in ('flag', 'reject')),
  allow_videos boolean not null default true,
  max_file_size_mb integer not null default 100,
  max_uploads_per_event integer,
  expires_at timestamptz,
  keep_supabase_cache boolean not null default true,
  wall_token text not null,
  accent_color text not null default '#007AFF',
  is_active boolean not null default true,
  share_mode text not null default 'upload_only' check (share_mode in ('upload_only', 'viewer', 'editor')),
  allow_download boolean not null default true,
  allow_guest_view boolean not null default false,
  allow_guest_download boolean not null default false,
  share_token text unique,
  view_token text unique,
  webhook_url text,
  remote_folder_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.folder_invites (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  unique(event_id, email)
);
alter table public.folder_invites enable row level security;

create table if not exists public.media_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  original_filename text not null,
  stored_filename text not null,
  mime_type text not null,
  media_kind text not null check (media_kind in ('image', 'video')),
  size_bytes bigint not null,
  sha256_hash text not null,
  guest_name text not null default '',
  storage_path text,
  thumb_path text,
  status text not null default 'approved' check (status in ('approved', 'pending', 'rejected')),
  is_favorite boolean not null default false,
  is_duplicate boolean not null default false,
  sync_status text not null default 'pending' check (sync_status in ('pending', 'synced', 'failed')),
  remote_file_id text,
  remote_web_url text,
  sync_error text,
  created_at timestamptz not null default now()
);

create index if not exists idx_media_event_sha on public.media_items(event_id, sha256_hash);
create index if not exists idx_media_event_status on public.media_items(event_id, status);

-- Strict Privacy: Enable RLS with NO public anon policies so guests can NEVER query media_items directly.
-- All API operations run server-side using SUPABASE_SERVICE_ROLE_KEY.
alter table public.storage_targets enable row level security;
alter table public.storage_connections enable row level security;
alter table public.events enable row level security;
alter table public.media_items enable row level security;

-- Create private storage bucket (safe if run multiple times)
insert into storage.buckets (id, name, public)
values ('safeshare-media', 'safeshare-media', false)
on conflict (id) do nothing;
