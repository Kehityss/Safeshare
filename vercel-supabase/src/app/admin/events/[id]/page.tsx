'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  FolderOpen,
  Heart,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  Tv,
  Upload,
  Video,
  XCircle,
} from 'lucide-react';
import { GlassCard, GlassModal, IconPillButton, PillButton, SegmentedControl, StatusBadge } from '@/components/GlassUI';
import { ShareFolderModal } from '@/components/ShareFolderModal';
import { apiFetch, formatBytes } from '@/lib/client-utils';
import {
  SavedExplorerFolder,
  listExplorerFolders,
  pickAndSaveExplorerFolder,
  syncMediaListToExplorerFolder,
} from '@/lib/explorer-sync';

interface MediaItem {
  id: string;
  original_filename: string;
  stored_filename: string;
  media_kind: 'image' | 'video';
  size_bytes: number;
  guest_name: string;
  has_thumb: boolean;
  status: 'approved' | 'pending' | 'rejected';
  is_favorite: boolean;
  sync_status: 'pending' | 'synced' | 'failed';
  sync_error: string | null;
  thumb_url: string;
  file_url: string;
}

interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  folder_name: string;
  wall_token: string;
  view_token?: string | null;
  allow_guest_view?: boolean;
  allow_guest_download?: boolean;
  stats: { total_media: number; pending_media: number; total_bytes: number };
}

type FilterTab = 'all' | 'approved' | 'pending' | 'favorites';

