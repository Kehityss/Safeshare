import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { AdminEvent, StorageTarget, apiFetch, formatBytes } from '../lib/api';
import { GlassCard, GlassModal, PillButton, StatusBadge } from '../components/GlassUI';

export default function EventsPage() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [targets, setTargets] = useState<StorageTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [qrEvent, setQrEvent] = useState<AdminEvent | null>(null);
  const [zohoEvent, setZohoEvent] = useState<AdminEvent | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState('');
  const [folderName, setFolderName] = useState('');
  const [description, setDescription] = useState('');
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
          description,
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

  const handleDeleteEvent = async (ev: AdminEvent) => {
    if (!confirm(`Delete event folder "${ev.name}" from Safeshare? Files already synced to OneDrive/Google Drive stay safe unless remote deletion is chosen.`)) {
      return;
    }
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
            Create an event folder, pick OneDrive or Google Drive, and share a blind guest upload link.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link to="/admin/storage">
            <PillButton variant="secondary">
              <HardDrive className="w-4 h-4" />
              <span>Configure Storage ({targets.length})</span>
            </PillButton>
          </Link>
          <PillButton onClick={() => setCreateOpen(true)}>
            <FolderPlus className="w-4 h-4" />
            <span>New Event Folder</span>
          </PillButton>
        </div>
      </div>

      {error && (
        <GlassCard className="p-4 border-rose-500/30 text-sm text-rose-700">{error}</GlassCard>
      )}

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
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Create your first event folder to generate a private QR code and link where guests can upload directly into your OneDrive, Google Drive, or local folder.
          </p>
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
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: ev.accent_color }}
                        />
                        <Link
                          to={`/admin/events/${ev.id}`}
                          className="text-lg font-semibold tracking-tight text-[#0F172A] hover:text-[#007AFF] truncate"
                        >
                          {ev.name}
                        </Link>
                      </div>
                      <p className="text-xs font-mono-code text-slate-500 mt-0.5 truncate">
                        Folder: /{ev.folder_name}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleActive(ev)}
                      className="cursor-pointer shrink-0"
                      title="Toggle active status"
                    >
                      <StatusBadge tone={ev.is_active ? 'success' : 'warning'}>
                        {ev.is_active ? 'Active' : 'Paused'}
                      </StatusBadge>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge tone="blue">
                      <HardDrive className="w-3 h-3" />
                      {ev.resolved_storage ? ev.resolved_storage.name : 'Local Uploads'}
                    </StatusBadge>
                    {ev.has_access_code && (
                      <StatusBadge tone="neutral">
                        <Lock className="w-3 h-3" />
                        PIN Locked
                      </StatusBadge>
                    )}
                    {ev.stats.pending_media > 0 && (
                      <StatusBadge tone="warning">
                        {ev.stats.pending_media} pending review
                      </StatusBadge>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-white/55 border border-slate-900/5 text-xs">
                    <div>
                      <span className="text-slate-500 block">Uploads</span>
                      <span className="font-semibold text-sm tabular-nums">{ev.stats.total_media}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Volume</span>
                      <span className="font-semibold text-sm tabular-nums">
                        {formatBytes(ev.stats.total_bytes)}
                      </span>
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
                      {copiedId === ev.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Guest Link</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrEvent(ev)}
                      title="QR Code"
                      className="w-10 h-10 rounded-full bg-white/80 hover:bg-white border border-slate-900/8 flex items-center justify-center cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZohoEvent(ev)}
                      title="Zoho Creator Embed"
                      className="w-10 h-10 rounded-full bg-white/80 hover:bg-white border border-slate-900/8 flex items-center justify-center cursor-pointer"
                    >
                      <Code2 className="w-4 h-4" />
                    </button>
                    <a
                      href={guestLink}
                      target="_blank"
                      rel="noreferrer"
                      title="Open Guest Drop Page"
                      className="w-10 h-10 rounded-full bg-white/80 hover:bg-white border border-slate-900/8 flex items-center justify-center"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link to={`/admin/events/${ev.id}`} className="flex-1">
                      <PillButton variant="primary" className="w-full !min-h-[38px] !py-1.5 text-xs">
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Manage Photos &amp; ZIP</span>
                      </PillButton>
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev)}
                      title="Delete Event"
                      className="w-10 h-10 rounded-full hover:bg-rose-500/12 text-rose-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Create Event Modal */}
      <GlassModal open={createOpen} title="Create Event Folder" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
              Event Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!folderName) setFolderName('');
              }}
              placeholder="e.g. Priya & Rohan Wedding"
              className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Destination Folder Name
              </label>
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder={name || 'Auto from Event Name'}
                className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm font-mono-code"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Storage Destination
              </label>
              <select
                value={storageTargetId}
                onChange={(e) => setStorageTargetId(e.target.value)}
                className="ios-input w-full min-h-[44px] px-3 rounded-2xl text-sm"
              >
                <option value="">Default Storage Target</option>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.kind})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
              Guest Instructions (Optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Drop your best moments from tonight!"
              className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Guest PIN / Access Code (Optional)
              </label>
              <input
                type="text"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Leave blank for open link"
                className="ios-input w-full min-h-[44px] px-4 rounded-2xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Moderation Mode
              </label>
              <select
                value={moderationMode}
                onChange={(e) => setModerationMode(e.target.value as 'auto_approve' | 'require_approval')}
                className="ios-input w-full min-h-[44px] px-3 rounded-2xl text-sm"
              >
                <option value="auto_approve">Instant (Sync directly to folder)</option>
                <option value="require_approval">Hold until Admin approves</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Duplicate Photos
              </label>
              <select
                value={duplicateMode}
                onChange={(e) => setDuplicateMode(e.target.value as 'flag' | 'reject')}
                className="ios-input w-full min-h-[44px] px-3 rounded-2xl text-sm"
              >
                <option value="flag">Flag duplicate for review</option>
                <option value="reject">Skip duplicate automatically</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 uppercase mb-1">
                Accent Color
              </label>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="ios-input w-full h-[44px] px-2 py-1 rounded-2xl cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1 text-sm">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={allowVideos}
                onChange={(e) => setAllowVideos(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Allow video uploads (MP4 / MOV / WebM)</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={keepLocalCache}
                onChange={(e) => setKeepLocalCache(e.target.checked)}
                className="w-4 h-4 accent-[#007AFF]"
              />
              <span>Keep local cache copy after cloud sync (faster ZIP &amp; previews)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <PillButton variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </PillButton>
            <PillButton type="submit" disabled={creating}>
              {creating ? 'Creating...' : 'Create Event Folder'}
            </PillButton>
          </div>
        </form>
      </GlassModal>

      {/* QR Code Modal */}
      <GlassModal
        open={!!qrEvent}
        title={qrEvent ? `Share QR — ${qrEvent.name}` : ''}
        onClose={() => setQrEvent(null)}
        maxWidth="max-w-md"
      >
        {qrEvent && (
          <div className="text-center space-y-4">
            <div className="inline-block p-4 rounded-3xl bg-white shadow-sm border border-slate-900/8">
              <img
                src={`/api/admin/events/${qrEvent.id}/qr?format=svg`}
                alt="Event QR Code"
                className="w-56 h-56 mx-auto"
              />
            </div>
            <p className="text-xs font-mono-code text-slate-600 break-all bg-white/70 p-2.5 rounded-xl border border-slate-900/8">
              {window.location.origin}/e/{qrEvent.slug}
            </p>
            <div className="flex gap-2 justify-center">
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=png`} download={`${qrEvent.slug}-qr.png`}>
                <PillButton variant="primary">
                  <Download className="w-4 h-4" />
                  <span>Download PNG</span>
                </PillButton>
              </a>
              <a href={`/api/admin/events/${qrEvent.id}/qr?format=svg`} download={`${qrEvent.slug}-qr.svg`}>
                <PillButton variant="secondary">SVG</PillButton>
              </a>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Zoho Creator Embed Modal */}
      <GlassModal
        open={!!zohoEvent}
        title="Embed in Zoho Creator"
        onClose={() => setZohoEvent(null)}
      >
        {zohoEvent && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">
              Host Safeshare behind HTTPS (e.g. Cloudflare Tunnel or VPS) and add the Guest Uploader or Admin Panel to a <strong>Zoho Creator Page</strong> as an Externally Hosted Widget or HTML snippet:
            </p>
            <pre className="p-3.5 rounded-2xl bg-slate-900 text-slate-100 text-xs font-mono-code overflow-x-auto">
{`<iframe
  src="${window.location.origin}/e/${zohoEvent.slug}"
  style="width:100%;height:760px;border:0;border-radius:20px;"
  allow="camera; microphone"
></iframe>`}
            </pre>
            <p className="text-xs text-slate-500">
              Tip: Safeshare already sets <code className="font-mono-code">Content-Security-Policy: frame-ancestors</code> for <code className="font-mono-code">*.zoho.com</code> &amp; <code className="font-mono-code">*.zohocreator.com</code>.
            </p>
          </div>
        )}
      </GlassModal>
    </div>
  );
}
