import React from 'react';
import { X } from 'lucide-react';

export function GlassCard({
  children,
  className = '',
  strong = false,
}: {
  children?: React.ReactNode;
  className?: string;
  strong?: boolean;
}) {
  return (
    <div className={`${strong ? 'ios-glass-strong' : 'ios-glass'} rounded-[28px] ${className}`}>
      {children}
    </div>
  );
}

export function PillButton({
  children,
  variant = 'primary',
  className = '',
  disabled,
  type = 'button',
  onClick,
}: {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  className?: string;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const styles: Record<string, string> = {
    primary:
      'bg-[#007AFF] hover:bg-[#0066D6] text-white shadow-[0_8px_20px_-6px_rgba(0,122,255,0.52)]',
    secondary:
      'bg-white/82 hover:bg-white text-[#0B1220] border border-slate-900/8 shadow-[0_2px_8px_-2px_rgba(11,18,32,0.06)]',
    danger:
      'bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-[0_8px_20px_-6px_rgba(239,68,68,0.45)]',
    ghost: 'bg-transparent hover:bg-slate-900/5 text-[#475569]',
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`ios-pill-btn inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full font-semibold text-sm tracking-[-0.01em] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function IconPillButton({
  children,
  title,
  onClick,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  title: string;
  onClick?: () => void;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`ios-pill-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer border ${
        tone === 'danger'
          ? 'bg-rose-500/8 hover:bg-rose-500/15 border-rose-500/15 text-rose-600'
          : 'bg-white/82 hover:bg-white border-slate-900/8 text-slate-700'
      }`}
    >
      {children}
    </button>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; badge?: number }[];
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 p-1 rounded-full bg-slate-900/[0.06] backdrop-blur-md border border-white/70">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`h-9 px-4 rounded-full text-xs sm:text-sm font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
              active ? 'bg-white text-[#0B1220] shadow-sm' : 'text-[#475569] hover:text-[#0B1220]'
            }`}
          >
            <span>{opt.label}</span>
            {opt.badge !== undefined && opt.badge > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] rounded-full bg-[#007AFF]/12 text-[#007AFF] tabular-nums font-semibold">
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'blue';
  children: React.ReactNode;
}) {
  const tones = {
    success: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/20',
    warning: 'bg-amber-500/12 text-amber-800 border-amber-500/25',
    danger: 'bg-rose-500/12 text-rose-700 border-rose-500/20',
    blue: 'bg-[#007AFF]/10 text-[#0066D6] border-[#007AFF]/20',
    neutral: 'bg-slate-500/10 text-slate-700 border-slate-500/15',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function GlassModal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/35 backdrop-blur-md">
      <div className={`ios-glass-strong w-full ${maxWidth} rounded-t-[28px] sm:rounded-[28px] max-h-[90vh] flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-900/6">
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-[#0B1220]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-slate-900/6 hover:bg-slate-900/12 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
