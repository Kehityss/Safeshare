import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, getUserEmailFromRequest, isAdminRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  const email = getUserEmailFromRequest(req);
  const isAdmin = await isAdminRequest(req);
  if (!email && !isAdmin) {
    return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  }
  const sb = getSupabaseAdmin();
  const baseUrl = getPublicAppUrl(req);

  if (isAdmin) {
    const { data: all } = await sb.from('events').select('*').order('created_at', { ascending: false });
    return NextResponse.json({
      email: email || 'admin',
      is_admin: true,
      folders: (all || []).map((ev) => ({
        id: ev.id,
        name: ev.name,
        role: 'editor',
        allow_download: true,
        share_url: ev.share_token ? `${baseUrl}/s/${ev.share_token}` : `${baseUrl}/e/${ev.slug}`,
      })),
    });
  }

  const { data: invites } = await sb
    .from('folder_invites')
    .select('role, events(id, name, slug, share_token, allow_download)')
    .eq('email', email!);

  const folders = (invites || [])
    .map((row) => {
      const ev = row.events as unknown as {
        id: string;
        name: string;
        slug: string;
        share_token: string | null;
        allow_download: boolean;
      } | null;
      if (!ev) return null;
      return {
        id: ev.id,
        name: ev.name,
        role: row.role,
        allow_download: ev.allow_download,
        share_url: ev.share_token ? `${baseUrl}/s/${ev.share_token}` : `${baseUrl}/e/${ev.slug}`,
      };
    })
    .filter(Boolean);

  return NextResponse.json({ email, is_admin: false, folders });
}
