import { NextRequest, NextResponse } from 'next/server';
import { signToken, verifyPin } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const { access_code } = (await req.json()) as { access_code?: string };
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('slug', slug).maybeSingle();
  if (!ev) {
    return NextResponse.json({ error: 'Event not found' }, { status: 404 });
  }
  if (ev.access_code_hash && !verifyPin((access_code || '').trim(), ev.access_code_hash)) {
    return NextResponse.json({ error: 'Incorrect event access code' }, { status: 403 });
  }
  const token = signToken(`guest:${slug}`, 86400 * 7);
  const res = NextResponse.json({ ok: true, token });
  res.cookies.set(`safeshare_guest_${slug}`, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 86400 * 7,
  });
  return res;
}
