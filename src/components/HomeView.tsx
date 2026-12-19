import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderOpen,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Star,
  Tv,
} from 'lucide-react';
import type {
  AppInterfaceLayout,
  AppSettings,
  CategoryItem,
  FeaturedItem,
  HomeFilter,
  MediaItem,
  NavTab,
  PlaylistModification,
  PlaylistProfile,
  WatchHistoryEntry,
} from '../types/iptv';
import { MediaArtwork } from './MediaArtwork';

interface HomeViewProps {
  activePlaylist: PlaylistProfile;
  items: MediaItem[];
  favorites: Set<string>;
  onToggleFavorite: (mediaId: string) => void;
  watchHistory: WatchHistoryEntry[];
  settings: AppSettings;
  modification: PlaylistModification;
  onPlayMedia: (item: MediaItem) => void;
  onSelectMedia?: (item: MediaItem) => void;
  onPlayFeatured: (featured: FeaturedItem) => void;
  onNavigateTab: (tab: NavTab, categoryId?: string) => void;
  onOpenConnectModal: (initialTab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  onRefreshPlaylist: () => void;
  isRefreshingPlaylist: boolean;
  interfaceLayout?: AppInterfaceLayout;
  isTvMode?: boolean;
}

function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const SECTION_FILTERS: Array<{ id: HomeFilter; label: string }> = [
  { id: 'all', label: 'All Sections' },
  { id: 'vod', label: 'V.O.D' },
  { id: 'live', label: 'Live TV' },
  { id: 'sports', label: 'Sports' },
];

function SectionHeading({
  accentWord,
  restText,
}: {
  accentWord: string;
  restText: string;
}) {
  return (
    <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
      <span className="border-b-2 border-blue-500 pb-1">{accentWord}</span>
      {restText ? <span className="pb-1"> {restText}</span> : null}
    </h2>
  );
}

export function HomeView({
  activePlaylist,
  items,
  favorites,
  onToggleFavorite,
  watchHistory,
  settings,
  modification,
  onPlayMedia,
  onSelectMedia,
  onPlayFeatured,
  onNavigateTab,
  onOpenConnectModal,
  onRefreshPlaylist,
  isRefreshingPlaylist,
  interfaceLayout = 'modern_glass',
  isTvMode = false,
}: HomeViewProps) {
  const [sectionFilter, setSectionFilter] = useState<HomeFilter>('all');
  const [slideIndex, setSlideIndex] = useState(0);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const hasUserPlaylist = activePlaylist.sourceType !== 'starter' && items.length > 0;

  // Build featured spotlight dynamically from the user's own VOD items (no hardcoded demo streams).
  const featuredItems = useMemo<FeaturedItem[]>(() => {
    if (activePlaylist.sourceType === 'starter') return [];
    const vodCandidates = items.filter(
      (i) => (i.type === 'movie' || i.type === 'series') && (i.backdrop || i.poster || i.logo)
    );
    return vodCandidates.slice(0, 5).map((i) => ({
      id: i.id,
      title: i.name,
      subtitle: i.categoryName || '',
      typeLabel: i.type === 'series' ? 'TV Show' : 'Movie',
      year: i.year || '',
      genre: i.genre || i.categoryName || '',
      rating: i.rating || '',
      backdrop: i.backdrop || i.poster || i.logo || '',
      streamUrl: i.streamUrl,
      mediaType: i.type === 'series' ? 'series' : 'movie',
      plot: i.plot || '',
    }));
  }, [activePlaylist.sourceType, items]);

  useEffect(() => {
    if (featuredItems.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % featuredItems.length);
    }, 7000);
    return () => clearInterval(timer);
  }, [featuredItems.length]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const currentFeatured = featuredItems[slideIndex % Math.max(1, featuredItems.length)] || null;

  // Top 10 Watched Channels from real watch history
  const topChannels = watchHistory
    .filter((entry) => entry.playlistId === activePlaylist.id && entry.type === 'live')
    .sort((a, b) => b.watchCount - a.watchCount || b.lastWatchedAt - a.lastWatchedAt)
    .slice(0, 10);

