import { useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { FolderOpen, Play, Search, X } from 'lucide-react';
import type { CategoryItem, MediaItem, NavTab } from '../types/iptv';
import { MediaArtwork } from './MediaArtwork';

type SearchScope = 'all' | 'live' | 'movie' | 'series' | 'sports';

interface SearchModalProps {
  items: MediaItem[];
  categories: CategoryItem[];
  playlistName: string;
  onSelectMedia: (item: MediaItem) => void;
  onSelectCategory: (tab: NavTab, categoryId: string) => void;
  onClose: () => void;
}

export function SearchModal({
  items,
  categories,
  playlistName,
  onSelectMedia,
  onSelectCategory,
  onClose,
}: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');

  const scopeCounts = useMemo(() => {
    let live = 0;
    let movie = 0;
    let series = 0;
    let sports = 0;
    for (const i of items) {
      if (i.type === 'live') live += 1;
      else if (i.type === 'movie') movie += 1;
      else if (i.type === 'series') series += 1;
      if (i.isSports) sports += 1;
    }
    return { all: items.length, live, movie, series, sports };
  }, [items]);

  const matchingCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return categories
      .filter((c) => {
        if (scope === 'live' && c.type !== 'live') return false;
        if (scope === 'movie' && c.type !== 'movie') return false;
        if (scope === 'series' && c.type !== 'series') return false;
        if (scope === 'sports' && !c.isSports) return false;
        return c.name.toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [categories, query, scope]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const scoped = items.filter((i) => {
      if (scope === 'live') return i.type === 'live';
      if (scope === 'movie') return i.type === 'movie';
      if (scope === 'series') return i.type === 'series';
      if (scope === 'sports') return i.isSports;
      return true;
    });
    if (!q) return scoped.slice(0, 30);
    return scoped
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.categoryName.toLowerCase().includes(q) ||
          (i.genre && i.genre.toLowerCase().includes(q))
      )
      .slice(0, 60);
  }, [items, query, scope]);

  const scopeTabs: Array<{ id: SearchScope; label: string; count: number }> = [
    { id: 'all', label: 'All Sections', count: scopeCounts.all },
    { id: 'live', label: 'Live TV', count: scopeCounts.live },
    { id: 'movie', label: 'Movies', count: scopeCounts.movie },
    { id: 'series', label: 'TV Shows', count: scopeCounts.series },
    { id: 'sports', label: 'Sports', count: scopeCounts.sports },
  ];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center bg-black/80 backdrop-blur-sm ${
        Capacitor.isNativePlatform()
          ? 'pt-12 pb-20 px-3'
          : 'p-3 sm:p-4 sm:pt-14'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Master Search"
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-3xl border border-white/10 bg-[#0D1017] shadow-2xl">
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="h-5 w-5 text-blue-400 shrink-0" />
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Master Search across ${playlistName}...`}
            className="flex-1 bg-transparent text-sm sm:text-base text-white placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search query"
              className="rounded-lg px-2 py-1 text-xs font-medium text-slate-400 hover:bg-white/8 hover:text-white"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close master search"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-white/8 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scope Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-white/8 bg-[#090B10] px-4 py-2.5">
          {scopeTabs.map((t) => {
            const active = scope === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#131722] text-slate-300 hover:bg-[#1A1F2E]'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Results */}
        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
          {matchingCategories.length > 0 && (
            <div className="space-y-1.5">
              <p className="px-2 text-xs font-semibold text-slate-400">
                Matching Categories
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {matchingCategories.map((cat) => {
                  const targetTab: NavTab =
                    cat.type === 'live'
                      ? 'live'
                      : cat.type === 'movie'
                        ? 'movies'
                        : 'series';
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        onSelectCategory(targetTab, cat.id);
                        onClose();
                      }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#121621] px-3 py-2.5 text-left transition-colors hover:border-blue-500/40 hover:bg-[#171C2B]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FolderOpen className="h-4 w-4 text-blue-400 shrink-0" />
                        <span className="truncate text-xs font-semibold text-white">
                          {cat.name}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                        {cat.type === 'live'
                          ? 'Live TV'
                          : cat.type === 'movie'
                            ? 'Movies'
                            : 'TV Shows'}{' '}
                        · {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            {query.trim() && (
              <p className="px-2 text-xs font-semibold text-slate-400">
                Channels &amp; Titles ({results.length})
              </p>
            )}

            {results.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">
                No matching channels, movies, or TV shows found in this scope.
              </p>
            ) : (
              results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectMedia(item);
                    onClose();
                  }}
                  className="group w-full flex items-center gap-3.5 rounded-2xl p-2.5 text-left transition-colors hover:bg-white/6"
                >
                  <MediaArtwork
                    src={item.logo || item.backdrop}
                    alt={item.name}
                    type={item.type}
                    className="h-11 w-11 shrink-0 rounded-xl border border-white/8"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                      {item.name}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {item.type === 'live'
                        ? 'Live TV'
                        : item.type === 'movie'
                          ? 'Movie'
                          : 'TV Show'}{' '}
                      · {item.categoryName}
                    </p>
                  </div>
                  <Play className="h-4 w-4 text-slate-500 group-hover:text-blue-400 shrink-0" />
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
