import { NextRequest, NextResponse } from 'next/server';
import { verifyGuestEventToken } from '@/lib/auth';
import { syncMediaItemToTarget } from '@/lib/cloud-storage';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('slug', slug).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Event not found' }, { status: 404 });
  if (ev.access_code_hash && !verifyGuestEventToken(req, slug)) {
    return NextResponse.json({ error: 'Event access code required' }, { status: 401 });
  }

  const body = (await req.json()) as {
    media_id: string;
    original_filename: string;
    stored_filename: string;
    mime_type: string;
    size_bytes: number;
    sha256_hash: string;
    guest_name?: string;
    storage_path: string;
    thumb_path?: string | null;
  };

  const { count: dupCount } = await sb
    .from('media_items')
    .select('*', { count: 'exact', head: true })
    .eq('event_id', ev.id)
    .eq('sha256_hash', body.sha256_hash);
  const isDup = (dupCount || 0) > 0;

  if (isDup && ev.duplicate_mode === 'reject') {
    await sb.storage.from(getStorageBucket()).remove([body.storage_path]);
    if (body.thumb_path) {
      await sb.storage.from(getStorageBucket()).remove([body.thumb_path]);
    }
    return NextResponse.json({
      status: 'duplicate',
      filename: body.original_filename,
      message: 'Duplicate photo skipped',
    });
  }

  const mediaKind = body.mime_type.startsWith('video/') ? 'video' : 'image';
  const status = ev.moderation_mode === 'require_approval' ? 'pending' : 'approved';

  const row = {
    id: body.media_id,
    event_id: ev.id,
    original_filename: body.original_filename,
    stored_filename: body.stored_filename,
    mime_type: body.mime_type,
    media_kind: mediaKind,
    size_bytes: body.size_bytes,
    sha256_hash: body.sha256_hash,
    guest_name: (body.guest_name || '').trim().slice(0, 80),
    storage_path: body.storage_path,
    thumb_path: body.thumb_path || null,
    status,
    is_favorite: false,
    is_duplicate: isDup,
    sync_status: 'pending',
  };

  const { error } = await sb.from('media_items').insert(row);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (status === 'approved') {
    await syncMediaItemToTarget(ev, row);
  }

  return NextResponse.json(
    {
      id: row.id,
      filename: row.original_filename,
      status: isDup ? 'uploaded_duplicate' : 'uploaded',
      moderation_status: status,
    },
    { status: 201 },
  );
}