  const continueMovies = watchHistory
    .filter((entry) => entry.playlistId === activePlaylist.id && entry.type === 'movie')
    .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);

  const continueSeries = watchHistory
    .filter((entry) => entry.playlistId === activePlaylist.id && entry.type === 'series')
    .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);

  const hiddenCatSet = useMemo(
    () => new Set(modification.hiddenCategoryIds),
    [modification.hiddenCategoryIds]
  );
  const pinnedCatSet = useMemo(
    () => new Set(modification.pinnedCategoryIds),
    [modification.pinnedCategoryIds]
  );
  const hiddenChannelSet = useMemo(
    () => new Set(modification.hiddenChannelIds),
    [modification.hiddenChannelIds]
  );

  const pinnedFavorites = useMemo(() => {
    if (favorites.size === 0) return [];
    return items.filter((item) => {
      if (!favorites.has(item.id) || hiddenChannelSet.has(item.id)) return false;
      if (sectionFilter === 'live') return item.type === 'live';
      if (sectionFilter === 'vod') return item.type === 'movie' || item.type === 'series';
      if (sectionFilter === 'sports') return item.isSports;
      return true;
    });
  }, [favorites, hiddenChannelSet, items, sectionFilter]);

  const startLongPressPin = (mediaId: string) => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      onToggleFavorite(mediaId);
    }, 550);
  };

  const cancelLongPressPin = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const sportsItems = items
    .filter((item) => item.isSports && !hiddenChannelSet.has(item.id))
    .slice(0, 12);

  const visibleCategories: CategoryItem[] = activePlaylist.categories
    .filter((cat) => {
      if (hiddenCatSet.has(cat.id)) return false;
      if (sectionFilter === 'all') return true;
      if (sectionFilter === 'live') return cat.type === 'live';
      if (sectionFilter === 'vod') return cat.type === 'movie' || cat.type === 'series';
      if (sectionFilter === 'sports') return cat.isSports;
      return true;
    })
    .sort((a, b) => {
      const ap = pinnedCatSet.has(a.id) ? 0 : 1;
      const bp = pinnedCatSet.has(b.id) ? 0 : 1;
      return ap - bp;
    })
    .slice(0, 12);

  const resumeFromHistory = (entry: WatchHistoryEntry) => {
    const found = items.find((i) => i.id === entry.mediaId);
    if (found) {
      onPlayMedia(found);
      return;
    }
    onPlayMedia({
      id: entry.mediaId,
      playlistId: entry.playlistId,
      type: entry.type,
      name: entry.name,
      streamUrl: entry.streamUrl,
      logo: entry.logo,
      backdrop: entry.backdrop,
      categoryId: 'history',
      categoryName: entry.categoryName,
      isSports: false,
    });
  };

  const showVod = sectionFilter === 'all' || sectionFilter === 'vod';
  const showLive = sectionFilter === 'all' || sectionFilter === 'live';
  const showSports = sectionFilter === 'sports';

  const handleOpenMedia = (item: MediaItem) => {
    if ((item.type === 'movie' || item.type === 'series') && onSelectMedia) {
      onSelectMedia(item);
      return;
    }
    onPlayMedia(item);
  };

  const movieCarouselItems = useMemo(
    () =>
      items
        .filter((item) => item.type === 'movie' && !hiddenChannelSet.has(item.id))
        .slice(0, 20),
    [hiddenChannelSet, items]
  );

  const seriesCarouselItems = useMemo(
    () =>
      items
        .filter((item) => item.type === 'series' && !hiddenChannelSet.has(item.id))
        .slice(0, 20),
    [hiddenChannelSet, items]
  );

  const livePreviewItems = useMemo(
    () =>
      items
        .filter((item) => item.type === 'live' && !hiddenChannelSet.has(item.id))
        .slice(0, 18),
    [hiddenChannelSet, items]
  );

  // Clean BYOP Welcome Empty State across all layouts when no playlist/source has been added yet
  if (activePlaylist.sourceType === 'starter' || (!hasUserPlaylist && activePlaylist.counts.live + activePlaylist.counts.movie + activePlaylist.counts.series === 0)) {
    return (
      <div className="flex w-full min-h-[calc(100vh-140px)] items-center justify-center px-6 py-12">
        <div className="flex w-full max-w-xl flex-col items-center justify-center gap-6 rounded-3xl border border-white/10 bg-[#0D1017] px-8 py-14 text-center shadow-2xl">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-500/30 bg-blue-600/15 text-blue-400">
            <Tv className="h-8 w-8" />
          </div>
          <div className="space-y-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Welcome to iMStream
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-slate-300">
              No playlist added yet. Add your own M3U link, M3U file, or Xtream Codes login to start watching.
            </p>
          </div>
          <button
            type="button"
            tabIndex={0}
            onClick={() => onOpenConnectModal('xtream')}
            className="inline-flex min-h-[50px] items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-7 py-3 text-sm sm:text-base font-bold text-white shadow-lg shadow-blue-600/30 transition-all hover:bg-blue-500 active:scale-[0.98]"
          >
            <Plus className="h-5 w-5" />
            <span>Add Playlist / Source</span>
          </button>
        </div>
      </div>
    );
  }

  if (interfaceLayout === 'cinema_netflix') {
    const continueAll = [...continueMovies, ...continueSeries].sort(
      (a, b) => b.lastWatchedAt - a.lastWatchedAt
    );

    return (
      <div className="pb-24 md:pb-12 space-y-8">
        {/* Full-Bleed Hero Banner (from user's own playlist VOD items only) */}
        {currentFeatured && (
        <section
          aria-label="Featured Cinema Spotlight"
          className="relative w-full overflow-hidden bg-[#06070A]"
        >
          <div className="relative min-h-[360px] sm:min-h-[440px] lg:min-h-[500px] w-full">
            <img
              src={currentFeatured.backdrop}
              alt={currentFeatured.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-[#06070A]/55 to-black/35" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#06070A]/90 via-[#06070A]/35 to-transparent" />

            <div className="relative flex min-h-[360px] sm:min-h-[440px] lg:min-h-[500px] w-full flex-col justify-end px-4 py-8 sm:px-6 lg:px-8">
              <div className="max-w-2xl space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-300">
                  <span className="rounded bg-rose-600 px-2 py-0.5 text-[11px] uppercase tracking-wider text-white">
                    {currentFeatured.typeLabel}
                  </span>
                  {currentFeatured.year && <span>{currentFeatured.year}</span>}
                  {currentFeatured.genre && (
                    <>
                      <span>·</span>
                      <span>{currentFeatured.genre}</span>
                    </>
                  )}
                  {currentFeatured.rating && (
                    <>
                      <span>·</span>
                      <span className="font-mono text-amber-400">★ {currentFeatured.rating}</span>
                    </>
                  )}
                </div>
                <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
                  {currentFeatured.title}
                </h1>
                {currentFeatured.plot && (
                  <p className="text-sm sm:text-base text-slate-200 line-clamp-3">
                    {currentFeatured.plot}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    tabIndex={0}
                    onClick={() => onPlayFeatured(currentFeatured)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-6 py-2.5 text-sm font-bold text-slate-950 transition-transform hover:bg-slate-200 active:scale-[0.98]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Now</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={0}
                    disabled={isRefreshingPlaylist}
                    onClick={onRefreshPlaylist}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/20 bg-black/60 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white backdrop-blur-md hover:bg-white/10 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isRefreshingPlaylist ? 'animate-spin' : ''}`}
                    />
                    <span>{isRefreshingPlaylist ? 'Syncing...' : 'Update Playlist'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
        )}

        <div className="w-full px-4 sm:px-6 lg:px-8 space-y-9">
          {/* Continue Watching Carousel */}
          {settings.showContinueWatching && continueAll.length > 0 && (
            <section className="space-y-3">
              <SectionHeading accentWord="Continue" restText="Watching" />
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                {continueAll.slice(0, 14).map((entry) => {
                  const pct =
                    entry.durationSeconds > 0
                      ? Math.min(
                          100,
                          Math.round((entry.progressSeconds / entry.durationSeconds) * 100)
                        )
                      : 18;
                  return (
                    <button
                      key={entry.mediaId}
                      type="button"
                      onClick={() => resumeFromHistory(entry)}
                      className="group w-60 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-[#101218] text-left transition-transform hover:scale-[1.02] hover:border-rose-500/60"
                    >
                      <div className="relative aspect-video w-full">
                        <MediaArtwork
                          src={entry.backdrop || entry.logo}
                          alt={entry.name}
                          type={entry.type}
                          className="h-full w-full"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                        <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-white">
                            {entry.name}
                            {entry.episodeLabel ? ` · ${entry.episodeLabel}` : ''}
                          </span>
                          <Play className="h-4 w-4 shrink-0 fill-current text-rose-500" />
                        </div>
                      </div>
                      <div className="h-1 w-full bg-white/10">
                        <div className="h-full bg-rose-600" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Movies Horizontal Poster Carousel */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <SectionHeading accentWord="Movies" restText="Spotlight" />
              <button
                type="button"
                onClick={() => onNavigateTab('movies')}
                className="text-xs sm:text-sm font-semibold text-rose-400 hover:text-rose-300"
              >
                Browse All Movies
              </button>
            </div>
            {movieCarouselItems.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0D0F16] px-6 py-8 text-center">
                <p className="text-sm text-slate-400">
                  Connect an Xtream Codes or M3U source to explore Movies here.
                </p>
              </div>
            ) : (
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                {movieCarouselItems.map((movie) => (
                  <button
                    key={movie.id}
                    type="button"
                    onClick={() => handleOpenMedia(movie)}
                    className="group w-36 sm:w-44 shrink-0 text-left space-y-2 focus:outline-none"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#11141E] transition-all group-hover:scale-[1.03] group-hover:border-rose-500/70 group-focus-visible:ring-2 group-focus-visible:ring-rose-500">
                      <MediaArtwork
                        src={movie.poster || movie.logo || movie.backdrop}
                        alt={movie.name}
                        type="movie"
                        className="h-full w-full"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      {movie.rating && (
                        <span className="absolute top-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-400">
                          ★ {movie.rating}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs sm:text-sm font-semibold text-white group-hover:text-rose-400">
                      {movie.name}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* TV Shows Horizontal Poster Carousel */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <SectionHeading accentWord="TV Shows" restText="& Series" />
              <button
                type="button"
                onClick={() => onNavigateTab('series')}
                className="text-xs sm:text-sm font-semibold text-rose-400 hover:text-rose-300"
              >
                Browse All TV Shows
              </button>
            </div>
            {seriesCarouselItems.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0D0F16] px-6 py-8 text-center">
                <p className="text-sm text-slate-400">
                  No TV Shows loaded yet. Sync an Xtream Codes playlist to browse Series.
                </p>
              </div>
            ) : (
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                {seriesCarouselItems.map((show) => (
                  <button
                    key={show.id}
                    type="button"
                    onClick={() => handleOpenMedia(show)}
                    className="group w-36 sm:w-44 shrink-0 text-left space-y-2 focus:outline-none"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#11141E] transition-all group-hover:scale-[1.03] group-hover:border-rose-500/70 group-focus-visible:ring-2 group-focus-visible:ring-rose-500">
                      <MediaArtwork
                        src={show.poster || show.logo || show.backdrop}
                        alt={show.name}
                        type="series"
                        className="h-full w-full"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      {show.rating && (
                        <span className="absolute top-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-400">
                          ★ {show.rating}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs sm:text-sm font-semibold text-white group-hover:text-rose-400">
                      {show.name}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Live TV Horizontal Carousel */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <SectionHeading accentWord="Live TV" restText="Now On Air" />
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="text-xs sm:text-sm font-semibold text-rose-400 hover:text-rose-300"
              >
                Open Live Guide
              </button>
            </div>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2">
              {livePreviewItems.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onPlayMedia(ch)}
                  className="group flex min-w-[210px] shrink-0 items-center gap-3 rounded-2xl border border-white/10 bg-[#101219] p-3 text-left transition-colors hover:border-rose-500/60 hover:bg-[#171B26]"
                >
                  <MediaArtwork
                    src={ch.logo}
                    alt={ch.name}
                    type="live"
                    className="h-12 w-12 shrink-0 rounded-xl border border-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white group-hover:text-rose-400">
                      {ch.name}
                    </p>
                    <p className="truncate text-xs text-slate-400">{ch.categoryName}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (interfaceLayout === 'tivimate_grid') {
    return (
      <div className={`w-full max-w-none pt-5 pb-24 md:pb-12 space-y-6 ${isTvMode ? 'px-5 md:px-8 md:pt-6 md:pb-10' : 'px-4 sm:px-6 lg:px-8'}`}>
        {/* Top TV Grid Quick Actions */}
        <section
          aria-label="TV Hub Quick Launch"
          className={
            isTvMode
              ? 'grid grid-cols-[repeat(auto-fill,minmax(135px,1fr))] gap-3'
              : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3'
          }
        >
          {(
            [
              {
                label: 'Live TV Guide',
                sub: `${activePlaylist.counts.live || items.filter((i) => i.type === 'live').length} channels`,
                onClick: () => onNavigateTab('live'),
              },
              {
                label: 'Movies V.O.D',
                sub: `${activePlaylist.counts.movie || items.filter((i) => i.type === 'movie').length} titles`,
                onClick: () => onNavigateTab('movies'),
              },
              {
                label: 'TV Shows',
                sub: `${activePlaylist.counts.series || items.filter((i) => i.type === 'series').length} series`,
                onClick: () => onNavigateTab('series'),
              },
              {
                label: 'Sports Hub',
                sub: 'Live sports & events',
                onClick: () => onNavigateTab('sports'),
              },
              {
                label: isRefreshingPlaylist ? 'Syncing...' : 'Update Playlist',
                sub: activePlaylist.name,
                onClick: onRefreshPlaylist,
              },
              {
                label: 'Manage Sources',
                sub: 'Xtream & M3U',
                onClick: () => onOpenConnectModal('manage'),
              },
            ] as const
          ).map((tile) => (
            <button
              key={tile.label}
              type="button"
              tabIndex={0}
              onClick={tile.onClick}
              className="rounded-xl border border-white/12 bg-[#0F141F] p-4 text-left transition-all hover:border-sky-400 hover:bg-[#161E2F] focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                {tile.label}
              </p>
              <p className="mt-1 text-xs text-slate-400 truncate">{tile.sub}</p>
            </button>
          ))}
        </section>

        {/* Pinned Favorites Strip */}
        {pinnedFavorites.length > 0 && (
          <section className="space-y-2.5">
            <SectionHeading accentWord="Pinned" restText={`Favorites (${pinnedFavorites.length})`} />
            <div
              className={
                isTvMode
                  ? 'grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2.5'
                  : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5'
              }
            >
              {pinnedFavorites.slice(0, 12).map((fav) => (
                <button
                  key={fav.id}
                  type="button"
                  tabIndex={0}
                  onClick={() => handleOpenMedia(fav)}
                  className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-[#10141E] p-3 text-left transition-colors hover:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <MediaArtwork
                    src={fav.logo || fav.poster}
                    alt={fav.name}
                    type={fav.type}
                    className="h-10 w-10 shrink-0 rounded-lg border border-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{fav.name}</p>
                    <p className="truncate text-[11px] text-slate-400">{fav.categoryName}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Classic Dark EPG-Style Channel Rows */}
        <section aria-label="TV EPG Quick Guide" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <SectionHeading accentWord="EPG" restText="Live Channel Guide" />
            <button
              type="button"
              tabIndex={0}
              onClick={() => onNavigateTab('live')}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              Full EPG List
            </button>
          </div>
          <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#0B0E15] divide-y divide-white/8">
            {livePreviewItems.slice(0, 12).map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                tabIndex={0}
                onClick={() => onPlayMedia(ch)}
                className="w-full flex items-center gap-3 sm:gap-4 px-4 py-3 text-left transition-colors hover:bg-[#151D2E] focus:bg-[#151D2E] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-400"
              >
                <span className="w-9 font-mono text-xs font-bold text-sky-400 tabular-nums shrink-0">
                  {String(ch.channelNumber ?? idx + 1).padStart(3, '0')}
                </span>
                <MediaArtwork
                  src={ch.logo}
                  alt={ch.name}
                  type="live"
                  className="h-10 w-10 shrink-0 rounded-lg border border-white/10"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{ch.name}</p>
                  <p className="truncate text-xs text-slate-400">{ch.categoryName}</p>
                </div>
                <span className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300 shrink-0">
                  LIVE
                </span>
                <Play className="h-4 w-4 text-sky-400 shrink-0" />
              </button>
            ))}
          </div>
        </section>

        {/* Groups Directory */}
        <section aria-label="Playlist Categories" className="space-y-3">
          <SectionHeading accentWord="Channel" restText="Groups" />
          <div
            className={
              isTvMode
                ? 'grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2.5'
                : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5'
            }
          >
            {visibleCategories.map((cat) => {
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
                  tabIndex={0}
                  onClick={() => onNavigateTab(targetTab, cat.id)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0F131D] px-4 py-3 text-left transition-colors hover:border-sky-400 hover:bg-[#171E2E] focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <span className="truncate text-sm font-semibold text-white">{cat.name}</span>
                  <span className="font-mono text-xs text-sky-400 tabular-nums shrink-0">
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="w-full px-4 pt-4 pb-24 sm:px-6 lg:px-8 md:pb-12 space-y-8">
      {/* Section Filter Strip */}
      <div className="flex items-center justify-between gap-4 overflow-x-auto no-scrollbar pb-1">
        <div className="flex items-center gap-2.5">
          {SECTION_FILTERS.map((f) => {
            const active = sectionFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSectionFilter(f.id)}
                className={`min-h-[40px] rounded-full px-5 py-2 text-sm font-semibold transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? 'bg-white text-rose-600 shadow-sm'
                    : 'bg-[#151822] text-slate-200 border border-white/8 hover:bg-[#1C202E]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRefreshingPlaylist}
            onClick={onRefreshPlaylist}
            title={`Update ${activePlaylist.name} playlist`}
            aria-label="Update active playlist"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#12151F] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-blue-500/40 hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-blue-400 ${isRefreshingPlaylist ? 'animate-spin' : ''}`}
            />
            <span>{isRefreshingPlaylist ? 'Updating...' : 'Update Playlist'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenConnectModal('manage')}
            title={`Edit ${activePlaylist.name} playlist`}
            aria-label="Edit saved playlists"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#12151F] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-blue-500/40 hover:text-white whitespace-nowrap shrink-0"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-300" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenConnectModal('xtream')}
            className="hidden sm:inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-white/10 bg-[#12151F] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 text-blue-400" />
            <span>Connect M3U / Xtream</span>
          </button>
        </div>
      </div>

      {/* Pinned Favorites Row */}
      {pinnedFavorites.length > 0 && (
        <section aria-label="Pinned Favorites" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <SectionHeading
              accentWord="Favorites"
              restText={`(${pinnedFavorites.length})`}
            />
            <button
              type="button"
              onClick={() => onNavigateTab('live', 'favorites')}
              className="text-sm font-semibold text-amber-400 hover:text-amber-300 whitespace-nowrap"
            >
              Manage Pins
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {pinnedFavorites.slice(0, 24).map((favItem) => (
              <div
                key={favItem.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onToggleFavorite(favItem.id);
                }}
                className="group relative min-w-[210px] max-w-[230px] shrink-0 flex items-center gap-3 rounded-2xl border border-amber-500/25 bg-[#0F131D] p-3 transition-colors hover:border-amber-400/60 hover:bg-[#171C2B]"
              >
                <button
                  type="button"
                  onPointerDown={() => startLongPressPin(favItem.id)}
                  onPointerUp={cancelLongPressPin}
                  onPointerLeave={cancelLongPressPin}
                  onPointerCancel={cancelLongPressPin}
                  onClick={() => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    onPlayMedia(favItem);
                  }}
                  className="flex flex-1 min-w-0 items-center gap-3 text-left"
                >
                  <MediaArtwork
                    src={favItem.logo || favItem.backdrop}
                    alt={favItem.name}
                    type={favItem.type}
                    className="h-12 w-12 shrink-0 rounded-xl border border-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                      {favItem.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-400 capitalize">
                      {favItem.type === 'live'
                        ? 'Live TV'
                        : favItem.type === 'movie'
                          ? 'Movie'
                          : 'TV Show'}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Unpin ${favItem.name}`}
                  onClick={() => onToggleFavorite(favItem.id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-amber-400 hover:bg-amber-500/15"
                >
                  <Star className="h-4 w-4 fill-current" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Featured Trending V.O.D Carousel (from user's own playlist items only) */}
      {showVod && currentFeatured && (
        <section aria-label="Trending Video on Demand" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <SectionHeading accentWord="Trending" restText="V.O.D" />
            {featuredItems.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  tabIndex={0}
                  aria-label="Previous featured item"
                  onClick={() =>
                    setSlideIndex(
                      (prev) => (prev - 1 + featuredItems.length) % featuredItems.length
                    )
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#12151E] text-slate-200 transition-colors hover:bg-[#1B1F2C]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  tabIndex={0}
                  aria-label="Next featured item"
                  onClick={() =>
                    setSlideIndex((prev) => (prev + 1) % featuredItems.length)
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#12151E] text-slate-200 transition-colors hover:bg-[#1B1F2C]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#0F1219]">
            <div
              className={`relative w-full ${
                isTvMode
                  ? 'aspect-[16/9] min-[1100px]:aspect-[21/9]'
                  : 'aspect-[4/3] sm:aspect-[16/9] lg:aspect-[21/9]'
              }`}
            >
              <img
                src={currentFeatured.backdrop}
                alt={currentFeatured.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-opacity duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-[#06070A]/45 to-black/20" />

              {/* Top Subtle Media Type Indicator */}
              <div className="absolute top-4 inset-x-0 flex justify-center sm:justify-start sm:left-6">
                <div className="inline-flex items-center gap-2 rounded-xl bg-black/55 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold text-white border border-white/10">
                  <Tv className="h-3.5 w-3.5 text-blue-400" />
                  <span>{currentFeatured.typeLabel}</span>
                </div>
              </div>

              {/* Bottom Hero Content */}
              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="max-w-xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                    {currentFeatured.year && <span>{currentFeatured.year}</span>}
                    {currentFeatured.genre && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{currentFeatured.genre}</span>
                      </>
                    )}
                    {currentFeatured.rating && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-amber-400">
                          ★ {currentFeatured.rating}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white text-balance">
                    {currentFeatured.title}
                  </h3>
                  {currentFeatured.plot && (
                    <p className="text-sm text-slate-300 line-clamp-2">
                      {currentFeatured.plot}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    tabIndex={0}
                    onClick={() => onPlayFeatured(currentFeatured)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Watch Now</span>
                  </button>
                </div>
              </div>
            </div>

            {featuredItems.length > 1 && (
              <div className="flex items-center justify-center gap-2 bg-[#0A0C12] py-3">
                {featuredItems.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    tabIndex={0}
                    aria-label={`Show slide ${idx + 1}: ${item.title}`}
                    onClick={() => setSlideIndex(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === slideIndex % featuredItems.length
                        ? 'w-6 bg-white'
                        : 'w-2 bg-slate-600 hover:bg-slate-400'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Sports Spotlight when Sports filter is selected */}
      {showSports && (
        <section aria-label="Live Sports Channels" className="space-y-4">
          <div className="flex items-center justify-between">
            <SectionHeading accentWord="Sports" restText={`Channels (${sportsItems.length})`} />
            <button
              type="button"
              onClick={() => onNavigateTab('sports')}
              className="text-sm font-semibold text-blue-400 hover:text-blue-300"
            >
              View All Sports
            </button>
          </div>
          {sportsItems.length === 0 ? (
            <div className="rounded-2xl border border-white/8 bg-[#0E1118] px-6 py-8 text-center">
              <p className="text-sm text-slate-400">
                No sports channels matched in the active playlist.
              </p>
              <button
                type="button"
                onClick={() => onOpenConnectModal('xtream')}
                className="mt-3 text-sm font-semibold text-blue-400 hover:text-blue-300"
              >
                Connect M3U or Xtream Playlist
              </button>
            </div>
          ) : (
            <div
              className={
                isTvMode
                  ? 'grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4'
                  : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
              }
            >
              {sportsItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onPlayMedia(item)}
                  className="group flex items-center gap-4 rounded-2xl border border-white/8 bg-[#0E1118] p-3.5 text-left transition-colors hover:border-blue-500/40 hover:bg-[#141824]"
                >
                  <MediaArtwork
                    src={item.logo}
                    alt={item.name}
                    type={item.type}
                    className="h-14 w-14 shrink-0 rounded-xl border border-white/8"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-white group-hover:text-blue-400">
                      {item.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-400">
                      {item.categoryName}
                    </p>
                  </div>
                  <Play className="h-4 w-4 text-slate-400 group-hover:text-blue-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Top 10 Watched Channels */}
      {showLive && (
        <section aria-label="Top 10 Watched Channels" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <SectionHeading accentWord="Top 10" restText="Watched Channels" />
            <button
              type="button"
              onClick={() => onNavigateTab('live')}
              className="text-sm font-semibold text-blue-400 hover:text-blue-300 whitespace-nowrap"
            >
              Browse Live TV
            </button>
          </div>

          {topChannels.length === 0 ? (
            <div className="rounded-2xl border border-white/8 bg-[#0C0F16] px-6 py-8 text-center space-y-3">
              <p className="text-sm text-slate-400">
                Watch your first channel to populate this category
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-blue-400 transition-colors hover:bg-blue-500/10 hover:text-blue-300"
              >
                Go to Live TV
              </button>
            </div>
          ) : (
            <div
              className={
                isTvMode
                  ? 'grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4'
                  : 'flex gap-4 overflow-x-auto no-scrollbar pb-2 lg:grid lg:grid-cols-5'
              }
            >
              {topChannels.map((entry, idx) => (
                <button
                  key={entry.mediaId}
                  type="button"
                  onClick={() => resumeFromHistory(entry)}
                  className="group min-w-[200px] lg:min-w-0 flex items-center gap-3 rounded-2xl border border-white/8 bg-[#0F121A] p-3 text-left transition-colors hover:border-blue-500/40 hover:bg-[#161A26]"
                >
                  <span className="font-mono text-lg font-bold text-slate-500 group-hover:text-blue-400 tabular-nums w-6 text-center">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <MediaArtwork
                    src={entry.logo}
                    alt={entry.name}
                    type="live"
                    className="h-12 w-12 shrink-0 rounded-xl border border-white/8"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">
                      {entry.name}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {entry.categoryName} · {entry.watchCount}x
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Continue Watching Movies & TV Shows */}
      {showVod && settings.showContinueWatching && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <section aria-label="Continue Watching Movies" className="space-y-4">
            <SectionHeading
              accentWord="Continue"
              restText={`Watching Movies (${continueMovies.length})`}
            />
            {continueMovies.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#0C0F16] px-6 py-8 text-center space-y-3">
                <p className="text-sm text-slate-400">
                  Watch your first V.O.D movie to populate this category
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('movies')}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-blue-400 transition-colors hover:bg-blue-500/10 hover:text-blue-300"
                >
                  Go to Movies
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {continueMovies.slice(0, 4).map((entry) => {
                  const pct =
                    entry.durationSeconds > 0
                      ? Math.min(
                          100,
                          Math.round((entry.progressSeconds / entry.durationSeconds) * 100)
                        )
                      : 15;
                  return (
                    <button
                      key={entry.mediaId}
                      type="button"
                      onClick={() => resumeFromHistory(entry)}
                      className="group overflow-hidden rounded-2xl border border-white/8 bg-[#0F121A] text-left transition-colors hover:border-blue-500/40"
                    >
                      <div className="relative aspect-video w-full">
                        <MediaArtwork
                          src={entry.backdrop || entry.logo}
                          alt={entry.name}
                          type="movie"
                          className="h-full w-full"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                        {entry.progressSeconds > 0 && (
                          <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 font-mono text-[11px] font-semibold text-blue-300 backdrop-blur-md">
                            <Clock className="h-3 w-3" />
                            <span>
                              {formatTimestamp(entry.progressSeconds)}
                              {entry.durationSeconds > 0
                                ? ` / ${formatTimestamp(entry.durationSeconds)}`
                                : ''}
                            </span>
                          </div>
                        )}
                        <div className="absolute bottom-2 inset-x-3 flex items-center justify-between text-xs text-white font-medium">
                          <span className="truncate pr-2">{entry.name}</span>
                          <Play className="h-4 w-4 fill-current shrink-0 text-blue-400" />
                        </div>
                      </div>
                      <div className="h-1 w-full bg-white/10">
                        <div
                          className="h-full bg-blue-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="Continue Watching TV Shows" className="space-y-4">
            <SectionHeading
              accentWord="Continue"
              restText={`Watching TV Shows (${continueSeries.length})`}
            />
            {continueSeries.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#0C0F16] px-6 py-8 text-center space-y-3">
                <p className="text-sm text-slate-400">
                  Watch your first TV show episode to populate this category
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('series')}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-blue-400 transition-colors hover:bg-blue-500/10 hover:text-blue-300"
                >
                  Go to TV Shows
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {continueSeries.slice(0, 4).map((entry) => {
                  const pct =
                    entry.durationSeconds > 0
                      ? Math.min(
                          100,
                          Math.round((entry.progressSeconds / entry.durationSeconds) * 100)
                        )
                      : 20;
                  return (
                    <button
                      key={entry.mediaId}
                      type="button"
                      onClick={() => resumeFromHistory(entry)}
                      className="group overflow-hidden rounded-2xl border border-white/8 bg-[#0F121A] text-left transition-colors hover:border-blue-500/40"
                    >
                      <div className="relative aspect-video w-full">
                        <MediaArtwork
                          src={entry.backdrop || entry.logo}
                          alt={entry.name}
                          type="series"
                          className="h-full w-full"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                        {entry.progressSeconds > 0 && (
                          <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 font-mono text-[11px] font-semibold text-blue-300 backdrop-blur-md">
                            <Clock className="h-3 w-3" />
                            <span>
                              {formatTimestamp(entry.progressSeconds)}
                              {entry.durationSeconds > 0
                                ? ` / ${formatTimestamp(entry.durationSeconds)}`
                                : ''}
                            </span>
                          </div>
                        )}
                        <div className="absolute bottom-2 inset-x-3 flex items-center justify-between text-xs text-white font-medium">
                          <span className="truncate pr-2">
                            {entry.name}
                            {entry.episodeLabel ? ` · ${entry.episodeLabel}` : ''}
                          </span>
                          <Play className="h-4 w-4 fill-current shrink-0 text-blue-400" />
                        </div>
                      </div>
                      <div className="h-1 w-full bg-white/10">
                        <div
                          className="h-full bg-blue-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Parsed Channel & Media Categories Browser */}
      <section aria-label="Playlist Categories" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <SectionHeading accentWord="Channel" restText="Categories" />
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {activePlaylist.categories.length} groups loaded
          </span>
        </div>

        {visibleCategories.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#0C0F16] p-8 text-center">
            <p className="text-sm text-slate-400">
              No categories found for this filter. Add an M3U playlist or Xtream Codes server to browse all groups.
            </p>
          </div>
        ) : (
          <div
            className={
              isTvMode
                ? 'grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3'
                : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3'
            }
          >
            {visibleCategories.map((cat) => {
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
                  onClick={() => onNavigateTab(targetTab, cat.id)}
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#0E1118] px-4 py-3.5 text-left transition-colors hover:border-blue-500/40 hover:bg-[#151925]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-blue-400">
                      {cat.type === 'live' ? (
                        <Radio className="h-4 w-4" />
                      ) : (
                        <FolderOpen className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                        {cat.name}
                      </p>
                      <p className="text-xs text-slate-400">
                        {cat.type === 'live'
                          ? 'Live TV'
                          : cat.type === 'movie'
                            ? 'Movies'
                            : 'Series'}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-medium text-slate-400 tabular-nums shrink-0">
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
