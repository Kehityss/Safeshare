'use client';

import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Eye, Globe, Lock, Pencil, Trash2, UserPlus } from 'lucide-react';
import { GlassModal, PillButton, SegmentedControl, StatusBadge } from './GlassUI';
import { apiFetch } from '@/lib/client-utils';

interface InviteRow {
  id: string;
  email: string;
  role: 'viewer' | 'editor';
}

interface ShareState {
  share_mode: 'upload_only' | 'viewer' | 'editor';
  allow_download: boolean;
  share_token: string;
  share_url: string;
  storage_target_id: string | null;
  invites: InviteRow[];
}

export function ShareFolderModal({
  eventId,
  eventName,
  open,
  onClose,
  targets,
  onUpdated,
}: {
  eventId: string | null;
  eventName: string;
  open: boolean;
  onClose: () => void;
  targets: { id: string; name: string; kind: string }[];
  onUpdated: () => void;
}) {
  const [state, setState] = useState<ShareState | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'viewer' | 'editor'>('viewer');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!eventId) return;
    const data = await apiFetch<ShareState>(`/api/admin/events/${eventId}/share`);
    setState(data);
  };

  useEffect(() => {
    if (open && eventId) load();
  }, [open, eventId]);

  const patchShare = async (patch: Record<string, unknown>) => {
    if (!eventId) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/events/${eventId}/share`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await load();
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  const addInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !inviteEmail.trim()) return;
    await apiFetch(`/api/admin/events/${eventId}/share`, {
      method: 'POST',
      body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
    });
    setInviteEmail('');
    await load();
  };

  const removeInvite = async (inviteId: string) => {
    if (!eventId) return;
    await apiFetch(`/api/admin/events/${eventId}/share?invite_id=${inviteId}`, { method: 'DELETE' });
    await load();
  };

  const copyUrl = () => {
    if (!state?.share_url) return;
    navigator.clipboard.writeText(state.share_url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <GlassModal open={open} title={`Share "${eventName}"`} onClose={onClose} maxWidth="max-w-lg">
      {!state ? (
        <div className="py-8 text-center text-sm text-slate-500">Loading access settings...</div>
      ) : (
        <div className="space-y-5">
          {/* Destination Folder Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1.5">
              Destination Storage Folder
            </label>
            <select
              value={state.storage_target_id || ''}
              disabled={saving}
              onChange={(e) => patchShare({ storage_target_id: e.target.value || null })}
              className="ios-input w-full h-11 px-3.5 rounded-[14px] text-sm"
            >
              <option value="">Default Storage Target</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.kind})
                </option>
              ))}
            </select>
          </div>

          {/* Drive-style General Access */}
          <div className="p-4 rounded-[20px] bg-white/65 border border-slate-900/6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Globe className="w-4 h-4 text-[#007AFF]" />
                <span>Anyone with the link</span>
              </div>
              <StatusBadge tone={state.share_mode === 'upload_only' ? 'neutral' : 'blue'}>
                {state.share_mode === 'upload_only'
                  ? 'Drop-only'
                  : state.share_mode === 'viewer'
                    ? 'Read (Viewer)'
                    : 'Read & Write (Editor)'}
              </StatusBadge>
            </div>

            <SegmentedControl
              value={state.share_mode}
              onChange={(mode) => patchShare({ share_mode: mode })}
              options={[
                { value: 'upload_only', label: 'Drop-only' },
                { value: 'viewer', label: 'Viewer (Read)' },
                { value: 'editor', label: 'Editor (Read/Write)' },
              ]}
            />

            <label className="flex items-center justify-between pt-1 text-sm cursor-pointer">
              <span className="flex items-center gap-2 text-slate-700">
                <Download className="w-4 h-4 text-slate-500" />
                <span>Allow viewers/editors to download photos &amp; ZIP</span>
              </span>
              <input
                type="checkbox"
                checked={state.allow_download}
                onChange={(e) => patchShare({ allow_download: e.target.checked })}
                className="w-4 h-4 accent-[#007AFF]"
              />
            </label>
          </div>

          {/* Share Link Copy */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={state.share_url}
              className="ios-input flex-1 h-11 px-3.5 rounded-[14px] text-xs font-mono-code text-slate-600"
            />
            <PillButton onClick={copyUrl} className="!h-11 px-4 text-xs shrink-0">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </PillButton>
          </div>

          {/* Invite People by Email */}
          <div className="space-y-2.5 pt-2 border-t border-slate-900/6">
            <label className="block text-xs font-semibold text-slate-500 uppercase">
              Invite by Google / Email Account
            </label>
            <form onSubmit={addInvite} className="flex gap-2">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="friend@gmail.com"
                className="ios-input flex-1 h-10 px-3.5 rounded-[14px] text-xs"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'viewer' | 'editor')}
                className="ios-input h-10 px-2.5 rounded-[14px] text-xs"
              >
                <option value="viewer">Viewer</option>
                <option value="editor">Editor</option>
              </select>
              <PillButton type="submit" variant="secondary" className="!h-10 px-3.5 text-xs">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add</span>
              </PillButton>
            </form>

            {state.invites.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                {state.invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between px-3 py-2 rounded-[12px] bg-white/70 border border-slate-900/6 text-xs"
                  >
                    <span className="font-medium truncate">{inv.email}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge tone={inv.role === 'editor' ? 'blue' : 'neutral'}>
                        {inv.role === 'editor' ? <Pencil className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        {inv.role}
                      </StatusBadge>
                      <button
                        type="button"
                        onClick={() => removeInvite(inv.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove access"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </GlassModal>
  );
}
