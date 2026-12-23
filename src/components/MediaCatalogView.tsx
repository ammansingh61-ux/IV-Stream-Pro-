import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  EyeOff,
  FolderOpen,
  Loader2,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import type {
  AppInterfaceLayout,
  AppSettings,
  MediaItem,
  NavTab,
  PlaylistModification,
  PlaylistProfile,
} from '../types/iptv';
import { groupItemsByCategory } from '../utils/categoryGrouping';
import { MediaArtwork } from './MediaArtwork';

interface MediaCatalogViewProps {
  mode: Exclude<NavTab, 'home'>;
  activePlaylist: PlaylistProfile;
  items: MediaItem[];
  selectedCategoryId: string;
  onSelectCategoryId: (categoryId: string) => void;
  favorites: Set<string>;
  onToggleFavorite: (mediaId: string) => void;
  onHideChannel: (mediaId: string) => void;
  settings: AppSettings;
  modification: PlaylistModification;
  onPlayMedia: (item: MediaItem) => void;
  onSelectMovie: (item: MediaItem) => void;
  onSelectSeries: (item: MediaItem) => void;
  onOpenConnectModal: (initialTab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  movieSyncLoading?: boolean;
  loadingMovieCategoryId?: string | null;
  movieSyncStatusText?: string | null;
  movieSyncError?: string | null;
  onSyncMovies?: () => void;
  onDismissMovieSyncError?: () => void;
  interfaceLayout?: AppInterfaceLayout;
  isTvMode?: boolean;
}

const PAGE_SIZE = 60;

export function MediaCatalogView({
  mode,
  activePlaylist,
  items,
  selectedCategoryId,
  onSelectCategoryId,
  favorites,
  onToggleFavorite,
  onHideChannel,
  settings,
  modification,
  onPlayMedia,
  onSelectMovie,
  onSelectSeries,
  onOpenConnectModal,
  movieSyncLoading = false,
  loadingMovieCategoryId = null,
  movieSyncStatusText = null,
  movieSyncError = null,
  onSyncMovies,
  onDismissMovieSyncError,
  interfaceLayout = 'modern_glass',
  isTvMode = false,
}: MediaCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [pinToast, setPinToast] = useState<string | null>(null);
  const [focusedChannelId, setFocusedChannelId] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pinToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [mode, selectedCategoryId, searchQuery, activePlaylist.id]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (pinToastTimerRef.current) window.clearTimeout(pinToastTimerRef.current);
    };
  }, []);

  const hiddenChannelSet = useMemo(
    () => new Set(modification.hiddenChannelIds),
    [modification.hiddenChannelIds]
  );
  const hiddenCategorySet = useMemo(
    () => new Set(modification.hiddenCategoryIds),
    [modification.hiddenCategoryIds]
  );
  const pinnedCategorySet = useMemo(
    () => new Set(modification.pinnedCategoryIds),
    [modification.pinnedCategoryIds]
  );

  // Unified Category Grouping Helper: guarantees named groups, raw-ID fallbacks, & keyword auto-folders
  const groupedCatalog = useMemo(
    () =>
      groupItemsByCategory({
        items,
        playlistCategories: activePlaylist.categories,
        mode,
        favorites,
        hiddenCategorySet,
        hiddenChannelSet,
        pinnedCategorySet,
        categoryOrder: modification.categoryOrder,
        customGroups: modification.customGroups,
      }),
    [
      activePlaylist.categories,
      favorites,
      hiddenCategorySet,
      hiddenChannelSet,
      items,
      mode,
      modification.categoryOrder,
      modification.customGroups,
      pinnedCategorySet,
    ]
  );

  const modeItems = groupedCatalog.normalizedItems;
  const modeCategories = groupedCatalog.categories;
  const favoritesCount = groupedCatalog.favoritesCount;

  // Ensure selectedCategoryId stays valid for the active tab (fallback to 'all')
  const effectiveCategoryId = useMemo(() => {
    if (selectedCategoryId === 'all' || selectedCategoryId === 'favorites') {
      return selectedCategoryId;
    }
    if (modeCategories.some((c) => c.id === selectedCategoryId)) {
      return selectedCategoryId;
    }
    return 'all';
  }, [modeCategories, selectedCategoryId]);

  const activeCategoryLabel = useMemo(() => {
    if (effectiveCategoryId === 'all') return 'All';
    if (effectiveCategoryId === 'favorites') return 'Favorites';
    return modeCategories.find((c) => c.id === effectiveCategoryId)?.name || 'All';
  }, [effectiveCategoryId, modeCategories]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return modeCategories;
    return modeCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categorySearch, modeCategories]);

  const customGroupLookup = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const g of modification.customGroups) {
      map.set(g.id, new Set(g.itemIds));
    }
    return map;
  }, [modification.customGroups]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let baseList: MediaItem[];

    if (effectiveCategoryId === 'all') {
      baseList = modeItems;
    } else if (effectiveCategoryId === 'favorites') {
      baseList = modeItems.filter((item) => favorites.has(item.id));
    } else {
      const customSet = customGroupLookup.get(effectiveCategoryId);
      if (customSet) {
        baseList = modeItems.filter((item) => customSet.has(item.id));
      } else {
        baseList = groupedCatalog.groupedItemsMap.get(effectiveCategoryId) || [];
      }
    }

    if (!q) return baseList;
    return baseList.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q)
    );
  }, [
    customGroupLookup,
    effectiveCategoryId,
    favorites,
    groupedCatalog.groupedItemsMap,
    modeItems,
    searchQuery,
  ]);

  const displayedItems = filteredItems.slice(0, visibleLimit);
  const hasMore = filteredItems.length > visibleLimit;

  useEffect(() => {
    if (!hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleLimit((prev) => prev + PAGE_SIZE);
        }
      },
      { rootMargin: '360px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, displayedItems.length]);

  const viewTitle =
    mode === 'live'
      ? 'Live TV'
      : mode === 'movies'
        ? 'Movies V.O.D'
        : mode === 'series'
          ? 'TV Shows'
          : 'Sports Hub';

  const sectionPlaceholder =
    mode === 'live'
      ? 'Filter channels...'
      : mode === 'movies'
        ? 'Filter movies...'
        : mode === 'series'
          ? 'Filter shows...'
          : 'Filter sports...';

  const triggerFavoritePin = (item: MediaItem) => {
    const wasFav = favorites.has(item.id);
    onToggleFavorite(item.id);
    setPinToast(wasFav ? `Removed "${item.name}" from Favorites` : `Pinned "${item.name}" to Favorites`);
    if (pinToastTimerRef.current) window.clearTimeout(pinToastTimerRef.current);
    pinToastTimerRef.current = window.setTimeout(() => setPinToast(null), 2200);
  };

  const handleCardPointerDown = (item: MediaItem) => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      triggerFavoritePin(item);
    }, 550);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleItemAction = (item: MediaItem) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (item.type === 'series') {
      onSelectSeries(item);
    } else if (item.type === 'movie') {
      onSelectMovie(item);
    } else {
      onPlayMedia(item);
    }
  };

  const activeEpgChannel = useMemo(() => {
    if (mode !== 'live' && mode !== 'sports') return null;
    if (focusedChannelId) {
      const found = displayedItems.find((i) => i.id === focusedChannelId);
      if (found) return found;
    }
    return displayedItems[0] || null;
  }, [displayedItems, focusedChannelId, mode]);

  if (activePlaylist.sourceType === 'starter') {
    return (
      <div className="flex w-full min-h-[calc(100vh-140px)] items-center justify-center px-6 py-12">
        <div className="flex w-full max-w-xl flex-col items-center justify-center gap-6 rounded-3xl border border-white/10 bg-[#0D1017] px-8 py-14 text-center shadow-2xl">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-500/30 bg-blue-600/15 text-blue-400">
            <Tv className="h-8 w-8" />
          </div>
          <div className="space-y-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {viewTitle}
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

  return (
    <div className={`w-full max-w-none pt-5 ${isTvMode ? 'pt-10' : ''} pb-24 md:pb-12 ${isTvMode ? 'px-5 md:px-8 md:pt-10 md:pb-10' : 'px-3 sm:px-6 lg:px-8'}`}>
      {pinToast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-amber-400/35 bg-[#121622]/95 px-4 py-2 text-xs font-semibold text-amber-200 shadow-2xl backdrop-blur-md">
          {pinToast}
        </div>
      )}

      {/* Slim Movies Sync & Status Bar */}
      {mode === 'movies' && (
        <div className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0E1119] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-300 min-w-0">
              <span className="font-mono font-semibold tabular-nums text-white">
                {modeCategories.length.toLocaleString()}
              </span>
              <span>Categories</span>
              <span aria-hidden="true" className="text-slate-600">
                •
              </span>
              <span className="font-mono font-semibold tabular-nums text-white">
                {modeItems.length.toLocaleString()}
              </span>
              <span>Movies</span>
              {movieSyncStatusText && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="truncate text-sky-300 font-medium">{movieSyncStatusText}</span>
                </>
              )}
            </div>
            {activePlaylist.sourceType === 'xtream' && onSyncMovies && (
              <button
                type="button"
                disabled={movieSyncLoading}
                onClick={onSyncMovies}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    movieSyncLoading || loadingMovieCategoryId ? 'animate-spin' : ''
                  }`}
                />
                <span>{movieSyncLoading ? 'Syncing Movies...' : 'Sync Movies'}</span>
              </button>
            )}
          </div>

          {movieSyncError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-[#190F14] px-4 py-2.5 text-xs text-rose-200">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span className="break-words">{movieSyncError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onSyncMovies && (
                  <button
                    type="button"
                    onClick={onSyncMovies}
                    className="rounded-lg bg-rose-500/25 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/40"
                  >
                    Retry
                  </button>
                )}
                {onDismissMovieSyncError && (
                  <button
                    type="button"
                    onClick={onDismissMovieSyncError}
                    aria-label="Dismiss movie sync error"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-300 hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Forced Two-Column Layout: Left Category Sidebar + Right Content Column */}
      <div className="flex flex-row items-start gap-3 sm:gap-5">
        {/* Left Column: Vertical Scrollable Category Sidebar */}
        <aside
          aria-label={`${viewTitle} Categories`}
          data-tv-categories
          className={`shrink-0 rounded-2xl border border-white/8 bg-[#0C0F17] p-2 sm:p-3 sticky top-28 scroll-mt-28 ${
            isTvMode
              ? 'w-[clamp(220px,22vw,280px)]'
              : 'w-[144px] sm:w-[170px] lg:w-[210px] xl:w-[240px]'
          }`}
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Categories
            </span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {modeCategories.length}
            </span>
          </div>
          {!isTvMode && (
          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              placeholder="Find category..."
              className="w-full min-h-[34px] rounded-xl border border-white/10 bg-[#121622] pl-8 pr-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          )}

          <div className="flex flex-col gap-1.5 max-h-[calc(100vh-220px)] overflow-y-auto pr-0.5">
            <button
              type="button"
              tabIndex={0}
              onClick={() => onSelectCategoryId('all')}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                effectiveCategoryId === 'all'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-[#121622] text-slate-300 border border-white/6 hover:bg-[#191E2E]'
              }`}
            >
              <span className="truncate text-left">All</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums shrink-0 ${
                  effectiveCategoryId === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-black/30 text-slate-400'
                }`}
              >
                {modeItems.length}
              </span>
            </button>

            <button
              type="button"
              tabIndex={0}
              onClick={() => onSelectCategoryId('favorites')}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                effectiveCategoryId === 'favorites'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-[#121622] text-slate-300 border border-white/6 hover:bg-[#191E2E]'
              }`}
            >
              <span className="truncate text-left">Favorites</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums shrink-0 ${
                  effectiveCategoryId === 'favorites'
                    ? 'bg-white/20 text-white'
                    : 'bg-black/30 text-slate-400'
                }`}
              >
                {favoritesCount}
              </span>
            </button>

            <div className="my-1 border-t border-white/8" />

            {filteredCategories.map((cat) => {
              const active = effectiveCategoryId === cat.id;
              const isPinned = pinnedCategorySet.has(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  tabIndex={0}
                  onClick={() => onSelectCategoryId(cat.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-[#121622] text-slate-300 border border-white/6 hover:bg-[#191E2E]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    {isPinned && <Pin className="h-3 w-3 shrink-0 text-blue-300" />}
                    <span className="truncate text-left">{cat.name}</span>
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums shrink-0 ${
                      active ? 'bg-white/20 text-white' : 'bg-black/30 text-slate-400'
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}

            {filteredCategories.length === 0 && (
              <p className="px-2 py-4 text-center text-[11px] text-slate-500">
                No matching categories
              </p>
            )}
          </div>
        </aside>

        {/* Right Column: Active Category Top Header Bar + Filtered Grid/List */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Header Bar: Active Category Name, Item Count & Inline Search Filter */}
          <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#0C0F17] px-3.5 py-3 sm:px-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-blue-400 shrink-0" />
                <h1 className="truncate font-display text-lg sm:text-xl font-bold tracking-tight text-white">
                  {activeCategoryLabel}
                </h1>
                <span className="rounded-lg border border-blue-500/30 bg-blue-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-blue-300 shrink-0">
                  {filteredItems.length}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {viewTitle} · {activePlaylist.name}
              </p>
            </div>

            <div className="flex items-center gap-2 sm:w-64 lg:w-72 shrink-0">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-blue-400" />
                <input
                  type="search"
                  data-section-search="true"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={sectionPlaceholder}
                  className="w-full min-h-[38px] rounded-xl border border-white/10 bg-[#121622] pl-9 pr-14 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-white/8 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Filtered Content Grid / List */}
          <div className="flex-1 min-w-0">
            {filteredItems.length === 0 ? (
              mode === 'movies' &&
              (movieSyncLoading ||
                (effectiveCategoryId !== 'all' &&
                  effectiveCategoryId !== 'favorites' &&
                  loadingMovieCategoryId === effectiveCategoryId)) ? (
                <div className="rounded-3xl border border-white/8 bg-[#0D1017] px-6 py-16 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-400">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-semibold text-white">
                      Loading Movies...
                    </h3>
                    <p className="text-sm text-slate-400 max-w-md mx-auto">
                      {movieSyncStatusText || 'Fetching movie titles for this category...'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-3xl border border-white/8 bg-[#0D1017] px-6 py-14 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-blue-400">
                    <Tv className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-semibold text-white">
                      No {activeCategoryLabel === 'All' ? viewTitle : activeCategoryLabel} items found
                    </h3>
                    <p className="text-sm text-slate-400 max-w-md mx-auto">
                      {searchQuery
                        ? 'Try clearing your search term or selecting another category.'
                        : effectiveCategoryId === 'favorites'
                          ? 'Star or long-press any item to pin it to Favorites.'
                          : mode === 'movies' && activePlaylist.sourceType === 'xtream'
                            ? 'Tap Sync Movies above to load titles from your Xtream server.'
                            : 'Connect an M3U playlist or Xtream Codes account to populate this section.'}
                    </p>
                  </div>
                  {mode === 'movies' && activePlaylist.sourceType === 'xtream' && onSyncMovies ? (
                    <button
                      type="button"
                      tabIndex={0}
                      onClick={onSyncMovies}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span>Sync Movies</span>
                    </button>
                  ) : effectiveCategoryId !== 'all' ? (
                    <button
                      type="button"
                      tabIndex={0}
                      onClick={() => onSelectCategoryId('all')}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                    >
                      <span>Show All {viewTitle}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      tabIndex={0}
                      onClick={() => onOpenConnectModal('xtream')}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add M3U or Xtream Source</span>
                    </button>
                  )}
                </div>
              )
            ) : mode === 'live' || mode === 'sports' ? (
              interfaceLayout === 'tivimate_grid' ? (
                /* Classic Dark Tivimate Split-Screen Channel List + EPG Preview Panel */
                <div className={isTvMode ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(260px,0.65fr)] gap-4 items-start' : ''}>
                  <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#0A0D14] divide-y divide-white/8">
                    {displayedItems.map((item, idx) => {
                      const isFav = favorites.has(item.id);
                      const isSelected = activeEpgChannel?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            triggerFavoritePin(item);
                          }}
                          onMouseEnter={() => setFocusedChannelId(item.id)}
                          className={`group flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 transition-colors hover:bg-[#151D2E] ${
                            isTvMode && isSelected ? 'bg-[#121A2B]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            tabIndex={0}
                            onFocus={() => setFocusedChannelId(item.id)}
                            onPointerDown={() => handleCardPointerDown(item)}
                            onPointerUp={cancelLongPress}
                            onPointerLeave={cancelLongPress}
                            onPointerCancel={cancelLongPress}
                            onClick={() => handleItemAction(item)}
                            className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-lg px-1 py-1 focus:outline-none focus:ring-2 focus:ring-sky-400"
                          >
                            <span className="font-mono text-xs font-bold text-sky-400 tabular-nums w-8 text-right shrink-0">
                              {item.channelNumber ?? idx + 1}
                            </span>
                            <MediaArtwork
                              src={item.logo}
                              alt={item.name}
                              type={item.type}
                              className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 rounded-lg border border-white/10"
                              imgClassName="h-full w-full object-contain p-1 bg-[#080B10]"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs sm:text-sm font-semibold text-white group-hover:text-sky-300">
                                {item.name}
                              </p>
                              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                                <span className="truncate">{item.categoryName}</span>
                                {item.tvArchive && (
                                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                                    Catch-Up
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="hidden md:inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300 shrink-0">
                              LIVE
                            </span>
                            <span className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300 group-hover:bg-sky-500 group-hover:text-slate-950 transition-colors">
                              <Play className="h-3.5 w-3.5 fill-current" />
                            </span>
                          </button>
                          {!isTvMode && (
                            <>
                          <button
                            type="button"
                            tabIndex={0}
                            aria-label={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                            onClick={() => triggerFavoritePin(item)}
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-sky-400 ${
                              isFav
                                ? 'text-amber-400 bg-amber-500/15'
                                : 'text-slate-500 hover:text-amber-300 hover:bg-white/5'
                            }`}
                          >
                            <Star className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            tabIndex={0}
                            aria-label={`Hide ${item.name}`}
                            onClick={() => onHideChannel(item.id)}
                            className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:text-slate-200 hover:bg-white/5 focus:outline-none focus:ring-2 focus:ring-sky-400"
                          >
                            <EyeOff className="h-4 w-4" />
                          </button>
                            </>
                        )}
                        </div>
                      );
                    })}
                  </div>

                  {isTvMode && activeEpgChannel && (
                    <aside
                      aria-label="Channel EPG Preview"
                      className="hidden lg:flex sticky top-20 flex-col gap-4 rounded-2xl border border-white/12 bg-[#0B0F18] p-5 shadow-2xl"
                    >
                      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-[#06080D] flex items-center justify-center">
                        <MediaArtwork
                          src={activeEpgChannel.backdrop || activeEpgChannel.logo}
                          alt={activeEpgChannel.name}
                          type={activeEpgChannel.type}
                          className="h-full w-full"
                          imgClassName={
                            activeEpgChannel.backdrop
                              ? 'h-full w-full object-cover'
                              : 'h-full w-full object-contain p-6 bg-[#070A10]'
                          }
                        />
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/85 to-transparent px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 rounded bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
                            LIVE
                          </span>
                          {activeEpgChannel.channelNumber !== undefined && (
                            <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                              CH {activeEpgChannel.channelNumber}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <h2 className="font-display text-lg font-bold text-white leading-snug">
                          {activeEpgChannel.name}
                        </h2>
                        <p className="text-xs font-medium text-sky-300">
                          {activeEpgChannel.categoryName}
                        </p>
                        {activeEpgChannel.plot ? (
                          <p className="pt-1 text-xs leading-relaxed text-slate-300">
                            {activeEpgChannel.plot}
                          </p>
                        ) : (
                          <p className="pt-1 text-xs leading-relaxed text-slate-400">
                            {activeEpgChannel.tvgId || activeEpgChannel.epgChannelId
                              ? `Guide ID: ${activeEpgChannel.epgChannelId || activeEpgChannel.tvgId}`
                              : `Streaming via ${activePlaylist.name}`}
                          </p>
                        )}
                        {activeEpgChannel.tvArchive && (
                          <p className="text-[11px] text-sky-300/90">
                            Catch-Up Archive enabled
                            {activeEpgChannel.tvArchiveDuration
                              ? ` (${activeEpgChannel.tvArchiveDuration} days)`
                              : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          tabIndex={0}
                          onClick={() => handleItemAction(activeEpgChannel)}
                          className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400 transition-colors"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          <span>Watch Live</span>
                        </button>
                        <button
                          type="button"
                          tabIndex={0}
                          aria-label={
                            favorites.has(activeEpgChannel.id)
                              ? 'Unpin from Favorites'
                              : 'Pin to Favorites'
                          }
                          onClick={() => triggerFavoritePin(activeEpgChannel)}
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 transition-colors ${
                            favorites.has(activeEpgChannel.id)
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                              : 'bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 ${
                              favorites.has(activeEpgChannel.id) ? 'fill-current' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </aside>
                  )}
                </div>
              ) : (
              /* Live Channel List / Cards */
              <div
                className={
                  isTvMode
                    ? 'grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5 sm:gap-3'
                    : 'grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 sm:gap-3'
                }
              >
                {displayedItems.map((item) => {
                  const isFav = favorites.has(item.id);
                  return (
                    <div
                      key={item.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        triggerFavoritePin(item);
                      }}
                      className="group flex items-center gap-2.5 rounded-2xl border border-white/8 bg-[#0E1119] p-2.5 sm:p-3 transition-colors hover:border-blue-500/40 hover:bg-[#141824]"
                    >
                      <button
                        type="button"
                        tabIndex={0}
                        onPointerDown={() => handleCardPointerDown(item)}
                        onPointerUp={cancelLongPress}
                        onPointerLeave={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        onClick={() => handleItemAction(item)}
                        className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-400"
                      >
                        {settings.showChannelNumbers && item.channelNumber !== undefined && (
                          <span className="hidden sm:inline font-mono text-xs font-medium text-slate-500 tabular-nums w-7 text-right shrink-0">
                            {item.channelNumber}
                          </span>
                        )}
                        <MediaArtwork
                          src={item.logo}
                          alt={item.name}
                          type={item.type}
                          className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 rounded-xl border border-white/8"
                          imgClassName="h-full w-full object-contain p-1 bg-[#0B0E14]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs sm:text-sm font-semibold text-white group-hover:text-blue-400">
                            {item.name}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] sm:text-xs text-slate-400">
                            {item.categoryName}
                            {item.tvArchive ? ' · Catch-Up' : ''}
                          </p>
                        </div>
                        <span className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-slate-300 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                          <Play className="h-4 w-4 fill-current" />
                        </span>
                      </button>
                      {!isTvMode && (
                        <>
                      <button
                        type="button"
                        aria-label={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                        title={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                        onClick={() => triggerFavoritePin(item)}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                          isFav
                            ? 'text-amber-400 bg-amber-500/15'
                            : 'text-slate-500 hover:text-amber-300 hover:bg-white/5'
                        }`}
                      >
                        <Star className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>

                      <button
                        type="button"
                        aria-label={`Hide ${item.name}`}
                        title="Hide channel (restore in Settings)"
                        onClick={() => onHideChannel(item.id)}
                        className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:text-slate-200 hover:bg-white/5"
                      >
                        <EyeOff className="h-4 w-4" />
                      </button>
                        </>
                    )}
                    </div>
                  );
                })}
              </div>
              )
            ) : (
              /* Poster Grid for Movies & Series */
              <div
                className={
                  isTvMode
                    ? 'grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] min-[1000px]:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 sm:gap-4'
                    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 gap-3 sm:gap-4'
                }
              >
                {displayedItems.map((item) => {
                  const isFav = favorites.has(item.id);
                  return (
                    <div
                      key={item.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        triggerFavoritePin(item);
                      }}
                      className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/8 bg-[#0E1119] transition-colors hover:border-blue-500/40"
                    >
                      <button
                        type="button"
                        tabIndex={0}
                        onPointerDown={() => handleCardPointerDown(item)}
                        onPointerUp={cancelLongPress}
                        onPointerLeave={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        onClick={() => handleItemAction(item)}
                        className="relative aspect-[3/4] w-full text-left overflow-hidden rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <MediaArtwork
                          src={item.poster || item.logo || item.backdrop}
                          alt={item.name}
                          type={item.type}
                          className="h-full w-full"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-transparent to-transparent opacity-90" />
                        <div className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                              {item.name}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-400">
                              {item.year || item.categoryName}
                              {item.rating ? ` · ★ ${item.rating}` : ''}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0 group-hover:text-blue-400" />
                        </div>
                      </button>
                      {!isTvMode && (

                      <button
                        type="button"
                        tabIndex={0}
                        aria-label={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                        title={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                        onClick={() => triggerFavoritePin(item)}
                        className={`absolute top-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md transition-colors ${
                          isFav
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-black/55 text-slate-300 hover:bg-black/80 hover:text-amber-300'
                        }`}
                      >
                        <Star className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {hasMore && (
              <div ref={sentinelRef} className="mt-8 flex justify-center">
                <button
                  type="button"
                  tabIndex={0}
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="min-h-[44px] rounded-xl border border-white/10 bg-[#121621] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:border-blue-500/40 hover:bg-[#191F2E]"
                >
                  Load 60 More ({filteredItems.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
