import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { CloudStorageConfig, testCloudConnection } from '@/lib/cloud-storage';
import { decryptSecret } from '@/lib/crypto';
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
  const { data } = await sb.from('storage_targets').select('*').eq('id', id).maybeSingle();
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const cfg = JSON.parse(decryptSecret(data.config_json_enc)) as CloudStorageConfig;
  const res = await testCloudConnection(cfg);
  return NextResponse.json(res);
}
