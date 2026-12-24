import { importPKCS8, SignJWT } from 'jose';
import { decryptSecret, sanitizeFilename, sanitizeFolderName } from './crypto';
import {
  mintOAuthAccessToken,
  OAuthProvider,
  uploadBytesToOAuthDrive,
} from './oauth-storage';
import { getStorageBucket, getSupabaseAdmin } from './supabase';

export type CloudStorageConfig =
  | { kind: 'supabase' }
  | {
      kind: 'gdrive';
      auth_mode: 'service_account' | 'oauth';
      service_account_json?: string;
      client_id?: string;
      client_secret?: string;
      refresh_token?: string;
      parent_folder_id: string;
    }
  | {
      kind: 'onedrive_graph';
      client_id: string;
      tenant_id: string;
      client_secret?: string;
      refresh_token?: string;
      drive_user_id?: string;
      root_folder_id?: string;
    }
  | {
      kind: 'telegram';
      bot_token: string;
      chat_id: string;
      topic_thread_id?: string;
      api_base_url?: string;
    };

export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf('/folders/');
  if (idx >= 0) {
    const rest = trimmed.slice(idx + '/folders/'.length);
    const id = rest.split(/[?/#]/)[0]?.trim();
    if (id) return id;
  }
  return trimmed;
}

export function buildPublicSummary(cfg: CloudStorageConfig): Record<string, unknown> {
  if (cfg.kind === 'supabase') {
    return { kind: 'supabase', has_credentials: true };
  }
  if (cfg.kind === 'gdrive') {
    let saEmail: string | null = null;
    if (cfg.service_account_json) {
      try {
        saEmail = JSON.parse(cfg.service_account_json).client_email || null;
      } catch {
        saEmail = null;
      }
    }
    return {
      kind: 'gdrive',
      auth_mode: cfg.auth_mode,
      parent_folder_id: extractDriveFolderId(cfg.parent_folder_id),
      service_account_email: saEmail,
      client_id: cfg.client_id || '',
      has_credentials:
        cfg.auth_mode === 'service_account'
          ? Boolean(cfg.service_account_json?.trim())
          : Boolean(cfg.client_id && cfg.client_secret && cfg.refresh_token),
    };
  }
  if (cfg.kind === 'onedrive_graph') {
    return {
      kind: 'onedrive_graph',
      client_id: cfg.client_id,
      tenant_id: cfg.tenant_id || 'common',
      drive_user_id: cfg.drive_user_id || '',
      root_folder_id: cfg.root_folder_id || '',
      has_credentials: Boolean(cfg.client_id && (cfg.refresh_token || cfg.client_secret)),
    };
  }
  const maskedToken =
    (cfg.bot_token || '').length <= 4
      ? '****'
      : `****${cfg.bot_token.slice(cfg.bot_token.length - 4)}`;
  return {
    kind: 'telegram',
    chat_id: cfg.chat_id || '',
    topic_thread_id: cfg.topic_thread_id || '',
    api_base_url: cfg.api_base_url || '',
    bot_token_masked: maskedToken,
    has_bot_token: Boolean(cfg.bot_token?.trim()),
    has_credentials: Boolean(cfg.bot_token?.trim() && cfg.chat_id?.trim()),
  };
}

function getTelegramBase(apiBaseUrl?: string): string {
  const b = (apiBaseUrl || '').trim().replace(/\/$/, '');
  return b || 'https://api.telegram.org';
}

function parseTelegramRef(raw: string): { chatId: string; msgId: number; fileId: string } | null {
  const parts = raw.split('|');
  if (parts.length < 4 || parts[0] !== 'tg') return null;
  const chatId = parts[1];
  const msgId = Number(parts[2]);
  const fileId = parts.slice(3).join('|');
  if (!chatId || !Number.isFinite(msgId) || !fileId) return null;
  return { chatId, msgId, fileId };
}

export async function detectTelegramChats(botToken: string, apiBaseUrl?: string) {
  const token = botToken.trim();
  if (!token) throw new Error('Bot token is required');
  const base = getTelegramBase(apiBaseUrl);
  const meRes = await fetch(`${base}/bot${token}/getMe`);
  const meJson = (await meRes.json()) as {
    ok?: boolean;
    description?: string;
    result?: { username?: string };
  };
  if (!meRes.ok || !meJson.ok) {
    throw new Error(meJson.description || 'Invalid Telegram bot token');
  }
  const updRes = await fetch(`${base}/bot${token}/getUpdates?limit=100`);
  const updJson = (await updRes.json()) as {
    ok?: boolean;
    result?: Array<Record<string, { chat?: { id?: number; title?: string; username?: string; first_name?: string; type?: string; is_forum?: boolean } }>>;
  };
  const map = new Map<
    string,
    { chat_id: string; title: string; chat_type: string; username: string | null; is_forum: boolean }
  >();
  for (const upd of updJson.result || []) {
    for (const key of ['message', 'edited_message', 'channel_post', 'my_chat_member', 'chat_member']) {
      const chat = upd[key]?.chat;
      if (chat?.id !== undefined) {
        const cid = String(chat.id);
        map.set(cid, {
          chat_id: cid,
          title: chat.title || chat.username || chat.first_name || cid,
          chat_type: chat.type || 'chat',
          username: chat.username || null,
          is_forum: Boolean(chat.is_forum),
        });
      }
    }
  }
  return {
    bot_username: meJson.result?.username || 'bot',
    chats: Array.from(map.values()),
  };
}

async function getGoogleAccessToken(cfg: Extract<CloudStorageConfig, { kind: 'gdrive' }>): Promise<string> {
  if (cfg.auth_mode === 'service_account') {
    const sa = JSON.parse(cfg.service_account_json || '{}');
    if (!sa.client_email || !sa.private_key) {
      throw new Error('Invalid Service Account JSON');
    }
    const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
    const key = await importPKCS8(sa.private_key, 'RS256');
    const now = Math.floor(Date.now() / 1000);
    const jwt = await new SignJWT({
      scope: 'https://www.googleapis.com/auth/drive',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email)
      .setAudience(tokenUri)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);

    const res = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });
    if (!res.ok) throw new Error(`Google Service Account token error: ${await res.text()}`);
    const data = (await res.json()) as { access_token: string };
    return data.access_token;
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.client_id || '',
      client_secret: cfg.client_secret || '',
      refresh_token: cfg.refresh_token || '',
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth refresh error: ${await res.text()}`);
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

async function getOneDriveAccessToken(
  cfg: Extract<CloudStorageConfig, { kind: 'onedrive_graph' }>,
): Promise<string> {
  const tenant = cfg.tenant_id?.trim() || 'common';
  const url = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
  const params = new URLSearchParams({ client_id: cfg.client_id.trim() });
  if (cfg.refresh_token?.trim()) {
    params.set('grant_type', 'refresh_token');
    params.set('refresh_token', cfg.refresh_token.trim());
    params.set('scope', 'Files.ReadWrite offline_access User.Read');
    if (cfg.client_secret?.trim()) params.set('client_secret', cfg.client_secret.trim());
  } else if (cfg.client_secret?.trim()) {
    params.set('grant_type', 'client_credentials');
    params.set('client_secret', cfg.client_secret.trim());
    params.set('scope', 'https://graph.microsoft.com/.default');
  } else {
    throw new Error('OneDrive requires Refresh Token or Client Secret');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
  });
  if (!res.ok) throw new Error(`OneDrive token error: ${await res.text()}`);
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export async function testCloudConnection(
  cfg: CloudStorageConfig,
): Promise<{ ok: boolean; message: string; details?: string }> {
  try {
    if (cfg.kind === 'supabase') {
      const sb = getSupabaseAdmin();
      const { error } = await sb.storage.getBucket(getStorageBucket());
      if (error) return { ok: false, message: error.message };
      return { ok: true, message: `Connected to Supabase Storage bucket: ${getStorageBucket()}` };
    }
    if (cfg.kind === 'gdrive') {
      const folderId = extractDriveFolderId(cfg.parent_folder_id);
      if (!folderId) return { ok: false, message: 'Parent Folder ID is required' };
      const token = await getGoogleAccessToken(cfg);
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) {
        return { ok: false, message: `Google Drive API returned ${res.status}`, details: await res.text() };
      }
      const info = (await res.json()) as { id: string; name?: string };
      return {
        ok: true,
        message: `Connected to Google Drive folder: ${info.name || info.id}`,
        details: `Folder ID: ${info.id}`,
      };
    }
    if (cfg.kind === 'telegram') {
      const token = cfg.bot_token?.trim();
      const chatId = cfg.chat_id?.trim();
      if (!token || !chatId) {
        return { ok: false, message: 'Telegram Bot Token and Chat ID are required' };
      }
      const base = getTelegramBase(cfg.api_base_url);
      const meRes = await fetch(`${base}/bot${token}/getMe`);
      const meJson = (await meRes.json()) as {
        ok?: boolean;
        description?: string;
        result?: { username?: string };
      };
      if (!meRes.ok || !meJson.ok) {
        return { ok: false, message: meJson.description || 'Invalid Telegram bot token' };
      }
      const chatRes = await fetch(
        `${base}/bot${token}/getChat?chat_id=${encodeURIComponent(chatId)}`,
      );
      const chatJson = (await chatRes.json()) as {
        ok?: boolean;
        description?: string;
        result?: { title?: string; username?: string; first_name?: string; type?: string; is_forum?: boolean };
      };
      if (!chatRes.ok || !chatJson.ok) {
        return { ok: false, message: chatJson.description || 'Bot cannot access this chat' };
      }
      const title =
        chatJson.result?.title ||
        chatJson.result?.username ||
        chatJson.result?.first_name ||
        chatId;
      return {
        ok: true,
        message: `Connected @${meJson.result?.username || 'bot'} → ${title} (${chatJson.result?.type || 'chat'})`,
        details: chatJson.result?.is_forum
          ? 'Forum topics enabled — each event creates a separate topic unless Topic ID is fixed.'
          : `Chat ID: ${chatId}`,
      };
    }
    const token = await getOneDriveAccessToken(cfg);
    const prefix = cfg.drive_user_id?.trim()
      ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.drive_user_id.trim())}/drive`
      : 'https://graph.microsoft.com/v1.0/me/drive';
    const url = cfg.root_folder_id?.trim()
      ? `${prefix}/items/${encodeURIComponent(cfg.root_folder_id.trim())}`
      : `${prefix}/root`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      return { ok: false, message: `OneDrive Graph returned ${res.status}`, details: await res.text() };
    }
    const info = (await res.json()) as { name?: string; webUrl?: string };
    return {
      ok: true,
      message: `Connected to OneDrive folder: ${info.name || 'Root'}`,
      details: info.webUrl,
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Connection failed' };
  }
}

