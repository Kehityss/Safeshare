import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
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
import { AdminEvent, StorageTarget, apiFetch, formatBytes } from '../lib/api';
import { GlassCard, GlassModal, IconPillButton, PillButton, StatusBadge } from '../components/GlassUI';

export default function EventsPage() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [qrEvent, setQrEvent] = useState<AdminEvent | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [folderName, setFolderName] = useState('');
  const [storageTargetId, setStorageTargetId] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [moderationMode, setModerationMode] = useState<'auto_approve' | 'require_approval'>('auto_approve');
  const [duplicateMode, setDuplicateMode] = useState<'flag' | 'reject'>('flag');
  const [allowVideos, setAllowVideos] = useState(true);
  const [keepLocalCache, setKeepLocalCache] = useState(true);
  const [accentColor, setAccentColor] = useState('#007AFF');
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [evRes, stRes] = await Promise.all([
        apiFetch<{ events: AdminEvent[] }>('/api/admin/events'),
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
      ]);
      setEvents(evRes.events);
      setTargets(stRes.targets);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed loading events');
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
          storage_target_id: storageTargetId || null,
          access_code: accessCode || null,
          moderation_mode: moderationMode,
          duplicate_mode: duplicateMode,
          allow_videos: allowVideos,
          keep_local_cache: keepLocalCache,
          accent_color: accentColor,
        }),
      });
      setCreateOpen(false);
      setName('');
      setFolderName('');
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

  const handleDeleteEvent = async (ev: AdminEvent) => {
    if (!confirm(`Delete "${ev.name}"? Remote cloud files remain untouched.`)) return;
    await apiFetch(`/api/admin/events/${ev.id}?delete_remote=false`, { method: 'DELETE' });
    await loadAll();
  };

  const copyLink = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em]">Event Folders</h1>
        <PillButton onClick={() => setCreateOpen(true)}>
          <FolderPlus className="w-4 h-4" />
          <span>New Folder</span>
        </PillButton>
      </div>

      {error && (
        <GlassCard className="p-4 text-sm text-rose-700">{error}</GlassCard>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <GlassCard key={i} className="p-6 h-52 animate-pulse" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <GlassCard className="p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-[18px] bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center mx-auto">
            <FolderPlus className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.02em]">No Event Folders</h2>
          <PillButton onClick={() => setCreateOpen(true)}>Create Event Folder</PillButton>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.map((ev) => {
            const guestLink = `${window.location.origin}/e/${ev.slug}`;
            return (
              <GlassCard key={ev.id} className="p-5 flex flex-col justify-between gap-5">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: ev.accent_color }}
                      />
                      <Link
                        to={`/admin/events/${ev.id}`}
                        className="text-lg font-semibold tracking-[-0.02em] text-[#0B1220] hover:text-[#007AFF] truncate"
                      >
                        {ev.name}
                      </Link>
                    </div>
                    <button type="button" onClick={() => toggleActive(ev)} className="cursor-pointer shrink-0">
                      <StatusBadge tone={ev.is_active ? 'success' : 'warning'}>
                        {ev.is_active ? 'Live' : 'Paused'}
                      </StatusBadge>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-[18px] bg-white/60 border border-slate-900/5">
                    <div>
                      <span className="text-[11px] font-medium text-slate-500 block">Items</span>
                      <span className="font-bold text-base tabular-nums">{ev.stats.total_media}</span>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-slate-500 block">Size</span>
                      <span className="font-bold text-base tabular-nums">{formatBytes(ev.stats.total_bytes)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone="blue">
                      <HardDrive className="w-3 h-3" />
                      {ev.resolved_storage ? ev.resolved_storage.name : 'Local'}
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
                </div>

                <div className="space-y-2.5 pt-3 border-t border-slate-900/6">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyLink(ev.id, guestLink)}
                      className="ios-pill-btn flex-1 h-10 px-3.5 rounded-full bg-white/82 hover:bg-white border border-slate-900/8 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === ev.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                    <IconPillButton title="QR Code" onClick={() => setQrEvent(ev)}>
                      <QrCode className="w-4 h-4" />
                    </IconPillButton>
                    <a
                      href={guestLink}
                      target="_blank"
                      rel="noreferrer"
                      title="Open Drop Page"
                      className="ios-pill-btn w-10 h-10 rounded-full bg-white/82 hover:bg-white border border-slate-900/8 flex items-center justify-center text-slate-700"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link to={`/admin/events/${ev.id}`} className="flex-1">
                      <PillButton className="w-full !h-10 text-xs">
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Open Folder</span>
                      </PillButton>
                    </Link>
                    <IconPillButton title="Delete" tone="danger" onClick={() => handleDeleteEvent(ev)}>
                      <Trash2 className="w-4 h-4" />
                    </IconPillButton>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <GlassModal open={createOpen} title="New Event Folder" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Event name (e.g. Sarah & Mark Wedding)"
            className="ios-input w-full h-11 px-4 rounded-[14px] text-sm"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Folder name (auto)"
              className="ios-input h-11 px-4 rounded-[14px] text-sm font-mono-code"
            />
            <select
              value={storageTargetId}
              onChange={(e) => setStorageTargetId(e.target.value)}
              className="ios-input h-11 px-3.5 rounded-[14px] text-sm"
            >
              <option value="">Default Storage</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              placeholder="Guest PIN (optional)"
              className="ios-input h-11 px-4 rounded-[14px] text-sm"
            />
            <select
              value={moderationMode}
              onChange={(e) => setModerationMode(e.target.value as 'auto_approve' | 'require_approval')}
              className="ios-input h-11 px-3.5 rounded-[14px] text-sm"
            >
              <option value="auto_approve">Instant folder sync</option>
              <option value="require_approval">Approve before sync</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <select
              value={duplicateMode}
              onChange={(e) => setDuplicateMode(e.target.value as 'flag' | 'reject')}
              className="ios-input h-11 px-3.5 rounded-[14px] text-sm"
            >
              <option value="flag">Flag duplicates</option>
              <option value="reject">Skip duplicates</option>
            </select>
            <input
              type="color"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="ios-input w-full h-11 px-2 py-1 rounded-[14px] cursor-pointer"
            />
          </div>

          <div className="space-y-2 text-sm pt-1">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={allowVideos}
                onChange={(e) => setAllowVideos(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Allow videos</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={keepLocalCache}
                onChange={(e) => setKeepLocalCache(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Keep local cache for fast ZIP</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <PillButton variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</PillButton>
            <PillButton type="submit" disabled={creating}>{creating ? 'Creating...' : 'Create'}</PillButton>
          </div>
        </form>
      </GlassModal>

      <GlassModal
        open={!!qrEvent}
        title={qrEvent ? qrEvent.name : ''}
        onClose={() => setQrEvent(null)}
        maxWidth="max-w-sm"
      >
        {qrEvent && (
          <div className="text-center space-y-5">
            <div className="inline-block p-4 rounded-[24px] bg-white border border-slate-900/6 shadow-sm">
              <img
                src={`/api/admin/events/${qrEvent.id}/qr?format=svg`}
                alt="QR"
                className="w-52 h-52 mx-auto"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=png`} download={`${qrEvent.slug}-qr.png`}>
                <PillButton className="w-full">
                  <Download className="w-4 h-4" />
                  <span>PNG</span>
                </PillButton>
              </a>
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=svg`} download={`${qrEvent.slug}-qr.svg`}>
                <PillButton variant="secondary" className="w-full">SVG</PillButton>
              </a>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
