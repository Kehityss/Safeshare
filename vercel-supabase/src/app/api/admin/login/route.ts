import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE } from '@/lib/auth';
import { signToken } from '@/lib/crypto';

export async function POST(req: NextRequest) {
  const { username, password } = (await req.json()) as { username?: string; password?: string };
  const expectedUser = process.env.ADMIN_USERNAME || 'admin';
  const expectedPass = process.env.ADMIN_PASSWORD || 'changeme-safeshare';
  if ((username || '').trim() !== expectedUser || password !== expectedPass) {
    return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 });
  }
  const token = signToken(`admin:${expectedUser}`, 86400 * 7);
  const res = NextResponse.json({ username: expectedUser, token });
  res.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 86400 * 7,
  });
  return res;
}
