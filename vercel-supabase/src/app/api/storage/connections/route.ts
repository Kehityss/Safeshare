import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { isOAuthConfigured } from '@/lib/oauth-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from('storage_connections')
    .select('id, provider, account_email, refresh_token_encrypted, selected_folders_json, default_folder_id, created_at')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Strict security: never serialize refresh_token_encrypted to the frontend
  const connections = (data || []).map((row) => ({
    id: row.id,
    provider: row.provider,
    account_email: row.account_email,
    selected_folders: Array.isArray(row.selected_folders_json) ? row.selected_folders_json : [],
    default_folder_id: row.default_folder_id || '',
    has_token: Boolean(row.refresh_token_encrypted),
    created_at: row.created_at,
  }));

  return NextResponse.json({
    connections,
    oauth_configured: {
      gdrive: isOAuthConfigured('gdrive'),
      onedrive: isOAuthConfigured('onedrive'),
    },
  });
}
