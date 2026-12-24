import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { signToken } from '@/lib/crypto';
import { buildConnectUrl, OAuthProvider } from '@/lib/oauth-storage';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { provider } = await context.params;
  if (provider !== 'gdrive' && provider !== 'onedrive') {
    return NextResponse.json({ error: 'Unsupported OAuth provider' }, { status: 400 });
  }

  try {
    const nonce = crypto.randomBytes(12).toString('hex');
    const stateToken = signToken(`oauth_state:${provider}:${nonce}`, 600);
    const origin = getPublicAppUrl(req);
    const authUrl = buildConnectUrl(origin, provider as OAuthProvider, stateToken);
    return NextResponse.json({ auth_url: authUrl });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'OAuth connect failed' },
      { status: 400 },
    );
  }
}
