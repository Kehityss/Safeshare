'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Database,
  Folder,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2Off,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  GlassCard,
  GlassModal,
  IconPillButton,
  PillButton,
  SegmentedControl,
  StatusBadge,
} from '@/components/GlassUI';
import { apiFetch } from '@/lib/client-utils';
import {
  SavedExplorerFolder,
  ensureReadWritePermission,
  listExplorerFolders,
  pickAndSaveExplorerFolder,
  removeExplorerFolder,
  supportsFileExplorerPicker,
} from '@/lib/explorer-sync';

type StorageKind = 'explorer' | 'telegram' | 'gdrive' | 'onedrive_graph' | 'supabase';
type PageTab = 'oauth' | 'manual';
type OAuthProvider = 'gdrive' | 'onedrive';

interface DetectedTelegramChat {
  chat_id: string;
  title: string;
  chat_type: string;
  username: string | null;
  is_forum: boolean;
}

interface SelectedFolder {
  id: string;
  name: string;
  path: string;
}

interface StorageConnection {
  id: string;
  provider: OAuthProvider;
  account_email: string;
  selected_folders: SelectedFolder[];
  default_folder_id: string;
  has_token: boolean;
  created_at: string;
}

interface RemoteFolderItem {
  id: string;
  name: string;
  path: string;
}

interface StorageTarget {
  id: string;
  name: string;
  kind: 'gdrive' | 'onedrive_graph' | 'supabase' | 'telegram';
  is_default: boolean;
  summary: Record<string, unknown>;
}

