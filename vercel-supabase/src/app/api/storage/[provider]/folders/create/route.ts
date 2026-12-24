import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { decryptSecret } from '@/lib/crypto';
import { createRemoteFolder, mintOAuthAccessToken, OAuthProvider } from '@/lib/oauth-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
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

  const body = (await req.json()) as {
    connection_id: string;
    parent_id?: string | null;
    name: string;
  };
  if (!body.connection_id || !body.name?.trim()) {
    return NextResponse.json({ error: 'connection_id and folder name are required' }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  const { data: conn } = await sb
    .from('storage_connections')
    .select('*')
    .eq('id', body.connection_id)
    .maybeSingle();
  if (!conn || conn.provider !== provider) {
    return NextResponse.json({ error: 'OAuth connection not found' }, { status: 404 });
  }

  try {
    const refreshToken = decryptSecret(conn.refresh_token_encrypted);
    const accessToken = await mintOAuthAccessToken(provider as OAuthProvider, refreshToken);
    const folder = await createRemoteFolder(
      provider as OAuthProvider,
      accessToken,
      body.name.trim(),
      body.parent_id,
    );
    return NextResponse.json({ folder });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed creating folder' },
      { status: 500 },
    );
  }
}
