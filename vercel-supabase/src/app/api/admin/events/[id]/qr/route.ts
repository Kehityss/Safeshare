import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const format = (req.nextUrl.searchParams.get('format') || 'svg').toLowerCase();
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('id', id).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const shareUrl = `${getPublicAppUrl(req)}/e/${ev.slug}`;
  if (format === 'png') {
    const buf = await QRCode.toBuffer(shareUrl, {
      width: 1024,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'image/png',
        'Content-Disposition': `attachment; filename="${ev.slug}-qr.png"`,
      },
    });
  }
  const svg = await QRCode.toString(shareUrl, {
    type: 'svg',
    width: 320,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  return new NextResponse(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
}