export default function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [deleteRemote, setDeleteRemote] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [targets, setTargets] = useState<{ id: string; name: string; kind: string }[]>([]);

  const [explorerFolder, setExplorerFolder] = useState<SavedExplorerFolder | null>(null);
  const [syncingExplorer, setSyncingExplorer] = useState(false);
  const [autoSync, setAutoSync] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyShare = (key: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const patchGuestFlags = async (patch: { allow_guest_view?: boolean; allow_guest_download?: boolean }) => {
    if (!id) return;
    await apiFetch(`/api/admin/events/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await loadData();
  };

  const loadData = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const statusParam = filter === 'favorites' ? 'approved' : filter;
      const favParam = filter === 'favorites' ? 'true' : 'false';
      const [evRes, mediaRes, folders, stRes] = await Promise.all([
        apiFetch<{ event: AdminEvent }>(`/api/admin/events/${id}`),
        apiFetch<{ items: MediaItem[] }>(`/api/admin/events/${id}/media?status=${statusParam}&favorites=${favParam}`),
        listExplorerFolders().catch(() => [] as SavedExplorerFolder[]),
        apiFetch<{ targets: { id: string; name: string; kind: string }[] }>('/api/admin/storage'),
      ]);
      setEvent(evRes.event);
      setItems(mediaRes.items);
      setExplorerFolder(folders[0] || null);
      setTargets(stRes.targets);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id, filter]);

  const syncToExplorer = async (folderOverride?: SavedExplorerFolder) => {
    if (!event) return;
    setSyncingExplorer(true);
    setSyncNote(null);
    try {
      let target = folderOverride || explorerFolder;
      if (!target) {
        target = await pickAndSaveExplorerFolder();
        setExplorerFolder(target);
      }
      const allRes = await apiFetch<{ items: MediaItem[] }>(`/api/admin/events/${event.id}/media?status=approved`);
      const res = await syncMediaListToExplorerFolder(
        target.handle,
        event.folder_name || event.name,
        allRes.items,
        (done, total, skipped) => {
          setSyncNote(`Syncing into ${target!.name}\\${event.folder_name}: ${done + skipped}/${total}`);
        },
      );
      setSyncNote(`Saved ${res.written} new (${res.skipped} already in ${target.name}\\${event.folder_name})`);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setSyncNote(err instanceof Error ? err.message : 'Folder sync failed');
      }
    } finally {
      setSyncingExplorer(false);
    }
  };

  useEffect(() => {
    if (!autoSync || !explorerFolder || !event) return;
    const t = setInterval(() => {
      if (!syncingExplorer) syncToExplorer(explorerFolder);
    }, 10000);
    return () => clearInterval(t);
  }, [autoSync, explorerFolder, event, syncingExplorer]);

  const approve = async (mid: string) => {
    await apiFetch(`/api/admin/media/${mid}/approve`, { method: 'POST' });
    await loadData();
  };

  const reject = async (mid: string) => {
    await apiFetch(`/api/admin/media/${mid}/reject`, { method: 'POST' });
    await loadData();
  };

  const favorite = async (m: MediaItem) => {
    await apiFetch(`/api/admin/media/${m.id}/favorite`, {
      method: 'POST',
      body: JSON.stringify({ is_favorite: !m.is_favorite }),
    });
    setItems((p) => p.map((x) => (x.id === m.id ? { ...x, is_favorite: !m.is_favorite } : x)));
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/api/admin/media/${deleteTarget.id}?delete_remote=${deleteRemote}`, { method: 'DELETE' });
    setDeleteTarget(null);
    setDeleteRemote(false);
    await loadData();
  };

  if (loading && !event) return <GlassCard className="p-10 text-center text-sm text-slate-600">Loading...</GlassCard>;
  if (!event) return <GlassCard className="p-10 text-center text-sm text-rose-600">Not found</GlassCard>;

  return (
    <div className="space-y-5">
      <GlassCard strong className="p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <Link href="/admin" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline">
              <ArrowLeft className="w-3.5 h-3.5" /> Events
            </Link>
            <h1 className="text-2xl font-bold tracking-[-0.025em]">{event.name}</h1>
            <p className="text-xs text-slate-500 tabular-nums">
              {event.stats.total_media} items · {formatBytes(event.stats.total_bytes)}
              {syncNote ? ` · ${syncNote}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <IconPillButton title="Share & Access" onClick={() => setShareOpen(true)}>
              <Share2 className="w-4 h-4 text-[#007AFF]" />
            </IconPillButton>
            <IconPillButton title="Zoho Embed" onClick={() => setEmbedOpen(true)}>
              <Code2 className="w-4 h-4" />
            </IconPillButton>
            <PillButton
              variant="secondary"
              onClick={() => syncToExplorer()}
              disabled={syncingExplorer}
              className="!h-10 text-xs"
            >
              {syncingExplorer ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4 text-[#007AFF]" />}
              <span>{explorerFolder ? `Sync to ${explorerFolder.name}` : 'Save to Explorer Folder'}</span>
            </PillButton>
            {explorerFolder && (
              <button
                type="button"
                onClick={() => setAutoSync((v) => !v)}
                className={`h-10 px-3.5 rounded-full text-xs font-semibold border cursor-pointer ${
                  autoSync
                    ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-800'
                    : 'bg-white/80 border-slate-900/8 text-slate-600'
                }`}
              >
                {autoSync ? 'Auto-Sync ON' : 'Auto-Sync'}
              </button>
            )}
            <a href={`/wall/${event.slug}?token=${event.wall_token}`} target="_blank" rel="noreferrer">
              <PillButton variant="secondary" className="!h-10 text-xs">
                <Tv className="w-4 h-4" /> Wall
              </PillButton>
            </a>
            <a href={`/api/admin/events/${event.id}/zip?scope=approved`}>
              <PillButton className="!h-10 text-xs">
                <Download className="w-4 h-4" /> ZIP
              </PillButton>
            </a>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-900/6 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(event.allow_guest_view)}
                onChange={(e) =>
                  patchGuestFlags({
                    allow_guest_view: e.target.checked,
                    ...(e.target.checked ? {} : { allow_guest_download: false }),
                  })
                }
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Allow guests to view all event photos</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(event.allow_guest_download)}
                disabled={!event.allow_guest_view}
                onChange={(e) => patchGuestFlags({ allow_guest_download: e.target.checked })}
                className="w-4 h-4 accent-[#007AFF] disabled:opacity-40"
              />
              <span className={event.allow_guest_view ? '' : 'text-slate-400'}>
                Allow guests to download photos
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PillButton
              variant="secondary"
              className="!h-9 px-3 text-xs"
              onClick={() => copyShare('upload', `${window.location.origin}/e/${event.slug}`)}
            >
              {copiedKey === 'upload' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Upload className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'upload' ? 'Copied Upload Link' : 'Upload Link'}</span>
            </PillButton>
            {event.allow_guest_view && event.view_token && (
              <PillButton
                variant="secondary"
                className="!h-9 px-3 text-xs"
                onClick={() => copyShare('view', `${window.location.origin}/v/${event.view_token}`)}
              >
                {copiedKey === 'view' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Eye className="w-3.5 h-3.5 text-emerald-600" />}
                <span>{copiedKey === 'view' ? 'Copied View Link' : 'View Gallery Link'}</span>
              </PillButton>
            )}
          </div>
        </div>
      </GlassCard>

      <SegmentedControl
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'approved', label: 'Approved' },
          { value: 'pending', label: 'Pending', badge: event.stats.pending_media },
          { value: 'favorites', label: 'Favorites' },
        ]}
      />

      {items.length === 0 ? (
        <GlassCard className="p-12 text-center text-sm text-slate-500">No photos here yet.</GlassCard>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {items.map((m) => (
            <GlassCard key={m.id} className="overflow-hidden flex flex-col">
              <button type="button" onClick={() => setPreview(m)} className="relative aspect-square w-full bg-slate-900/5 overflow-hidden cursor-pointer group">
                {m.has_thumb ? (
                  <img src={m.thumb_url} alt={m.original_filename} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <Video className="w-7 h-7" />
                  </div>
                )}
                {m.sync_status !== 'synced' && (
                  <div className="absolute bottom-2 right-2">
                    <StatusBadge tone={m.sync_status === 'failed' ? 'danger' : 'blue'}>{m.sync_status}</StatusBadge>
                  </div>
                )}
              </button>
              <div className="p-2.5 flex items-center justify-between gap-1">
                <span className="text-xs font-medium truncate text-[#0B1220]">{m.guest_name || 'Guest'}</span>
                <div className="flex items-center gap-0.5 shrink-0">
                  {m.status === 'pending' && (
                    <>
                      <button type="button" onClick={() => approve(m.id)} className="p-1.5 rounded-full text-emerald-600 cursor-pointer" title="Approve">
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => reject(m.id)} className="p-1.5 rounded-full text-rose-600 cursor-pointer" title="Hide">
                        <XCircle className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => favorite(m)} className="p-1.5 rounded-full cursor-pointer" title="Favorite">
                    <Heart className={`w-3.5 h-3.5 ${m.is_favorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                  </button>
                  <button type="button" onClick={() => setDeleteTarget(m)} className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <GlassModal open={!!preview} title={preview?.original_filename || 'Preview'} onClose={() => setPreview(null)} maxWidth="max-w-3xl">
        {preview && (
          <div className="space-y-4">
            <div className="rounded-[20px] overflow-hidden bg-slate-950 flex items-center justify-center max-h-[62vh]">
              {preview.media_kind === 'video' ? (
                <video src={preview.file_url} controls className="max-h-[62vh]" />
              ) : (
                <img src={preview.file_url} alt={preview.original_filename} className="max-h-[62vh] object-contain" />
              )}
            </div>
            {preview.sync_error && <p className="text-xs font-mono-code text-rose-600">{preview.sync_error}</p>}
          </div>
        )}
      </GlassModal>

      <GlassModal open={!!deleteTarget} title="Delete Item" onClose={() => setDeleteTarget(null)} maxWidth="max-w-md">
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-[16px] bg-amber-500/10 text-xs text-amber-900">
              <ShieldAlert className="w-5 h-5 shrink-0 text-amber-600" />
              <p>Remote files in Google Drive / OneDrive stay safe unless checked below.</p>
            </div>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input type="checkbox" checked={deleteRemote} onChange={(e) => setDeleteRemote(e.target.checked)} className="w-4 h-4 accent-rose-600" />
              <span>Also delete from cloud storage</span>
            </label>
            <div className="flex justify-end gap-2">
              <PillButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PillButton>
              <PillButton variant="danger" onClick={confirmDelete}>Delete</PillButton>
            </div>
          </div>
        )}
      </GlassModal>

      <ShareFolderModal
        eventId={event.id}
        eventName={event.name}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        targets={targets}
        onUpdated={loadData}
      />

      <GlassModal open={embedOpen} title="Zoho Creator Embed" onClose={() => setEmbedOpen(false)}>
        <pre className="p-4 rounded-[16px] bg-slate-950 text-slate-100 text-xs font-mono-code overflow-x-auto">
{`<iframe
  src="${window.location.origin}/e/${event.slug}"
  style="width:100%;height:760px;border:0;border-radius:24px;"
  allow="camera; microphone"
></iframe>`}
        </pre>
      </GlassModal>
    </div>
  );
}
