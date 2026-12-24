'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GlassCard } from '@/components/GlassUI';
import { SafeshareLogo } from '@/components/SafeshareLogo';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState('Completing sign-in...');

  useEffect(() => {
    (async () => {
      const sb = getSupabaseBrowser();
      if (!sb) {
        setStatus('Supabase browser auth is not configured.');
        return;
      }
      const { data, error } = await sb.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (error || !accessToken) {
        setStatus(error?.message || 'Unable to verify login session.');
        return;
      }
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ access_token: accessToken }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setStatus(d.error || 'Session exchange failed.');
        return;
      }
      const parsed = (await res.json()) as { role: 'admin' | 'user' };
      router.replace(parsed.role === 'admin' ? '/admin' : '/shared');
    })();
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <GlassCard strong className="p-8 text-center space-y-4 max-w-sm w-full">
        <div className="flex justify-center">
          <SafeshareLogo size={48} />
        </div>
        <p className="text-sm font-medium text-slate-700">{status}</p>
      </GlassCard>
    </div>
  );
}
