import { NextRequest, NextResponse } from 'next/server';
import { verifyGuestEventToken } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('slug', slug).maybeSingle();
  if (!ev) {
    return NextResponse.json({ error: 'Event folder not found' }, { status: 404 });
  }
  const isExpired = ev.expires_at ? new Date(ev.expires_at).getTime() < Date.now() : false;
  const hasAccessCode = Boolean(ev.access_code_hash);
  const unlocked = hasAccessCode ? verifyGuestEventToken(req, slug) : true;

  const viewUrl =
    ev.allow_guest_view && ev.view_token ? `/v/${encodeURIComponent(ev.view_token)}` : null;

  // Blind response unless admin enabled allow_guest_view; zero folder paths exposed
  return NextResponse.json({
    name: ev.name,
    slug: ev.slug,
    description: ev.description,
    allow_videos: ev.allow_videos,
    max_file_size_mb: ev.max_file_size_mb,
    has_access_code: hasAccessCode,
    unlocked,
    is_active: ev.is_active,
    is_expired: isExpired,
    accent_color: ev.accent_color,
    moderation_mode: ev.moderation_mode,
    allow_guest_view: Boolean(ev.allow_guest_view),
    allow_guest_download: Boolean(ev.allow_guest_download),
    view_url: viewUrl,
  });
}
