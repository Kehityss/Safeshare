import { NextRequest, NextResponse } from 'next/server';
import { downloadMediaBuffer } from '@/lib/cloud-storage';
import { sanitizeFilename } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string; id: string }> },
) {
  const { token, id } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb
    .from('events')
    .select('*')
    .eq('view_token', token)
    .maybeSingle();

  if (!ev) return NextResponse.json({ error: 'Gallery not found' }, { status: 404 });
  if (!ev.allow_guest_view || !ev.allow_guest_download) {
    return NextResponse.json(
      { error: 'Downloads are disabled for guests on this event' },
      { status: 403 },
    );
  }

  const { data: item } = await sb
    .from('media_items')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!item || item.event_id !== ev.id || item.status !== 'approved') {
    return NextResponse.json({ error: 'Media item not found' }, { status: 404 });
  }

  try {
    const bytes = await downloadMediaBuffer(ev, item);
    const safeName = sanitizeFilename(item.original_filename);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': item.mime_type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${safeName}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Download failed' },
      { status: 500 },
    );
  }
}
