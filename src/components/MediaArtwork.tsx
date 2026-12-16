import { useState } from 'react';
import { Film, Radio, Tv } from 'lucide-react';
import type { MediaSection } from '../types/iptv';

interface MediaArtworkProps {
  src?: string;
  alt: string;
  type: MediaSection;
  className?: string;
  imgClassName?: string;
}

export function MediaArtwork({
  src,
  alt,
  type,
  className = '',
  imgClassName = 'w-full h-full object-cover',
}: MediaArtworkProps) {
  const [failed, setFailed] = useState(false);

  const initials = alt
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  if (!src || failed) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#161B26] via-[#10141D] to-[#0B0E14] text-slate-300 select-none ${className}`}
        aria-label={alt}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-blue-400">
          {type === 'live' ? (
            <Radio className="h-5 w-5" />
          ) : type === 'series' ? (
            <Tv className="h-5 w-5" />
          ) : (
            <Film className="h-5 w-5" />
          )}
        </div>
        {initials && (
          <span className="mt-1.5 font-display text-xs font-semibold tracking-wider text-slate-400">
            {initials}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#10131A] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    </div>
  );
}
