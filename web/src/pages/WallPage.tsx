import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Maximize2 } from 'lucide-react';

interface SlideItem {
  id: string;
  filename: string;
  media_kind: 'image' | 'video';
  guest_name: string;
  thumb_url: string;
  file_url: string;
}

interface WallResponse {
  event: {
    name: string;
    slug: string;
    accent_color: string;
    share_url: string;
  };
  items: SlideItem[];
}

export default function WallPage() {
  const { slug } = useParams<{ slug: string }>();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [data, setData] = useState<WallResponse | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    const load = () => {
      fetch(`/api/wall/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`, {
        credentials: 'include',
      })
        .then((r) => {
          if (!r.ok) throw new Error('Wall access denied');
          return r.json();
        })
        .then((d: WallResponse) => setData(d))
        .catch((e) => setError(e.message));
    };
    load();
    const poll = setInterval(load, 8000);
    return () => clearInterval(poll);
  }, [slug, token]);

  useEffect(() => {
    if (!data || data.items.length <= 1) return;
    const t = setInterval(() => {
      setIndex((i) => (i + 1) % data.items.length);
    }, 6000);
    return () => clearInterval(t);
  }, [data]);

  if (error) {
    return (
      <div className="min-h-screen bg-[#0A0C10] text-white flex items-center justify-center p-6">
        <div className="ios-glass-dark rounded-3xl p-8 text-center text-sm text-rose-300">
          {error}
        </div>
      </div>
    );
  }

  const current = data && data.items.length > 0 ? data.items[index % data.items.length] : null;

  return (
    <div className="min-h-screen bg-[#0A0C10] text-white relative flex flex-col items-center justify-center p-4 sm:p-8 overflow-hidden">
      <div className="w-full max-w-6xl flex-1 flex items-center justify-center">
        {current ? (
          current.media_kind === 'video' ? (
            <video
              key={current.id}
              src={current.file_url}
              autoPlay
              muted
              loop
              className="max-h-[82vh] w-auto rounded-[28px] shadow-2xl"
            />
          ) : (
            <img
              key={current.id}
              src={current.file_url}
              alt={current.filename}
              className="max-h-[82vh] w-auto object-contain rounded-[28px] shadow-2xl transition-opacity duration-500"
            />
          )
        ) : (
          <div className="ios-glass-dark rounded-[28px] p-12 text-center space-y-2">
            <h1 className="text-2xl font-bold">{data?.event.name || 'Live Event Wall'}</h1>
            <p className="text-sm text-slate-300">Waiting for the first guest photos...</p>
          </div>
        )}
      </div>

      {data && (
        <div className="ios-glass-dark rounded-full px-5 py-2.5 flex items-center gap-4 text-xs sm:text-sm mt-4">
          <span className="font-semibold">{data.event.name}</span>
          {current?.guest_name && (
            <span className="text-slate-300">Photo by {current.guest_name}</span>
          )}
          <span className="text-slate-400 tabular-nums">
            {data.items.length > 0 ? `${(index % data.items.length) + 1} / ${data.items.length}` : '0'}
          </span>
          <button
            type="button"
            onClick={() => document.documentElement.requestFullscreen?.()}
            className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
            title="Fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
