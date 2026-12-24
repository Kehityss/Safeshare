'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Maximize2 } from 'lucide-react';

interface Slide {
  id: string;
  filename: string;
  media_kind: 'image' | 'video';
  guest_name: string;
  file_url: string;
}

export default function WallPage() {
  const { slug } = useParams<{ slug: string }>();
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [data, setData] = useState<{ event: { name: string }; items: Slide[] } | null>(null);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    const load = () => {
      fetch(`/api/wall/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`, { credentials: 'include' })
        .then((r) => {
          if (!r.ok) throw new Error('Wall access denied');
          return r.json();
        })
        .then(setData)
        .catch((e) => setErr(e.message));
    };
    load();
    const p = setInterval(load, 8000);
    return () => clearInterval(p);
  }, [slug, token]);

  useEffect(() => {
    if (!data || data.items.length <= 1) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % data.items.length), 6000);
    return () => clearInterval(t);
  }, [data]);

  if (err) {
    return (
      <div className="min-h-screen bg-[#0A0C10] text-white flex items-center justify-center p-6">
        <div className="ios-glass-dark rounded-3xl p-8 text-sm text-rose-300">{err}</div>
      </div>
    );
  }

  const cur = data && data.items.length > 0 ? data.items[idx % data.items.length] : null;
  return (
    <div className="min-h-screen bg-[#0A0C10] text-white flex flex-col items-center justify-center p-6">
      <div className="flex-1 flex items-center justify-center max-w-6xl w-full">
        {cur ? (
          cur.media_kind === 'video' ? (
            <video key={cur.id} src={cur.file_url} autoPlay muted loop className="max-h-[82vh] rounded-[28px]" />
          ) : (
            <img key={cur.id} src={cur.file_url} alt={cur.filename} className="max-h-[82vh] object-contain rounded-[28px]" />
          )
        ) : (
          <div className="ios-glass-dark rounded-[28px] p-12 text-center">
            <h1 className="text-2xl font-bold">{data?.event.name || 'Live Event Wall'}</h1>
            <p className="text-sm text-slate-300 mt-2">Waiting for photos...</p>
          </div>
        )}
      </div>
      {data && (
        <div className="ios-glass-dark rounded-full px-5 py-2.5 flex items-center gap-4 text-xs sm:text-sm mt-4">
          <span className="font-semibold">{data.event.name}</span>
          {cur?.guest_name && <span className="text-slate-300">by {cur.guest_name}</span>}
          <button type="button" onClick={() => document.documentElement.requestFullscreen?.()} className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
