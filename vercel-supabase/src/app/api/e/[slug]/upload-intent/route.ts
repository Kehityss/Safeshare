import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyGuestEventToken } from '@/lib/auth';
import { sanitizeFilename, sanitizeFolderName } from '@/lib/crypto';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('slug', slug).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Event folder not found' }, { status: 404 });
  if (!ev.is_active) return NextResponse.json({ error: 'Uploads are paused for this event' }, { status: 403 });
  if (ev.expires_at && new Date(ev.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'This event link has expired' }, { status: 403 });
  }
  if (ev.access_code_hash && !verifyGuestEventToken(req, slug)) {
    return NextResponse.json({ error: 'Event access code required' }, { status: 401 });
  }

  const body = (await req.json()) as {
    filename: string;
    mime_type: string;
    size_bytes: number;
    has_thumb?: boolean;
  };
  const maxBytes = Math.max(1, ev.max_file_size_mb) * 1024 * 1024;
  if (!body.size_bytes || body.size_bytes > maxBytes) {
    return NextResponse.json(
      { error: `File exceeds ${ev.max_file_size_mb} MB limit` },
      { status: 413 },
    );
  }
  const isVideo = body.mime_type.startsWith('video/');
  if (isVideo && !ev.allow_videos) {
    return NextResponse.json({ error: 'Video uploads are disabled' }, { status: 403 });
  }

  if (ev.max_uploads_per_event) {
    const { count } = await sb
      .from('media_items')
      .select('*', { count: 'exact', head: true })
      .eq('event_id', ev.id);
    if ((count || 0) >= ev.max_uploads_per_event) {
      return NextResponse.json({ error: 'Upload limit reached for this event' }, { status: 403 });
    }
  }

  const mediaId = crypto.randomUUID();
  const safeOrig = sanitizeFilename(body.filename || 'photo.jpg');
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
  const storedFilename = `${stamp}_${mediaId.slice(0, 8)}_${safeOrig}`;
  const folder = sanitizeFolderName(ev.folder_name);
  const storagePath = `${folder}/${storedFilename}`;

  const bucket = getStorageBucket();
  const { data: signed, error } = await sb.storage.from(bucket).createSignedUploadUrl(storagePath);
  if (error || !signed) {
    return NextResponse.json(
      { error: error?.message || 'Failed creating signed upload URL' },
      { status: 500 },
    );
  }

  let thumbPath: string | null = null;
  let thumbUploadUrl: string | null = null;
  if (body.has_thumb) {
    thumbPath = `thumbs/${mediaId}.jpg`;
    const { data: tSigned } = await sb.storage.from(bucket).createSignedUploadUrl(thumbPath);
    if (tSigned) thumbUploadUrl = tSigned.signedUrl;
  }

  return NextResponse.json({
    media_id: mediaId,
    safe_original_filename: safeOrig,
    stored_filename: storedFilename,
    storage_path: storagePath,
    upload_url: signed.signedUrl,
    thumb_path: thumbPath,
    thumb_upload_url: thumbUploadUrl,
  });
}
