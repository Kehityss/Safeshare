import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { getStorageBucket, getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const token = req.nextUrl.searchParams.get('token') || '';
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('slug', slug).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await isAdminRequest(req)) && token !== ev.wall_token) {
    return NextResponse.json({ error: 'Wall access denied' }, { status: 401 });
  }

  const { data: items } = await sb
    .from('media_items')
    .select('*')
    .eq('event_id', ev.id)
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  const bucket = getStorageBucket();
  const mapped = await Promise.all(
    (items || []).map(async (m) => {
      let fileUrl = '';
      if (m.storage_path) {
        const { data: signed } = await sb.storage.from(bucket).createSignedUrl(m.storage_path, 3600);
        if (signed) fileUrl = signed.signedUrl;
      }
      return {
        id: m.id,
        filename: m.original_filename,
        media_kind: m.media_kind,
        guest_name: m.guest_name,
        file_url: fileUrl,
        thumb_url: fileUrl,
      };
    }),
  );

  return NextResponse.json({
    event: {
      name: ev.name,
      slug: ev.slug,
      accent_color: ev.accent_color,
      share_url: `${getPublicAppUrl(req)}/e/${ev.slug}`,
    },
    items: mapped.filter((x) => x.file_url),
  });
}
