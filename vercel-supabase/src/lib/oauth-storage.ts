import { sanitizeFilename, sanitizeFolderName } from './crypto';

export type OAuthProvider = 'gdrive' | 'onedrive';

export interface SelectedFolder {
  id: string;
  name: string;
  path: string;
}

export interface RemoteFolderItem {
  id: string;
  name: string;
  path: string;
}

export function getOAuthRedirectBaseUrl(requestOrigin: string): string {
  const override = process.env.OAUTH_REDIRECT_BASE_URL?.trim();
  if (override) return override.replace(/\/$/, '');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) return appUrl.replace(/\/$/, '');
  return requestOrigin.replace(/\/$/, '');
}

export function getProviderCallbackUrl(requestOrigin: string, provider: OAuthProvider): string {
  return `${getOAuthRedirectBaseUrl(requestOrigin)}/api/storage/${provider}/callback`;
}

export function isOAuthConfigured(provider: OAuthProvider): boolean {
  if (provider === 'gdrive') {
    return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
  }
  return Boolean(process.env.MICROSOFT_CLIENT_ID?.trim());
}

export function buildConnectUrl(
  requestOrigin: string,
  provider: OAuthProvider,
  stateToken: string,
): string {
  const redirectUri = getProviderCallbackUrl(requestOrigin, provider);
  if (provider === 'gdrive') {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured on the server.');
    const scope = process.env.GOOGLE_DRIVE_SCOPE?.trim() || 'https://www.googleapis.com/auth/drive';
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: stateToken,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim();
  if (!clientId) throw new Error('MICROSOFT_CLIENT_ID is not configured on the server.');
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || 'common';
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: 'Files.ReadWrite offline_access openid email profile User.Read',
    prompt: 'consent',
    state: stateToken,
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

export async function exchangeCallbackCode(
  requestOrigin: string,
  provider: OAuthProvider,
  code: string,
): Promise<{ accountEmail: string; refreshToken: string }> {
  const redirectUri = getProviderCallbackUrl(requestOrigin, provider);

  if (provider === 'gdrive') {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) throw new Error(`Google OAuth exchange failed: ${await tokenRes.text()}`);
    const tok = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
    if (!tok.refresh_token) {
      throw new Error('Google did not return a refresh token. Try re-authorizing with consent.');
    }
    const aboutRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    const about = aboutRes.ok
      ? ((await aboutRes.json()) as { user?: { emailAddress?: string } })
      : {};
    return {
      accountEmail: about.user?.emailAddress || 'google-drive-user',
      refreshToken: tok.refresh_token,
    };
  }

  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() || '';
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || 'common';
  const body = new URLSearchParams({
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    scope: 'Files.ReadWrite offline_access openid email profile User.Read',
  });
  if (clientSecret) body.set('client_secret', clientSecret);

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
  );
  if (!tokenRes.ok) throw new Error(`Microsoft OAuth exchange failed: ${await tokenRes.text()}`);
  const tok = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
  if (!tok.refresh_token) throw new Error('Microsoft did not return a refresh token.');

  const meRes = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  const me = meRes.ok
    ? ((await meRes.json()) as { mail?: string; userPrincipalName?: string })
    : {};
  return {
    accountEmail: me.mail || me.userPrincipalName || 'onedrive-user',
    refreshToken: tok.refresh_token,
  };
}

