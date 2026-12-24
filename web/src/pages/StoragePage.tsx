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
import { ConnectionTestResult, FsBrowseResponse, StorageTarget, apiFetch } from '../lib/api';
import { GlassCard, GlassModal, IconPillButton, PillButton, SegmentedControl, StatusBadge } from '../components/GlassUI';

type StorageKind = 'local_onedrive' | 'gdrive' | 'onedrive_graph' | 's3';

export default function StoragePage() {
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
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em]">Storage</h1>
        <div className="flex flex-wrap gap-2">
          <PillButton variant="secondary" onClick={() => openNewModal('local_onedrive')}>
            <Folder className="w-4 h-4 text-[#007AFF]" />
            <span>OneDrive Folder</span>
          </PillButton>
          <PillButton onClick={() => openNewModal('gdrive')}>
            <KeyRound className="w-4 h-4" />
            <span>Google Drive API</span>
          </PillButton>
        </div>
      </div>

      {loading ? (
        <GlassCard className="p-8 text-center text-sm text-slate-500">Loading...</GlassCard>
      ) : targets.length === 0 ? (
        <GlassCard className="p-12 text-center space-y-4">
          <HardDrive className="w-10 h-10 text-[#007AFF] mx-auto" />
          <h2 className="text-lg font-semibold">Default Local Storage</h2>
          <div className="flex flex-wrap justify-center gap-2.5">
            <PillButton onClick={() => openNewModal('local_onedrive')}>Select OneDrive Folder</PillButton>
            <PillButton variant="secondary" onClick={() => openNewModal('gdrive')}>Connect Google Drive</PillButton>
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
              placeholder="Name (e.g. OneDrive Events)"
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
              { value: 'local_onedrive', label: 'OneDrive Folder' },
              { value: 'gdrive', label: 'Google Drive' },
              { value: 'onedrive_graph', label: 'OneDrive Cloud' },
              { value: 's3', label: 'S3' },
            ]}
          />

          {kind === 'local_onedrive' && (
            <div className="flex gap-2 p-4 rounded-[20px] bg-white/60 border border-slate-900/5">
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
