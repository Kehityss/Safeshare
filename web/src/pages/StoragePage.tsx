import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  Folder,
  FolderPlus,
  HardDrive,
  KeyRound,
  PlugZap,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ConnectionTestResult,
  FsBrowseResponse,
  StorageTarget,
  apiFetch,
} from '../lib/api';
import {
  GlassCard,
  GlassModal,
  PillButton,
  SegmentedControl,
  StatusBadge,
} from '../components/GlassUI';

type StorageKind = 'local_onedrive' | 'onedrive_graph' | 'gdrive' | 's3';

export default function StoragePage() {
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<StorageKind>('local_onedrive');
  const [isDefault, setIsDefault] = useState(true);

  // Local / OneDrive Sync Folder
  const [rootPath, setRootPath] = useState('');
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browseData, setBrowseData] = useState<FsBrowseResponse | null>(null);
  const [newFolderName, setNewFolderName] = useState('');

  // OneDrive Cloud (Microsoft Graph)
  const [odClientId, setOdClientId] = useState('');
  const [odTenantId, setOdTenantId] = useState('common');
  const [odClientSecret, setOdClientSecret] = useState('');
  const [odRefreshToken, setOdRefreshToken] = useState('');
  const [odDriveUserId, setOdDriveUserId] = useState('');
  const [odRootFolderId, setOdRootFolderId] = useState('');
  const [odAuthCode, setOdAuthCode] = useState('');

  // Google Drive API
  const [gdAuthMode, setGdAuthMode] = useState<'service_account' | 'oauth'>('service_account');
  const [gdSaJson, setGdSaJson] = useState('');
  const [gdClientId, setGdClientId] = useState('');
  const [gdClientSecret, setGdClientSecret] = useState('');
  const [gdRefreshToken, setGdRefreshToken] = useState('');
  const [gdParentFolderId, setGdParentFolderId] = useState('');
  const [gdAuthCode, setGdAuthCode] = useState('');

  // S3
  const [s3Endpoint, setS3Endpoint] = useState('');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3Region, setS3Region] = useState('us-east-1');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [s3Prefix, setS3Prefix] = useState('');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);

  const loadTargets = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage');
      setTargets(res.targets);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTargets();
  }, []);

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
    setTestResult(null);
    setModalOpen(true);
  };

  const buildConfigPayload = () => {
    if (kind === 'local_onedrive') {
      return { kind: 'local_onedrive', root_path: rootPath };
    }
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
    const res = await apiFetch<ConnectionTestResult>(`/api/admin/storage/${id}/test`, {
      method: 'POST',
    });
    alert(`${res.ok ? 'Connected' : 'Error'}: ${res.message}`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/storage', {
        method: 'POST',
        body: JSON.stringify({
          id: editingId,
          name,
          is_default: isDefault,
          config: buildConfigPayload(),
        }),
      });
      setModalOpen(false);
      await loadTargets();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Remove this storage target?')) return;
    await apiFetch(`/api/admin/storage/${id}`, { method: 'DELETE' });
    await loadTargets();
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
      body: JSON.stringify({
        parent_path: browseData.current_path,
        folder_name: newFolderName.trim(),
      }),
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
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Storage &amp; Cloud APIs</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Select your OneDrive folder, type your Google Drive API credentials, or connect S3/R2.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PillButton variant="secondary" onClick={() => openNewModal('local_onedrive')}>
            <Folder className="w-4 h-4 text-[#007AFF]" />
            <span>Select OneDrive Folder</span>
          </PillButton>
          <PillButton onClick={() => openNewModal('gdrive')}>
            <KeyRound className="w-4 h-4" />
            <span>Type Google Drive API</span>
          </PillButton>
        </div>
      </div>

      {/* Existing Targets */}
      {loading ? (
        <GlassCard className="p-8 text-center text-sm text-slate-500">Loading storage targets...</GlassCard>
      ) : targets.length === 0 ? (
        <GlassCard className="p-10 text-center space-y-3">
          <HardDrive className="w-11 h-11 text-[#007AFF] mx-auto" />
          <h2 className="text-lg font-semibold">Using Built-In Local Uploads Folder</h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Add a OneDrive folder, Microsoft Graph OneDrive cloud connection, Google Drive API target, or S3 bucket so event photos land directly where you want them.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <PillButton onClick={() => openNewModal('local_onedrive')}>
              Pick OneDrive / Local Folder
            </PillButton>
            <PillButton variant="secondary" onClick={() => openNewModal('gdrive')}>
              Add Google Drive API
            </PillButton>
          </div>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {targets.map((t) => (
            <GlassCard key={t.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold">{t.name}</h3>
                      {t.is_default && (
                        <StatusBadge tone="blue">
                          <Star className="w-3 h-3" /> Default
                        </StatusBadge>
                      )}
                    </div>
                    <p className="text-xs font-mono-code text-slate-500 mt-0.5">{t.kind}</p>
                  </div>
                  <StatusBadge tone={t.summary.has_credentials ? 'success' : 'warning'}>
                    {t.summary.has_credentials ? 'Configured' : 'Needs Credentials'}
                  </StatusBadge>
                </div>

                <div className="text-xs font-mono-code text-slate-600 bg-white/60 p-3 rounded-2xl border border-slate-900/6 space-y-1">
                  {t.kind === 'local_onedrive' && (
                    <div className="truncate">Path: {String(t.summary.root_path || '')}</div>
                  )}
                  {t.kind === 'gdrive' && (
                    <>
                      <div>Mode: {String(t.summary.auth_mode || '')}</div>
                      <div className="truncate">
                        Parent Folder ID: {String(t.summary.parent_folder_id || '')}
                      </div>
                      {Boolean(t.summary.service_account_email) && (
                        <div className="truncate">
                          SA: {String(t.summary.service_account_email)}
                        </div>
                      )}
                    </>
                  )}
                  {t.kind === 'onedrive_graph' && (
                    <>
                      <div className="truncate">Client ID: {String(t.summary.client_id || '')}</div>
                      <div>Tenant: {String(t.summary.tenant_id || 'common')}</div>
                    </>
                  )}
                  {t.kind === 's3' && (
                    <>
                      <div>Bucket: {String(t.summary.bucket || '')}</div>
                      <div className="truncate">Endpoint: {String(t.summary.endpoint || '')}</div>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-900/6">
                <PillButton
                  variant="secondary"
                  onClick={() => handleTestSaved(t.id)}
                  className="!min-h-[38px] text-xs flex-1"
                >
                  <PlugZap className="w-3.5 h-3.5" />
                  <span>Test Connection</span>
                </PillButton>
                <PillButton
                  variant="secondary"
                  onClick={() => openEditModal(t)}
                  className="!min-h-[38px] text-xs"
                >
                  Edit
                </PillButton>
                <button
                  type="button"
                  onClick={() => handleDelete(t.id)}
                  className="w-10 h-10 rounded-full hover:bg-rose-500/12 text-rose-600 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Storage Config Modal */}
      <GlassModal
        open={modalOpen}
        title={editingId ? 'Edit Storage Target' : 'Add Storage Target'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Display Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. My OneDrive Events or Event GDrive"
                className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="w-4 h-4 accent-[#007AFF]"
                />
                <span>Set as default for new Event Folders</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 uppercase mb-1.5">
              Storage Provider
            </label>
            <SegmentedControl
              value={kind}
              onChange={(v) => {
                setKind(v);
                setTestResult(null);
              }}
              options={[
                { value: 'local_onedrive', label: 'OneDrive / Local Folder' },
                { value: 'gdrive', label: 'Google Drive API' },
                { value: 'onedrive_graph', label: 'OneDrive Cloud API' },
                { value: 's3', label: 'S3 / R2 / B2' },
              ]}
            />
          </div>

          {kind === 'local_onedrive' && (
            <div className="space-y-3 p-4 rounded-2xl bg-white/60 border border-slate-900/6">
              <p className="text-xs text-slate-600">
                Choose your Windows synced <strong>OneDrive</strong> folder (or any local/network folder). Each Event automatically creates its own subfolder inside this path.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={rootPath}
                  onChange={(e) => setRootPath(e.target.value)}
                  placeholder="C:\Users\You\OneDrive\Safeshare Events"
                  className="ios-input flex-1 min-h-[44px] px-4 rounded-2xl text-sm font-mono-code"
                />
                <PillButton variant="secondary" onClick={() => loadBrowse(rootPath || undefined)}>
                  <Folder className="w-4 h-4" />
                  <span>Browse</span>
                </PillButton>
              </div>
            </div>
          )}

          {kind === 'gdrive' && (
            <div className="space-y-3 p-4 rounded-2xl bg-white/60 border border-slate-900/6">
              <SegmentedControl
                value={gdAuthMode}
                onChange={setGdAuthMode}
                options={[
                  { value: 'service_account', label: 'Service Account JSON (Recommended)' },
                  { value: 'oauth', label: 'OAuth Client ID / Secret' },
                ]}
              />

              <div>
                <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                  Target Parent Folder ID or Google Drive Folder URL
                </label>
                <input
                  type="text"
                  required
                  value={gdParentFolderId}
                  onChange={(e) => setGdParentFolderId(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/1AbCdEf... or raw Folder ID"
                  className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm font-mono-code"
                />
              </div>

              {gdAuthMode === 'service_account' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                    Google Service Account JSON {editingId ? '(leave blank to keep existing)' : ''}
                  </label>
                  <textarea
                    rows={5}
                    value={gdSaJson}
                    onChange={(e) => setGdSaJson(e.target.value)}
                    placeholder='Paste full JSON: {"type": "service_account", "client_email": "...", "private_key": "..."}'
                    className="ios-input w-full p-3 rounded-2xl text-xs font-mono-code"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Share your Google Drive parent folder with the Service Account&apos;s <code className="font-mono-code">client_email</code> as Editor.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={gdClientId}
                      onChange={(e) => setGdClientId(e.target.value)}
                      placeholder="Google OAuth Client ID"
                      className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                    />
                    <input
                      type="password"
                      value={gdClientSecret}
                      onChange={(e) => setGdClientSecret(e.target.value)}
                      placeholder={editingId ? 'Client Secret (blank = keep)' : 'Google OAuth Client Secret'}
                      className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                    />
                  </div>
                  <input
                    type="password"
                    value={gdRefreshToken}
                    onChange={(e) => setGdRefreshToken(e.target.value)}
                    placeholder={editingId ? 'Refresh Token (blank = keep)' : 'Refresh Token (or authorize below)'}
                    className="ios-input w-full min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                  />
                  <div className="flex flex-wrap gap-2 items-center pt-1">
                    <PillButton variant="secondary" onClick={startGdriveOAuth} className="!min-h-[36px] text-xs">
                      <Cloud className="w-3.5 h-3.5" />
                      1. Get Google OAuth Code
                    </PillButton>
                    <input
                      type="text"
                      value={gdAuthCode}
                      onChange={(e) => setGdAuthCode(e.target.value)}
                      placeholder="Paste code from redirect URL"
                      className="ios-input flex-1 min-h-[36px] px-3 rounded-full text-xs font-mono-code"
                    />
                    <PillButton variant="secondary" onClick={exchangeGdriveCode} className="!min-h-[36px] text-xs">
                      2. Exchange
                    </PillButton>
                  </div>
                </div>
              )}
            </div>
          )}

          {kind === 'onedrive_graph' && (
            <div className="space-y-3 p-4 rounded-2xl bg-white/60 border border-slate-900/6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={odClientId}
                  onChange={(e) => setOdClientId(e.target.value)}
                  placeholder="Microsoft Entra Client ID"
                  className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                />
                <input
                  type="text"
                  value={odTenantId}
                  onChange={(e) => setOdTenantId(e.target.value)}
                  placeholder="Tenant ID (default: common)"
                  className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                />
                <input
                  type="password"
                  value={odClientSecret}
                  onChange={(e) => setOdClientSecret(e.target.value)}
                  placeholder={editingId ? 'Client Secret (blank = keep)' : 'Client Secret (optional for public app)'}
                  className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                />
                <input
                  type="text"
                  value={odRootFolderId}
                  onChange={(e) => setOdRootFolderId(e.target.value)}
                  placeholder="Parent Folder ID (blank = OneDrive Root)"
                  className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
                />
              </div>
              <input
                type="password"
                value={odRefreshToken}
                onChange={(e) => setOdRefreshToken(e.target.value)}
                placeholder={editingId ? 'Refresh Token (blank = keep)' : 'Refresh Token (or authorize below)'}
                className="ios-input w-full min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <input
                type="text"
                value={odDriveUserId}
                onChange={(e) => setOdDriveUserId(e.target.value)}
                placeholder="Optional User UPN/ID (only for app-only client credentials)"
                className="ios-input w-full min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <div className="flex flex-wrap gap-2 items-center">
                <PillButton variant="secondary" onClick={startOneDriveOAuth} className="!min-h-[36px] text-xs">
                  1. Sign in with Microsoft
                </PillButton>
                <input
                  type="text"
                  value={odAuthCode}
                  onChange={(e) => setOdAuthCode(e.target.value)}
                  placeholder="Paste code from redirect URL"
                  className="ios-input flex-1 min-h-[36px] px-3 rounded-full text-xs font-mono-code"
                />
                <PillButton variant="secondary" onClick={exchangeOneDriveCode} className="!min-h-[36px] text-xs">
                  2. Exchange
                </PillButton>
              </div>
            </div>
          )}

          {kind === 's3' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-4 rounded-2xl bg-white/60 border border-slate-900/6">
              <input
                type="text"
                value={s3Endpoint}
                onChange={(e) => setS3Endpoint(e.target.value)}
                placeholder="Endpoint (e.g. https://<id>.r2.cloudflarestorage.com)"
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code sm:col-span-2"
              />
              <input
                type="text"
                required
                value={s3Bucket}
                onChange={(e) => setS3Bucket(e.target.value)}
                placeholder="Bucket Name"
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <input
                type="text"
                value={s3Region}
                onChange={(e) => setS3Region(e.target.value)}
                placeholder="Region (e.g. us-east-1 or auto)"
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <input
                type="text"
                required
                value={s3AccessKey}
                onChange={(e) => setS3AccessKey(e.target.value)}
                placeholder="Access Key ID"
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <input
                type="password"
                value={s3SecretKey}
                onChange={(e) => setS3SecretKey(e.target.value)}
                placeholder={editingId ? 'Secret Key (blank = keep)' : 'Secret Access Key'}
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code"
              />
              <input
                type="text"
                value={s3Prefix}
                onChange={(e) => setS3Prefix(e.target.value)}
                placeholder="Optional Key Prefix (e.g. safeshare/events)"
                className="ios-input min-h-[42px] px-3.5 rounded-2xl text-xs font-mono-code sm:col-span-2"
              />
            </div>
          )}

          {testResult && (
            <div
              className={`p-3 rounded-2xl text-xs flex items-start gap-2 border ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-800'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">{testResult.message}</p>
                {testResult.details && (
                  <p className="font-mono-code opacity-80 break-all mt-0.5">{testResult.details}</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-2">
            <PillButton variant="secondary" onClick={handleTestInline} disabled={testing}>
              <Database className="w-4 h-4" />
              <span>{testing ? 'Testing...' : 'Test Connection'}</span>
            </PillButton>
            <div className="flex gap-2">
              <PillButton variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </PillButton>
              <PillButton type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Storage Target'}
              </PillButton>
            </div>
          </div>
        </form>
      </GlassModal>

      {/* Local / OneDrive Folder Picker Modal */}
      <GlassModal
        open={browserOpen}
        title="Select OneDrive or Local Folder"
        onClose={() => setBrowserOpen(false)}
      >
        {browseData && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {browseData.shortcuts.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  onClick={() => loadBrowse(s.path)}
                  className="px-3 py-1.5 rounded-full bg-white/80 hover:bg-white border border-slate-900/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Folder className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-white/70 border border-slate-900/8">
              <span className="text-xs font-mono-code truncate">{browseData.current_path}</span>
              {browseData.parent_path && (
                <button
                  type="button"
                  onClick={() => loadBrowse(browseData.parent_path || undefined)}
                  className="px-3 py-1 rounded-full bg-slate-900/6 text-xs font-semibold cursor-pointer shrink-0"
                >
                  Up
                </button>
              )}
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
              {browseData.directories.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">No subfolders here.</p>
              ) : (
                browseData.directories.map((d) => (
                  <button
                    key={d.path}
                    type="button"
                    onClick={() => loadBrowse(d.path)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/80 flex items-center gap-2 text-sm cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-[#007AFF]" />
                    <span className="truncate">{d.name}</span>
                  </button>
                ))
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New subfolder name (optional)"
                className="ios-input flex-1 min-h-[40px] px-3.5 rounded-full text-xs"
              />
              <PillButton variant="secondary" onClick={createSubfolder} className="!min-h-[40px] text-xs">
                <FolderPlus className="w-3.5 h-3.5" />
                Create
              </PillButton>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-900/8">
              <PillButton variant="secondary" onClick={() => setBrowserOpen(false)}>
                Cancel
              </PillButton>
              <PillButton
                onClick={() => {
                  setRootPath(browseData.current_path);
                  setBrowserOpen(false);
                }}
              >
                Use This Folder
              </PillButton>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
