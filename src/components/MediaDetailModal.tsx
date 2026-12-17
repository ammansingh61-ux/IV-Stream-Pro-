import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Heart, Loader2, Play, X } from 'lucide-react';
import { fetchXtreamSeriesDetail } from '../services/iptvService';
import type { EpisodeItem, MediaItem, PlaylistProfile, SeriesDetail } from '../types/iptv';
import { MediaArtwork } from './MediaArtwork';

interface MediaDetailModalProps {
  item: MediaItem;
  playlist: PlaylistProfile;
  isFavorite: boolean;
  onToggleFavorite: (mediaId: string) => void;
  onPlayMovie: (item: MediaItem, forcedMode?: 'auto' | 'transcode') => void;
  onPlayEpisode: (seriesItem: MediaItem, episode: EpisodeItem, forcedMode?: 'auto' | 'transcode') => void;
  onClose: () => void;
}

export function MediaDetailModal({
  item,
  playlist,
  isFavorite,
  onToggleFavorite,
  onPlayMovie,
  onPlayEpisode,
  onClose,
}: MediaDetailModalProps) {
  const [seriesDetail, setSeriesDetail] = useState<SeriesDetail | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (item.type !== 'series') return;
    let cancelled = false;
    setLoadingSeries(true);
    setError(null);
    fetchXtreamSeriesDetail(playlist, item)
      .then((detail) => {
        if (cancelled) return;
        setSeriesDetail(detail);
        const seasonKeys = Object.keys(detail.seasons).sort(
          (a, b) => Number(a) - Number(b)
        );
        if (seasonKeys.length > 0) {
          setSelectedSeason(seasonKeys[0]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load episodes.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSeries(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item, playlist]);

  const seasonKeys = seriesDetail
    ? Object.keys(seriesDetail.seasons).sort((a, b) => Number(a) - Number(b))
    : [];
  const activeEpisodes =
    seriesDetail && selectedSeason ? seriesDetail.seasons[selectedSeason] || [] : [];

  const isNative = Capacitor.isNativePlatform();

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm ${
        isNative ? 'pt-8 p-0 sm:p-4' : 'p-0 sm:p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/10 bg-[#0D1017] shadow-2xl">
        {/* Hero Backdrop */}
        <div className="relative h-56 sm:h-72 w-full shrink-0 overflow-hidden bg-[#090B10]">
          <MediaArtwork
            src={seriesDetail?.backdrop || item.backdrop || item.logo}
            alt={item.name}
            type={item.type}
            className="h-full w-full"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D1017] via-[#0D1017]/50 to-black/30" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-xl bg-black/60 text-white backdrop-blur-md hover:bg-black/80"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="absolute inset-x-6 bottom-5 flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>{item.categoryName}</span>
                {(seriesDetail?.year || item.year) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{seriesDetail?.year || item.year}</span>
                  </>
                )}
                {(seriesDetail?.rating || item.rating) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-amber-400">
                      ★ {seriesDetail?.rating || item.rating}
                    </span>
                  </>
                )}
              </div>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-white truncate">
                {seriesDetail?.name || item.name}
              </h2>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div
          className={`flex-1 overflow-y-auto p-6 space-y-6 ${
            isNative ? 'pb-16' : ''
          }`}
        >
          <div className="flex flex-wrap items-center gap-3">
            {item.type === 'movie' && (
              <>
                <button
                  type="button"
                  onClick={() => onPlayMovie(item, 'auto')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 shadow-md shadow-blue-600/20"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Play (ExoPlayer)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayMovie(item, 'transcode')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
                  title="Play directly using Built-in VLC Engine (Internal decoder for AC3, DTS, MKV without any download)"
                >
                  <span>🎬 Built-in VLC</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(item.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                isFavorite
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : 'border-white/10 bg-[#141824] text-slate-200 hover:bg-[#1A2030]'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              <span>{isFavorite ? 'Saved to Favorites' : 'Add to Favorites'}</span>
            </button>
          </div>

          {(seriesDetail?.plot || item.plot) && (
            <p className="text-sm leading-relaxed text-slate-300">
              {seriesDetail?.plot || item.plot}
            </p>
          )}

          {/* Series Season & Episode Selector */}
          {item.type === 'series' && (
            <div className="space-y-4">
              {loadingSeries ? (
                <div className="flex items-center gap-2.5 py-6 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                  <span>Loading seasons and episodes...</span>
                </div>
              ) : error ? (
                <p className="text-sm text-rose-400">{error}</p>
              ) : seasonKeys.length === 0 ? (
                <div className="rounded-2xl border border-white/8 bg-[#121620] p-5 text-sm text-slate-400">
                  No episode metadata returned for this series.
                </div>
              ) : (
                <>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {seasonKeys.map((season) => (
                      <button
                        key={season}
                        type="button"
                        onClick={() => setSelectedSeason(season)}
                        className={`min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          selectedSeason === season
                            ? 'bg-blue-600 text-white'
                            : 'bg-[#141824] text-slate-300 hover:bg-[#1C2132]'
                        }`}
                      >
                        Season {season}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {activeEpisodes.map((ep) => (
                      <div
                        key={ep.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onPlayEpisode(item, ep)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPlayEpisode(item, ep);
                          }
                        }}
                        className="group w-full cursor-pointer flex items-center justify-between gap-4 rounded-2xl border border-white/8 bg-[#11151F] p-3.5 text-left transition-colors hover:border-blue-500/40 hover:bg-[#161B28]"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span className="font-mono text-sm font-bold text-slate-400 group-hover:text-blue-400 tabular-nums w-8">
                            E{String(ep.episodeNum).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                              {ep.title}
                            </p>
                            {ep.duration && (
                              <p className="text-xs text-slate-400 font-mono">
                                {ep.duration}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayEpisode(item, ep, 'transcode');
                            }}
                            title="Play episode with Built-in VLC Engine (Internal decoder)"
                            className="flex h-9 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                          >
                            <span>VLC</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Play ${ep.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayEpisode(item, ep, 'auto');
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 group-hover:bg-blue-600 group-hover:text-white"
                          >
                            <Play className="h-4 w-4 fill-current" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
