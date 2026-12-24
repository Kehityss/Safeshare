import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb
    .from('events')
    .select('*')
    .eq('view_token', token)
    .maybeSingle();

  if (!ev) {
    return NextResponse.json({ error: 'Gallery not found' }, { status: 404 });
  }
  if (!ev.allow_guest_view) {
    return NextResponse.json(
      { error: 'Guest gallery viewing is disabled for this event' },
      { status: 403 },
    );
  }

  const { data: rows, error } = await sb
    .from('media_items')
    .select('id, original_filename, media_kind, size_bytes, guest_name, thumb_path, created_at')
    .eq('event_id', ev.id)
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const items = (rows || []).map((m) => ({
    id: m.id,
    original_filename: m.original_filename,
    media_kind: m.media_kind,
    size_bytes: Number(m.size_bytes || 0),
    guest_name: m.guest_name,
    has_thumb: Boolean(m.thumb_path),
    created_at: m.created_at,
    thumb_url: `/api/v/${encodeURIComponent(token)}/media/${encodeURIComponent(m.id)}/thumb`,
    download_url: ev.allow_guest_download
      ? `/api/v/${encodeURIComponent(token)}/media/${encodeURIComponent(m.id)}/download`
      : null,
  }));

  return NextResponse.json({
    event: {
      name: ev.name,
      slug: ev.slug,
      description: ev.description,
      accent_color: ev.accent_color,
      allow_guest_download: Boolean(ev.allow_guest_download),
      is_active: ev.is_active,
      upload_url: `/e/${ev.slug}`,
    },
    items,
  });
}
