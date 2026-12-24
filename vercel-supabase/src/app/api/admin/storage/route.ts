import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { buildPublicSummary, CloudStorageConfig } from '@/lib/cloud-storage';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from('storage_targets')
    .select('id, name, kind, is_default, public_summary, created_at, updated_at')
    .order('is_default', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const targets = (data || []).map((r) => ({
    ...r,
    summary: r.public_summary,
  }));
  return NextResponse.json({ targets });
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json()) as {
    id?: string | null;
    name: string;
    is_default?: boolean;
    config: CloudStorageConfig;
  };
  if (!body.name?.trim()) {
    return NextResponse.json({ error: 'Storage name is required' }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  const nextConfig = { ...body.config };

  if (body.id) {
    const { data: prev } = await sb
      .from('storage_targets')
      .select('config_json_enc')
      .eq('id', body.id)
      .maybeSingle();
    if (prev) {
      const prevCfg = JSON.parse(decryptSecret(prev.config_json_enc)) as CloudStorageConfig;
      if (nextConfig.kind === 'gdrive' && prevCfg.kind === 'gdrive') {
        if (!nextConfig.service_account_json?.trim()) {
          nextConfig.service_account_json = prevCfg.service_account_json;
        }
        if (!nextConfig.client_secret?.trim()) nextConfig.client_secret = prevCfg.client_secret;
        if (!nextConfig.refresh_token?.trim()) nextConfig.refresh_token = prevCfg.refresh_token;
      } else if (nextConfig.kind === 'onedrive_graph' && prevCfg.kind === 'onedrive_graph') {
        if (!nextConfig.client_secret?.trim()) nextConfig.client_secret = prevCfg.client_secret;
        if (!nextConfig.refresh_token?.trim()) nextConfig.refresh_token = prevCfg.refresh_token;
      } else if (nextConfig.kind === 'telegram' && prevCfg.kind === 'telegram') {
        if (!nextConfig.bot_token?.trim()) nextConfig.bot_token = prevCfg.bot_token;
      }
    }
  }

  if (body.is_default) {
    await sb.from('storage_targets').update({ is_default: false }).neq('id', '00000000-0000-0000-0000-000000000000');
  }

  const payload = {
    name: body.name.trim(),
    kind: nextConfig.kind,
    is_default: Boolean(body.is_default),
    config_json_enc: encryptSecret(JSON.stringify(nextConfig)),
    public_summary: buildPublicSummary(nextConfig),
    updated_at: new Date().toISOString(),
  };

  const result = body.id
    ? await sb.from('storage_targets').update(payload).eq('id', body.id).select().single()
    : await sb.from('storage_targets').insert(payload).select().single();

  if (result.error) {
    return NextResponse.json({ error: result.error.message }, { status: 500 });
  }
  return NextResponse.json({
    target: {
      id: result.data.id,
      name: result.data.name,
      kind: result.data.kind,
      is_default: result.data.is_default,
      summary: result.data.public_summary,
    },
  });
}
