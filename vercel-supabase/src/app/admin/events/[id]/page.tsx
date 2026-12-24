'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Heart,
  ShieldAlert,
  Trash2,
  Tv,
  Video,
  XCircle,
} from 'lucide-react';
import { GlassCard, GlassModal, PillButton, SegmentedControl, StatusBadge } from '@/components/GlassUI';
import { apiFetch, formatBytes } from '@/lib/client-utils';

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
  is_duplicate: boolean;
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
  resolved_storage: { name: string } | null;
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

  const loadData = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const statusParam = filter === 'favorites' ? 'approved' : filter;
      const favParam = filter === 'favorites' ? 'true' : 'false';
      const [evRes, mediaRes] = await Promise.all([
        apiFetch<{ event: AdminEvent }>(`/api/admin/events/${id}`),
        apiFetch<{ items: MediaItem[] }>(`/api/admin/events/${id}/media?status=${statusParam}&favorites=${favParam}`),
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
      <GlassCard strong className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <Link href="/admin" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" /> All Event Folders
          </Link>
          <h1 className="text-2xl font-bold tracking-tight mt-1">{event.name}</h1>
          <p className="text-xs font-mono-code text-slate-500">
            /{event.folder_name} · {event.resolved_storage?.name || 'Supabase Private Bucket'} · {event.stats.total_media} items ({formatBytes(event.stats.total_bytes)})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/wall/${event.slug}?token=${event.wall_token}`} target="_blank" rel="noreferrer">
            <PillButton variant="secondary" className="!min-h-[40px] text-xs">
              <Tv className="w-4 h-4" /> Live Wall
            </PillButton>
          </a>
          <a href={`/api/admin/events/${event.id}/zip?scope=approved`}>
            <PillButton className="!min-h-[40px] text-xs">
              <Download className="w-4 h-4" /> Download ZIP
            </PillButton>
          </a>
        </div>
      </GlassCard>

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

      {items.length === 0 ? (
        <GlassCard className="p-12 text-center text-sm text-slate-500">No photos in this view yet.</GlassCard>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {items.map((m) => (
            <GlassCard key={m.id} className="overflow-hidden flex flex-col">
              <button type="button" onClick={() => setPreview(m)} className="relative aspect-square w-full bg-slate-900/5 overflow-hidden cursor-pointer">
                {m.has_thumb ? (
                  <img src={m.thumb_url} alt={m.original_filename} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-2">
                    <Video className="w-7 h-7" />
                    <span className="text-[11px] font-mono-code truncate max-w-full">{m.original_filename}</span>
                  </div>
                )}
                <div className="absolute bottom-2 right-2">
                  <StatusBadge tone={m.sync_status === 'synced' ? 'success' : m.sync_status === 'failed' ? 'danger' : 'blue'}>
                    {m.sync_status}
                  </StatusBadge>
                </div>
              </button>
              <div className="p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium truncate">{m.guest_name || 'Guest'}</span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => favorite(m)} className="p-1.5 rounded-full cursor-pointer">
                      <Heart className={`w-3.5 h-3.5 ${m.is_favorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(m)} className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {m.status === 'pending' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => approve(m.id)} className="py-1.5 rounded-full bg-emerald-500/15 text-emerald-800 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button type="button" onClick={() => reject(m.id)} className="py-1.5 rounded-full bg-rose-500/12 text-rose-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer">
                      <XCircle className="w-3.5 h-3.5" /> Hide
                    </button>
                  </div>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <GlassModal open={!!preview} title={preview?.original_filename || 'Preview'} onClose={() => setPreview(null)} maxWidth="max-w-3xl">
        {preview && (
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden bg-slate-950 flex items-center justify-center max-h-[60vh]">
              {preview.media_kind === 'video' ? (
                <video src={preview.file_url} controls className="max-h-[60vh]" />
              ) : (
                <img src={preview.file_url} alt={preview.original_filename} className="max-h-[60vh] object-contain" />
              )}
            </div>
            {preview.sync_error && <p className="text-xs font-mono-code text-rose-600">{preview.sync_error}</p>}
          </div>
        )}
      </GlassModal>

      <GlassModal open={!!deleteTarget} title="Delete Photo" onClose={() => setDeleteTarget(null)} maxWidth="max-w-md">
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-amber-500/10 text-xs text-amber-900">
              <ShieldAlert className="w-5 h-5 shrink-0 text-amber-600" />
              <p>Default removes from Safeshare &amp; Supabase cache only; remote Google Drive / OneDrive files stay safe.</p>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={deleteRemote} onChange={(e) => setDeleteRemote(e.target.checked)} className="w-4 h-4 accent-rose-600" />
              <span>Also delete from Google Drive / OneDrive</span>
            </label>
            <div className="flex justify-end gap-2">
              <PillButton variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</PillButton>
              <PillButton variant="danger" onClick={confirmDelete}>Delete</PillButton>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
