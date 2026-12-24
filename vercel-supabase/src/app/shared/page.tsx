'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Eye, FolderHeart, LogOut, Pencil } from 'lucide-react';
import { GlassCard, PillButton, StatusBadge } from '@/components/GlassUI';
import { SafeshareLogo } from '@/components/SafeshareLogo';
import { apiFetch } from '@/lib/client-utils';

interface SharedSummary {
  id: string;
  name: string;
  role: 'viewer' | 'editor';
  allow_download: boolean;
  share_url: string;
}

export default function SharedPortalPage() {
  const [email, setEmail] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [folders, setFolders] = useState<SharedSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ email: string; is_admin: boolean; folders: SharedSummary[] }>('/api/shared/folders')
      .then((d) => {
        setEmail(d.email);
        setIsAdmin(d.is_admin);
        setFolders(d.folders);
      })
      .catch(() => {
        window.location.href = '/admin/login';
      })
      .finally(() => setLoading(false));
  }, []);

  const logout = async () => {
    await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include' });
    window.location.href = '/admin/login';
  };

  return (
    <div className="min-h-screen px-4 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="ios-glass-strong rounded-full px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <SafeshareLogo size={34} />
            <span className="font-bold text-base tracking-[-0.02em]">Safeshare</span>
            {email && <span className="hidden sm:inline text-xs text-slate-500">· {email}</span>}
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Link href="/admin">
                <PillButton variant="secondary" className="!h-9 px-3.5 text-xs">Admin</PillButton>
              </Link>
            )}
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-900/6 cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
        </header>

        <h1 className="text-2xl font-bold tracking-[-0.025em]">Shared With Me</h1>

        {loading ? (
          <GlassCard className="p-8 text-sm text-slate-500 text-center">Loading...</GlassCard>
        ) : folders.length === 0 ? (
          <GlassCard className="p-10 text-center space-y-2">
            <FolderHeart className="w-9 h-9 text-[#007AFF] mx-auto" />
            <p className="font-semibold">No folders shared with {email} yet</p>
            <p className="text-xs text-slate-500">Ask an organizer to invite your email or share a folder link.</p>
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {folders.map((f) => (
              <GlassCard key={f.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold text-lg truncate">{f.name}</h2>
                  <StatusBadge tone={f.role === 'editor' ? 'blue' : 'success'}>
                    {f.role === 'editor' ? <Pencil className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    {f.role === 'editor' ? 'Read & Write' : 'View'}
                  </StatusBadge>
                </div>
                <a href={f.share_url}>
                  <PillButton className="w-full !h-10 text-xs">
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Folder</span>
                  </PillButton>
                </a>
              </GlassCard>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
