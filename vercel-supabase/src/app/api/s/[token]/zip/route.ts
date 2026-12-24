import JSZip from 'jszip';
import { NextRequest, NextResponse } from 'next/server';
import { getUserEmailFromRequest, isAdminRequest } from '@/lib/auth';
import { downloadMediaBuffer } from '@/lib/cloud-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: ev } = await sb.from('events').select('*').eq('share_token', token).maybeSingle();
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const isAdmin = await isAdminRequest(req);
  const userEmail = getUserEmailFromRequest(req);
  let effectiveRole = ev.share_mode || 'upload_only';

  if (isAdmin) {
    effectiveRole = 'editor';
  } else if (userEmail) {
    const { data: inv } = await sb
      .from('folder_invites')
      .select('role')
      .eq('event_id', ev.id)
      .eq('email', userEmail)
      .maybeSingle();
    if (inv?.role) effectiveRole = inv.role;
  }

  if (effectiveRole === 'upload_only' || (!isAdmin && !ev.allow_download)) {
    return NextResponse.json({ error: 'Download access disabled for this folder' }, { status: 403 });
  }

  const { data: items } = await sb
    .from('media_items')
    .select('*')
    .eq('event_id', ev.id)
    .eq('status', 'approved');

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
