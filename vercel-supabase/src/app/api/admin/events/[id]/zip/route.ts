import JSZip from 'jszip';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { downloadMediaBuffer } from '@/lib/cloud-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const scope = req.nextUrl.searchParams.get('scope') || 'approved';
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('id', id).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  let query = sb.from('media_items').select('*').eq('event_id', id);
  if (scope === 'favorites') {
    query = query.eq('status', 'approved').eq('is_favorite', true);
  } else if (scope !== 'all') {
    query = query.eq('status', 'approved');
  }
  const { data: items } = await query;

  const zip = new JSZip();
  const folder = zip.folder(ev.folder_name) || zip;
  for (const m of items || []) {
    try {
      const buf = await downloadMediaBuffer(ev, m);
      folder.file(m.stored_filename, buf);
    } catch {
      // skip missing remote file
    }
  }
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  return new NextResponse(new Uint8Array(zipBuf), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${ev.folder_name}.zip"`,
    },
  });
}
