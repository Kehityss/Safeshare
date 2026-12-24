import { NextRequest, NextResponse } from 'next/server';
import { getUserEmailFromRequest, isAdminRequest } from '@/lib/auth';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('share_token', token).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Shared folder not found' }, { status: 404 });

  const isAdmin = await isAdminRequest(req);
  const userEmail = getUserEmailFromRequest(req);
  let effectiveRole: 'upload_only' | 'viewer' | 'editor' =
    (ev.share_mode as 'upload_only' | 'viewer' | 'editor') || 'upload_only';

  if (isAdmin) {
    effectiveRole = 'editor';
  } else if (userEmail) {
    const { data: inv } = await sb
      .from('folder_invites')
      .select('role')
      .eq('event_id', ev.id)
      .eq('email', userEmail)
      .maybeSingle();
    if (inv?.role === 'editor') effectiveRole = 'editor';
    else if (inv?.role === 'viewer' && effectiveRole === 'upload_only') effectiveRole = 'viewer';
  }

  const allowDownload = isAdmin ? true : Boolean(ev.allow_download);
  const publicEvent = {
    name: ev.name,
    slug: ev.slug,
    description: ev.description,
    allow_videos: ev.allow_videos,
    max_file_size_mb: ev.max_file_size_mb,
    accent_color: ev.accent_color,
    is_active: ev.is_active,
  };

  if (effectiveRole === 'upload_only') {
    return NextResponse.json({
      event: publicEvent,
      role: 'upload_only',
      allow_download: false,
      items: [],
    });
  }

  const { data: media } = await sb
    .from('media_items')
    .select('*')
    .eq('event_id', ev.id)
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  const bucket = getStorageBucket();
  const items = await Promise.all(
    (media || []).map(async (m) => {
      let thumbUrl = '';
      let fileUrl = '';
      if (m.thumb_path) {
        const { data: t } = await sb.storage.from(bucket).createSignedUrl(m.thumb_path, 3600);
        if (t) thumbUrl = t.signedUrl;
      }
      if (m.storage_path) {
        const { data: f } = await sb.storage.from(bucket).createSignedUrl(m.storage_path, 3600);
        if (f) {
          fileUrl = f.signedUrl;
          if (!thumbUrl && m.media_kind === 'image' && m.mime_type !== 'image/heic') {
            thumbUrl = f.signedUrl;
          }
        }
      }
      return {
        id: m.id,
        original_filename: m.original_filename,
        media_kind: m.media_kind,
        size_bytes: m.size_bytes,
        guest_name: m.guest_name,
        created_at: m.created_at,
        thumb_url: thumbUrl,
        file_url: fileUrl,
      };
    }),
  );

  return NextResponse.json({
    event: publicEvent,
    role: effectiveRole,
    allow_download: allowDownload,
    items: items.filter((x) => x.file_url || x.thumb_url),
  });
}
