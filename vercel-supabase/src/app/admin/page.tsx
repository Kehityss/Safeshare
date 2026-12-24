'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  HardDrive,
  Lock,
  QrCode,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { GlassCard, GlassModal, PillButton, StatusBadge } from '@/components/GlassUI';
import { apiFetch, formatBytes } from '@/lib/client-utils';

interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  folder_name: string;
  has_access_code: boolean;
  resolved_storage: { id: string; name: string; kind: string } | null;
  accent_color: string;
  is_active: boolean;
  stats: { total_media: number; pending_media: number; total_bytes: number };
}

interface StorageTarget {
  id: string;
  name: string;
  kind: string;
}

export default function AdminEventsPage() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [qrEvent, setQrEvent] = useState<AdminEvent | null>(null);
  const [zohoEvent, setZohoEvent] = useState<AdminEvent | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [folderName, setFolderName] = useState('');
  const [description, setDescription] = useState('');
  const [storageTargetId, setStorageTargetId] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [moderationMode, setModerationMode] = useState<'auto_approve' | 'require_approval'>('auto_approve');
  const [duplicateMode, setDuplicateMode] = useState<'flag' | 'reject'>('flag');
  const [allowVideos, setAllowVideos] = useState(true);
  const [keepCache, setKeepCache] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [evRes, stRes] = await Promise.all([
        apiFetch<{ events: AdminEvent[] }>('/api/admin/events'),
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
      ]);
      setEvents(evRes.events);
      setTargets(stRes.targets);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/admin/events', {
        method: 'POST',
        body: JSON.stringify({
          name,
          folder_name: folderName || name,
          description,
          storage_target_id: storageTargetId || null,
          access_code: accessCode || null,
          moderation_mode: moderationMode,
          duplicate_mode: duplicateMode,
          allow_videos: allowVideos,
          keep_local_cache: keepCache,
        }),
      });
      setCreateOpen(false);
      setName('');
      setFolderName('');
      setDescription('');
      setAccessCode('');
      await loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (ev: AdminEvent) => {
    await apiFetch(`/api/admin/events/${ev.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: !ev.is_active }),
    });
    await loadAll();
  };

  const deleteEvent = async (ev: AdminEvent) => {
    if (!confirm(`Delete "${ev.name}" from Safeshare? Cloud files in Google Drive/OneDrive stay safe.`)) return;
    await apiFetch(`/api/admin/events/${ev.id}?delete_remote=false`, { method: 'DELETE' });
    await loadAll();
  };

  const copyLink = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Event Folders</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Create folders, connect Google Drive or OneDrive API, and share blind guest links.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link href="/admin/storage">
            <PillButton variant="secondary">
              <HardDrive className="w-4 h-4" />
              <span>Cloud APIs ({targets.length})</span>
            </PillButton>
          </Link>
          <PillButton onClick={() => setCreateOpen(true)}>
            <FolderPlus className="w-4 h-4" />
            <span>New Event Folder</span>
          </PillButton>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <GlassCard key={i} className="p-6 h-52 animate-pulse" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <GlassCard className="p-10 text-center space-y-3">
          <FolderPlus className="w-11 h-11 text-[#007AFF] mx-auto" />
          <h2 className="text-lg font-semibold">No Event Folders Yet</h2>
          <PillButton onClick={() => setCreateOpen(true)}>Create First Event Folder</PillButton>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.map((ev) => {
            const guestLink = `${window.location.origin}/e/${ev.slug}`;
            return (
              <GlassCard key={ev.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/admin/events/${ev.id}`} className="text-lg font-semibold hover:text-[#007AFF] truncate block">
                        {ev.name}
                      </Link>
                      <p className="text-xs font-mono-code text-slate-500 truncate">Folder: /{ev.folder_name}</p>
                    </div>
                    <button type="button" onClick={() => toggleActive(ev)} className="cursor-pointer">
                      <StatusBadge tone={ev.is_active ? 'success' : 'warning'}>
                        {ev.is_active ? 'Active' : 'Paused'}
                      </StatusBadge>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge tone="blue">
                      <HardDrive className="w-3 h-3" />
                      {ev.resolved_storage ? ev.resolved_storage.name : 'Supabase Private Bucket'}
                    </StatusBadge>
                    {ev.has_access_code && (
                      <StatusBadge tone="neutral">
                        <Lock className="w-3 h-3" /> PIN
                      </StatusBadge>
                    )}
                    {ev.stats.pending_media > 0 && (
                      <StatusBadge tone="warning">{ev.stats.pending_media} pending</StatusBadge>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-white/55 text-xs">
                    <div>
                      <span className="text-slate-500 block">Uploads</span>
                      <span className="font-semibold text-sm tabular-nums">{ev.stats.total_media}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Volume</span>
                      <span className="font-semibold text-sm tabular-nums">{formatBytes(ev.stats.total_bytes)}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-900/6">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyLink(ev.id, guestLink)}
                      className="flex-1 min-h-[38px] px-3 rounded-full bg-white/80 hover:bg-white border border-slate-900/8 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === ev.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === ev.id ? 'Copied' : 'Copy Link'}</span>
                    </button>
                    <button type="button" onClick={() => setQrEvent(ev)} className="w-10 h-10 rounded-full bg-white/80 border border-slate-900/8 flex items-center justify-center cursor-pointer">
                      <QrCode className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => setZohoEvent(ev)} className="w-10 h-10 rounded-full bg-white/80 border border-slate-900/8 flex items-center justify-center cursor-pointer">
                      <Code2 className="w-4 h-4" />
                    </button>
                    <a href={guestLink} target="_blank" rel="noreferrer" className="w-10 h-10 rounded-full bg-white/80 border border-slate-900/8 flex items-center justify-center">
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/admin/events/${ev.id}`} className="flex-1">
                      <PillButton className="w-full !min-h-[38px] !py-1.5 text-xs">
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Manage Photos &amp; ZIP</span>
                      </PillButton>
                    </Link>
                    <button type="button" onClick={() => deleteEvent(ev)} className="w-10 h-10 rounded-full hover:bg-rose-500/12 text-rose-600 flex items-center justify-center cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <GlassModal open={createOpen} title="Create Event Folder" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Event Name" className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="Folder Name (optional)" className="ios-input min-h-[44px] px-4 rounded-2xl text-sm font-mono-code" />
            <select value={storageTargetId} onChange={(e) => setStorageTargetId(e.target.value)} className="ios-input min-h-[44px] px-3 rounded-2xl text-sm">
              <option value="">Default Storage Target</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>
              ))}
            </select>
          </div>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Guest instructions (optional)" className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Guest PIN (optional)" className="ios-input min-h-[44px] px-4 rounded-2xl text-sm" />
            <select value={moderationMode} onChange={(e) => setModerationMode(e.target.value as 'auto_approve' | 'require_approval')} className="ios-input min-h-[44px] px-3 rounded-2xl text-sm">
              <option value="auto_approve">Instant sync to folder</option>
              <option value="require_approval">Hold until Admin approves</option>
            </select>
          </div>
          <select value={duplicateMode} onChange={(e) => setDuplicateMode(e.target.value as 'flag' | 'reject')} className="ios-input w-full min-h-[44px] px-3 rounded-2xl text-sm">
            <option value="flag">Flag duplicate photos</option>
            <option value="reject">Reject duplicate photos</option>
          </select>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={allowVideos} onChange={(e) => setAllowVideos(e.target.checked)} className="w-4 h-4 accent-[#007AFF]" />
            <span>Allow video uploads</span>
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={keepCache} onChange={(e) => setKeepCache(e.target.checked)} className="w-4 h-4 accent-[#007AFF]" />
            <span>Keep Supabase cache copy after Drive/OneDrive sync</span>
          </label>
          <div className="flex justify-end gap-2">
            <PillButton variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</PillButton>
            <PillButton type="submit" disabled={creating}>{creating ? 'Creating...' : 'Create'}</PillButton>
          </div>
        </form>
      </GlassModal>

      <GlassModal open={!!qrEvent} title={qrEvent ? `QR — ${qrEvent.name}` : ''} onClose={() => setQrEvent(null)} maxWidth="max-w-md">
        {qrEvent && (
          <div className="text-center space-y-4">
            <img src={`/api/admin/events/${qrEvent.id}/qr?format=svg`} alt="QR" className="w-56 h-56 mx-auto bg-white p-3 rounded-3xl" />
            <div className="flex gap-2 justify-center">
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=png`} download={`${qrEvent.slug}-qr.png`}>
                <PillButton><Download className="w-4 h-4" /> PNG</PillButton>
              </a>
            </div>
          </div>
        )}
      </GlassModal>

      <GlassModal open={!!zohoEvent} title="Embed in Zoho Creator" onClose={() => setZohoEvent(null)}>
        {zohoEvent && (
          <pre className="p-3.5 rounded-2xl bg-slate-900 text-slate-100 text-xs font-mono-code overflow-x-auto">
{`<iframe
  src="${window.location.origin}/e/${zohoEvent.slug}"
  style="width:100%;height:760px;border:0;border-radius:20px;"
  allow="camera; microphone"
></iframe>`}
          </pre>
        )}
      </GlassModal>
    </div>
  );
}
