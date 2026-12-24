'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  FolderOpen,
  HardDrive,
  KeyRound,
  PlugZap,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { GlassCard, GlassModal, IconPillButton, PillButton, SegmentedControl, StatusBadge } from '@/components/GlassUI';
import { apiFetch } from '@/lib/client-utils';
import {
  SavedExplorerFolder,
  ensureReadWritePermission,
  listExplorerFolders,
  pickAndSaveExplorerFolder,
  removeExplorerFolder,
  setDefaultExplorerFolder,
  supportsFileExplorerPicker,
} from '@/lib/explorer-sync';

type StorageKind = 'explorer' | 'gdrive' | 'onedrive_graph' | 'supabase';

interface StorageTarget {
  id: string;
  name: string;
  kind: 'gdrive' | 'onedrive_graph' | 'supabase';
  is_default: boolean;
  summary: Record<string, unknown>;
}

export default function StoragePage() {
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

  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [res, localFolders] = await Promise.all([
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
        listExplorerFolders().catch(() => [] as SavedExplorerFolder[]),
      ]);
      setTargets(res.targets);
      setExplorerFolders(localFolders);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setExplorerSupported(supportsFileExplorerPicker());
    load();
  }, []);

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
    setTestResult(null);
    setModalOpen(true);
  };

  const payload = () => {
    if (kind === 'supabase') return { kind: 'supabase' };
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
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em]">Storage</h1>
        <div className="flex flex-wrap gap-2">
          <PillButton variant="secondary" onClick={handlePickExplorerFolder}>
            <FolderOpen className="w-4 h-4 text-[#007AFF]" />
            <span>Select OneDrive / Explorer Folder</span>
          </PillButton>
          <PillButton variant="secondary" onClick={() => openNew('onedrive_graph')}>
            <Cloud className="w-4 h-4 text-[#007AFF]" />
            <span>OneDrive Cloud</span>
          </PillButton>
          <PillButton onClick={() => openNew('gdrive')}>
            <KeyRound className="w-4 h-4" />
            <span>Google Drive API</span>
          </PillButton>
        </div>
      </div>

      {explorerError && (
        <GlassCard className="p-4 text-xs text-rose-700 border-rose-500/20">{explorerError}</GlassCard>
      )}

      {/* Windows File Explorer / Local OneDrive Folders */}
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-[-0.015em]">
              File Explorer / OneDrive Sync Folders
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pick any existing folder (like your OneDrive folder) directly from Windows File Explorer. Nothing is removed from your folder.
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
            No File Explorer folder selected yet. Click <strong>Browse File Explorer</strong> above and choose your OneDrive folder.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {explorerFolders.map((f) => (
              <div
                key={f.id}
                className="p-4 rounded-[20px] bg-white/70 border border-slate-900/6 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-[#007AFF] shrink-0" />
                    <span className="font-semibold text-sm truncate">{f.name}</span>
                    {f.isDefault && (
                      <StatusBadge tone="blue">
                        <Star className="w-3 h-3" /> Default
                      </StatusBadge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Creates &lt;EventFolder&gt; subfolder inside &quot;{f.name}&quot; on sync
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!f.isDefault && (
                    <button
                      type="button"
                      onClick={async () => {
                        await setDefaultExplorerFolder(f.id);
                        setExplorerFolders(await listExplorerFolders());
                      }}
                      className="h-9 px-3 rounded-full bg-white border border-slate-900/8 text-xs font-semibold cursor-pointer"
                    >
                      Set Default
                    </button>
                  )}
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

      {/* Cloud Storage Targets */}
      {loading ? (
        <GlassCard className="p-8 text-center text-sm text-slate-500">Loading...</GlassCard>
      ) : targets.length === 0 ? (
        <GlassCard className="p-10 text-center space-y-4">
          <HardDrive className="w-10 h-10 text-[#007AFF] mx-auto" />
          <h2 className="text-lg font-semibold">Default Supabase Storage</h2>
          <div className="flex flex-wrap justify-center gap-2.5">
            <PillButton onClick={() => openNew('gdrive')}>Connect Google Drive</PillButton>
            <PillButton variant="secondary" onClick={() => openNew('onedrive_graph')}>Connect OneDrive Cloud</PillButton>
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
                    {t.is_default && <StatusBadge tone="blue"><Star className="w-3 h-3" /> Default</StatusBadge>}
                  </div>
                  <p className="text-xs font-mono-code text-slate-500 mt-0.5 truncate">{t.kind}</p>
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
              { value: 'explorer', label: 'File Explorer / OneDrive' },
              { value: 'gdrive', label: 'Google Drive' },
              { value: 'onedrive_graph', label: 'OneDrive Cloud' },
              { value: 'supabase', label: 'Supabase' },
            ]}
          />

          {kind === 'explorer' && (
            <div className="p-5 rounded-[20px] bg-white/60 border border-slate-900/5 text-center space-y-3">
              <FolderOpen className="w-9 h-9 text-[#007AFF] mx-auto" />
              <p className="text-xs text-slate-600">
                Choose your OneDrive folder (or any folder) directly from Windows File Explorer. Existing files in your folder are never touched.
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
