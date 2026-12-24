import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { deleteRemoteMedia, downloadMediaBuffer } from '@/lib/cloud-storage';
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
  const { data: item } = await sb.from('media_items').select('*').eq('id', id).maybeSingle();
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: ev } = await sb.from('events').select('*').eq('id', item.event_id).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const buf = await downloadMediaBuffer(ev, item);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': item.mime_type,
      'Content-Disposition': `inline; filename="${item.original_filename}"`,
    },
  });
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
  const { data: item } = await sb.from('media_items').select('*').eq('id', id).maybeSingle();
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (deleteRemote && item.remote_file_id) {
    const { data: ev } = await sb.from('events').select('*').eq('id', item.event_id).maybeSingle();
    if (ev) await deleteRemoteMedia(ev, item.remote_file_id).catch(() => {});
  }
  const bucket = getStorageBucket();
  const paths = [item.storage_path, item.thumb_path].filter(Boolean) as string[];
  if (paths.length > 0) await sb.storage.from(bucket).remove(paths);
  await sb.from('media_items').delete().eq('id', id);
  return NextResponse.json({ ok: true });
}
