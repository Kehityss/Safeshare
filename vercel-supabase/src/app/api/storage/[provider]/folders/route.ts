import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { decryptSecret } from '@/lib/crypto';
import { listRemoteFolders, mintOAuthAccessToken, OAuthProvider } from '@/lib/oauth-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { provider } = await context.params;
  if (provider !== 'gdrive' && provider !== 'onedrive') {
    return NextResponse.json({ error: 'Unsupported provider' }, { status: 400 });
  }

  const connectionId = req.nextUrl.searchParams.get('connection_id');
  const parentId = req.nextUrl.searchParams.get('parent_id');
  const parentPath = req.nextUrl.searchParams.get('parent_path') || '';

  const sb = getSupabaseAdmin();
  const q = connectionId
    ? sb.from('storage_connections').select('*').eq('id', connectionId).maybeSingle()
    : sb
        .from('storage_connections')
        .select('*')
        .eq('provider', provider)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

  const { data: conn } = await q;
  if (!conn || conn.provider !== provider) {
    return NextResponse.json({ error: 'OAuth connection not found' }, { status: 404 });
  }

  try {
    const refreshToken = decryptSecret(conn.refresh_token_encrypted);
    const accessToken = await mintOAuthAccessToken(provider as OAuthProvider, refreshToken);
    const folders = await listRemoteFolders(
      provider as OAuthProvider,
      accessToken,
      parentId,
      parentPath,
    );
    return NextResponse.json({ connection_id: conn.id, folders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed listing folders' },
      { status: 500 },
    );
  }
}
