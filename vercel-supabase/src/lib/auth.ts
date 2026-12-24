import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { verifyToken } from './crypto';

export const ADMIN_COOKIE = 'safeshare_admin';
export const USER_COOKIE = 'safeshare_user';

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const list = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

export async function isAdminRequest(req?: NextRequest): Promise<boolean> {
  if (req) {
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const sub = verifyToken(authHeader.slice(7).trim());
      if (sub?.startsWith('admin:')) return true;
    }
    const cookieVal = req.cookies.get(ADMIN_COOKIE)?.value;
    if (cookieVal && verifyToken(cookieVal)?.startsWith('admin:')) return true;
    return false;
  }

  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  return Boolean(token && verifyToken(token)?.startsWith('admin:'));
}

export function getUserEmailFromRequest(req: NextRequest): string | null {
  const cookieVal = req.cookies.get(USER_COOKIE)?.value;
  if (!cookieVal) return null;
  const sub = verifyToken(cookieVal);
  if (!sub?.startsWith('user:')) return null;
  return sub.slice('user:'.length) || null;
}

export function verifyGuestEventToken(req: NextRequest, slug: string): boolean {
  const expected = `guest:${slug}`;
  const headerTok = req.headers.get('x-event-token');
  if (headerTok && verifyToken(headerTok.trim()) === expected) return true;
  const cookieTok = req.cookies.get(`safeshare_guest_${slug}`)?.value;
  return Boolean(cookieTok && verifyToken(cookieTok) === expected);
}

export function getPublicAppUrl(req: NextRequest): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host = req.headers.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}
