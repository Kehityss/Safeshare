import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, USER_COOKIE, getUserEmailFromRequest, isAdminEmail, isAdminRequest } from '@/lib/auth';
import { signToken } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  const isAdmin = await isAdminRequest(req);
  const email = getUserEmailFromRequest(req);
  return NextResponse.json({
    authenticated: isAdmin || Boolean(email),
    role: isAdmin ? 'admin' : email ? 'user' : null,
    email,
  });
}

export async function POST(req: NextRequest) {
  const { access_token } = (await req.json()) as { access_token?: string };
  if (!access_token) {
    return NextResponse.json({ error: 'Missing Supabase access token' }, { status: 400 });
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.auth.getUser(access_token);
  if (error || !data?.user?.email) {
    return NextResponse.json({ error: error?.message || 'Invalid user session' }, { status: 401 });
  }
  const email = data.user.email.toLowerCase();
  const userTok = signToken(`user:${email}`, 86400 * 7);
  const adminAllowed = isAdminEmail(email);

  const res = NextResponse.json({
    ok: true,
    email,
    role: adminAllowed ? 'admin' : 'user',
  });
  res.cookies.set(USER_COOKIE, userTok, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 86400 * 7,
  });
  if (adminAllowed) {
    const adminTok = signToken(`admin:${email}`, 86400 * 7);
    res.cookies.set(ADMIN_COOKIE, adminTok, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 86400 * 7,
    });
  }
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(USER_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  res.cookies.set(ADMIN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
