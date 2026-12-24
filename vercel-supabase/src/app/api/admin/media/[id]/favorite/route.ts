import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const { is_favorite } = (await req.json()) as { is_favorite: boolean };
  const sb = getSupabaseAdmin();
  await sb.from('media_items').update({ is_favorite: Boolean(is_favorite) }).eq('id', id);
  return NextResponse.json({ ok: true, is_favorite: Boolean(is_favorite) });
}