async function ensureGdriveFolder(
  token: string,
  parentId: string,
  folderName: string,
  cachedId?: string | null,
): Promise<string> {
  if (cachedId) {
    const chk = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cachedId)}?fields=id,trashed&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (chk.ok) {
      const v = (await chk.json()) as { trashed?: boolean };
      if (!v.trashed) return cachedId;
    }
  }
  const safeName = sanitizeFolderName(folderName);
  const q = `name = '${safeName.replace(/'/g, "\\'")}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (listRes.ok) {
    const d = (await listRes.json()) as { files?: { id: string }[] };
    if (d.files?.[0]?.id) return d.files[0].id;
  }
  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
  );
  if (!createRes.ok) throw new Error(`Google Drive create folder failed: ${await createRes.text()}`);
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function ensureOneDriveFolder(
  token: string,
  prefix: string,
  rootFolderId: string,
  folderName: string,
  cachedId?: string | null,
): Promise<string> {
  if (cachedId) {
    const chk = await fetch(`${prefix}/items/${encodeURIComponent(cachedId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (chk.ok) return cachedId;
  }
  const safeName = sanitizeFolderName(folderName);
  const childrenUrl = rootFolderId
    ? `${prefix}/items/${encodeURIComponent(rootFolderId)}/children`
    : `${prefix}/root/children`;
  const listRes = await fetch(`${childrenUrl}?$select=id,name,folder`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (listRes.ok) {
    const d = (await listRes.json()) as { value?: { id: string; name: string; folder?: unknown }[] };
    const hit = d.value?.find((x) => x.folder && x.name === safeName);
    if (hit) return hit.id;
  }
  const createRes = await fetch(childrenUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: safeName,
      folder: {},
      '@microsoft.graph.conflictBehavior': 'fail',
    }),
  });
  if (!createRes.ok) throw new Error(`OneDrive create folder failed: ${await createRes.text()}`);
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function resolveEventTargetConfig(storageTargetId: string | null): Promise<{
  id: string;
  kind: string;
  config: CloudStorageConfig;
} | null> {
  const sb = getSupabaseAdmin();
  const query = storageTargetId
    ? sb.from('storage_targets').select('*').eq('id', storageTargetId).maybeSingle()
    : sb.from('storage_targets').select('*').eq('is_default', true).maybeSingle();
  const { data } = await query;
  if (!data) return null;
  const decrypted = decryptSecret(data.config_json_enc);
  return {
    id: data.id,
    kind: data.kind,
    config: JSON.parse(decrypted) as CloudStorageConfig,
  };
}

