import { NextRequest, NextResponse } from 'next/server';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string; id: string }> },
) {
  const { token, id } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb
    .from('events')
    .select('id, allow_guest_view')
    .eq('view_token', token)
    .maybeSingle();

  if (!ev) return new NextResponse('Not found', { status: 404 });
  if (!ev.allow_guest_view) return new NextResponse('Forbidden', { status: 403 });

  const { data: item } = await sb
    .from('media_items')
    .select('id, event_id, status, thumb_path')
    .eq('id', id)
    .maybeSingle();

  if (!item || item.event_id !== ev.id || item.status !== 'approved' || !item.thumb_path) {
    return new NextResponse('Thumbnail not found', { status: 404 });
  }

  // Strictly serve from Supabase Storage thumbnail cache (never queries GDrive/OneDrive)
  const { data: blob, error } = await sb.storage
    .from(getStorageBucket())
    .download(item.thumb_path);
  if (error || !blob) return new NextResponse('Thumbnail unavailable', { status: 404 });

  const buf = await blob.arrayBuffer();
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
