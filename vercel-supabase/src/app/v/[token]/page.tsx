'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Camera,
  Download,
  EyeOff,
  FolderHeart,
  Image as ImageIcon,
  Lock,
  Video,
  X,
} from 'lucide-react';
import { GlassCard, GlassModal, PillButton, StatusBadge } from '@/components/GlassUI';
import { PicpoolLogo } from '@/components/SafeshareLogo';
import { apiFetch, formatBytes } from '@/lib/client-utils';

interface GuestViewItem {
  id: string;
  original_filename: string;
  media_kind: 'image' | 'video';
  size_bytes: number;
  guest_name: string;
  has_thumb: boolean;
  created_at: string;
  thumb_url: string;
  download_url: string | null;
}

interface GuestViewPayload {
  event: {
    name: string;
    slug: string;
    description: string;
    accent_color: string;
    allow_guest_download: boolean;
    is_active: boolean;
    upload_url: string;
  };
  items: GuestViewItem[];
}

export default function GuestViewPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<GuestViewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<GuestViewItem | null>(null);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    setError(null);
    apiFetch<GuestViewPayload>(`/api/v/${encodeURIComponent(token)}/media`)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard className="w-full max-w-md p-8 text-center text-sm text-slate-600">
          Loading event gallery...
        </GlassCard>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard strong className="w-full max-w-md p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-[16px] bg-amber-500/12 text-amber-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Gallery Unavailable</h1>
          <p className="text-sm text-slate-600">
            {error || 'Guest viewing is disabled or this link is invalid.'}
          </p>
        </GlassCard>
      </div>
    );
  }

  const { event, items } = data;

  return (
    <div className="min-h-screen px-4 py-6 sm:py-10">
      <div className="max-w-5xl mx-auto space-y-5">
        <GlassCard strong className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <PicpoolLogo size={44} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] truncate">
                  {event.name}
                </h1>
                <StatusBadge tone={event.allow_guest_download ? 'success' : 'neutral'}>
                  {event.allow_guest_download ? (
                    <>
                      <Download className="w-3 h-3" /> Downloads On
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3" /> View Only
                    </>
                  )}
                </StatusBadge>
              </div>
              {event.description && (
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5 truncate">{event.description}</p>
              )}
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {items.length} approved {items.length === 1 ? 'item' : 'items'} · Read-only shared gallery
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link href={event.upload_url}>
              <PillButton className="!h-11 px-4 text-xs sm:text-sm">
                <Camera className="w-4 h-4" />
                <span>Add Photos</span>
              </PillButton>
            </Link>
          </div>
        </GlassCard>

        {items.length === 0 ? (
          <GlassCard className="p-12 text-center space-y-3">
            <FolderHeart className="w-10 h-10 text-[#007AFF] mx-auto" />
            <h2 className="text-lg font-semibold">No photos approved yet</h2>
            <p className="text-sm text-slate-500">Be the first to share a moment in this Picpool album.</p>
          </GlassCard>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
            {items.map((item) => (
              <GlassCard key={item.id} className="overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setPreview(item)}
                  className="relative aspect-square w-full bg-slate-900/5 overflow-hidden cursor-pointer group"
                >
                  {item.has_thumb ? (
                    <img
                      src={item.thumb_url}
                      alt={item.original_filename}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      {item.media_kind === 'video' ? (
                        <Video className="w-7 h-7" />
                      ) : (
                        <ImageIcon className="w-7 h-7" />
                      )}
                    </div>
                  )}
                </button>
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate text-[#0B1220]">
                      {item.guest_name || 'Guest'}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {formatBytes(item.size_bytes)}
                    </p>
                  </div>
                  {item.download_url && (
                    <a
                      href={item.download_url}
                      download={item.original_filename}
                      onClick={(e) => e.stopPropagation()}
                      className="w-9 h-9 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 text-[#007AFF] flex items-center justify-center shrink-0"
                      title="Download original"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </div>

      <GlassModal
        open={!!preview}
        title={preview?.original_filename || 'Photo'}
        onClose={() => setPreview(null)}
        maxWidth="max-w-3xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="rounded-[20px] overflow-hidden bg-slate-950 flex items-center justify-center max-h-[62vh]">
              {preview.has_thumb ? (
                <img
                  src={preview.download_url && preview.media_kind === 'image' ? preview.download_url : preview.thumb_url}
                  alt={preview.original_filename}
                  className="max-h-[62vh] object-contain select-none"
                  onContextMenu={(e) => {
                    if (!event.allow_guest_download) e.preventDefault();
                  }}
                />
              ) : (
                <div className="p-10 text-slate-300 text-sm">Preview cached thumbnail unavailable</div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>
                {preview.guest_name || 'Guest'} · {formatBytes(preview.size_bytes)}
              </span>
              <div className="flex items-center gap-2">
                {preview.download_url ? (
                  <a href={preview.download_url} download={preview.original_filename}>
                    <PillButton className="!h-10 text-xs">
                      <Download className="w-4 h-4" />
                      <span>Download Original</span>
                    </PillButton>
                  </a>
                ) : (
                  <span className="text-xs text-slate-500">Downloads disabled by host</span>
                )}
                <PillButton variant="secondary" className="!h-10 text-xs" onClick={() => setPreview(null)}>
                  <X className="w-4 h-4" />
                  <span>Close</span>
                </PillButton>
              </div>
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