export async function mintOAuthAccessToken(
  provider: OAuthProvider,
  refreshToken: string,
): Promise<string> {
  if (provider === 'gdrive') {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID?.trim() || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    if (!res.ok) throw new Error(`Google token refresh failed: ${await res.text()}`);
    const data = (await res.json()) as { access_token: string };
    return data.access_token;
  }

  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || 'common';
  const body = new URLSearchParams({
    client_id: process.env.MICROSOFT_CLIENT_ID?.trim() || '',
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    scope: 'Files.ReadWrite offline_access User.Read',
  });
  const secret = process.env.MICROSOFT_CLIENT_SECRET?.trim();
  if (secret) body.set('client_secret', secret);
  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
  );
  if (!res.ok) throw new Error(`OneDrive token refresh failed: ${await res.text()}`);
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export async function listRemoteFolders(
  provider: OAuthProvider,
  accessToken: string,
  parentId?: string | null,
  parentPath = '',
): Promise<RemoteFolderItem[]> {
  if (provider === 'gdrive') {
    const pid = parentId?.trim() || 'root';
    const q = `'${pid}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&orderBy=name&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) throw new Error(`Google Drive folder list failed: ${await res.text()}`);
    const data = (await res.json()) as { files?: { id: string; name: string }[] };
    const prefix = parentPath ? `${parentPath.replace(/\/$/, '')}` : '';
    return (data.files || []).map((f) => ({
      id: f.id,
      name: f.name,
      path: `${prefix}/${f.name}`,
    }));
  }

  const endpoint = parentId?.trim()
    ? `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(parentId.trim())}/children`
    : 'https://graph.microsoft.com/v1.0/me/drive/root/children';
  const res = await fetch(`${endpoint}?$filter=folder ne null&$select=id,name&$top=200`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`OneDrive folder list failed: ${await res.text()}`);
  const data = (await res.json()) as { value?: { id: string; name: string }[] };
  const prefix = parentPath ? `${parentPath.replace(/\/$/, '')}` : '';
  return (data.value || []).map((f) => ({
    id: f.id,
    name: f.name,
    path: `${prefix}/${f.name}`,
  }));
}

export async function createRemoteFolder(
  provider: OAuthProvider,
  accessToken: string,
  name: string,
  parentId?: string | null,
): Promise<RemoteFolderItem> {
  const safeName = sanitizeFolderName(name);
  if (provider === 'gdrive') {
    const pid = parentId?.trim() || 'root';
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: safeName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [pid],
        }),
      },
    );
    if (!res.ok) throw new Error(`Google Drive create folder failed: ${await res.text()}`);
    const created = (await res.json()) as { id: string; name: string };
    return { id: created.id, name: created.name, path: `/${created.name}` };
  }

  const endpoint = parentId?.trim()
    ? `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(parentId.trim())}/children`
    : 'https://graph.microsoft.com/v1.0/me/drive/root/children';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: safeName,
      folder: {},
      '@microsoft.graph.conflictBehavior': 'rename',
    }),
  });
  if (!res.ok) throw new Error(`OneDrive create folder failed: ${await res.text()}`);
  const created = (await res.json()) as { id: string; name: string };
  return { id: created.id, name: created.name, path: `/${created.name}` };
}

export async function uploadBytesToOAuthDrive(opts: {
  provider: OAuthProvider;
  accessToken: string;
  parentFolderId: string;
  eventFolderName: string;
  cachedRemoteFolderId: string | null;
  storedFilename: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<{ remoteFolderId: string; remoteFileId: string; remoteWebUrl: string | null }> {
  const safeFile = sanitizeFilename(opts.storedFilename);
  const safeEventFolder = sanitizeFolderName(opts.eventFolderName);

  if (opts.provider === 'gdrive') {
    let targetFolderId = opts.cachedRemoteFolderId || '';
    if (!targetFolderId) {
      const parent = opts.parentFolderId || 'root';
      const existing = await listRemoteFolders('gdrive', opts.accessToken, parent);
      const hit = existing.find((f) => f.name === safeEventFolder);
      if (hit) {
        targetFolderId = hit.id;
      } else {
        const created = await createRemoteFolder('gdrive', opts.accessToken, safeEventFolder, parent);
        targetFolderId = created.id;
      }
    }

    const boundary = `picpool_${Date.now()}`;
    const metaPart = JSON.stringify({ name: safeFile, parents: [targetFolderId] });
    const bodyParts = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n--${boundary}\r\nContent-Type: ${opts.mimeType}\r\n\r\n`,
      ),
      opts.bytes,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const upRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${opts.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: bodyParts,
      },
    );
    if (!upRes.ok) throw new Error(`Google Drive upload failed: ${await upRes.text()}`);
    const uploaded = (await upRes.json()) as { id: string; webViewLink?: string };
    return {
      remoteFolderId: targetFolderId,
      remoteFileId: uploaded.id,
      remoteWebUrl: uploaded.webViewLink || null,
    };
  }

  let targetFolderId = opts.cachedRemoteFolderId || '';
  if (!targetFolderId) {
    const parent = opts.parentFolderId || null;
    const existing = await listRemoteFolders('onedrive', opts.accessToken, parent);
    const hit = existing.find((f) => f.name === safeEventFolder);
    if (hit) {
      targetFolderId = hit.id;
    } else {
      const created = await createRemoteFolder('onedrive', opts.accessToken, safeEventFolder, parent);
      targetFolderId = created.id;
    }
  }
  const upRes = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(targetFolderId)}:/${encodeURIComponent(safeFile)}:/content`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${opts.accessToken}`, 'Content-Type': opts.mimeType },
      body: new Uint8Array(opts.bytes),
    },
  );
  if (!upRes.ok) throw new Error(`OneDrive upload failed: ${await upRes.text()}`);
  const uploaded = (await upRes.json()) as { id: string; webUrl?: string };
  return {
    remoteFolderId: targetFolderId,
    remoteFileId: uploaded.id,
    remoteWebUrl: uploaded.webUrl || null,
  };
}
