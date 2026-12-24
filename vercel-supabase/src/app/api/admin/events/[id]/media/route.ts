import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const status = req.nextUrl.searchParams.get('status') || 'all';
  const favorites = req.nextUrl.searchParams.get('favorites') === 'true';

  const sb = getSupabaseAdmin();
  let query = sb
    .from('media_items')
    .select('*')
    .eq('event_id', id)
    .order('created_at', { ascending: false });
  if (status !== 'all') query = query.eq('status', status);
  if (favorites) query = query.eq('is_favorite', true);

  const { data: items, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const bucket = getStorageBucket();
  const mapped = await Promise.all(
    (items || []).map(async (m) => {
      let thumbUrl = '';
      let fileUrl = `/api/admin/media/${m.id}`;
      if (m.thumb_path) {
        const { data: t } = await sb.storage.from(bucket).createSignedUrl(m.thumb_path, 3600);
        if (t) thumbUrl = t.signedUrl;
      } else if (m.storage_path && m.media_kind === 'image' && m.mime_type !== 'image/heic') {
        const { data: f } = await sb.storage.from(bucket).createSignedUrl(m.storage_path, 3600);
        if (f) {
          thumbUrl = f.signedUrl;
          fileUrl = f.signedUrl;
        }
      }
      if (m.storage_path && fileUrl.startsWith('/api/')) {
        const { data: f } = await sb.storage.from(bucket).createSignedUrl(m.storage_path, 3600);
        if (f) fileUrl = f.signedUrl;
      }
      return {
        ...m,
        has_thumb: Boolean(thumbUrl),
        thumb_url: thumbUrl,
        file_url: fileUrl,
      };
    }),
  );

  return NextResponse.json({ items: mapped });
}