export async function syncMediaItemToTarget(
  eventRow: {
    id: string;
    folder_name: string;
    storage_target_id: string | null;
    storage_connection_id?: string | null;
    destination_folder_id?: string | null;
    remote_folder_id: string | null;
    keep_supabase_cache: boolean;
  },
  mediaRow: {
    id: string;
    stored_filename: string;
    mime_type: string;
    storage_path: string | null;
    status: string;
  },
): Promise<void> {
  if (mediaRow.status !== 'approved' || !mediaRow.storage_path) return;
  const sb = getSupabaseAdmin();
  const bucket = getStorageBucket();

  if (eventRow.storage_connection_id) {
    try {
      const { data: conn } = await sb
        .from('storage_connections')
        .select('*')
        .eq('id', eventRow.storage_connection_id)
        .maybeSingle();
      if (!conn) throw new Error('Connected OAuth drive not found');
      const provider = conn.provider as OAuthProvider;
      const accessToken = await mintOAuthAccessToken(
        provider,
        decryptSecret(conn.refresh_token_encrypted),
      );
      const { data: blob, error: dlErr } = await sb.storage
        .from(bucket)
        .download(mediaRow.storage_path);
      if (dlErr || !blob) throw new Error(dlErr?.message || 'Supabase storage download failed');
      const bytes = Buffer.from(await blob.arrayBuffer());
      const res = await uploadBytesToOAuthDrive({
        provider,
        accessToken,
        parentFolderId: eventRow.destination_folder_id || conn.default_folder_id || '',
        eventFolderName: eventRow.folder_name,
        cachedRemoteFolderId: eventRow.remote_folder_id,
        storedFilename: mediaRow.stored_filename,
        mimeType: mediaRow.mime_type,
        bytes,
      });
      if (res.remoteFolderId && res.remoteFolderId !== eventRow.remote_folder_id) {
        await sb.from('events').update({ remote_folder_id: res.remoteFolderId }).eq('id', eventRow.id);
      }
      const updatePayload: Record<string, unknown> = {
        sync_status: 'synced',
        remote_file_id: res.remoteFileId,
        remote_web_url: res.remoteWebUrl,
        sync_error: null,
      };
      if (!eventRow.keep_supabase_cache) {
        await sb.storage.from(bucket).remove([mediaRow.storage_path]);
        updatePayload.storage_path = null;
      }
      await sb.from('media_items').update(updatePayload).eq('id', mediaRow.id);
    } catch (err) {
      await sb
        .from('media_items')
        .update({
          sync_status: 'failed',
          sync_error: err instanceof Error ? err.message : 'OAuth cloud sync error',
        })
        .eq('id', mediaRow.id);
    }
    return;
  }

  const resolved = await resolveEventTargetConfig(eventRow.storage_target_id);
  if (!resolved || resolved.kind === 'supabase') {
    await sb
      .from('media_items')
      .update({ sync_status: 'synced', remote_file_id: mediaRow.storage_path, sync_error: null })
      .eq('id', mediaRow.id);
    return;
  }

  try {
    const { data: blob, error: dlErr } = await sb.storage
      .from(bucket)
      .download(mediaRow.storage_path);
    if (dlErr || !blob) throw new Error(dlErr?.message || 'Supabase storage download failed');
    const bytes = Buffer.from(await blob.arrayBuffer());
    const safeFile = sanitizeFilename(mediaRow.stored_filename);

    let remoteFileId = '';
    let remoteWebUrl: string | null = null;

    if (resolved.config.kind === 'gdrive') {
      const token = await getGoogleAccessToken(resolved.config);
      const parentId = extractDriveFolderId(resolved.config.parent_folder_id);
      const folderId = await ensureGdriveFolder(
        token,
        parentId,
        eventRow.folder_name,
        eventRow.remote_folder_id,
      );
      if (folderId !== eventRow.remote_folder_id) {
        await sb.from('events').update({ remote_folder_id: folderId }).eq('id', eventRow.id);
      }
      const boundary = `safeshare_${Date.now()}`;
      const metaPart = JSON.stringify({ name: safeFile, parents: [folderId] });
      const bodyParts = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n--${boundary}\r\nContent-Type: ${mediaRow.mime_type}\r\n\r\n`,
        ),
        bytes,
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      const upRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: bodyParts,
        },
      );
      if (!upRes.ok) throw new Error(`Google Drive upload failed: ${await upRes.text()}`);
      const uploaded = (await upRes.json()) as { id: string; webViewLink?: string };
      remoteFileId = uploaded.id;
      remoteWebUrl = uploaded.webViewLink || null;
    } else if (resolved.config.kind === 'onedrive_graph') {
      const token = await getOneDriveAccessToken(resolved.config);
      const prefix = resolved.config.drive_user_id?.trim()
        ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(resolved.config.drive_user_id.trim())}/drive`
        : 'https://graph.microsoft.com/v1.0/me/drive';
      const folderId = await ensureOneDriveFolder(
        token,
        prefix,
        resolved.config.root_folder_id?.trim() || '',
        eventRow.folder_name,
        eventRow.remote_folder_id,
      );
      if (folderId !== eventRow.remote_folder_id) {
        await sb.from('events').update({ remote_folder_id: folderId }).eq('id', eventRow.id);
      }
      const upRes = await fetch(
        `${prefix}/items/${encodeURIComponent(folderId)}:/${encodeURIComponent(safeFile)}:/content`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': mediaRow.mime_type },
          body: bytes,
        },
      );
      if (!upRes.ok) throw new Error(`OneDrive upload failed: ${await upRes.text()}`);
      const uploaded = (await upRes.json()) as { id: string; webUrl?: string };
      remoteFileId = uploaded.id;
      remoteWebUrl = uploaded.webUrl || null;
    } else if (resolved.config.kind === 'telegram') {
      const cfg = resolved.config;
      const base = getTelegramBase(cfg.api_base_url);
      const token = cfg.bot_token.trim();
      const chatId = cfg.chat_id.trim();
      let threadId = cfg.topic_thread_id?.trim() || eventRow.remote_folder_id || '';
      if (!threadId) {
        const chatRes = await fetch(
          `${base}/bot${token}/getChat?chat_id=${encodeURIComponent(chatId)}`,
        );
        const chatJson = chatRes.ok
          ? ((await chatRes.json()) as { ok?: boolean; result?: { is_forum?: boolean } })
          : {};
        if (chatJson.result?.is_forum) {
          const topicRes = await fetch(`${base}/bot${token}/createForumTopic`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              name: sanitizeFolderName(eventRow.folder_name),
            }),
          });
          if (topicRes.ok) {
            const topicJson = (await topicRes.json()) as {
              ok?: boolean;
              result?: { message_thread_id?: number };
            };
            if (topicJson.result?.message_thread_id) {
              threadId = String(topicJson.result.message_thread_id);
              await sb
                .from('events')
                .update({ remote_folder_id: threadId })
                .eq('id', eventRow.id);
            }
          }
        }
      }

      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', `${sanitizeFolderName(eventRow.folder_name)} · ${safeFile}`);
      if (threadId && Number(threadId) > 0) {
        form.append('message_thread_id', threadId);
      }
      form.append(
        'document',
        new Blob([new Uint8Array(bytes)], { type: mediaRow.mime_type || 'application/octet-stream' }),
        safeFile,
      );

      const upRes = await fetch(`${base}/bot${token}/sendDocument`, {
        method: 'POST',
        body: form,
      });
      const upJson = (await upRes.json()) as {
        ok?: boolean;
        description?: string;
        result?: {
          message_id?: number;
          chat?: { id?: number; username?: string };
          document?: { file_id?: string };
          video?: { file_id?: string };
          animation?: { file_id?: string };
          audio?: { file_id?: string };
          photo?: Array<{ file_id?: string }>;
        };
      };
      if (!upRes.ok || !upJson.ok || !upJson.result?.message_id) {
        throw new Error(upJson.description || 'Telegram sendDocument failed');
      }
      const msg = upJson.result;
      const fid =
        msg.document?.file_id ||
        msg.video?.file_id ||
        msg.animation?.file_id ||
        msg.audio?.file_id ||
        msg.photo?.[msg.photo.length - 1]?.file_id;
      if (!fid) throw new Error('Telegram response missing file_id');
      const actualChat = msg.chat?.id ? String(msg.chat.id) : chatId;
      remoteFileId = `tg|${actualChat}|${msg.message_id}|${fid}`;
      if (msg.chat?.username) {
        remoteWebUrl = `https://t.me/${msg.chat.username}/${msg.message_id}`;
      } else if (actualChat.startsWith('-100')) {
        remoteWebUrl = `https://t.me/c/${actualChat.slice(4)}/${msg.message_id}`;
      }
    }

    const updatePayload: Record<string, unknown> = {
      sync_status: 'synced',
      remote_file_id: remoteFileId,
      remote_web_url: remoteWebUrl,
      sync_error: null,
    };
    if (!eventRow.keep_supabase_cache) {
      await sb.storage.from(bucket).remove([mediaRow.storage_path]);
      updatePayload.storage_path = null;
    }
    await sb.from('media_items').update(updatePayload).eq('id', mediaRow.id);
  } catch (err) {
    await sb
      .from('media_items')
      .update({
        sync_status: 'failed',
        sync_error: err instanceof Error ? err.message : 'Cloud sync error',
      })
      .eq('id', mediaRow.id);
  }
}

