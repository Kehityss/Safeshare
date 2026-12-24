-- Picpool v4 Migration: Add Telegram per-chat storage backend kind
-- Safe to run multiple times in Supabase SQL Editor.

alter table public.storage_targets
  drop constraint if exists storage_targets_kind_check;

alter table public.storage_targets
  add constraint storage_targets_kind_check
  check (kind in ('supabase', 'gdrive', 'onedrive_graph', 'telegram'));
