'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { FolderHeart, HardDrive, LogOut, ShieldCheck } from 'lucide-react';
import { GlassCard } from '@/components/GlassUI';
import { apiFetch, formatBytes } from '@/lib/client-utils';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [stats, setStats] = useState<{ events: number; total_media: number; total_bytes: number } | null>(null);
  const [checking, setChecking] = useState(true);

  const isLoginPage = pathname === '/admin/login';

  useEffect(() => {
    if (isLoginPage) {
      setChecking(false);
      return;
    }
    apiFetch<{ stats: { events: number; total_media: number; total_bytes: number } }>('/api/admin/me')
      .then((d) => setStats(d.stats))
      .catch(() => router.push('/admin/login'))
      .finally(() => setChecking(false));
  }, [pathname, isLoginPage, router]);

  if (isLoginPage) return <>{children}</>;

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <GlassCard className="px-8 py-6 text-sm text-slate-600">Loading Safeshare...</GlassCard>
      </div>
    );
  }

  const navItems = [
    { href: '/admin', label: 'Event Folders', icon: FolderHeart, active: pathname === '/admin' || pathname.startsWith('/admin/events') },
    { href: '/admin/storage', label: 'Storage & APIs', icon: HardDrive, active: pathname.startsWith('/admin/storage') },
  ];

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    router.push('/admin/login');
  };

  return (
    <div className="min-h-screen pb-24 sm:pb-10">
      <header className="sticky top-0 z-30 px-4 pt-3 pb-2">
        <div className="max-w-7xl mx-auto ios-glass-strong rounded-full px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#007AFF] text-white flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-base tracking-tight">Safeshare</span>
              {stats && (
                <span className="hidden md:inline-block ml-3 text-xs text-slate-500 tabular-nums">
                  {stats.events} folders · {stats.total_media} items · {formatBytes(stats.total_bytes)}
                </span>
              )}
            </div>
          </div>

          <nav className="hidden sm:flex items-center gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full text-sm font-medium transition-all ${
                    item.active ? 'bg-[#007AFF] text-white shadow-sm' : 'text-slate-700 hover:bg-slate-900/6'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full text-xs font-semibold text-slate-700 hover:bg-slate-900/8 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 pt-4">{children}</main>

      <nav className="sm:hidden fixed bottom-3 inset-x-4 z-40 ios-glass-strong rounded-full p-1.5 flex items-center justify-around">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex-1 flex items-center justify-center gap-2 min-h-[44px] rounded-full text-xs font-semibold ${
                item.active ? 'bg-[#007AFF] text-white' : 'text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
