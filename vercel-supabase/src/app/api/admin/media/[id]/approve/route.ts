import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { syncMediaItemToTarget } from '@/lib/cloud-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const sb = getSupabaseAdmin();
  const { data: item } = await sb
    .from('media_items')
    .update({ status: 'approved' })
    .eq('id', id)
    .select()
    .maybeSingle();
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: ev } = await sb.from('events').select('*').eq('id', item.event_id).maybeSingle();
  if (ev) await syncMediaItemToTarget(ev, item);
  return NextResponse.json({ ok: true });
}