export async function downloadMediaBuffer(
  eventRow: { storage_target_id: string | null; storage_connection_id?: string | null },
  mediaRow: { storage_path: string | null; remote_file_id: string | null },
): Promise<Buffer> {
  const sb = getSupabaseAdmin();
  const bucket = getStorageBucket();
  if (mediaRow.storage_path) {
    const { data, error } = await sb.storage.from(bucket).download(mediaRow.storage_path);
    if (!error && data) {
      return Buffer.from(await data.arrayBuffer());
    }
  }
  if (eventRow.storage_connection_id && mediaRow.remote_file_id) {
    const { data: conn } = await sb
      .from('storage_connections')
      .select('*')
      .eq('id', eventRow.storage_connection_id)
      .maybeSingle();
    if (!conn) throw new Error('Connected OAuth drive not found');
    const provider = conn.provider as OAuthProvider;
    const token = await mintOAuthAccessToken(provider, decryptSecret(conn.refresh_token_encrypted));
    const url =
      provider === 'gdrive'
        ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(mediaRow.remote_file_id)}?alt=media&supportsAllDrives=true`
        : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(mediaRow.remote_file_id)}/content`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Remote OAuth download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  const resolved = await resolveEventTargetConfig(eventRow.storage_target_id);
  if (!resolved || !mediaRow.remote_file_id) {
    throw new Error('Media file unavailable in cache or remote storage');
  }
  if (resolved.config.kind === 'gdrive') {
    const token = await getGoogleAccessToken(resolved.config);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(mediaRow.remote_file_id)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`Google Drive download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (resolved.config.kind === 'onedrive_graph') {
    const token = await getOneDriveAccessToken(resolved.config);
    const prefix = resolved.config.drive_user_id?.trim()
      ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(resolved.config.drive_user_id.trim())}/drive`
      : 'https://graph.microsoft.com/v1.0/me/drive';
    const res = await fetch(`${prefix}/items/${encodeURIComponent(mediaRow.remote_file_id)}/content`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`OneDrive download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (resolved.config.kind === 'telegram') {
    const cfg = resolved.config;
    const base = getTelegramBase(cfg.api_base_url);
    const token = cfg.bot_token.trim();
    const parsed = parseTelegramRef(mediaRow.remote_file_id);
    const fileId = parsed?.fileId || mediaRow.remote_file_id;
    const gfRes = await fetch(
      `${base}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
    );
    const gfJson = (await gfRes.json()) as {
      ok?: boolean;
      description?: string;
      result?: { file_path?: string };
    };
    if (!gfRes.ok || !gfJson.ok || !gfJson.result?.file_path) {
      throw new Error(gfJson.description || 'Telegram getFile failed');
    }
    const dlRes = await fetch(`${base}/file/bot${token}/${gfJson.result.file_path.replace(/^\/+/, '')}`);
    if (!dlRes.ok) throw new Error(`Telegram file download failed: ${dlRes.status}`);
    return Buffer.from(await dlRes.arrayBuffer());
  }
  throw new Error('Unsupported remote download backend');
}

