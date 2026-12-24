'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderCog,
  FolderPlus,
  MoreVertical,
  Pause,
  Play,
  QrCode,
  Share2,
  SlidersHorizontal,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { GlassCard, GlassModal, IconPillButton, PillButton, StatusBadge } from '@/components/GlassUI';
import { ShareFolderModal } from '@/components/ShareFolderModal';
import { apiFetch, formatBytes } from '@/lib/client-utils';

interface SelectedFolder {
  id: string;
  name: string;
  path: string;
}

interface StorageConnection {
  id: string;
  provider: 'gdrive' | 'onedrive';
  account_email: string;
  selected_folders: SelectedFolder[];
}

interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  folder_name: string;
  storage_target_id?: string | null;
  storage_connection_id?: string | null;
  destination_folder_id?: string | null;
  destination_folder_name?: string | null;
  has_access_code: boolean;
  share_mode: 'upload_only' | 'viewer' | 'editor';
  allow_download: boolean;
  allow_guest_view: boolean;
  allow_guest_download: boolean;
  share_token: string | null;
  view_token: string | null;
  wall_token: string;
  drive_share_url: string;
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
  const [connections, setConnections] = useState<StorageConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [qrEvent, setQrEvent] = useState<AdminEvent | null>(null);
  const [shareEvent, setShareEvent] = useState<AdminEvent | null>(null);
  const [linksEvent, setLinksEvent] = useState<AdminEvent | null>(null);
  const [destEvent, setDestEvent] = useState<AdminEvent | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [folderName, setFolderName] = useState('');
  const [destinationChoice, setDestinationChoice] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [moderationMode, setModerationMode] = useState<'auto_approve' | 'require_approval'>('auto_approve');
  const [duplicateMode, setDuplicateMode] = useState<'flag' | 'reject'>('flag');
  const [allowVideos, setAllowVideos] = useState(true);
  const [keepCache, setKeepCache] = useState(true);
  const [allowGuestView, setAllowGuestView] = useState(false);
  const [allowGuestDownload, setAllowGuestDownload] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [evRes, stRes, connRes] = await Promise.all([
        apiFetch<{ events: AdminEvent[] }>('/api/admin/events'),
        apiFetch<{ targets: StorageTarget[] }>('/api/admin/storage'),
        apiFetch<{ connections: StorageConnection[] }>('/api/storage/connections'),
      ]);
      setEvents(evRes.events);
      setTargets(stRes.targets);
      setConnections(connRes.connections);
      setLinksEvent((prev) => (prev ? evRes.events.find((e) => e.id === prev.id) || null : null));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    const close = () => setMenuOpenId(null);
    if (menuOpenId) window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpenId]);

  const parseDestination = (choice: string) => {
    if (!choice) {
      return {
        storage_target_id: null,
        storage_connection_id: null,
        destination_folder_id: null,
        destination_folder_name: null,
        clear_storage_target: true,
        clear_storage_connection: true,
      };
    }
    if (choice.startsWith('conn::')) {
      const [, cid, fid, fname] = choice.split('::');
      return {
        storage_target_id: null,
        storage_connection_id: cid,
        destination_folder_id: fid || null,
        destination_folder_name: fname || null,
        clear_storage_target: true,
        clear_storage_connection: false,
      };
    }
    return {
      storage_target_id: choice.replace(/^target::/, ''),
      storage_connection_id: null,
      destination_folder_id: null,
      destination_folder_name: null,
      clear_storage_target: false,
      clear_storage_connection: true,
    };
  };

  const currentDestValue = (ev: AdminEvent) => {
    if (ev.storage_connection_id && ev.destination_folder_id) {
      return `conn::${ev.storage_connection_id}::${ev.destination_folder_id}::${ev.destination_folder_name || ''}`;
    }
    if (ev.storage_target_id) return `target::${ev.storage_target_id}`;
    return '';
  };

  const patchGuestFlags = async (
    ev: AdminEvent,
    patch: { allow_guest_view?: boolean; allow_guest_download?: boolean },
  ) => {
    await apiFetch(`/api/admin/events/${ev.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await loadAll();
  };

  const changeDestination = async (evId: string, choice: string) => {
    await apiFetch(`/api/admin/events/${evId}`, {
      method: 'PATCH',
      body: JSON.stringify(parseDestination(choice)),
    });
    setDestEvent(null);
    await loadAll();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const dest = parseDestination(destinationChoice);
      await apiFetch('/api/admin/events', {
        method: 'POST',
        body: JSON.stringify({
          name,
          folder_name: folderName || name,
          storage_target_id: dest.storage_target_id,
          storage_connection_id: dest.storage_connection_id,
          destination_folder_id: dest.destination_folder_id,
          destination_folder_name: dest.destination_folder_name,
          access_code: accessCode || null,
          moderation_mode: moderationMode,
          duplicate_mode: duplicateMode,
          allow_videos: allowVideos,
          keep_local_cache: keepCache,
          allow_guest_view: allowGuestView,
          allow_guest_download: allowGuestDownload,
        }),
      });
      setCreateOpen(false);
      setName('');
      setFolderName('');
      setAccessCode('');
      setAllowGuestView(false);
      setAllowGuestDownload(false);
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
            const driveLink = ev.share_token ? `${window.location.origin}/s/${ev.share_token}` : guestLink;
            return (
              <GlassCard key={ev.id} className="p-5 flex flex-col justify-between gap-5 relative">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ev.accent_color || '#007AFF' }} />
                      <Link href={`/admin/events/${ev.id}`} className="text-lg font-semibold tracking-[-0.02em] hover:text-[#007AFF] truncate">
                        {ev.name}
                      </Link>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 relative">
                      <button
                        type="button"
                        aria-label="Folder options"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenId((prev) => (prev === ev.id ? null : ev.id));
                        }}
                        className="w-8 h-8 rounded-full hover:bg-slate-900/6 flex items-center justify-center text-slate-600 cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {menuOpenId === ev.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-10 z-40 w-56 ios-glass-strong rounded-[20px] p-1.5 text-xs font-medium text-[#0B1220] shadow-xl"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setShareEvent(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <Share2 className="w-4 h-4 text-[#007AFF]" />
                            <span>Share &amp; Access (Drive)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setLinksEvent(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <Eye className="w-4 h-4 text-emerald-600" />
                            <span>Guest Links (/e, /v, Wall)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setDestEvent(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <FolderCog className="w-4 h-4 text-slate-600" />
                            <span>Select Storage Folder</span>
                          </button>
                          <a
                            href={`/api/admin/events/${ev.id}/zip?scope=approved`}
                            onClick={() => setMenuOpenId(null)}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 text-left"
                          >
                            <Download className="w-4 h-4 text-slate-600" />
                            <span>Download Folder ZIP</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setQrEvent(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <QrCode className="w-4 h-4 text-slate-600" />
                            <span>QR Code</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              toggleActive(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-slate-900/6 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            {ev.is_active ? <Pause className="w-4 h-4 text-amber-600" /> : <Play className="w-4 h-4 text-emerald-600" />}
                            <span>{ev.is_active ? 'Pause Uploads' : 'Resume Uploads'}</span>
                          </button>
                          <div className="my-1 h-px bg-slate-900/8" />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              deleteEvent(ev);
                            }}
                            className="w-full px-3 py-2.5 rounded-[14px] hover:bg-rose-500/10 text-rose-600 flex items-center gap-2.5 cursor-pointer text-left"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Delete Folder</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {ev.resolved_storage && (
                    <p className="text-[11px] font-medium text-slate-500 truncate">
                      Destination: <span className="text-[#0B1220]">{ev.resolved_storage.name}</span>
                    </p>
                  )}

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

                  <div className="space-y-1.5 text-xs text-slate-700 pt-1">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span>Allow guests to view all event photos</span>
                      <input
                        type="checkbox"
                        checked={ev.allow_guest_view}
                        onChange={(e) =>
                          patchGuestFlags(ev, {
                            allow_guest_view: e.target.checked,
                            ...(e.target.checked ? {} : { allow_guest_download: false }),
                          })
                        }
                        className="w-4 h-4 accent-[#007AFF]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className={ev.allow_guest_view ? '' : 'text-slate-400'}>
                        Allow guests to download photos
                      </span>
                      <input
                        type="checkbox"
                        checked={ev.allow_guest_download}
                        disabled={!ev.allow_guest_view}
                        onChange={(e) =>
                          patchGuestFlags(ev, { allow_guest_download: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#007AFF] disabled:opacity-40"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5 pt-3 border-t border-slate-900/6">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyLink(ev.id, guestLink)}
                      className="ios-pill-btn flex-1 h-10 px-3.5 rounded-full bg-white/82 hover:bg-white border border-slate-900/8 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === ev.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === ev.id ? 'Copied' : 'Copy Upload Link'}</span>
                    </button>
                    <IconPillButton title="3 Sharing Links" onClick={() => setLinksEvent(ev)}>
                      <Eye className="w-4 h-4 text-emerald-600" />
                    </IconPillButton>
                    <IconPillButton title="Drive Invites & Access" onClick={() => setShareEvent(ev)}>
                      <Share2 className="w-4 h-4 text-[#007AFF]" />
                    </IconPillButton>
                    <a
                      href={driveLink}
                      target="_blank"
                      rel="noreferrer"
                      title="Open Folder Link"
                      className="ios-pill-btn w-10 h-10 rounded-full bg-white/82 hover:bg-white border border-slate-900/8 flex items-center justify-center text-slate-700"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                  <Link href={`/admin/events/${ev.id}`} className="block">
                    <PillButton className="w-full !h-10 text-xs">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Open Folder</span>
                    </PillButton>
                  </Link>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <ShareFolderModal
        eventId={shareEvent?.id || null}
        eventName={shareEvent?.name || ''}
        open={!!shareEvent}
        onClose={() => setShareEvent(null)}
        targets={targets}
        onUpdated={loadAll}
      />

      <GlassModal open={createOpen} title="New Event Folder" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Event name" className="ios-input w-full h-11 px-4 rounded-[14px] text-sm" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="Folder name (auto)" className="ios-input h-11 px-4 rounded-[14px] text-sm font-mono-code" />
            <select value={destinationChoice} onChange={(e) => setDestinationChoice(e.target.value)} className="ios-input h-11 px-3.5 rounded-[14px] text-sm">
              <option value="">Default Storage</option>
              {connections.some((c) => c.selected_folders.length > 0) && (
                <optgroup label="Connected Cloud OAuth Folders">
                  {connections.flatMap((c) =>
                    c.selected_folders.map((f) => (
                      <option key={`${c.id}-${f.id}`} value={`conn::${c.id}::${f.id}::${f.name}`}>
                        {c.provider === 'gdrive' ? 'GDrive' : 'OneDrive'} · {f.name} ({c.account_email})
                      </option>
                    )),
                  )}
                </optgroup>
              )}
              {targets.length > 0 && (
                <optgroup label="Manual Storage Targets">
                  {targets.map((t) => (
                    <option key={t.id} value={`target::${t.id}`}>{t.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Guest PIN (optional)" className="ios-input h-11 px-4 rounded-[14px] text-sm" />
            <select value={moderationMode} onChange={(e) => setModerationMode(e.target.value as 'auto_approve' | 'require_approval')} className="ios-input h-11 px-3.5 rounded-[14px] text-sm">
              <option value="auto_approve">Instant folder sync</option>
              <option value="require_approval">Approve before sync</option>
            </select>
          </div>
          <select value={duplicateMode} onChange={(e) => setDuplicateMode(e.target.value as 'flag' | 'reject')} className="ios-input w-full h-11 px-3.5 rounded-[14px] text-sm">
            <option value="flag">Flag duplicates</option>
            <option value="reject">Skip duplicates</option>
          </select>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={allowVideos} onChange={(e) => setAllowVideos(e.target.checked)} className="w-4 h-4 accent-[#007AFF]" />
              <span>Allow videos</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={keepCache} onChange={(e) => setKeepCache(e.target.checked)} className="w-4 h-4 accent-[#007AFF]" />
              <span>Keep Supabase cache for fast ZIP</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={allowGuestView}
                onChange={(e) => {
                  setAllowGuestView(e.target.checked);
                  if (!e.target.checked) setAllowGuestDownload(false);
                }}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Allow guests to view all event photos</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={allowGuestDownload}
                disabled={!allowGuestView}
                onChange={(e) => setAllowGuestDownload(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF] disabled:opacity-40"
              />
              <span className={allowGuestView ? '' : 'text-slate-400'}>Allow guests to download photos</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <PillButton variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</PillButton>
            <PillButton type="submit" disabled={creating}>{creating ? 'Creating...' : 'Create'}</PillButton>
          </div>
        </form>
      </GlassModal>

      <GlassModal open={!!destEvent} title={destEvent ? `Storage Folder — ${destEvent.name}` : ''} onClose={() => setDestEvent(null)} maxWidth="max-w-md">
        {destEvent && (
          <select
            defaultValue={currentDestValue(destEvent)}
            onChange={(e) => changeDestination(destEvent.id, e.target.value)}
            className="ios-input w-full h-11 px-3.5 rounded-[14px] text-sm"
          >
            <option value="">Default Storage Target</option>
            {connections.some((c) => c.selected_folders.length > 0) && (
              <optgroup label="Connected Cloud OAuth Folders">
                {connections.flatMap((c) =>
                  c.selected_folders.map((f) => (
                    <option key={`${c.id}-${f.id}`} value={`conn::${c.id}::${f.id}::${f.name}`}>
                      {c.provider === 'gdrive' ? 'GDrive' : 'OneDrive'} · {f.name} ({c.account_email})
                    </option>
                  )),
                )}
              </optgroup>
            )}
            {targets.length > 0 && (
              <optgroup label="Manual Storage Targets">
                {targets.map((t) => (
                  <option key={t.id} value={`target::${t.id}`}>{t.name} ({t.kind})</option>
                ))}
              </optgroup>
            )}
          </select>
        )}
      </GlassModal>

      <GlassModal open={!!linksEvent} title={linksEvent ? `Share Links — ${linksEvent.name}` : ''} onClose={() => setLinksEvent(null)} maxWidth="max-w-lg">
        {linksEvent && (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-[16px] bg-white/75 border border-slate-900/6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#007AFF]" /> 1. Upload Link (/e/{linksEvent.slug})
                </span>
                <StatusBadge tone="blue">Upload Drop</StatusBadge>
              </div>
              <div className="flex gap-2">
                <input readOnly value={`${window.location.origin}/e/${linksEvent.slug}`} className="ios-input flex-1 h-9 px-3 rounded-full text-xs font-mono-code" />
                <PillButton variant="secondary" className="!h-9 px-3 text-xs" onClick={() => copyLink(`l-up-${linksEvent.id}`, `${window.location.origin}/e/${linksEvent.slug}`)}>
                  {copiedId === `l-up-${linksEvent.id}` ? 'Copied' : 'Copy'}
                </PillButton>
              </div>
            </div>

            <div className="p-3.5 rounded-[16px] bg-white/75 border border-slate-900/6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-emerald-600" /> 2. View / Gallery Link (/v/...)
                </span>
                <StatusBadge tone={linksEvent.allow_guest_view ? 'success' : 'neutral'}>
                  {linksEvent.allow_guest_view ? (linksEvent.allow_guest_download ? 'View + Download' : 'View Only') : 'Disabled'}
                </StatusBadge>
              </div>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={linksEvent.view_token ? `${window.location.origin}/v/${linksEvent.view_token}` : `${window.location.origin}/e/${linksEvent.slug}`}
                  className="ios-input flex-1 h-9 px-3 rounded-full text-xs font-mono-code"
                />
                <PillButton
                  variant="secondary"
                  className="!h-9 px-3 text-xs"
                  onClick={() => copyLink(`l-view-${linksEvent.id}`, `${window.location.origin}/v/${linksEvent.view_token || ''}`)}
                >
                  {copiedId === `l-view-${linksEvent.id}` ? 'Copied' : 'Copy'}
                </PillButton>
              </div>
            </div>

            <div className="p-3.5 rounded-[16px] bg-white/75 border border-slate-900/6 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-purple-600" /> 3. Live Wall Link
                </span>
                <StatusBadge tone="neutral">Slideshow</StatusBadge>
              </div>
              <div className="flex gap-2">
                <input readOnly value={`${window.location.origin}/wall/${linksEvent.slug}?token=${linksEvent.wall_token}`} className="ios-input flex-1 h-9 px-3 rounded-full text-xs font-mono-code" />
                <PillButton variant="secondary" className="!h-9 px-3 text-xs" onClick={() => copyLink(`l-wall-${linksEvent.id}`, `${window.location.origin}/wall/${linksEvent.slug}?token=${linksEvent.wall_token}`)}>
                  {copiedId === `l-wall-${linksEvent.id}` ? 'Copied' : 'Copy'}
                </PillButton>
              </div>
            </div>
          </div>
        )}
      </GlassModal>

      <GlassModal open={!!qrEvent} title={qrEvent ? qrEvent.name : ''} onClose={() => setQrEvent(null)} maxWidth="max-w-sm">
        {qrEvent && (
          <div className="text-center space-y-5">
            <div className="inline-block p-4 rounded-[24px] bg-white border border-slate-900/6 shadow-sm">
              <img src={`/api/admin/events/${qrEvent.id}/qr?format=svg`} alt="QR" className="w-52 h-52 mx-auto" />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=png`} download={`${qrEvent.slug}-qr.png`}>
                <PillButton className="w-full"><Download className="w-4 h-4" /> PNG</PillButton>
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
