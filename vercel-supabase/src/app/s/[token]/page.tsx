'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FolderLock,
  ImagePlus,
  Pencil,
  ShieldCheck,
  UploadCloud,
  Video,
  XCircle,
} from 'lucide-react';
import { GlassCard, GlassModal, PillButton, StatusBadge } from '@/components/GlassUI';
import { SafeshareLogo } from '@/components/SafeshareLogo';
import {
  apiFetch,
  formatBytes,
  generateHeicPreviewBlob,
  putToSignedUrl,
  sha256FileHex,
} from '@/lib/client-utils';

interface SharedItem {
  id: string;
  original_filename: string;
  media_kind: 'image' | 'video';
  size_bytes: number;
  guest_name: string;
  thumb_url: string;
  file_url: string;
}

interface SharedFolderResp {
  event: {
    name: string;
    slug: string;
    description: string;
    allow_videos: boolean;
    max_file_size_mb: number;
    accent_color: string;
    is_active: boolean;
  };
  role: 'upload_only' | 'viewer' | 'editor';
  allow_download: boolean;
  items: SharedItem[];
}

export default function SharedFolderPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<SharedFolderResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<SharedItem | null>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadedOk, setUploadedOk] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiFetch<SharedFolderResp>(`/api/s/${encodeURIComponent(token)}`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Folder unavailable');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || !data) return;
    const arr = Array.from(files);
    setUploadingCount(arr.length);
    for (const file of arr) {
      try {
        const [thumbBlob, shaHex] = await Promise.all([
          generateHeicPreviewBlob(file),
          sha256FileHex(file),
        ]);
        const mimeType = file.type || (file.name.toLowerCase().endsWith('.heic') ? 'image/heic' : 'image/jpeg');
        const intent = await apiFetch<{
          media_id: string;
          safe_original_filename: string;
          stored_filename: string;
          storage_path: string;
          upload_url: string;
          thumb_path: string | null;
          thumb_upload_url: string | null;
        }>(`/api/e/${encodeURIComponent(data.event.slug)}/upload-intent`, {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            mime_type: mimeType,
            size_bytes: file.size,
            has_thumb: Boolean(thumbBlob),
          }),
        });
        await putToSignedUrl(intent.upload_url, file, mimeType, () => {});
        if (thumbBlob && intent.thumb_upload_url) {
          await putToSignedUrl(intent.thumb_upload_url, thumbBlob, 'image/jpeg', () => {});
        }
        await apiFetch(`/api/e/${encodeURIComponent(data.event.slug)}/upload-complete`, {
          method: 'POST',
          body: JSON.stringify({
            media_id: intent.media_id,
            original_filename: intent.safe_original_filename,
            stored_filename: intent.stored_filename,
            mime_type: mimeType,
            size_bytes: file.size,
            sha256_hash: shaHex,
            guest_name: '',
            storage_path: intent.storage_path,
            thumb_path: intent.thumb_path,
          }),
        });
        setUploadedOk((n) => n + 1);
      } catch {
        // continue batch
      }
    }
    setUploadingCount(0);
    await load();
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard className="p-8 text-sm text-slate-600">Opening folder...</GlassCard>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard strong className="p-8 text-center space-y-3 max-w-sm w-full">
          <XCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-bold">Folder Unavailable</h1>
          <p className="text-xs text-slate-600">{error || 'Link invalid or revoked.'}</p>
        </GlassCard>
      </div>
    );
  }

  const canUpload = data.role === 'upload_only' || data.role === 'editor';
  const canView = data.role === 'viewer' || data.role === 'editor';

  return (
    <div className="min-h-screen px-4 py-6 sm:py-10">
      <div className="max-w-6xl mx-auto space-y-5">
        <GlassCard strong className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <SafeshareLogo size={42} />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">{data.event.name}</h1>
                <StatusBadge tone={data.role === 'editor' ? 'blue' : data.role === 'viewer' ? 'success' : 'neutral'}>
                  {data.role === 'editor' ? (
                    <>
                      <Pencil className="w-3 h-3" /> Read &amp; Write
                    </>
                  ) : data.role === 'viewer' ? (
                    <>
                      <Eye className="w-3 h-3" /> View Only
                    </>
                  ) : (
                    <>
                      <FolderLock className="w-3 h-3" /> Drop Only
                    </>
                  )}
                </StatusBadge>
              </div>
              {canView && (
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">{data.items.length} items</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canUpload && (
              <>
                <PillButton onClick={() => fileRef.current?.click()} disabled={uploadingCount > 0} className="!h-10 text-xs">
                  {uploadingCount > 0 ? <UploadCloud className="w-4 h-4 animate-pulse" /> : <Camera className="w-4 h-4" />}
                  <span>{uploadingCount > 0 ? `Uploading (${uploadingCount})...` : 'Add Photos'}</span>
                </PillButton>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept={data.event.allow_videos ? 'image/*,video/*,.heic,.heif' : 'image/*,.heic,.heif'}
                  className="hidden"
                  onChange={(e) => {
                    handleUploadFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </>
            )}
            {canView && data.allow_download && data.items.length > 0 && (
              <a href={`/api/s/${encodeURIComponent(token!)}/zip`}>
                <PillButton variant="secondary" className="!h-10 text-xs">
                  <Download className="w-4 h-4" />
                  <span>Download ZIP</span>
                </PillButton>
              </a>
            )}
          </div>
        </GlassCard>

        {uploadedOk > 0 && (
          <GlassCard className="px-4 py-3 flex items-center gap-2 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{uploadedOk} file(s) added to {data.event.name}.</span>
          </GlassCard>
        )}

        {!canView ? (
          <GlassCard className="p-10 text-center space-y-3 max-w-md mx-auto">
            <ShieldCheck className="w-10 h-10 text-[#007AFF] mx-auto" />
            <h2 className="text-lg font-semibold">Private Drop Folder</h2>
            <p className="text-xs text-slate-600">This folder allows uploads only. Existing photos are private to the organizer.</p>
            <PillButton onClick={() => fileRef.current?.click()}>
              <ImagePlus className="w-4 h-4" />
              <span>Upload Photos</span>
            </PillButton>
          </GlassCard>
        ) : data.items.length === 0 ? (
          <GlassCard className="p-12 text-center text-sm text-slate-500">
            This folder is empty.
          </GlassCard>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {data.items.map((m) => (
              <GlassCard key={m.id} className="overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setPreview(m)}
                  className="relative aspect-square w-full bg-slate-900/5 overflow-hidden cursor-pointer group"
                >
                  {m.thumb_url ? (
                    <img
                      src={m.thumb_url}
                      alt={m.original_filename}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <Video className="w-7 h-7" />
                    </div>
                  )}
                </button>
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{m.original_filename}</span>
                  {data.allow_download && (
                    <a
                      href={m.file_url}
                      download={m.original_filename}
                      className="p-1.5 rounded-full hover:bg-slate-900/6 text-slate-600 shrink-0"
                      title="Download"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </div>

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
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{formatBytes(preview.size_bytes)}</span>
              {data.allow_download && (
                <a href={preview.file_url} download={preview.original_filename}>
                  <PillButton className="!h-10 text-xs">
                    <Download className="w-4 h-4" />
                    <span>Download</span>
                  </PillButton>
                </a>
              )}
            </div>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