export async function deleteRemoteMedia(
  eventRow: { storage_target_id: string | null; storage_connection_id?: string | null },
  remoteFileId: string | null,
): Promise<void> {
  if (!remoteFileId) return;
  if (eventRow.storage_connection_id) {
    const sb = getSupabaseAdmin();
    const { data: conn } = await sb
      .from('storage_connections')
      .select('*')
      .eq('id', eventRow.storage_connection_id)
      .maybeSingle();
    if (!conn) return;
    const provider = conn.provider as OAuthProvider;
    const token = await mintOAuthAccessToken(provider, decryptSecret(conn.refresh_token_encrypted));
    const url =
      provider === 'gdrive'
        ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(remoteFileId)}?supportsAllDrives=true`
        : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(remoteFileId)}`;
    await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    return;
  }
  const resolved = await resolveEventTargetConfig(eventRow.storage_target_id);
  if (!resolved || resolved.config.kind === 'supabase') return;
  if (resolved.config.kind === 'gdrive') {
    const token = await getGoogleAccessToken(resolved.config);
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(remoteFileId)}?supportsAllDrives=true`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
    );
  } else if (resolved.config.kind === 'onedrive_graph') {
    const token = await getOneDriveAccessToken(resolved.config);
    const prefix = resolved.config.drive_user_id?.trim()
      ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(resolved.config.drive_user_id.trim())}/drive`
      : 'https://graph.microsoft.com/v1.0/me/drive';
    await fetch(`${prefix}/items/${encodeURIComponent(remoteFileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } else if (resolved.config.kind === 'telegram') {
    const parsed = parseTelegramRef(remoteFileId);
    if (!parsed) return;
    const base = getTelegramBase(resolved.config.api_base_url);
    await fetch(`${base}/bot${resolved.config.bot_token.trim()}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: parsed.chatId, message_id: parsed.msgId }),
    });
  }
}
