import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { deleteRemoteMedia } from '@/lib/cloud-storage';
import { hashPin, sanitizeFolderName } from '@/lib/crypto';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('id', id).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

  const { data: media } = await sb
    .from('media_items')
    .select('status, size_bytes')
    .eq('event_id', ev.id);

  let resolvedStorage = null;
  if (ev.storage_connection_id) {
    const { data: conn } = await sb
      .from('storage_connections')
      .select('id, provider, account_email')
      .eq('id', ev.storage_connection_id)
      .maybeSingle();
    if (conn) {
      resolvedStorage = {
        id: conn.id,
        name: ev.destination_folder_name || conn.account_email,
        kind: conn.provider,
      };
    }
  } else if (ev.storage_target_id) {
    const { data: st } = await sb
      .from('storage_targets')
      .select('id, name, kind')
      .eq('id', ev.storage_target_id)
      .maybeSingle();
    resolvedStorage = st;
  } else {
    const { data: st } = await sb
      .from('storage_targets')
      .select('id, name, kind')
      .eq('is_default', true)
      .maybeSingle();
    resolvedStorage = st;
  }

  const baseUrl = getPublicAppUrl(req);
  const rows = media || [];
  return NextResponse.json({
    event: {
      ...ev,
      has_access_code: Boolean(ev.access_code_hash),
      access_code_hash: undefined,
      keep_local_cache: ev.keep_supabase_cache,
      resolved_storage: resolvedStorage,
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
        total_media: rows.length,
        pending_media: rows.filter((m) => m.status === 'pending').length,
        total_bytes: rows.reduce((acc, m) => acc + Number(m.size_bytes || 0), 0),
      },
    },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const body = (await req.json()) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.folder_name === 'string' && body.folder_name.trim()) {
    patch.folder_name = sanitizeFolderName(body.folder_name);
    patch.remote_folder_id = null;
  }
  if (typeof body.is_active === 'boolean') patch.is_active = body.is_active;
  if (typeof body.share_mode === 'string' && ['upload_only', 'viewer', 'editor'].includes(body.share_mode)) {
    patch.share_mode = body.share_mode;
  }
  if (typeof body.allow_download === 'boolean') patch.allow_download = body.allow_download;
  if (typeof body.allow_guest_view === 'boolean') patch.allow_guest_view = body.allow_guest_view;
  if (typeof body.allow_guest_download === 'boolean') patch.allow_guest_download = body.allow_guest_download;
  if (body.storage_target_id !== undefined) {
    patch.storage_target_id = body.storage_target_id || null;
    patch.remote_folder_id = null;
  }
  if (body.clear_storage_target === true) {
    patch.storage_target_id = null;
    patch.remote_folder_id = null;
  }
  if (body.storage_connection_id !== undefined) {
    patch.storage_connection_id = body.storage_connection_id || null;
    patch.remote_folder_id = null;
  }
  if (body.clear_storage_connection === true) {
    patch.storage_connection_id = null;
    patch.destination_folder_id = null;
    patch.destination_folder_name = null;
    patch.remote_folder_id = null;
  }
  if (body.destination_folder_id !== undefined) {
    patch.destination_folder_id = body.destination_folder_id || null;
    patch.remote_folder_id = null;
  }
  if (body.destination_folder_name !== undefined) {
    patch.destination_folder_name = body.destination_folder_name || null;
  }
  if (typeof body.access_code === 'string' && body.access_code.trim()) {
    patch.access_code_hash = hashPin(body.access_code.trim());
  }
  if (body.clear_access_code === true) patch.access_code_hash = null;

  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from('events').update(patch).eq('id', id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ event: data });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const deleteRemote = req.nextUrl.searchParams.get('delete_remote') === 'true';
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('id', id).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

  const { data: items } = await sb.from('media_items').select('*').eq('event_id', id);
  const bucket = getStorageBucket();
  const toRemove: string[] = [];
  for (const m of items || []) {
    if (m.storage_path) toRemove.push(m.storage_path);
    if (m.thumb_path) toRemove.push(m.thumb_path);
    if (deleteRemote && m.remote_file_id) {
      await deleteRemoteMedia(ev, m.remote_file_id).catch(() => {});
    }
  }
  if (toRemove.length > 0) {
    await sb.storage.from(bucket).remove(toRemove);
  }
  await sb.from('events').delete().eq('id', id);
  return NextResponse.json({ ok: true });
}
