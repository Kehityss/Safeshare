import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { CloudStorageConfig, detectTelegramChats } from '@/lib/cloud-storage';
import { decryptSecret } from '@/lib/crypto';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json()) as {
    target_id?: string | null;
    bot_token?: string;
    api_base_url?: string;
  };
  let token = (body.bot_token || '').trim();
  let apiBaseUrl = (body.api_base_url || '').trim();

  if (!token && body.target_id) {
    const sb = getSupabaseAdmin();
    const { data: row } = await sb
      .from('storage_targets')
      .select('config_json_enc')
      .eq('id', body.target_id)
      .maybeSingle();
    if (row) {
      const cfg = JSON.parse(decryptSecret(row.config_json_enc)) as CloudStorageConfig;
      if (cfg.kind === 'telegram') {
        token = cfg.bot_token || '';
        if (!apiBaseUrl) apiBaseUrl = cfg.api_base_url || '';
      }
    }
  }

  try {
    const result = await detectTelegramChats(token, apiBaseUrl);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed fetching Telegram chats' },
      { status: 400 },
    );
  }
}
