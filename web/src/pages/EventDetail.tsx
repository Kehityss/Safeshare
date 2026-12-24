import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Tv,
  Video,
  XCircle,
} from 'lucide-react';
import { AdminEvent, MediaItem, apiFetch, formatBytes } from '../lib/api';
import {
  GlassCard,
  GlassModal,
  PillButton,
  SegmentedControl,
  StatusBadge,
} from '../components/GlassUI';

type FilterTab = 'all' | 'approved' | 'pending' | 'favorites';

export default function EventDetail() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [deleteRemote, setDeleteRemote] = useState(false);

  const loadData = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const statusParam = filter === 'favorites' ? 'approved' : filter;
      const favParam = filter === 'favorites' ? 'true' : 'false';
      const [evRes, mediaRes] = await Promise.all([
        apiFetch<{ event: AdminEvent }>(`/api/admin/events/${id}`),
        apiFetch<{ items: MediaItem[] }>(
          `/api/admin/events/${id}/media?status=${statusParam}&favorites=${favParam}`,
        ),
      ]);
      setEvent(evRes.event);
      setItems(mediaRes.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id, filter]);

  const handleApprove = async (mediaId: string) => {
    await apiFetch(`/api/admin/media/${mediaId}/approve`, { method: 'POST' });
    await loadData();
  };

  const handleReject = async (mediaId: string) => {
    await apiFetch(`/api/admin/media/${mediaId}/reject`, { method: 'POST' });
    await loadData();
  };

  const handleFavorite = async (m: MediaItem) => {
    await apiFetch(`/api/admin/media/${m.id}/favorite`, {
      method: 'POST',
      body: JSON.stringify({ is_favorite: !m.is_favorite }),
    });
    setItems((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, is_favorite: !m.is_favorite } : x)),
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(
      `/api/admin/media/${deleteTarget.id}?delete_remote=${deleteRemote ? 'true' : 'false'}`,
      { method: 'DELETE' },
    );
    setDeleteTarget(null);
    setDeleteRemote(false);
    if (preview?.id === deleteTarget.id) setPreview(null);
    await loadData();
  };

  const retrySyncs = async () => {
    if (!id) return;
    await apiFetch('/api/admin/sync/retry', {
      method: 'POST',
      body: JSON.stringify({ event_id: id }),
    });
    await loadData();
  };

  if (loading && !event) {
    return <GlassCard className="p-10 text-center text-sm text-slate-600">Loading event...</GlassCard>;
  }

  if (!event) {
    return <GlassCard className="p-10 text-center text-sm text-rose-600">Event not found.</GlassCard>;
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <GlassCard strong className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Event Folders
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
          <p className="text-xs font-mono-code text-slate-500">
            Folder: /{event.folder_name} · Storage:{' '}
            {event.resolved_storage ? event.resolved_storage.name : 'Local Uploads'} ·{' '}
            {event.stats.total_media} items ({formatBytes(event.stats.total_bytes)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a href={`/wall/${event.slug}?token=${event.wall_token}`} target="_blank" rel="noreferrer">
            <PillButton variant="secondary" className="!min-h-[40px] text-xs">
              <Tv className="w-4 h-4" />
              <span>Live Wall</span>
            </PillButton>
          </a>
          <PillButton variant="secondary" onClick={retrySyncs} className="!min-h-[40px] text-xs">
            <RefreshCw className="w-4 h-4" />
            <span>Retry Syncs</span>
          </PillButton>
          <a href={`/api/admin/events/${event.id}/zip?scope=approved`}>
            <PillButton variant="primary" className="!min-h-[40px] text-xs">
              <Download className="w-4 h-4" />
              <span>Download ZIP</span>
            </PillButton>
          </a>
          {filter === 'favorites' && (
            <a href={`/api/admin/events/${event.id}/zip?scope=favorites`}>
              <PillButton variant="secondary" className="!min-h-[40px] text-xs">
                <Heart className="w-4 h-4 text-rose-500" />
                <span>Favorites ZIP</span>
              </PillButton>
            </a>
          )}
        </div>
      </GlassCard>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'approved', label: 'Approved' },
            { value: 'pending', label: 'Pending Review', badge: event.stats.pending_media },
            { value: 'favorites', label: 'Favorites' },
          ]}
        />
        <a
          href={`/e/${event.slug}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline"
        >
          <span>Open Guest Drop Link</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Gallery Grid */}
      {items.length === 0 ? (
        <GlassCard className="p-12 text-center space-y-2">
          <p className="font-semibold text-[#0F172A]">No photos in this view yet</p>
          <p className="text-sm text-slate-500">
            Share the guest link or QR code—uploads land privately here and in your event folder.
          </p>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {items.map((m) => (
            <GlassCard key={m.id} className="overflow-hidden flex flex-col">
              <button
                type="button"
                onClick={() => setPreview(m)}
                className="relative aspect-square w-full bg-slate-900/5 overflow-hidden cursor-pointer group"
              >
                {m.has_thumb ? (
                  <img
                    src={m.thumb_url}
                    alt={m.original_filename}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1 p-2">
                    <Video className="w-7 h-7" />
                    <span className="text-[11px] font-mono-code truncate max-w-full">
                      {m.original_filename}
                    </span>
                  </div>
                )}

                <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                  {m.status === 'pending' && <StatusBadge tone="warning">Pending</StatusBadge>}
                  {m.status === 'rejected' && <StatusBadge tone="danger">Hidden</StatusBadge>}
                  {m.is_duplicate && <StatusBadge tone="neutral">Duplicate</StatusBadge>}
                </div>

                <div className="absolute bottom-2 right-2">
                  <StatusBadge
                    tone={
                      m.sync_status === 'synced'
                        ? 'success'
                        : m.sync_status === 'failed'
                          ? 'danger'
                          : 'blue'
                    }
                  >
                    {m.sync_status}
                  </StatusBadge>
                </div>
              </button>

              <div className="p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-medium truncate text-[#0F172A]">
                    {m.guest_name || 'Guest'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleFavorite(m)}
                      className="p-1.5 rounded-full hover:bg-slate-900/6 cursor-pointer"
                      title="Favorite"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${
                          m.is_favorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(m);
                        setDeleteRemote(false);
                      }}
                      className="p-1.5 rounded-full hover:bg-rose-500/10 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {m.status === 'pending' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApprove(m.id)}
                      className="py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(m.id)}
                      className="py-1.5 rounded-full bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Hide
                    </button>
                  </div>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      <GlassModal
        open={!!preview}
        title={preview?.original_filename || 'Preview'}
        onClose={() => setPreview(null)}
        maxWidth="max-w-3xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden bg-slate-950/90 max-h-[60vh] flex items-center justify-center">
              {preview.media_kind === 'video' ? (
                <video src={preview.file_url} controls className="max-h-[60vh] w-auto" />
              ) : (
                <img
                  src={preview.file_url}
                  alt={preview.original_filename}
                  className="max-h-[60vh] w-auto object-contain"
                />
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white/60 p-3 rounded-2xl border border-slate-900/6">
              <div>
                <span className="text-slate-500 block">Guest</span>
                <span className="font-semibold">{preview.guest_name || 'Anonymous'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Size</span>
                <span className="font-semibold tabular-nums">{formatBytes(preview.size_bytes)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Storage Sync</span>
                <span className="font-semibold">{preview.sync_status}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Stored Name</span>
                <span className="font-mono-code truncate block">{preview.stored_filename}</span>
              </div>
            </div>
            {preview.sync_error && (
              <div className="p-3 rounded-2xl bg-rose-500/10 text-xs text-rose-700 font-mono-code">
                {preview.sync_error}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <a href={preview.file_url} download={preview.original_filename}>
                <PillButton variant="primary">
                  <Download className="w-4 h-4" />
                  <span>Download Original</span>
                </PillButton>
              </a>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Safe Delete Modal */}
      <GlassModal
        open={!!deleteTarget}
        title="Delete Photo"
        onClose={() => setDeleteTarget(null)}
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-900">
              <ShieldAlert className="w-5 h-5 shrink-0 text-amber-600" />
              <p>
                By default, deleting removes <strong>{deleteTarget.original_filename}</strong> from Safeshare&apos;s panel and local cache only. Files already copied to OneDrive or Google Drive stay safe.
              </p>
            </div>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={deleteRemote}
                onChange={(e) => setDeleteRemote(e.target.checked)}
                className="w-4 h-4 accent-rose-600"
              />
              <span>Also delete from OneDrive / Google Drive / S3</span>
            </label>
            <div className="flex justify-end gap-2">
              <PillButton variant="secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </PillButton>
              <PillButton variant="danger" onClick={confirmDelete}>
                Delete Photo
              </PillButton>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
