'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Mail } from 'lucide-react';
import { GlassCard, PillButton, SegmentedControl } from '@/components/GlassUI';
import { SafeshareLogo } from '@/components/SafeshareLogo';
import { apiFetch } from '@/lib/client-utils';
import { getSupabaseBrowser } from '@/lib/supabase-browser';

type AuthMode = 'email' | 'admin';

export default function AdminLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('email');
  const [username, setUsername] = useState('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    const sb = getSupabaseBrowser();
    if (!sb) {
      setError('Add NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel to enable Google/Email login.');
      return;
    }
    const { error: oauthErr } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (oauthErr) setError(oauthErr.message);
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const sb = getSupabaseBrowser();
      if (!sb) {
        throw new Error('Add NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel to enable Email login.');
      }
      if (isSignUp) {
        const { data, error: signUpErr } = await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setInfo('Check your inbox to confirm your email address, then sign in.');
          return;
        }
        await exchangeSession(data.session.access_token);
      } else {
        const { data, error: signInErr } = await sb.auth.signInWithPassword({ email, password });
        if (signInErr) throw signInErr;
        if (data.session?.access_token) {
          await exchangeSession(data.session.access_token);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleMagicLink = async () => {
    if (!email.trim()) {
      setError('Enter your email address first.');
      return;
    }
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const sb = getSupabaseBrowser();
      if (!sb) throw new Error('Supabase browser auth not configured.');
      const { error: otpErr } = await sb.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (otpErr) throw otpErr;
      setInfo('Magic sign-in link sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed sending magic link');
    } finally {
      setLoading(false);
    }
  };

  const exchangeSession = async (accessToken: string) => {
    const res = await apiFetch<{ role: 'admin' | 'user' }>('/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ access_token: accessToken }),
    });
    router.push(res.role === 'admin' ? '/admin' : '/shared');
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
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
      <GlassCard strong className="w-full max-w-sm p-7 space-y-5">
        <div className="text-center space-y-2.5">
          <div className="flex justify-center">
            <SafeshareLogo size={54} />
          </div>
          <h1 className="text-2xl font-bold tracking-[-0.025em]">Safeshare</h1>
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          className="ios-pill-btn w-full h-11 px-4 rounded-full bg-white hover:bg-slate-50 border border-slate-900/10 text-sm font-semibold text-[#0B1220] flex items-center justify-center gap-2.5 shadow-sm cursor-pointer"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
          </svg>
          <span>Continue with Google</span>
        </button>

        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400">
          <div className="h-px flex-1 bg-slate-900/8" />
          <span>OR</span>
          <div className="h-px flex-1 bg-slate-900/8" />
        </div>

        <div className="flex justify-center">
          <SegmentedControl
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
              setInfo(null);
            }}
            options={[
              { value: 'email', label: 'Email' },
              { value: 'admin', label: 'Admin Key' },
            ]}
          />
        </div>

        {mode === 'email' ? (
          <form onSubmit={handleEmailAuth} className="space-y-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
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
            <PillButton type="submit" disabled={loading} className="w-full">
              <Mail className="w-4 h-4" />
              <span>{loading ? 'Working...' : isSignUp ? 'Create Account' : 'Sign In with Email'}</span>
            </PillButton>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => setIsSignUp((v) => !v)}
                className="text-[#007AFF] font-medium cursor-pointer"
              >
                {isSignUp ? 'Have an account? Sign In' : 'Create account'}
              </button>
              <button
                type="button"
                onClick={handleMagicLink}
                className="text-slate-600 hover:text-[#0B1220] font-medium cursor-pointer"
              >
                Send magic link
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleAdminSubmit} className="space-y-3">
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
            <PillButton type="submit" disabled={loading} className="w-full">
              <Lock className="w-4 h-4" />
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            </PillButton>
          </form>
        )}

        {info && (
          <div className="p-3 rounded-[14px] bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-800">
            {info}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-[14px] bg-rose-500/10 border border-rose-500/20 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
