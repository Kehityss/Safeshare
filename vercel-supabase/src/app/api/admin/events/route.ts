import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { hashPin, sanitizeFolderName, sanitizeSlug } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sb = getSupabaseAdmin();
  const [{ data: events }, { data: targets }, { data: connections }, { data: media }] = await Promise.all([
    sb.from('events').select('*').order('created_at', { ascending: false }),
    sb.from('storage_targets').select('id, name, kind, is_default'),
    sb.from('storage_connections').select('id, provider, account_email'),
    sb.from('media_items').select('event_id, status, size_bytes'),
  ]);

  const baseUrl = getPublicAppUrl(req);
  const defaultTarget = (targets || []).find((t) => t.is_default) || null;

  const list = (events || []).map((ev) => {
    const evMedia = (media || []).filter((m) => m.event_id === ev.id);
    const conn = ev.storage_connection_id
      ? (connections || []).find((c) => c.id === ev.storage_connection_id)
      : null;
    const resolved = conn
      ? {
          id: conn.id,
          name: ev.destination_folder_name || conn.account_email,
          kind: conn.provider,
        }
      : (targets || []).find((t) => t.id === ev.storage_target_id) || defaultTarget;
    return {
      ...ev,
      has_access_code: Boolean(ev.access_code_hash),
      access_code_hash: undefined,
      keep_local_cache: ev.keep_supabase_cache,
      resolved_storage: resolved
        ? { id: resolved.id, name: resolved.name, kind: resolved.kind }
        : null,
      share_mode: ev.share_mode || 'upload_only',
      allow_download: ev.allow_download ?? true,
      allow_guest_view: Boolean(ev.allow_guest_view),
      allow_guest_download: Boolean(ev.allow_guest_download),
      share_token: ev.share_token,
      view_token: ev.view_token,
      share_url: `${baseUrl}/e/${ev.slug}`,
      view_url: ev.view_token ? `${baseUrl}/v/${ev.view_token}` : `${baseUrl}/e/${ev.slug}`,
      drive_share_url: ev.share_token ? `${baseUrl}/s/${ev.share_token}` : `${baseUrl}/e/${ev.slug}`,
      wall_url: `${baseUrl}/wall/${ev.slug}?token=${ev.wall_token}`,
      stats: {
        total_media: evMedia.length,
        pending_media: evMedia.filter((m) => m.status === 'pending').length,
        total_bytes: evMedia.reduce((acc, m) => acc + Number(m.size_bytes || 0), 0),
      },
    };
  });

  return NextResponse.json({ events: list });
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json()) as {
    name: string;
    slug?: string;
    folder_name?: string;
    description?: string;
    storage_target_id?: string | null;
    storage_connection_id?: string | null;
    destination_folder_id?: string | null;
    destination_folder_name?: string | null;
    access_code?: string | null;
    moderation_mode?: string;
    duplicate_mode?: string;
    allow_videos?: boolean;
    max_file_size_mb?: number;
    keep_local_cache?: boolean;
    allow_guest_view?: boolean;
    allow_guest_download?: boolean;
    accent_color?: string;
  };
  const name = (body.name || '').trim();
  if (!name) return NextResponse.json({ error: 'Event name is required' }, { status: 400 });

  const sb = getSupabaseAdmin();
  let slug = sanitizeSlug(body.slug || name);
  const { data: dupSlug } = await sb.from('events').select('id').eq('slug', slug).maybeSingle();
  if (dupSlug) slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;

  const row = {
    name,
    slug,
    folder_name: sanitizeFolderName(body.folder_name || name),
    description: (body.description || '').trim(),
    storage_target_id: body.storage_target_id || null,
    storage_connection_id: body.storage_connection_id || null,
    destination_folder_id: body.destination_folder_id || null,
    destination_folder_name: body.destination_folder_name || null,
    access_code_hash: body.access_code?.trim() ? hashPin(body.access_code.trim()) : null,
    moderation_mode:
      body.moderation_mode === 'require_approval' ? 'require_approval' : 'auto_approve',
    duplicate_mode: body.duplicate_mode === 'reject' ? 'reject' : 'flag',
    allow_videos: body.allow_videos ?? true,
    max_file_size_mb: Math.min(2048, Math.max(1, body.max_file_size_mb || 100)),
    keep_supabase_cache: body.keep_local_cache ?? true,
    wall_token: crypto.randomBytes(16).toString('hex'),
    share_token: crypto.randomBytes(12).toString('hex'),
    view_token: crypto.randomBytes(16).toString('hex'),
    share_mode: 'upload_only',
    allow_download: true,
    allow_guest_view: Boolean(body.allow_guest_view),
    allow_guest_download: Boolean(body.allow_guest_download),
    accent_color: body.accent_color || '#007AFF',
    is_active: true,
  };

  const { data, error } = await sb.from('events').insert(row).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ event: data }, { status: 201 });
}
