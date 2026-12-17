import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  EyeOff,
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
  AppSettings,
  CategoryItem,
  MediaItem,
  NavTab,
  PlaylistModification,
  PlaylistProfile,
} from '../types/iptv';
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
}: MediaCatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [pinToast, setPinToast] = useState<string | null>(null);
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

  // Base items for the active view mode (excluding hidden channels & hidden categories)
  const modeItems = useMemo(() => {
    return items.filter((item) => {
      if (hiddenChannelSet.has(item.id)) return false;
      if (hiddenCategorySet.has(item.categoryId)) return false;
      if (mode === 'live') return item.type === 'live';
      if (mode === 'movies') return item.type === 'movie';
      if (mode === 'series') return item.type === 'series';
      if (mode === 'sports') return item.isSports;
      return true;
    });
  }, [hiddenCategorySet, hiddenChannelSet, items, mode]);

  // Categories relevant to the active view mode (pinned & ordered)
  const modeCategories = useMemo<CategoryItem[]>(() => {
    const orderIdx = new Map<string, number>();
    modification.categoryOrder.forEach((id, i) => orderIdx.set(id, i));

    let baseCats: CategoryItem[] = [];
    if (mode === 'sports') {
      const catMap = new Map<string, CategoryItem>();
      for (const item of modeItems) {
        const existing = catMap.get(item.categoryId);
        if (existing) {
          existing.count += 1;
        } else {
          catMap.set(item.categoryId, {
            id: item.categoryId,
            name: item.categoryName,
            type: item.type,
            count: 1,
            isSports: true,
          });
        }
      }
      baseCats = Array.from(catMap.values());
    } else {
      const targetType = mode === 'live' ? 'live' : mode === 'movies' ? 'movie' : 'series';
      baseCats = activePlaylist.categories.filter(
        (c) => c.type === targetType && !hiddenCategorySet.has(c.id)
      );
    }

    const sorted = [...baseCats].sort((a, b) => {
      const ap = pinnedCategorySet.has(a.id) ? 0 : 1;
      const bp = pinnedCategorySet.has(b.id) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      const ao = orderIdx.get(a.id);
      const bo = orderIdx.get(b.id);
      if (ao !== undefined && bo !== undefined) return ao - bo;
      if (ao !== undefined) return -1;
      if (bo !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });

    if (mode === 'live' && modification.customGroups.length > 0) {
      const customCats: CategoryItem[] = modification.customGroups.map((g) => ({
        id: g.id,
        name: g.name,
        type: 'live',
        count: g.itemIds.filter((id) => !hiddenChannelSet.has(id)).length,
        isSports: false,
      }));
      return [...customCats, ...sorted];
    }

    return sorted;
  }, [
    activePlaylist.categories,
    hiddenCategorySet,
    hiddenChannelSet,
    mode,
    modeItems,
    modification.categoryOrder,
    modification.customGroups,
    pinnedCategorySet,
  ]);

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
    return modeItems.filter((item) => {
      if (selectedCategoryId === 'favorites') {
        if (!favorites.has(item.id)) return false;
      } else if (selectedCategoryId !== 'all') {
        const customSet = customGroupLookup.get(selectedCategoryId);
        if (customSet) {
          if (!customSet.has(item.id)) return false;
        } else if (item.categoryId !== selectedCategoryId) {
          return false;
        }
      }
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.categoryName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [customGroupLookup, favorites, modeItems, searchQuery, selectedCategoryId]);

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

  const favoritesCount = useMemo(
    () => modeItems.filter((item) => favorites.has(item.id)).length,
    [favorites, modeItems]
  );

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
      ? 'Search Live TV channels or groups...'
      : mode === 'movies'
        ? 'Search Movies by title or genre...'
        : mode === 'series'
          ? 'Search TV Shows by title or group...'
          : 'Search Sports channels & events...';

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

  return (
    <div className="mx-auto max-w-7xl px-4 pt-5 pb-24 sm:px-6 md:pb-12">
      {pinToast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-amber-400/35 bg-[#121622]/95 px-4 py-2 text-xs font-semibold text-amber-200 shadow-2xl backdrop-blur-md">
          {pinToast}
        </div>
      )}
      {/* Header & Section Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-white/8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {viewTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            <span className="font-mono tabular-nums text-slate-200">{filteredItems.length}</span>{' '}
            titles · <span className="font-mono tabular-nums">{modeCategories.length}</span>{' '}
            categories in {activePlaylist.name}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[230px] sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-400" />
            <input
              type="search"
              data-section-search="true"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={sectionPlaceholder}
              className="w-full min-h-[42px] rounded-xl border border-white/10 bg-[#11141D] pl-10 pr-16 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-medium text-slate-400 hover:bg-white/8 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>

          {selectedCategoryId !== 'all' && searchQuery && (
            <button
              type="button"
              onClick={() => onSelectCategoryId('all')}
              className="min-h-[42px] rounded-xl border border-white/10 bg-[#121622] px-3.5 text-xs font-medium text-slate-200 hover:border-blue-500/40 whitespace-nowrap"
            >
              Search All {viewTitle}
            </button>
          )}
        </div>
      </div>

      {/* Slim Movies Sync & Status Bar */}
      {mode === 'movies' && (
        <div className="mt-4 space-y-2">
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

      {/* Main Split Layout: Category Sidebar + Media Grid/List */}
      <div className="mt-6 flex flex-col lg:flex-row gap-6">
        {/* Category Selector (Horizontal on mobile, Sidebar on desktop) */}
        <aside className="lg:w-72 shrink-0 space-y-3">
          <div className="hidden lg:block relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              placeholder="Find category..."
              className="w-full min-h-[38px] rounded-xl border border-white/10 bg-[#0F121A] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex lg:flex-col gap-2 overflow-x-auto no-scrollbar pb-1 lg:max-h-[calc(100vh-260px)] lg:overflow-y-auto">
            <button
              type="button"
              onClick={() => onSelectCategoryId('all')}
              className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategoryId === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#10131C] text-slate-300 border border-white/8 hover:bg-[#171B27]'
              }`}
            >
              <span>All {viewTitle}</span>
              <span className="font-mono text-xs tabular-nums opacity-80">
                {modeItems.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectCategoryId('favorites')}
              className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategoryId === 'favorites'
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#10131C] text-slate-300 border border-white/8 hover:bg-[#171B27]'
              }`}
            >
              <span>Favorites</span>
              <span className="font-mono text-xs tabular-nums opacity-80">
                {favoritesCount}
              </span>
            </button>

            {filteredCategories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              const isPinned = pinnedCategorySet.has(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategoryId(cat.id)}
                  className={`flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 lg:w-full ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#10131C] text-slate-300 border border-white/8 hover:bg-[#171B27]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    {isPinned && <Pin className="h-3 w-3 shrink-0 text-blue-300" />}
                    <span className="truncate max-w-[170px] text-left">{cat.name}</span>
                  </span>
                  <span className="font-mono text-xs tabular-nums opacity-80 shrink-0">
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Media Content Area */}
        <div className="flex-1 min-w-0">
          {filteredItems.length === 0 ? (
            mode === 'movies' &&
            (movieSyncLoading ||
              (selectedCategoryId !== 'all' &&
                selectedCategoryId !== 'favorites' &&
                loadingMovieCategoryId === selectedCategoryId)) ? (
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
                    No {viewTitle} items found
                  </h3>
                  <p className="text-sm text-slate-400 max-w-md mx-auto">
                    {searchQuery
                      ? 'Try clearing your search term or selecting another category.'
                      : mode === 'movies' && activePlaylist.sourceType === 'xtream'
                        ? 'Select a category or tap Sync Movies above to load titles from your Xtream server.'
                        : 'Connect an M3U playlist or Xtream Codes account to populate this section.'}
                  </p>
                </div>
                {mode === 'movies' && activePlaylist.sourceType === 'xtream' && onSyncMovies ? (
                  <button
                    type="button"
                    onClick={onSyncMovies}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>Sync Movies</span>
                  </button>
                ) : (
                  <button
                    type="button"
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
            /* Live Channel List / Cards */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {displayedItems.map((item) => {
                const isFav = favorites.has(item.id);
                return (
                  <div
                    key={item.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      triggerFavoritePin(item);
                    }}
                    className="group flex items-center gap-3 rounded-2xl border border-white/8 bg-[#0E1119] p-3 transition-colors hover:border-blue-500/40 hover:bg-[#141824]"
                  >
                    <button
                      type="button"
                      onPointerDown={() => handleCardPointerDown(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onClick={() => handleItemAction(item)}
                      className="flex flex-1 min-w-0 items-center gap-3.5 text-left"
                    >
                      {settings.showChannelNumbers && item.channelNumber !== undefined && (
                        <span className="font-mono text-xs font-medium text-slate-500 tabular-nums w-8 text-right shrink-0">
                          {item.channelNumber}
                        </span>
                      )}
                      <MediaArtwork
                        src={item.logo}
                        alt={item.name}
                        type={item.type}
                        className="h-12 w-12 shrink-0 rounded-xl border border-white/8"
                        imgClassName="h-full w-full object-contain p-1 bg-[#0B0E14]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white group-hover:text-blue-400">
                          {item.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {item.categoryName}
                          {item.tvArchive ? ' · Catch-Up' : ''}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-slate-300 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                        <Play className="h-4 w-4 fill-current" />
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                      title={isFav ? 'Unpin from Favorites' : 'Pin to Favorites'}
                      onClick={() => triggerFavoritePin(item)}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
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
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:text-slate-200 hover:bg-white/5"
                    >
                      <EyeOff className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Poster Grid for Movies & Series */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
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
                      onPointerDown={() => handleCardPointerDown(item)}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onClick={() => handleItemAction(item)}
                      className="relative aspect-[3/4] w-full text-left overflow-hidden"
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

                    <button
                      type="button"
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
                  </div>
                );
              })}
            </div>
          )}

          {hasMore && (
            <div ref={sentinelRef} className="mt-8 flex justify-center">
              <button
                type="button"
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
  );
}