export default function StoragePage() {
  const [tab, setTab] = useState<PageTab>('oauth');

  // OAuth Connections state
  const [connections, setConnections] = useState<StorageConnection[]>([]);
  const [oauthConfigured, setOauthConfigured] = useState<{ gdrive: boolean; onedrive: boolean }>({
    gdrive: false,
    onedrive: false,
  });
  const [oauthBannerError, setOauthBannerError] = useState<string | null>(null);
  const [confirmProvider, setConfirmProvider] = useState<OAuthProvider | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<OAuthProvider | null>(null);

  // Interactive Folder Picker state
  const [pickerConn, setPickerConn] = useState<StorageConnection | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string; path: string }[]>([
    { id: null, name: 'My Drive', path: '' },
  ]);
  const [remoteFolders, setRemoteFolders] = useState<RemoteFolderItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderQuery, setFolderQuery] = useState('');
  const [pickedFolders, setPickedFolders] = useState<SelectedFolder[]>([]);
  const [newRemoteFolderName, setNewRemoteFolderName] = useState('');
  const [creatingRemoteFolder, setCreatingRemoteFolder] = useState(false);
  const [savingPicker, setSavingPicker] = useState(false);

  // Manual targets + Explorer state
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [explorerFolders, setExplorerFolders] = useState<SavedExplorerFolder[]>([]);
  const [explorerSupported, setExplorerSupported] = useState(true);
  const [explorerError, setExplorerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<StorageKind>('gdrive');
  const [isDefault, setIsDefault] = useState(true);

  const [gdMode, setGdMode] = useState<'service_account' | 'oauth'>('service_account');
  const [gdSaJson, setGdSaJson] = useState('');
  const [gdClientId, setGdClientId] = useState('');
  const [gdClientSecret, setGdClientSecret] = useState('');
  const [gdRefreshToken, setGdRefreshToken] = useState('');
  const [gdFolderId, setGdFolderId] = useState('');

  const [odClientId, setOdClientId] = useState('');
  const [odTenantId, setOdTenantId] = useState('common');
  const [odClientSecret, setOdClientSecret] = useState('');
  const [odRefreshToken, setOdRefreshToken] = useState('');
  const [odRootFolderId, setOdRootFolderId] = useState('');

  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgTopicThreadId, setTgTopicThreadId] = useState('');
  const [tgApiBaseUrl, setTgApiBaseUrl] = useState('');
  const [tgDetectedChats, setTgDetectedChats] = useState<DetectedTelegramChat[]>([]);
  const [detectingTg, setDetectingTg] = useState(false);

  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [res, oauthRes, localFolders] = await Promise.all([
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
        apiFetch<{
          connections: StorageConnection[];
          oauth_configured: { gdrive: boolean; onedrive: boolean };
        }>('/api/storage/connections'),
        listExplorerFolders().catch(() => [] as SavedExplorerFolder[]),
      ]);
      setTargets(res.targets);
      setConnections(oauthRes.connections);
      setOauthConfigured(oauthRes.oauth_configured);
      setExplorerFolders(localFolders);
      return oauthRes.connections;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setExplorerSupported(supportsFileExplorerPicker());
    const sp = new URLSearchParams(window.location.search);
    const err = sp.get('oauth_error');
    if (err) setOauthBannerError(err);
    const picker = sp.get('picker');
    const providerParam = sp.get('provider');
    const connIdParam = sp.get('connection_id');

    load().then((loadedConns) => {
      if (picker === 'open' && loadedConns) {
        const match =
          loadedConns.find((c) => c.id === connIdParam) ||
          loadedConns.find((c) => c.provider === providerParam);
        if (match) {
          openFolderPicker(match);
        }
        window.history.replaceState({}, '', '/admin/storage');
      }
    });
  }, []);

  const loadRemoteFolders = async (
    conn: StorageConnection,
    parentId: string | null,
    parentPath: string,
  ) => {
    setLoadingFolders(true);
    try {
      const q = new URLSearchParams({ connection_id: conn.id });
      if (parentId) q.set('parent_id', parentId);
      if (parentPath) q.set('parent_path', parentPath);
      const res = await apiFetch<{ folders: RemoteFolderItem[] }>(
        `/api/storage/${conn.provider}/folders?${q.toString()}`,
      );
      setRemoteFolders(res.folders);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed loading remote folders');
    } finally {
      setLoadingFolders(false);
    }
  };

  const openFolderPicker = (conn: StorageConnection) => {
    const rootLabel = conn.provider === 'gdrive' ? 'Google Drive' : 'OneDrive';
    setPickerConn(conn);
    setBreadcrumbs([{ id: null, name: rootLabel, path: '' }]);
    setPickedFolders(conn.selected_folders || []);
    setFolderQuery('');
    setNewRemoteFolderName('');
    loadRemoteFolders(conn, null, '');
  };

  const startIncrementalOAuth = async (provider: OAuthProvider) => {
    setConnectingProvider(provider);
    setOauthBannerError(null);
    try {
      const res = await apiFetch<{ auth_url: string }>(`/api/storage/${provider}/connect`, {
        method: 'POST',
      });
      setConfirmProvider(null);
      window.location.href = res.auth_url;
    } catch (e) {
      setOauthBannerError(
        e instanceof Error
          ? e.message
          : 'OAuth credentials not set yet. Configure GOOGLE_CLIENT_ID / MICROSOFT_CLIENT_ID or use Advanced / Manual API.',
      );
      setConfirmProvider(null);
    } finally {
      setConnectingProvider(null);
    }
  };

  const togglePickedFolder = (folder: RemoteFolderItem) => {
    const crumbPath = breadcrumbs
      .slice(1)
      .map((b) => b.name)
      .concat(folder.name)
      .join('/');
    const fullPath = `/${crumbPath}`;
    setPickedFolders((prev) => {
      const exists = prev.some((f) => f.id === folder.id);
      if (exists) return prev.filter((f) => f.id !== folder.id);
      return [...prev, { id: folder.id, name: folder.name, path: fullPath }];
    });
  };

  const enterSubfolder = (folder: RemoteFolderItem) => {
    if (!pickerConn) return;
    const nextPath = [...breadcrumbs.slice(1).map((b) => b.name), folder.name].join('/');
    const nextCrumbs = [...breadcrumbs, { id: folder.id, name: folder.name, path: nextPath }];
    setBreadcrumbs(nextCrumbs);
    setFolderQuery('');
    loadRemoteFolders(pickerConn, folder.id, nextPath);
  };

  const jumpBreadcrumb = (idx: number) => {
    if (!pickerConn) return;
    const nextCrumbs = breadcrumbs.slice(0, idx + 1);
    const target = nextCrumbs[nextCrumbs.length - 1];
    setBreadcrumbs(nextCrumbs);
    setFolderQuery('');
    loadRemoteFolders(pickerConn, target.id, target.path);
  };

  const createRemoteSubfolder = async () => {
    if (!pickerConn || !newRemoteFolderName.trim()) return;
    const current = breadcrumbs[breadcrumbs.length - 1];
    setCreatingRemoteFolder(true);
    try {
      const res = await apiFetch<{ folder: RemoteFolderItem }>(
        `/api/storage/${pickerConn.provider}/folders/create`,
        {
          method: 'POST',
          body: JSON.stringify({
            connection_id: pickerConn.id,
            parent_id: current.id,
            name: newRemoteFolderName.trim(),
          }),
        },
      );
      setNewRemoteFolderName('');
      await loadRemoteFolders(pickerConn, current.id, current.path);
      togglePickedFolder(res.folder);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed creating folder');
    } finally {
      setCreatingRemoteFolder(false);
    }
  };

  const savePickedFolders = async () => {
    if (!pickerConn) return;
    setSavingPicker(true);
    try {
      await apiFetch(`/api/storage/${pickerConn.provider}/folders/select`, {
        method: 'POST',
        body: JSON.stringify({
          connection_id: pickerConn.id,
          selected_folders: pickedFolders,
          default_folder_id: pickedFolders[0]?.id || null,
        }),
      });
      setPickerConn(null);
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed saving selected folders');
    } finally {
      setSavingPicker(false);
    }
  };

  const disconnectOAuth = async (conn: StorageConnection) => {
    if (!confirm(`Disconnect ${conn.account_email}? Existing cloud photos stay untouched.`)) return;
    await apiFetch(`/api/storage/connections/${conn.id}`, { method: 'DELETE' });
    await load();
  };

  const filteredRemoteFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return remoteFolders;
    return remoteFolders.filter((f) => f.name.toLowerCase().includes(q));
  }, [remoteFolders, folderQuery]);

  // Manual targets + File Explorer handlers
  const handlePickExplorerFolder = async () => {
    setExplorerError(null);
    try {
      await pickAndSaveExplorerFolder();
      const updated = await listExplorerFolders();
      setExplorerFolders(updated);
      setModalOpen(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setExplorerError(err instanceof Error ? err.message : 'Unable to open File Explorer folder picker');
    }
  };

  const handleTestExplorer = async (folder: SavedExplorerFolder) => {
    setExplorerError(null);
    try {
      const ok = await ensureReadWritePermission(folder.handle);
      alert(ok ? `Folder "${folder.name}" ready in File Explorer.` : 'Permission not granted.');
    } catch (err) {
      setExplorerError(err instanceof Error ? err.message : 'Folder check failed');
    }
  };

  const openNew = (k: StorageKind) => {
    setEditingId(null);
    setName('');
    setKind(k);
    setIsDefault(targets.length === 0);
    setGdMode('service_account');
    setGdSaJson('');
    setGdClientId('');
    setGdClientSecret('');
    setGdRefreshToken('');
    setGdFolderId('');
    setOdClientId('');
    setOdTenantId('common');
    setOdClientSecret('');
    setOdRefreshToken('');
    setOdRootFolderId('');
    setTgBotToken('');
    setTgChatId('');
    setTgTopicThreadId('');
    setTgApiBaseUrl('');
    setTgDetectedChats([]);
    setTestResult(null);
    setModalOpen(true);
  };

  const payload = () => {
    if (kind === 'supabase') return { kind: 'supabase' };
    if (kind === 'telegram') {
      return {
        kind: 'telegram',
        bot_token: tgBotToken,
        chat_id: tgChatId,
        topic_thread_id: tgTopicThreadId,
        api_base_url: tgApiBaseUrl,
      };
    }
    if (kind === 'gdrive') {
      return {
        kind: 'gdrive',
        auth_mode: gdMode,
        service_account_json: gdSaJson,
        client_id: gdClientId,
        client_secret: gdClientSecret,
        refresh_token: gdRefreshToken,
        parent_folder_id: gdFolderId,
      };
    }
    return {
      kind: 'onedrive_graph',
      client_id: odClientId,
      tenant_id: odTenantId,
      client_secret: odClientSecret,
      refresh_token: odRefreshToken,
      root_folder_id: odRootFolderId,
    };
  };

  const detectTelegramChats = async () => {
    setDetectingTg(true);
    setTestResult(null);
    try {
      const res = await apiFetch<{ bot_username: string; chats: DetectedTelegramChat[] }>(
        '/api/admin/storage/telegram/chats',
        {
          method: 'POST',
          body: JSON.stringify({
            target_id: editingId,
            bot_token: tgBotToken || null,
            api_base_url: tgApiBaseUrl || null,
          }),
        },
      );
      setTgDetectedChats(res.chats);
      if (res.chats.length === 0) {
        setTestResult({
          ok: true,
          message: `Bot @${res.bot_username} verified, but no recent messages found. Send a message in your target group/channel or paste the Chat ID.`,
        });
      }
    } catch (e) {
      setTestResult({
        ok: false,
        message: e instanceof Error ? e.message : 'Failed detecting Telegram chats',
      });
    } finally {
      setDetectingTg(false);
    }
  };

  const testInline = async () => {
    if (kind === 'explorer') return;
    setTesting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/storage/test-inline', {
        method: 'POST',
        body: JSON.stringify(payload()),
      });
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'explorer') {
      await handlePickExplorerFolder();
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/admin/storage', {
        method: 'POST',
        body: JSON.stringify({ id: editingId, name, is_default: isDefault, config: payload() }),
      });
      setModalOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const testSaved = async (id: string) => {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/admin/storage/${id}/test`, { method: 'POST' });
    alert(`${res.ok ? 'Connected' : 'Error'}: ${res.message}`);
  };

  const del = async (id: string) => {
    if (!confirm('Remove storage target?')) return;
    await apiFetch(`/api/admin/storage/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em]">Storage</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Connect Google Drive or OneDrive folders via OAuth, or configure File Explorer &amp; manual API targets.
          </p>
        </div>
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: 'oauth', label: 'Cloud OAuth' },
            { value: 'manual', label: 'Advanced / Manual API' },
          ]}
        />
      </div>

      {oauthBannerError && (
        <GlassCard className="p-4 border-rose-500/25 bg-rose-500/8 text-xs sm:text-sm text-rose-800 flex items-center justify-between gap-3">
          <span>{oauthBannerError}</span>
          <button
            type="button"
            onClick={() => setOauthBannerError(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </GlassCard>
      )}

      {tab === 'oauth' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <GlassCard strong className="p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-[16px] bg-blue-500/12 text-[#007AFF] flex items-center justify-center shrink-0">
                  <Cloud className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold text-base tracking-[-0.02em]">Google Drive</h2>
                  <p className="text-xs text-slate-500 truncate">
                    {oauthConfigured.gdrive ? 'Browse & grant folder access' : 'Set GOOGLE_CLIENT_ID in Vercel env'}
                  </p>
                </div>
              </div>
              <PillButton onClick={() => setConfirmProvider('gdrive')} className="!h-11 px-4 text-xs shrink-0">
                GDrive
              </PillButton>
            </GlassCard>

            <GlassCard strong className="p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-[16px] bg-sky-500/12 text-sky-600 flex items-center justify-center shrink-0">
                  <HardDrive className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold text-base tracking-[-0.02em]">OneDrive</h2>
                  <p className="text-xs text-slate-500 truncate">
                    {oauthConfigured.onedrive ? 'Personal or work/school folders' : 'Set MICROSOFT_CLIENT_ID in Vercel env'}
                  </p>
                </div>
              </div>
              <PillButton onClick={() => setConfirmProvider('onedrive')} className="!h-11 px-4 text-xs shrink-0">
                OneDrive
              </PillButton>
            </GlassCard>
          </div>

          {connections.length === 0 ? (
            <GlassCard className="p-10 text-center space-y-2.5">
              <FolderCheck className="w-10 h-10 text-[#007AFF] mx-auto" />
              <h3 className="text-base font-semibold">No OAuth Drives Connected</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Click GDrive or OneDrive above to grant read/write folder access, or use Advanced / Manual API for File Explorer folders, Service Account JSON, or Supabase.
              </p>
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {connections.map((conn) => (
                <GlassCard key={conn.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-base truncate">{conn.account_email}</span>
                          <StatusBadge tone="blue">
                            {conn.provider === 'gdrive' ? 'Google Drive' : 'OneDrive'}
                          </StatusBadge>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {conn.selected_folders.length} approved{' '}
                          {conn.selected_folders.length === 1 ? 'folder' : 'folders'}
                        </p>
                      </div>
                      <StatusBadge tone={conn.has_token ? 'success' : 'warning'}>
                        {conn.has_token ? 'Connected' : 'Reconnect'}
                      </StatusBadge>
                    </div>

                    {conn.selected_folders.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {conn.selected_folders.map((f) => (
                          <span
                            key={f.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/80 border border-slate-900/8 text-xs font-medium text-[#0B1220]"
                          >
                            <Folder className="w-3 h-3 text-[#007AFF]" />
                            <span>{f.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-900/6">
                    <PillButton
                      variant="secondary"
                      onClick={() => openFolderPicker(conn)}
                      className="!h-10 text-xs flex-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Re-sync Folders</span>
                    </PillButton>
                    <IconPillButton title="Disconnect" tone="danger" onClick={() => disconnectOAuth(conn)}>
                      <Link2Off className="w-4 h-4" />
                    </IconPillButton>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex justify-end">
            <PillButton onClick={() => openNew('gdrive')}>
              <Plus className="w-4 h-4" />
              <span>Add Manual Target</span>
            </PillButton>
          </div>

          {explorerError && (
            <GlassCard className="p-4 text-xs text-rose-700 border-rose-500/20">{explorerError}</GlassCard>
          )}

          {/* Windows File Explorer Folders */}
          <GlassCard className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.015em]">File Explorer Folders</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pick any existing folder directly from File Explorer.
                </p>
              </div>
              <PillButton
                variant="secondary"
                onClick={handlePickExplorerFolder}
                disabled={!explorerSupported}
                className="!h-10 text-xs shrink-0"
              >
                <FolderOpen className="w-4 h-4 text-[#007AFF]" />
                <span>Browse File Explorer</span>
              </PillButton>
            </div>

            {!explorerSupported ? (
              <p className="text-xs text-amber-700">
                Use Chrome or Microsoft Edge to open the native Windows File Explorer folder picker.
              </p>
            ) : explorerFolders.length === 0 ? (
              <div className="p-4 rounded-[18px] bg-white/55 border border-slate-900/5 text-xs text-slate-500">
                No File Explorer folder selected yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {explorerFolders.map((f) => (
                  <div
                    key={f.id}
                    className="p-4 rounded-[20px] bg-white/70 border border-slate-900/6 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderOpen className="w-4 h-4 text-[#007AFF] shrink-0" />
                      <span className="font-semibold text-sm truncate">{f.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <IconPillButton title="Verify Folder Access" onClick={() => handleTestExplorer(f)}>
                        <PlugZap className="w-3.5 h-3.5" />
                      </IconPillButton>
                      <IconPillButton
                        title="Disconnect Folder (keeps all files)"
                        tone="danger"
                        onClick={async () => {
                          await removeExplorerFolder(f.id);
                          setExplorerFolders(await listExplorerFolders());
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconPillButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          {/* Manual Cloud Storage Targets */}
          {loading ? (
            <GlassCard className="p-8 text-center text-sm text-slate-500">Loading...</GlassCard>
          ) : targets.length === 0 ? (
            <GlassCard className="p-10 text-center space-y-4">
              <HardDrive className="w-10 h-10 text-[#007AFF] mx-auto" />
              <h2 className="text-lg font-semibold">Default Supabase Storage</h2>
              <div className="flex flex-wrap justify-center gap-2.5">
                <PillButton onClick={() => openNew('telegram')}>Telegram Chat Storage</PillButton>
                <PillButton variant="secondary" onClick={() => openNew('gdrive')}>
                  Manual Google Drive API
                </PillButton>
                <PillButton variant="secondary" onClick={() => openNew('onedrive_graph')}>
                  Manual OneDrive Cloud
                </PillButton>
              </div>
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {targets.map((t) => (
                <GlassCard key={t.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-semibold tracking-[-0.02em] truncate">{t.name}</h3>
                        {t.is_default && (
                          <StatusBadge tone="blue">
                            <Star className="w-3 h-3" /> Default
                          </StatusBadge>
                        )}
                      </div>
                      <p className="text-xs font-mono-code text-slate-500 mt-0.5 truncate">
                        {t.kind === 'telegram' ? `Telegram Chat · ${String(t.summary.chat_id || '')}` : t.kind}
                      </p>
                    </div>
                    <StatusBadge tone={t.summary.has_credentials ? 'success' : 'warning'}>
                      {t.summary.has_credentials ? 'Ready' : 'Setup'}
                    </StatusBadge>
                  </div>
                  <div className="flex gap-2 pt-3 border-t border-slate-900/6">
                    <PillButton variant="secondary" onClick={() => testSaved(t.id)} className="!h-10 text-xs flex-1">
                      <PlugZap className="w-3.5 h-3.5" /> Test
                    </PillButton>
                    <IconPillButton title="Delete" tone="danger" onClick={() => del(t.id)}>
                      <Trash2 className="w-4 h-4" />
                    </IconPillButton>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal Before Incremental OAuth */}
      <GlassModal
        open={!!confirmProvider}
        title={confirmProvider === 'gdrive' ? 'Connect Google Drive' : 'Connect OneDrive'}
        onClose={() => setConfirmProvider(null)}
        maxWidth="max-w-md"
      >
        {confirmProvider && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 leading-relaxed">
              Connect your {confirmProvider === 'gdrive' ? 'Google Drive' : 'OneDrive'}? Picpool will request permission to list your folders so you can select where event photos are stored.
            </p>
            <div className="flex justify-end gap-2">
              <PillButton variant="secondary" onClick={() => setConfirmProvider(null)}>
                Cancel
              </PillButton>
              <PillButton
                disabled={connectingProvider === confirmProvider}
                onClick={() => startIncrementalOAuth(confirmProvider)}
              >
                {connectingProvider === confirmProvider ? 'Redirecting...' : 'Fetch My Folders'}
              </PillButton>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Interactive Cloud Folder Picker Modal */}
      <GlassModal
        open={!!pickerConn}
        title={
          pickerConn
            ? `Select ${pickerConn.provider === 'gdrive' ? 'Google Drive' : 'OneDrive'} Folders`
            : ''
        }
        onClose={() => setPickerConn(null)}
        maxWidth="max-w-2xl"
      >
        {pickerConn && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>Account: <strong className="text-[#0B1220]">{pickerConn.account_email}</strong></span>
              <span className="font-semibold text-[#007AFF]">{pickedFolders.length} selected</span>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-2 rounded-[14px] bg-white/75 border border-slate-900/8 text-xs">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.id || 'root'}-${idx}`}>
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                  <button
                    type="button"
                    onClick={() => jumpBreadcrumb(idx)}
                    className="px-2 py-1 rounded-full hover:bg-slate-900/6 font-semibold text-[#0B1220] cursor-pointer"
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={folderQuery}
                onChange={(e) => setFolderQuery(e.target.value)}
                placeholder="Filter folders..."
                className="ios-input w-full h-10 pl-10 pr-4 rounded-full text-xs"
              />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {loadingFolders ? (
                <div className="p-6 text-center text-xs text-slate-500">Fetching folders...</div>
              ) : filteredRemoteFolders.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No folders found in this directory.</div>
              ) : (
                filteredRemoteFolders.map((folder) => {
                  const selected = pickedFolders.some((f) => f.id === folder.id);
                  return (
                    <div
                      key={folder.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] border transition-colors ${
                        selected
                          ? 'bg-[#007AFF]/10 border-[#007AFF]/35'
                          : 'bg-white/75 border-slate-900/6 hover:bg-white'
                      }`}
                    >
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer py-0.5">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => togglePickedFolder(folder)}
                          className="w-4 h-4 accent-[#007AFF] shrink-0"
                        />
                        <Folder className="w-4 h-4 text-[#007AFF] shrink-0" />
                        <span className="text-sm font-medium truncate">{folder.name}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => enterSubfolder(folder)}
                        className="px-2.5 py-1 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-900/6 flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <span>Open</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newRemoteFolderName}
                onChange={(e) => setNewRemoteFolderName(e.target.value)}
                placeholder="New cloud folder name..."
                className="ios-input flex-1 h-10 px-4 rounded-full text-xs"
              />
              <PillButton
                variant="secondary"
                disabled={creatingRemoteFolder || !newRemoteFolderName.trim()}
                onClick={createRemoteSubfolder}
                className="!h-10 text-xs"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{creatingRemoteFolder ? 'Creating...' : '+ New Folder'}</span>
              </PillButton>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-900/8">
              <PillButton variant="secondary" onClick={() => setPickerConn(null)}>
                Cancel
              </PillButton>
              <PillButton disabled={savingPicker} onClick={savePickedFolders}>
                <Check className="w-4 h-4" />
                <span>{savingPicker ? 'Saving...' : 'Save Selected Folders'}</span>
              </PillButton>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Manual Storage Modal (preserved) */}
      <GlassModal open={modalOpen} title="Add Storage" onClose={() => setModalOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={save} className="space-y-4">
          {kind !== 'explorer' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="ios-input h-11 px-4 rounded-[14px] text-sm" />
              <label className="flex items-center gap-2.5 text-sm cursor-pointer px-2">
                <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="w-4 h-4 accent-[#007AFF]" />
                <span>Default target</span>
              </label>
            </div>
          )}

          <SegmentedControl
            value={kind}
            onChange={setKind}
            options={[
              { value: 'explorer', label: 'File Explorer Folders' },
              { value: 'telegram', label: 'Telegram Chat' },
              { value: 'gdrive', label: 'Google Drive' },
              { value: 'onedrive_graph', label: 'OneDrive Cloud' },
              { value: 'supabase', label: 'Supabase' },
            ]}
          />

          {kind === 'telegram' && (
            <div className="space-y-3 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <p className="text-xs text-slate-600">
                Store lossless photos/files inside a Telegram Group, Channel, or Forum Topic (add your bot as admin). Create one storage target per chat.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  required={!editingId}
                  value={tgBotToken}
                  onChange={(e) => setTgBotToken(e.target.value)}
                  placeholder="Bot Token from @BotFather"
                  className="ios-input flex-1 h-10 px-3.5 rounded-[14px] text-xs font-mono-code"
                />
                <PillButton
                  variant="secondary"
                  onClick={detectTelegramChats}
                  disabled={detectingTg}
                  className="!h-10 text-xs shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{detectingTg ? 'Scanning...' : 'Detect Chats'}</span>
                </PillButton>
              </div>
              {tgDetectedChats.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tgDetectedChats.map((c) => (
                    <button
                      key={c.chat_id}
                      type="button"
                      onClick={() => {
                        setTgChatId(c.chat_id);
                        if (!name.trim()) setName(`Telegram · ${c.title}`);
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        tgChatId === c.chat_id
                          ? 'bg-[#007AFF] text-white border-[#007AFF]'
                          : 'bg-white/85 text-[#0B1220] border-slate-900/10'
                      }`}
                    >
                      {c.title} ({c.chat_id})
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="Chat ID (-100... or @channel)"
                  className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code"
                />
                <input
                  type="text"
                  value={tgTopicThreadId}
                  onChange={(e) => setTgTopicThreadId(e.target.value)}
                  placeholder="Topic Thread ID (optional)"
                  className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code"
                />
              </div>
              <input
                type="text"
                value={tgApiBaseUrl}
                onChange={(e) => setTgApiBaseUrl(e.target.value)}
                placeholder="Custom Bot API URL (optional, default https://api.telegram.org)"
                className="ios-input w-full h-10 px-3.5 rounded-[14px] text-xs font-mono-code"
              />
            </div>
          )}

          {kind === 'explorer' && (
            <div className="p-5 rounded-[20px] bg-white/60 border border-slate-900/5 text-center space-y-3">
              <FolderOpen className="w-9 h-9 text-[#007AFF] mx-auto" />
              <p className="text-xs text-slate-600">
                Pick any existing folder directly from File Explorer.
              </p>
              <PillButton onClick={handlePickExplorerFolder} disabled={!explorerSupported}>
                <FolderOpen className="w-4 h-4" /> Open File Explorer
              </PillButton>
            </div>
          )}

          {kind === 'gdrive' && (
            <div className="space-y-3 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <SegmentedControl
                value={gdMode}
                onChange={setGdMode}
                options={[
                  { value: 'service_account', label: 'Service Account JSON' },
                  { value: 'oauth', label: 'OAuth 2.0' },
                ]}
              />
              <input type="text" required value={gdFolderId} onChange={(e) => setGdFolderId(e.target.value)} placeholder="Google Drive Folder URL or ID" className="ios-input w-full h-11 px-4 rounded-[14px] text-sm font-mono-code" />
              {gdMode === 'service_account' ? (
                <textarea rows={5} value={gdSaJson} onChange={(e) => setGdSaJson(e.target.value)} placeholder='Paste Service Account JSON' className="ios-input w-full p-3.5 rounded-[14px] text-xs font-mono-code" />
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input type="text" value={gdClientId} onChange={(e) => setGdClientId(e.target.value)} placeholder="Client ID" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                    <input type="password" value={gdClientSecret} onChange={(e) => setGdClientSecret(e.target.value)} placeholder="Client Secret" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                  </div>
                  <input type="password" value={gdRefreshToken} onChange={(e) => setGdRefreshToken(e.target.value)} placeholder="Refresh Token" className="ios-input w-full h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                </div>
              )}
            </div>
          )}

          {kind === 'onedrive_graph' && (
            <div className="space-y-2.5 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input type="text" required value={odClientId} onChange={(e) => setOdClientId(e.target.value)} placeholder="Client ID" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                <input type="text" value={odTenantId} onChange={(e) => setOdTenantId(e.target.value)} placeholder="Tenant ID (common)" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                <input type="password" value={odClientSecret} onChange={(e) => setOdClientSecret(e.target.value)} placeholder="Client Secret" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                <input type="text" value={odRootFolderId} onChange={(e) => setOdRootFolderId(e.target.value)} placeholder="Folder ID (blank = root)" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              </div>
              <input type="password" value={odRefreshToken} onChange={(e) => setOdRefreshToken(e.target.value)} placeholder="Refresh Token" className="ios-input w-full h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
            </div>
          )}

          {testResult && (
            <div className={`p-3 rounded-[14px] text-xs flex items-start gap-2 ${testResult.ok ? 'bg-emerald-500/10 text-emerald-800' : 'bg-rose-500/10 text-rose-800'}`}>
              {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
              <span>{testResult.message}</span>
            </div>
          )}

          {kind !== 'explorer' && (
            <div className="flex justify-between gap-2 pt-2">
              <PillButton variant="secondary" onClick={testInline} disabled={testing}>
                <Database className="w-4 h-4" /> {testing ? 'Testing...' : 'Test'}
              </PillButton>
              <div className="flex gap-2">
                <PillButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PillButton>
                <PillButton type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save'}</PillButton>
              </div>
            </div>
          )}
        </form>
      </GlassModal>
    </div>
  );
}
