import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Admin authentication required' }, { status: 401 });
  }
  const sb = getSupabaseAdmin();
  const [{ count: events }, { data: mediaStats }] = await Promise.all([
    sb.from('events').select('*', { count: 'exact', head: true }),
    sb.from('media_items').select('size_bytes, status, sync_status'),
  ]);
  const rows = mediaStats || [];
  const totalBytes = rows.reduce((acc, r) => acc + Number(r.size_bytes || 0), 0);
  const pendingMod = rows.filter((r) => r.status === 'pending').length;
  const pendingSync = rows.filter((r) => r.status === 'approved' && r.sync_status !== 'synced').length;

  return NextResponse.json({
    username: process.env.ADMIN_USERNAME || 'admin',
    public_url: getPublicAppUrl(req),
    stats: {
      events: events || 0,
      total_media: rows.length,
      pending_moderation: pendingMod,
      pending_sync: pendingSync,
      total_bytes: totalBytes,
    },
  });
}
