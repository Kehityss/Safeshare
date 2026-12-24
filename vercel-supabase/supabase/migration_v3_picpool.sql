-- Picpool v3 Migration: Incremental OAuth storage_connections + Guest View/Download controls
-- Safe to run multiple times in Supabase SQL Editor.

create table if not exists public.storage_connections (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('gdrive', 'onedrive', 's3', 'manual_api')),
  account_email text not null default '',
  refresh_token_encrypted text not null default '',
  selected_folders_json jsonb not null default '[]'::jsonb,
  default_folder_id text not null default '',
  created_at timestamptz not null default now()
);

alter table public.storage_connections enable row level security;

alter table public.events
  add column if not exists storage_connection_id uuid references public.storage_connections(id) on delete set null,
  add column if not exists destination_folder_id text,
  add column if not exists destination_folder_name text,
  add column if not exists allow_guest_view boolean not null default false,
  add column if not exists allow_guest_download boolean not null default false,
  add column if not exists view_token text unique;

update public.events
set view_token = encode(gen_random_bytes(16), 'hex')
where view_token is null or view_token = '';
