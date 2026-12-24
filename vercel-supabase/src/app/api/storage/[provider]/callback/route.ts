import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl } from '@/lib/auth';
import { encryptSecret, verifyToken } from '@/lib/crypto';
import { exchangeCallbackCode, getOAuthRedirectBaseUrl, OAuthProvider } from '@/lib/oauth-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  const baseUrl = getOAuthRedirectBaseUrl(getPublicAppUrl(req));
  const errParam = req.nextUrl.searchParams.get('error');
  if (errParam) {
    return NextResponse.redirect(
      `${baseUrl}/admin/storage?oauth_error=${encodeURIComponent(errParam)}`,
    );
  }

  if (provider !== 'gdrive' && provider !== 'onedrive') {
    return NextResponse.redirect(`${baseUrl}/admin/storage?oauth_error=Unsupported+provider`);
  }

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const subject = state ? verifyToken(state) : null;
  if (!code || !subject || !subject.startsWith(`oauth_state:${provider}:`)) {
    return NextResponse.redirect(
      `${baseUrl}/admin/storage?oauth_error=${encodeURIComponent('Invalid or expired OAuth state')}`,
    );
  }

  try {
    const { accountEmail, refreshToken } = await exchangeCallbackCode(
      getPublicAppUrl(req),
      provider as OAuthProvider,
      code,
    );
    const enc = encryptSecret(refreshToken);
    const sb = getSupabaseAdmin();

    const { data: existing } = await sb
      .from('storage_connections')
      .select('id, selected_folders_json, default_folder_id')
      .eq('provider', provider)
      .eq('account_email', accountEmail)
      .maybeSingle();

    let connectionId = existing?.id || '';
    if (existing) {
      const { error } = await sb
        .from('storage_connections')
        .update({ refresh_token_encrypted: enc })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { data: inserted, error } = await sb
        .from('storage_connections')
        .insert({
          provider,
          account_email: accountEmail,
          refresh_token_encrypted: enc,
          selected_folders_json: [],
          default_folder_id: '',
        })
        .select('id')
        .single();
      if (error || !inserted) throw error || new Error('Failed saving OAuth connection');
      connectionId = inserted.id;
    }

    return NextResponse.redirect(
      `${baseUrl}/admin/storage?picker=open&provider=${encodeURIComponent(provider)}&connection_id=${encodeURIComponent(connectionId)}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OAuth callback failed';
    return NextResponse.redirect(`${baseUrl}/admin/storage?oauth_error=${encodeURIComponent(msg)}`);
  }
}
