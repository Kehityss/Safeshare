'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Shield } from 'lucide-react';
import { GlassCard, PillButton } from '@/components/GlassUI';
import { apiFetch } from '@/lib/client-utils';

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      router.push('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <GlassCard strong className="w-full max-w-sm p-7 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="w-14 h-14 rounded-[18px] bg-[#007AFF] text-white flex items-center justify-center mx-auto shadow-lg shadow-[#007AFF]/30">
            <Shield className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-[-0.025em]">Safeshare</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            className="ios-input w-full h-11 px-4 rounded-[14px] text-sm"
            required
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="ios-input w-full h-11 px-4 rounded-[14px] text-sm"
            required
          />
          {error && (
            <div className="p-3 rounded-[14px] bg-rose-500/10 border border-rose-500/20 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}
          <PillButton type="submit" disabled={loading} className="w-full">
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Signing in...' : 'Sign In'}</span>
          </PillButton>
        </form>
      </GlassCard>
    </div>
  );
}
