import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FolderHeart, HardDrive, LogOut, ShieldCheck } from 'lucide-react';
import { apiFetch, formatBytes } from '../lib/api';
import { GlassCard } from '../components/GlassUI';

interface MeResp {
  username: string;
  public_url: string;
  stats: {
    events: number;
    total_media: number;
    pending_moderation: number;
    pending_sync: number;
    total_bytes: number;
  };
}

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [me, setMe] = useState<MeResp | null>(null);
  const [checking, setChecking] = useState(true);

  const refreshMe = () => {
    apiFetch<MeResp>('/api/admin/me')
      .then((d) => setMe(d))
      .catch(() => navigate('/admin/login'))
      .finally(() => setChecking(false));
  };

  useEffect(() => {
    refreshMe();
  }, [location.pathname]);

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login');
  };

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <GlassCard className="px-8 py-6 text-sm font-medium text-slate-600">
          Loading Safeshare workspace...
        </GlassCard>
      </div>
    );
  }

  const navItems = [
    { to: '/admin', label: 'Event Folders', icon: FolderHeart, active: location.pathname === '/admin' || location.pathname.startsWith('/admin/events') },
    { to: '/admin/storage', label: 'Storage & APIs', icon: HardDrive, active: location.pathname.startsWith('/admin/storage') },
  ];

  return (
    <div className="min-h-screen pb-24 sm:pb-10">
      {/* Top Floating Glass Bar */}
      <header className="sticky top-0 z-30 px-4 pt-3 pb-2">
        <div className="max-w-7xl mx-auto ios-glass-strong rounded-full px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#007AFF] text-white flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-base tracking-tight text-[#0F172A]">Safeshare</span>
              {me && (
                <span className="hidden md:inline-block ml-3 text-xs text-slate-500 tabular-nums">
                  {me.stats.events} folders · {me.stats.total_media} items · {formatBytes(me.stats.total_bytes)}
                </span>
              )}
            </div>
          </div>

          <nav className="hidden sm:flex items-center gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full text-sm font-medium transition-all ${
                    item.active
                      ? 'bg-[#007AFF] text-white shadow-sm'
                      : 'text-slate-700 hover:bg-slate-900/6'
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

      <main className="max-w-7xl mx-auto px-4 pt-4">
        <Outlet context={{ refreshMe, me }} />
      </main>

      {/* Mobile Floating iOS Tab Bar */}
      <nav className="sm:hidden fixed bottom-3 inset-x-4 z-40 ios-glass-strong rounded-full p-1.5 flex items-center justify-around">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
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
