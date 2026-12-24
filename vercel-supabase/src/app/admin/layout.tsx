'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { FolderHeart, HardDrive, LogOut, ShieldCheck } from 'lucide-react';
import { GlassCard } from '@/components/GlassUI';
import { apiFetch } from '@/lib/client-utils';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const isLoginPage = pathname === '/admin/login';

  useEffect(() => {
    if (isLoginPage) {
      setChecking(false);
      return;
    }
    apiFetch('/api/admin/me')
      .catch(() => router.push('/admin/login'))
      .finally(() => setChecking(false));
  }, [pathname, isLoginPage, router]);

  if (isLoginPage) return <>{children}</>;

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <GlassCard className="px-7 py-5 text-sm font-medium text-slate-600">Loading...</GlassCard>
      </div>
    );
  }

  const navItems = [
    { href: '/admin', label: 'Events', icon: FolderHeart, active: pathname === '/admin' || pathname.startsWith('/admin/events') },
    { href: '/admin/storage', label: 'Storage', icon: HardDrive, active: pathname.startsWith('/admin/storage') },
  ];

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    router.push('/admin/login');
  };

  return (
    <div className="min-h-screen pb-24 sm:pb-12">
      <header className="sticky top-0 z-30 px-4 pt-3 pb-2">
        <div className="max-w-6xl mx-auto ios-glass-strong rounded-full px-3 sm:px-4 h-14 flex items-center justify-between gap-4">
          <Link href="/admin" className="flex items-center gap-2.5 pl-1">
            <div className="w-9 h-9 rounded-full bg-[#007AFF] text-white flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <span className="font-bold text-base tracking-[-0.02em]">Safeshare</span>
          </Link>

          <nav className="hidden sm:flex items-center gap-1 p-1 rounded-full bg-slate-900/[0.05]">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-2 h-9 px-4 rounded-full text-sm font-semibold transition-all ${
                    item.active ? 'bg-white text-[#0B1220] shadow-sm' : 'text-slate-600 hover:text-[#0B1220]'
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
            title="Sign Out"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-900/6 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-5">{children}</main>

      <nav className="sm:hidden fixed bottom-3 inset-x-4 z-40 ios-glass-strong rounded-full p-1.5 flex items-center gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex-1 flex items-center justify-center gap-2 h-11 rounded-full text-xs font-semibold ${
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
