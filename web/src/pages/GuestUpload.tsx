import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  FolderLock,
  ImagePlus,
  Lock,
  RotateCw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {
  PublicEvent,
  apiFetch,
  formatBytes,
  generateHeicPreviewBlob,
  uploadMediaWithProgress,
} from '../lib/api';
import { GlassCard, PillButton, StatusBadge } from '../components/GlassUI';

interface QueueItem {
  localId: string;
  file: File;
  previewUrl: string | null;
  progress: number;
  state: 'queued' | 'uploading' | 'done' | 'duplicate' | 'error';
  message?: string;
}

export default function GuestUpload() {
  const { slug } = useParams<{ slug: string }>();
  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accessCode, setAccessCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [eventToken, setEventToken] = useState<string | null>(() =>
    slug ? sessionStorage.getItem(`safeshare_ev_tok_${slug}`) : null,
  );

  const [guestName, setGuestName] = useState(() => localStorage.getItem('safeshare_guest_name') || '');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const processingRef = useRef(false);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setLoadError(null);
    const headers: HeadersInit = eventToken ? { 'x-event-token': eventToken } : {};
    apiFetch<PublicEvent>(`/api/e/${encodeURIComponent(slug)}`, { headers })
      .then((ev) => setEvent(ev))
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, [slug, eventToken]);

  useEffect(() => {
    localStorage.setItem('safeshare_guest_name', guestName);
  }, [guestName]);

  useEffect(() => {
    if (!slug || !event || !event.unlocked || processingRef.current) return;
    const next = queue.find((q) => q.state === 'queued');
    if (!next) return;

    processingRef.current = true;
    (async () => {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === next.localId ? { ...item, state: 'uploading', progress: 5 } : item,
        ),
      );
      try {
        const companion = await generateHeicPreviewBlob(next.file);
        const res = await uploadMediaWithProgress(
          slug,
          next.file,
          guestName,
          eventToken,
          companion,
          (pct) => {
            setQueue((prev) =>
              prev.map((item) =>
                item.localId === next.localId ? { ...item, progress: pct } : item,
              ),
            );
          },
        );
        const isDup = res.status === 'duplicate' || res.status === 'uploaded_duplicate';
        setQueue((prev) =>
          prev.map((item) =>
            item.localId === next.localId
              ? {
                  ...item,
                  state: isDup ? 'duplicate' : 'done',
                  progress: 100,
                  message:
                    res.status === 'duplicate'
                      ? 'Already in event folder'
                      : res.moderation_status === 'pending'
                        ? 'Sent for organizer review'
                        : 'Saved in event folder',
                }
              : item,
          ),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setQueue((prev) =>
          prev.map((item) =>
            item.localId === next.localId ? { ...item, state: 'error', message: msg } : item,
          ),
        );
      } finally {
        processingRef.current = false;
      }
    })();
  }, [queue, slug, event, guestName, eventToken]);

  const enqueueFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: QueueItem[] = Array.from(files).map((file) => {
      const isStandardImg =
        file.type.startsWith('image/') &&
        !file.name.toLowerCase().endsWith('.heic') &&
        !file.name.toLowerCase().endsWith('.heif');
      return {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: isStandardImg ? URL.createObjectURL(file) : null,
        progress: 0,
        state: 'queued',
      };
    });
    setQueue((prev) => [...added, ...prev]);
  };

  const retryItem = (localId: string) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, state: 'queued', progress: 0, message: undefined } : item,
      ),
    );
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setVerifying(true);
    setCodeError(null);
    try {
      const res = await apiFetch<{ ok: boolean; token: string }>(
        `/api/e/${encodeURIComponent(slug)}/verify`,
        {
          method: 'POST',
          body: JSON.stringify({ access_code: accessCode }),
        },
      );
      sessionStorage.setItem(`safeshare_ev_tok_${slug}`, res.token);
      setEventToken(res.token);
      setEvent((prev) => (prev ? { ...prev, unlocked: true } : prev));
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Invalid code');
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard className="w-full max-w-md p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-900/6 animate-pulse mx-auto mb-4" />
          <div className="h-5 w-44 bg-slate-900/8 rounded-full animate-pulse mx-auto mb-2" />
          <div className="h-4 w-56 bg-slate-900/6 rounded-full animate-pulse mx-auto" />
        </GlassCard>
      </div>
    );
  }

  if (loadError || !event) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <GlassCard className="w-full max-w-md p-8 text-center space-y-3">
          <XCircle className="w-11 h-11 text-rose-500 mx-auto" />
          <h1 className="text-xl font-semibold tracking-tight">Event Folder Unavailable</h1>
          <p className="text-sm text-slate-600">{loadError || 'This upload link does not exist.'}</p>
        </GlassCard>
      </div>
    );
  }

  const acceptTypes = event.allow_videos ? 'image/*,video/*,.heic,.heif' : 'image/*,.heic,.heif';
  const doneCount = queue.filter((q) => q.state === 'done' || q.state === 'duplicate').length;

  return (
    <div className="min-h-screen px-4 py-6 sm:py-10 flex flex-col items-center">
      <div className="w-full max-w-lg space-y-4">
        {/* Header Card */}
        <GlassCard strong className="p-6 text-center space-y-3">
          <div
            className="w-14 h-14 rounded-[18px] mx-auto flex items-center justify-center text-white shadow-lg"
            style={{ backgroundColor: event.accent_color || '#007AFF' }}
          >
            <FolderLock className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">{event.name}</h1>
            {event.description && (
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">{event.description}</p>
            )}
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-xs font-medium text-emerald-800">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Private Drop · Only the organizer sees uploaded photos</span>
          </div>
        </GlassCard>

        {!event.is_active || event.is_expired ? (
          <GlassCard className="p-6 text-center space-y-2">
            <Lock className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="font-semibold text-[#0F172A]">
              {event.is_expired ? 'This upload link has expired' : 'Uploads are currently paused'}
            </p>
            <p className="text-sm text-slate-600">
              Please contact the event organizer for an updated upload link.
            </p>
          </GlassCard>
        ) : !event.unlocked ? (
          <GlassCard className="p-6">
            <form onSubmit={handleVerifyCode} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-[#007AFF]" />
                <h2 className="font-semibold text-base">Enter Event Access Code</h2>
              </div>
              <input
                type="password"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Event PIN or passcode"
                className="ios-input w-full min-h-[46px] px-4 rounded-2xl text-sm"
                required
              />
              {codeError && <p className="text-xs text-rose-600 font-medium">{codeError}</p>}
              <PillButton type="submit" disabled={verifying} className="w-full">
                {verifying ? 'Unlocking...' : 'Unlock Event Folder'}
              </PillButton>
            </form>
          </GlassCard>
        ) : (
          <>
            {/* Blind Upload Box */}
            <GlassCard className="p-5 sm:p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 uppercase tracking-wider mb-1.5">
                  Your Name (Optional)
                </label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="e.g. Alex Rivera"
                  className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm"
                />
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  enqueueFiles(e.dataTransfer.files);
                }}
                className={`rounded-[22px] border-2 border-dashed p-6 text-center transition-all ${
                  dragOver
                    ? 'border-[#007AFF] bg-[#007AFF]/8 scale-[0.99]'
                    : 'border-slate-900/12 bg-white/45'
                }`}
              >
                <UploadCloud className="w-10 h-10 text-[#007AFF] mx-auto mb-2.5" />
                <p className="text-sm font-semibold text-[#0F172A]">
                  Drop {event.allow_videos ? 'photos or videos' : 'photos'} here
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Up to {event.max_file_size_mb} MB per file · Direct to organizer&apos;s event folder
                </p>

                <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <PillButton
                    onClick={() => cameraInputRef.current?.click()}
                    className="w-full"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </PillButton>
                  <PillButton
                    variant="secondary"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>Choose Library</span>
                  </PillButton>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    enqueueFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={acceptTypes}
                  className="hidden"
                  onChange={(e) => {
                    enqueueFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </GlassCard>

            {/* Personal Session Receipts ONLY */}
            {queue.length > 0 && (
              <GlassCard className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#007AFF]" />
                    <h2 className="text-sm font-semibold">Your Uploads This Session</h2>
                  </div>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {doneCount}/{queue.length} sent
                  </span>
                </div>

                <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                  {queue.map((item) => (
                    <div
                      key={item.localId}
                      className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/75 border border-slate-900/6"
                    >
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-900/5 shrink-0 flex items-center justify-center">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ImagePlus className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate text-[#0F172A]">
                          {item.file.name}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                          <span className="tabular-nums">{formatBytes(item.file.size)}</span>
                          {item.message && <span>· {item.message}</span>}
                        </div>
                        {item.state === 'uploading' && (
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full bg-[#007AFF] transition-all duration-150"
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">
                        {item.state === 'done' && (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        )}
                        {item.state === 'duplicate' && (
                          <StatusBadge tone="neutral">Duplicate</StatusBadge>
                        )}
                        {item.state === 'queued' && (
                          <StatusBadge tone="blue">Queued</StatusBadge>
                        )}
                        {item.state === 'uploading' && (
                          <span className="text-xs font-semibold text-[#007AFF] tabular-nums">
                            {item.progress}%
                          </span>
                        )}
                        {item.state === 'error' && (
                          <button
                            type="button"
                            onClick={() => retryItem(item.localId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-rose-500/12 text-rose-700 text-xs font-semibold cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </GlassCard>
            )}
          </>
        )}
      </div>
    </div>
  );
}
