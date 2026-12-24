import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Database,
  Folder,
  FolderCheck,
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
  ConnectionTestResult,
  DetectedTelegramChat,
  FsBrowseResponse,
  RemoteFolderItem,
  SelectedFolder,
  StorageConnection,
  StorageConnectionsResponse,
  StorageTarget,
  apiFetch,
} from '../lib/api';
import {
  GlassCard,
  GlassModal,
  IconPillButton,
  PillButton,
  SegmentedControl,
  StatusBadge,
} from '../components/GlassUI';

type StorageKind = 'local_onedrive' | 'gdrive' | 'onedrive_graph' | 's3' | 'telegram';
type PageTab = 'oauth' | 'manual';
type OAuthProvider = 'gdrive' | 'onedrive';

export default function StoragePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<PageTab>('oauth');

  // OAuth Connected Drives state
  const [connections, setConnections] = useState<StorageConnection[]>([]);
  const [oauthConfigured, setOauthConfigured] = useState<{ gdrive: boolean; onedrive: boolean }>({
    gdrive: false,
    onedrive: false,
  });
  const [oauthBannerError, setOauthBannerError] = useState<string | null>(null);
  const [confirmProvider, setConfirmProvider] = useState<OAuthProvider | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<OAuthProvider | null>(null);

  // Interactive Cloud Folder Picker state
  const [pickerConn, setPickerConn] = useState<StorageConnection | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string; path: string }[]>([
    { id: null, name: 'My Drive', path: '/' },
  ]);
  const [remoteFolders, setRemoteFolders] = useState<RemoteFolderItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderQuery, setFolderQuery] = useState('');
  const [pickedFolders, setPickedFolders] = useState<SelectedFolder[]>([]);
  const [newRemoteFolderName, setNewRemoteFolderName] = useState('');
  const [creatingRemoteFolder, setCreatingRemoteFolder] = useState(false);
  const [savingPicker, setSavingPicker] = useState(false);

  // Manual / Advanced API targets state
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<StorageKind>('local_onedrive');
  const [isDefault, setIsDefault] = useState(true);

  const [rootPath, setRootPath] = useState('');
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browseData, setBrowseData] = useState<FsBrowseResponse | null>(null);
  const [newFolderName, setNewFolderName] = useState('');

  const [odClientId, setOdClientId] = useState('');
  const [odTenantId, setOdTenantId] = useState('common');
  const [odClientSecret, setOdClientSecret] = useState('');
  const [odRefreshToken, setOdRefreshToken] = useState('');
  const [odDriveUserId, setOdDriveUserId] = useState('');
  const [odRootFolderId, setOdRootFolderId] = useState('');
  const [odAuthCode, setOdAuthCode] = useState('');

  const [gdAuthMode, setGdAuthMode] = useState<'service_account' | 'oauth'>('service_account');
  const [gdSaJson, setGdSaJson] = useState('');
  const [gdClientId, setGdClientId] = useState('');
  const [gdClientSecret, setGdClientSecret] = useState('');
  const [gdRefreshToken, setGdRefreshToken] = useState('');
  const [gdParentFolderId, setGdParentFolderId] = useState('');
  const [gdAuthCode, setGdAuthCode] = useState('');

  const [s3Endpoint, setS3Endpoint] = useState('');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3Region, setS3Region] = useState('us-east-1');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [s3Prefix, setS3Prefix] = useState('');

  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgTopicThreadId, setTgTopicThreadId] = useState('');
  const [tgApiBaseUrl, setTgApiBaseUrl] = useState('');
  const [tgDetectedChats, setTgDetectedChats] = useState<DetectedTelegramChat[]>([]);
  const [detectingTg, setDetectingTg] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [stRes, oauthRes] = await Promise.all([
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
        apiFetch<StorageConnectionsResponse>('/api/storage/connections'),
      ]);
      setTargets(stRes.targets);
      setConnections(oauthRes.connections);
      setOauthConfigured(oauthRes.oauth_configured);
      return oauthRes.connections;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const err = searchParams.get('oauth_error');
    if (err) {
      setOauthBannerError(err);
    }
    const picker = searchParams.get('picker');
    const providerParam = searchParams.get('provider');
    const connIdParam = searchParams.get('connection_id');

    loadAll().then((loadedConns) => {
      if (picker === 'open' && loadedConns) {
        const match =
          loadedConns.find((c) => c.id === connIdParam) ||
          loadedConns.find((c) => c.provider === providerParam);
        if (match) {
          openFolderPicker(match);
        }
        setSearchParams({}, { replace: true });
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
      alert(e instanceof Error ? e.message : 'Failed to load remote folders');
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
          : 'OAuth is not configured on this server yet. Check .env credentials or use Advanced / Manual API.',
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
      alert(e instanceof Error ? e.message : 'Failed to create folder');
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
      await loadAll();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to save selected folders');
    } finally {
      setSavingPicker(false);
    }
  };

  const disconnectOAuth = async (conn: StorageConnection) => {
    if (!confirm(`Disconnect ${conn.account_email}? Existing files in cloud folders are untouched.`)) {
      return;
    }
    await apiFetch(`/api/storage/connections/${conn.id}`, { method: 'DELETE' });
    await loadAll();
  };

  const filteredRemoteFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return remoteFolders;
    return remoteFolders.filter((f) => f.name.toLowerCase().includes(q));
  }, [remoteFolders, folderQuery]);

  // Manual targets logic (preserved)
  const openNewModal = (initialKind: StorageKind = 'local_onedrive') => {
    setEditingId(null);
    setName('');
    setKind(initialKind);
    setIsDefault(targets.length === 0);
    setRootPath('');
    setOdClientId('');
    setOdTenantId('common');
    setOdClientSecret('');
    setOdRefreshToken('');
    setOdDriveUserId('');
    setOdRootFolderId('');
    setGdAuthMode('service_account');
    setGdSaJson('');
    setGdClientId('');
    setGdClientSecret('');
    setGdRefreshToken('');
    setGdParentFolderId('');
    setS3Endpoint('');
    setS3Bucket('');
    setS3Region('us-east-1');
    setS3AccessKey('');
    setS3SecretKey('');
    setS3Prefix('');
    setTgBotToken('');
    setTgChatId('');
    setTgTopicThreadId('');
    setTgApiBaseUrl('');
    setTgDetectedChats([]);
    setTestResult(null);
    setModalOpen(true);
  };

  const openEditModal = (t: StorageTarget) => {
    setEditingId(t.id);
    setName(t.name);
    setKind(t.kind);
    setIsDefault(t.is_default);
    const s = t.summary;
    setRootPath(String(s.root_path || ''));
    setOdClientId(String(s.client_id || ''));
    setOdTenantId(String(s.tenant_id || 'common'));
    setOdClientSecret('');
    setOdRefreshToken('');
    setOdDriveUserId(String(s.drive_user_id || ''));
    setOdRootFolderId(String(s.root_folder_id || ''));
    setGdAuthMode((s.auth_mode as 'service_account' | 'oauth') || 'service_account');
    setGdSaJson('');
    setGdClientId(String(s.client_id || ''));
    setGdClientSecret('');
    setGdRefreshToken('');
    setGdParentFolderId(String(s.parent_folder_id || ''));
    setS3Endpoint(String(s.endpoint || ''));
    setS3Bucket(String(s.bucket || ''));
    setS3Region(String(s.region || 'us-east-1'));
    setS3AccessKey('');
    setS3SecretKey('');
    setS3Prefix(String(s.prefix || ''));
    setTgBotToken('');
    setTgChatId(String(s.chat_id || ''));
    setTgTopicThreadId(String(s.topic_thread_id || ''));
    setTgApiBaseUrl(String(s.api_base_url || ''));
    setTgDetectedChats([]);
    setTestResult(null);
    setModalOpen(true);
  };

  const buildConfigPayload = () => {
    if (kind === 'local_onedrive') return { kind: 'local_onedrive', root_path: rootPath };
    if (kind === 'onedrive_graph') {
      return {
        kind: 'onedrive_graph',
        client_id: odClientId,
        tenant_id: odTenantId,
        client_secret: odClientSecret,
        refresh_token: odRefreshToken,
        drive_user_id: odDriveUserId,
        root_folder_id: odRootFolderId,
        root_folder_path: '',
      };
    }
    if (kind === 'gdrive') {
      return {
        kind: 'gdrive',
        auth_mode: gdAuthMode,
        service_account_json: gdSaJson,
        client_id: gdClientId,
        client_secret: gdClientSecret,
        refresh_token: gdRefreshToken,
        parent_folder_id: gdParentFolderId,
      };
    }
    if (kind === 'telegram') {
      return {
        kind: 'telegram',
        bot_token: tgBotToken,
        chat_id: tgChatId,
        topic_thread_id: tgTopicThreadId,
        api_base_url: tgApiBaseUrl,
      };
    }
    return {
      kind: 's3',
      endpoint: s3Endpoint,
      bucket: s3Bucket,
      region: s3Region,
      access_key: s3AccessKey,
      secret_key: s3SecretKey,
      prefix: s3Prefix,
      force_path_style: true,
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
        message: e instanceof Error ? e.message : 'Failed to detect chats',
      });
    } finally {
      setDetectingTg(false);
    }
  };

  const handleTestInline = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<ConnectionTestResult>('/api/admin/storage/test-inline', {
        method: 'POST',
        body: JSON.stringify(buildConfigPayload()),
      });
      setTestResult(res);
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Test failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleTestSaved = async (id: string) => {
    const res = await apiFetch<ConnectionTestResult>(`/api/admin/storage/${id}/test`, { method: 'POST' });
    alert(`${res.ok ? 'Connected' : 'Error'}: ${res.message}`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/storage', {
        method: 'POST',
        body: JSON.stringify({ id: editingId, name, is_default: isDefault, config: buildConfigPayload() }),
      });
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Remove this storage target?')) return;
    await apiFetch(`/api/admin/storage/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const loadBrowse = async (path?: string) => {
    const q = path ? `?path=${encodeURIComponent(path)}` : '';
    const data = await apiFetch<FsBrowseResponse>(`/api/admin/fs/browse${q}`);
    setBrowseData(data);
    setBrowserOpen(true);
  };

  const createSubfolder = async () => {
    if (!browseData || !newFolderName.trim()) return;
    const res = await apiFetch<{ path: string }>('/api/admin/fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ parent_path: browseData.current_path, folder_name: newFolderName.trim() }),
    });
    setNewFolderName('');
    await loadBrowse(res.path);
  };

  const startOneDriveOAuth = async () => {
    const redirectUri = `${window.location.origin}/admin/storage`;
    const res = await apiFetch<{ url: string }>('/api/admin/storage/onedrive/oauth-url', {
      method: 'POST',
      body: JSON.stringify({ client_id: odClientId, tenant_id: odTenantId, redirect_uri: redirectUri }),
    });
    window.open(res.url, '_blank');
  };

  const exchangeOneDriveCode = async () => {
    const redirectUri = `${window.location.origin}/admin/storage`;
    const res = await apiFetch<{ refresh_token: string }>('/api/admin/storage/onedrive/exchange', {
      method: 'POST',
      body: JSON.stringify({
        client_id: odClientId,
        tenant_id: odTenantId,
        client_secret: odClientSecret,
        code: odAuthCode,
        redirect_uri: redirectUri,
      }),
    });
    setOdRefreshToken(res.refresh_token);
    setOdAuthCode('');
  };

  const startGdriveOAuth = async () => {
    const redirectUri = `${window.location.origin}/admin/storage`;
    const res = await apiFetch<{ url: string }>('/api/admin/storage/gdrive/oauth-url', {
      method: 'POST',
      body: JSON.stringify({ client_id: gdClientId, redirect_uri: redirectUri }),
    });
    window.open(res.url, '_blank');
  };

  const exchangeGdriveCode = async () => {
    const redirectUri = `${window.location.origin}/admin/storage`;
    const res = await apiFetch<{ refresh_token: string }>('/api/admin/storage/gdrive/exchange', {
      method: 'POST',
      body: JSON.stringify({
        client_id: gdClientId,
        client_secret: gdClientSecret,
        code: gdAuthCode,
        redirect_uri: redirectUri,
      }),
    });
    setGdRefreshToken(res.refresh_token);
    setGdAuthCode('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em]">Storage</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Connect Google Drive or OneDrive folders via OAuth, or configure File Explorer & manual API targets.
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
                    {oauthConfigured.gdrive ? 'Browse & grant folder access' : 'Set GOOGLE_CLIENT_ID in .env'}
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
                    {oauthConfigured.onedrive ? 'Personal or work/school folders' : 'Set MICROSOFT_CLIENT_ID in .env'}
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
                Click GDrive or OneDrive above to grant read/write access only after confirming folder browsing, or use Advanced / Manual API for local File Explorer, Service Account JSON, or S3.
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
        <div className="space-y-4">
          <div className="flex justify-end">
            <PillButton onClick={() => openNewModal('local_onedrive')}>
              <Plus className="w-4 h-4" />
              <span>Add Manual Target</span>
            </PillButton>
          </div>

          {loading ? (
            <GlassCard className="p-8 text-center text-sm text-slate-500">Loading...</GlassCard>
          ) : targets.length === 0 ? (
            <GlassCard className="p-12 text-center space-y-4">
              <HardDrive className="w-10 h-10 text-[#007AFF] mx-auto" />
              <h2 className="text-lg font-semibold">Manual / Local File Explorer Storage</h2>
              <p className="text-xs text-slate-500">
                Pick any existing folder directly from File Explorer, or configure manual Drive JSON, OAuth keys, or S3.
              </p>
              <div className="flex flex-wrap justify-center gap-2.5">
                <PillButton onClick={() => openNewModal('local_onedrive')}>File Explorer Folders</PillButton>
                <PillButton variant="secondary" onClick={() => openNewModal('telegram')}>
                  Telegram Chat Storage
                </PillButton>
                <PillButton variant="secondary" onClick={() => openNewModal('gdrive')}>
                  Manual Google Drive API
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
                        {t.kind === 'local_onedrive'
                          ? String(t.summary.root_path || '')
                          : t.kind === 'gdrive'
                            ? `Google Drive · ${String(t.summary.parent_folder_id || '')}`
                            : t.kind === 'telegram'
                              ? `Telegram Chat · ${String(t.summary.chat_id || '')}`
                              : t.kind}
                      </p>
                    </div>
                    <StatusBadge tone={t.summary.has_credentials ? 'success' : 'warning'}>
                      {t.summary.has_credentials ? 'Ready' : 'Setup'}
                    </StatusBadge>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-900/6">
                    <PillButton variant="secondary" onClick={() => handleTestSaved(t.id)} className="!h-10 text-xs flex-1">
                      <PlugZap className="w-3.5 h-3.5" />
                      <span>Test</span>
                    </PillButton>
                    <PillButton variant="secondary" onClick={() => openEditModal(t)} className="!h-10 text-xs">
                      Edit
                    </PillButton>
                    <IconPillButton title="Delete" tone="danger" onClick={() => handleDelete(t.id)}>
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

            {/* Breadcrumbs */}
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

            {/* Search */}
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

            {/* Folder list with multi-select checkboxes & drill-down */}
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

            {/* + New Folder */}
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

      {/* Manual / Advanced Target Modal (preserved) */}
      <GlassModal
        open={modalOpen}
        title={editingId ? 'Edit Storage' : 'Add Storage'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name (e.g. Events Folder)"
              className="ios-input h-11 px-4 rounded-[14px] text-sm"
            />
            <label className="flex items-center gap-2.5 text-sm cursor-pointer px-2">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Default target</span>
            </label>
          </div>

          <SegmentedControl
            value={kind}
            onChange={(v) => {
              setKind(v);
              setTestResult(null);
            }}
            options={[
              { value: 'local_onedrive', label: 'File Explorer Folders' },
              { value: 'telegram', label: 'Telegram Chat' },
              { value: 'gdrive', label: 'Google Drive' },
              { value: 'onedrive_graph', label: 'OneDrive Cloud' },
              { value: 's3', label: 'S3' },
            ]}
          />

          {kind === 'local_onedrive' && (
            <div className="space-y-2 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <p className="text-xs text-slate-600">Pick any existing folder directly from File Explorer.</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={rootPath}
                  onChange={(e) => setRootPath(e.target.value)}
                  placeholder="C:\Users\You\OneDrive\Events"
                  className="ios-input flex-1 h-11 px-4 rounded-[14px] text-sm font-mono-code"
                />
                <PillButton variant="secondary" onClick={() => loadBrowse(rootPath || undefined)}>
                  <Folder className="w-4 h-4" />
                  <span>Browse</span>
                </PillButton>
              </div>
            </div>
          )}

          {kind === 'gdrive' && (
            <div className="space-y-3 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <SegmentedControl
                value={gdAuthMode}
                onChange={setGdAuthMode}
                options={[
                  { value: 'service_account', label: 'Service Account JSON' },
                  { value: 'oauth', label: 'OAuth 2.0' },
                ]}
              />
              <input
                type="text"
                required
                value={gdParentFolderId}
                onChange={(e) => setGdParentFolderId(e.target.value)}
                placeholder="Google Drive Folder URL or ID"
                className="ios-input w-full h-11 px-4 rounded-[14px] text-sm font-mono-code"
              />
              {gdAuthMode === 'service_account' ? (
                <textarea
                  rows={5}
                  value={gdSaJson}
                  onChange={(e) => setGdSaJson(e.target.value)}
                  placeholder={editingId ? 'Service Account JSON (blank = keep)' : 'Paste Service Account JSON'}
                  className="ios-input w-full p-3.5 rounded-[14px] text-xs font-mono-code"
                />
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input type="text" value={gdClientId} onChange={(e) => setGdClientId(e.target.value)} placeholder="Client ID" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                    <input type="password" value={gdClientSecret} onChange={(e) => setGdClientSecret(e.target.value)} placeholder="Client Secret" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                  </div>
                  <input type="password" value={gdRefreshToken} onChange={(e) => setGdRefreshToken(e.target.value)} placeholder="Refresh Token" className="ios-input w-full h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
                  <div className="flex flex-wrap gap-2 items-center">
                    <PillButton variant="secondary" onClick={startGdriveOAuth} className="!h-9 text-xs">
                      <Cloud className="w-3.5 h-3.5" /> Authorize
                    </PillButton>
                    <input type="text" value={gdAuthCode} onChange={(e) => setGdAuthCode(e.target.value)} placeholder="Auth code" className="ios-input flex-1 h-9 px-3 rounded-full text-xs font-mono-code" />
                    <PillButton variant="secondary" onClick={exchangeGdriveCode} className="!h-9 text-xs">Exchange</PillButton>
                  </div>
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
              <input type="text" value={odDriveUserId} onChange={(e) => setOdDriveUserId(e.target.value)} placeholder="User ID (app-only optional)" className="ios-input w-full h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              <div className="flex flex-wrap gap-2 items-center">
                <PillButton variant="secondary" onClick={startOneDriveOAuth} className="!h-9 text-xs">Sign In</PillButton>
                <input type="text" value={odAuthCode} onChange={(e) => setOdAuthCode(e.target.value)} placeholder="Auth code" className="ios-input flex-1 h-9 px-3 rounded-full text-xs font-mono-code" />
                <PillButton variant="secondary" onClick={exchangeOneDriveCode} className="!h-9 text-xs">Exchange</PillButton>
              </div>
            </div>
          )}

          {kind === 'telegram' && (
            <div className="space-y-3 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <p className="text-xs text-slate-600">
                Store lossless photos/files inside a Telegram Group, Channel, or Forum Topic (add your bot as admin). Create multiple targets for different chats.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  required={!editingId}
                  value={tgBotToken}
                  onChange={(e) => setTgBotToken(e.target.value)}
                  placeholder={editingId ? 'Bot Token (blank = keep)' : 'Bot Token from @BotFather'}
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

          {kind === 's3' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
              <input type="text" value={s3Endpoint} onChange={(e) => setS3Endpoint(e.target.value)} placeholder="Endpoint URL" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code sm:col-span-2" />
              <input type="text" required value={s3Bucket} onChange={(e) => setS3Bucket(e.target.value)} placeholder="Bucket" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              <input type="text" value={s3Region} onChange={(e) => setS3Region(e.target.value)} placeholder="Region" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              <input type="text" required value={s3AccessKey} onChange={(e) => setS3AccessKey(e.target.value)} placeholder="Access Key" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              <input type="password" value={s3SecretKey} onChange={(e) => setS3SecretKey(e.target.value)} placeholder="Secret Key" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code" />
              <input type="text" value={s3Prefix} onChange={(e) => setS3Prefix(e.target.value)} placeholder="Prefix (optional)" className="ios-input h-10 px-3.5 rounded-[14px] text-xs font-mono-code sm:col-span-2" />
            </div>
          )}

          {testResult && (
            <div className={`p-3 rounded-[14px] text-xs flex items-start gap-2 ${testResult.ok ? 'bg-emerald-500/10 text-emerald-800' : 'bg-rose-500/10 text-rose-800'}`}>
              {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex justify-between gap-2 pt-2">
            <PillButton variant="secondary" onClick={handleTestInline} disabled={testing}>
              <Database className="w-4 h-4" />
              <span>{testing ? 'Testing...' : 'Test'}</span>
            </PillButton>
            <div className="flex gap-2">
              <PillButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</PillButton>
              <PillButton type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save'}</PillButton>
            </div>
          </div>
        </form>
      </GlassModal>

      {/* File Explorer Browser Modal (preserved) */}
      <GlassModal open={browserOpen} title="Choose Folder" onClose={() => setBrowserOpen(false)}>
        {browseData && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {browseData.shortcuts.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  onClick={() => loadBrowse(s.path)}
                  className="px-3 py-1.5 rounded-full bg-white/85 border border-slate-900/8 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Folder className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-[14px] bg-white/75 border border-slate-900/8">
              <span className="text-xs font-mono-code truncate">{browseData.current_path}</span>
              {browseData.parent_path && (
                <button type="button" onClick={() => loadBrowse(browseData.parent_path || undefined)} className="px-3 py-1 rounded-full bg-slate-900/6 text-xs font-semibold cursor-pointer">
                  Up
                </button>
              )}
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1">
              {browseData.directories.map((d) => (
                <button
                  key={d.path}
                  type="button"
                  onClick={() => loadBrowse(d.path)}
                  className="w-full text-left px-3 py-2 rounded-[12px] hover:bg-white/85 flex items-center gap-2 text-sm cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-[#007AFF]" />
                  <span className="truncate">{d.name}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New subfolder"
                className="ios-input flex-1 h-10 px-3.5 rounded-full text-xs"
              />
              <PillButton variant="secondary" onClick={createSubfolder} className="!h-10 text-xs">
                <FolderPlus className="w-3.5 h-3.5" /> Create
              </PillButton>
            </div>
            <div className="flex justify-end gap-2">
              <PillButton variant="secondary" onClick={() => setBrowserOpen(false)}>Cancel</PillButton>
              <PillButton
                onClick={() => {
                  setRootPath(browseData.current_path);
                  setBrowserOpen(false);
                }}
              >
                Use Folder
              </PillButton>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
