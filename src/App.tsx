import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { AppMenuModal, type SettingsJumpSection } from './components/AppMenuModal';
import { HeaderBar } from './components/HeaderBar';
import { HomeView } from './components/HomeView';
import { MediaCatalogView } from './components/MediaCatalogView';
import { MediaDetailModal } from './components/MediaDetailModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PlaylistModal } from './components/PlaylistModal';
import { SearchModal } from './components/SearchModal';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { TrialExpiredGate } from './components/TrialExpiredGate';
import { TvNavigationRail } from './components/TvNavigationRail';
import { UpdateAvailableModal } from './components/UpdateAvailableModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { detectIsTVDevice, detectIsTvOrWideScreen } from './utils/device';
import { useDpadNavigation } from './utils/useDpadNavigation';
import { rebuildCategoriesFromItems } from './utils/categoryGrouping';
import {
  STARTER_PLAYLIST,
  STARTER_PLAYLIST_ID,
} from './data/starterPlaylist';
import {
  connectXtreamLiveFirst,
  deletePlaylistItemsFromCache,
  fetchXtreamMoviesStep,
  fetchXtreamSeriesStep,
  fetchXtreamVodStreamsByCategory,
  loadFetchedMovieCategoryIds,
  loadPlaylistCategoriesFromCache,
  loadPlaylistItemsFromCache,
  parseM3USource,
  savePlaylistCategoriesToCache,
  savePlaylistItemsToCache,
  savePlaylistSectionBatched,
  syncPlaylistBackgroundEpg,
} from './services/iptvService';
import { logDiagnostic } from './services/diagnosticService';
import { getLicenseStatus, type LicenseStatus } from './services/licenseService';
import {
  applyInstantWebUpdate,
  checkForAppUpdate,
  type AppReleaseUpdate,
} from './services/updaterService';
import { launchExternalVlc } from './utils/m3uParser';
import type {
  AppInterfaceLayout,
  AppSettings,
  EpisodeItem,
  FeaturedItem,
  MediaItem,
  NavTab,
  PlaylistModification,
  PlaylistProfile,
  WatchHistoryEntry,
} from './types/iptv';

export const CURRENT_APP_VERSION = '1.0.0';

// ============================================================================
// LIFETIME LICENSE & GUMROAD CHECKOUT CONFIGURATION
// Paste your live $6.99 product checkout URL and Gumroad Product ID below:
// ============================================================================
export const CHECKOUT_URL = 'https://ammansingh.gumroad.com/l/ktlfno?wanted=true';
export const GUMROAD_PRODUCT_ID = 'RdYNSQNSLVqd9-2RgvCIwg==';
export const MASTER_UNLOCK_CODE = '';

const STORAGE_KEYS = {
  playlists: 'velastream_playlists_v1',
  activePlaylistId: 'velastream_active_playlist_v1',
  favorites: 'velastream_favorites_v1',
  history: 'velastream_history_v1',
  settings: 'ivstream_settings_v1',
  modifications: 'ivstream_modifications_v1',
  syncStatus: 'imstream_sync_status',
};

type SyncStep = 'live' | 'movies' | 'series' | 'm3u_url' | 'done';

interface PersistedSyncStatus {
  inProgress: boolean;
  sourceId: string;
  step: SyncStep;
  updatedAt?: number;
}

function readPersistedSyncStatus(): PersistedSyncStatus | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.syncStatus);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSyncStatus>;
    if (!parsed || typeof parsed.sourceId !== 'string' || !parsed.sourceId) return null;
    return {
      inProgress: Boolean(parsed.inProgress),
      sourceId: parsed.sourceId,
      step:
        parsed.step === 'live' ||
        parsed.step === 'movies' ||
        parsed.step === 'series' ||
        parsed.step === 'm3u_url' ||
        parsed.step === 'done'
          ? parsed.step
          : 'live',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writePersistedSyncStatus(status: PersistedSyncStatus): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.syncStatus,
      JSON.stringify({ ...status, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function clearPersistedSyncStatus(): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.syncStatus,
      JSON.stringify({ inProgress: false, sourceId: '', step: 'done', updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  autoUpdateOnLaunch: false,
  showChannelNumbers: true,
  defaultProxyEnabled: !Capacitor.isNativePlatform(),
  bufferMode: 'balanced',
  defaultAspect: 'fit',
  resumeVodProgress: true,
  showContinueWatching: true,
  autoPlayNextEpisode: true,
  startupTab: 'home',
  showQuickZapBar: true,
  playerEngine: 'primary',
  forceHlsForLive: false,
  defaultPlayer: 'builtin_auto',
  interfaceLayout: 'modern_glass',
};

const EMPTY_MODIFICATION: PlaylistModification = {
  hiddenCategoryIds: [],
  pinnedCategoryIds: [],
  categoryOrder: [],
  hiddenChannelIds: [],
  customGroups: [],
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonSafe(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export default function App() {
  const [playlists, setPlaylists] = useState<PlaylistProfile[]>(() => {
    const saved = readJson<PlaylistProfile[]>(STORAGE_KEYS.playlists, []);
    // Purge legacy built-in demo playlists so the app stays pure BYOP.
    return saved.filter(
      (pl) => pl.sourceType !== 'starter' && pl.id !== 'starter-open-media' && pl.id !== STARTER_PLAYLIST_ID
    );
  });

  const [activePlaylistId, setActivePlaylistId] = useState<string>(() => {
    const savedId = localStorage.getItem(STORAGE_KEYS.activePlaylistId);
    if (!savedId || savedId === 'starter-open-media' || savedId === STARTER_PLAYLIST_ID) {
      return '';
    }
    return savedId;
  });

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === activePlaylistId) || playlists[0] || STARTER_PLAYLIST,
    [activePlaylistId, playlists]
  );

  const [settings, setSettings] = useState<AppSettings>(() => {
    const saved = readJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {});
    let storedLayout: AppInterfaceLayout | undefined;
    try {
      const rawLayout = localStorage.getItem('imstream_interface_layout');
      if (
        rawLayout === 'modern_glass' ||
        rawLayout === 'tivimate_grid' ||
        rawLayout === 'cinema_netflix'
      ) {
        storedLayout = rawLayout;
      }
    } catch {
      // Ignore storage access failure
    }
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      interfaceLayout: saved.interfaceLayout || storedLayout || 'modern_glass',
    };
  });

  const [layoutExplicit, setLayoutExplicit] = useState<boolean>(() => {
    try {
      return localStorage.getItem('imstream_layout_explicit') === 'true';
    } catch {
      return false;
    }
  });

  const [isTvScreen, setIsTvScreen] = useState<boolean>(() => detectIsTvOrWideScreen());

  useEffect(() => {
    const handleViewportChange = () => {
      setIsTvScreen(detectIsTvOrWideScreen());
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, []);

  const isTV = useMemo(() => detectIsTVDevice(), []);
  const userExplicitMobile =
    layoutExplicit && (settings.interfaceLayout || 'modern_glass') === 'modern_glass';
  const isAutoTvMode = isTV && !userExplicitMobile;
  const showTvSidebar =
    (settings.interfaceLayout || 'modern_glass') === 'tivimate_grid' || isAutoTvMode;
  const interfaceLayout: AppInterfaceLayout =
    isTV && !layoutExplicit
      ? 'tivimate_grid'
      : !isTV && !layoutExplicit
        ? 'cinema_netflix'
        : settings.interfaceLayout || 'cinema_netflix';
  useEffect(() => {
    document.documentElement.classList.toggle('tv-device', isAutoTvMode);
    return () => {
      document.documentElement.classList.remove('tv-device');
    };
  }, [isAutoTvMode]);

  const [modificationsMap, setModificationsMap] = useState<
    Record<string, PlaylistModification>
  >(() => readJson<Record<string, PlaylistModification>>(STORAGE_KEYS.modifications, {}));

  const activeModification = useMemo<PlaylistModification>(
    () => modificationsMap[activePlaylist.id] || EMPTY_MODIFICATION,
    [activePlaylist.id, modificationsMap]
  );

  const [items, setItems] = useState<MediaItem[]>([]);
  const [activeTab, setActiveTab] = useState<NavTab>(() => settings.startupTab || 'home');
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
    const [myListOpen, setMyListOpen] = useState(false);
  const [myListFilter, setMyListFilter] = useState<
    'all' | 'live' | 'movie' | 'series'
  >('all');
    const prevMyListOpenRef = useRef(myListOpen);
  const prevSettingsOpenRef = useRef(settingsOpen);
  useEffect(() => {
    if (prevMyListOpenRef.current && !myListOpen) {
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>('[data-rail-action="my-list"]')
          ?.focus();
      });
    }
    prevMyListOpenRef.current = myListOpen;
  }, [myListOpen]);
  useEffect(() => {
    if (prevSettingsOpenRef.current && !settingsOpen) {
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>('[data-rail-action="settings"]')
          ?.focus();
      });
    }
    prevSettingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<SettingsSection>('overview');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  const [favorites, setFavorites] = useState<Set<string>>(() => {
    const arr = readJson<string[]>(STORAGE_KEYS.favorites, []);
    return new Set(arr);
  });

  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>(() =>
    readJson<WatchHistoryEntry[]>(STORAGE_KEYS.history, [])
  );

  const [connectModalTab, setConnectModalTab] = useState<
    'xtream' | 'm3u_url' | 'm3u_file' | 'manage' | null
  >(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isRefreshingPlaylist, setIsRefreshingPlaylist] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    stage: string;
    percent: number;
    completed?: boolean;
    error?: string;
  } | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const syncDoneTimerRef = useRef<number | null>(null);
  const activePlaylistIdRef = useRef(activePlaylistId);
  activePlaylistIdRef.current = activePlaylistId;
  const [detailItem, setDetailItem] = useState<MediaItem | null>(null);
  const [previousChannel, setPreviousChannel] = useState<MediaItem | null>(null);
  const [playingState, setPlayingState] = useState<{
    item: MediaItem;
    episodeLabel?: string;
    initialProgressSeconds?: number;
    initialStreamMode?: 'auto' | 'shaka' | 'hls' | 'mpegts' | 'mp4' | 'transcode';
  } | null>(null);
  const fetchedMovieCatIdsRef = useRef<Set<string>>(new Set());
  const [movieSyncState, setMovieSyncState] = useState<{
    loading: boolean;
    loadingCategoryId: string | null;
    statusText: string | null;
    error: string | null;
  }>({
    loading: false,
    loadingCategoryId: null,
    statusText: null,
    error: null,
  });
  const playerBackHandlerRef = useRef<(() => boolean) | null>(null);
  const appMenuBackHandlerRef = useRef<(() => boolean) | null>(null);
  const settingsBackHandlerRef = useRef<(() => boolean) | null>(null);
  const playlistBackHandlerRef = useRef<(() => boolean) | null>(null);
  const backActionRef = useRef<() => void>(() => {});
  const lastBackPressAtRef = useRef(0);
  const exitToastTimerRef = useRef<number | null>(null);
  const [exitToastVisible, setExitToastVisible] = useState(false);

  const [checkingForUpdate, setCheckingForUpdate] = useState(false);
  const [updateStatusBanner, setUpdateStatusBanner] = useState<{
    message: string;
    variant: 'success' | 'error';
  } | null>(null);
  const [updateModalInfo, setUpdateModalInfo] = useState<AppReleaseUpdate | null>(null);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [updateInstallError, setUpdateInstallError] = useState<string | null>(null);
    const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [appToast, setAppToast] = useState<{
    message: string;
    variant: 'success' | 'error';
  } | null>(null);
  const appToastTimerRef = useRef<number | null>(null);
  const hasRunBootUpdateCheckRef = useRef(false);
  const hasRunStartupAutoSyncRef = useRef(false);
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus>(() => getLicenseStatus());
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  const refreshLicenseStatus = useCallback(() => {
    setLicenseStatus(getLicenseStatus());
  }, []);

  useDpadNavigation(Boolean(playingState), () => backActionRef.current());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLicenseStatus(getLicenseStatus());
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (licenseStatus.isTrialExpired && playingState) {
      setPlayingState(null);
    }
  }, [licenseStatus.isTrialExpired, playingState]);

  // Persist lightweight playlist metadata (keep bulky categories in IndexedDB) & settings
  useEffect(() => {
    const compactProfiles = playlists.map((pl) => ({
      ...pl,
      categories: [],
    }));
    writeJsonSafe(STORAGE_KEYS.playlists, compactProfiles);
  }, [playlists]);

  useEffect(() => {
    try {
      if (activePlaylist.id === STARTER_PLAYLIST_ID) {
        localStorage.removeItem(STORAGE_KEYS.activePlaylistId);
      } else {
        localStorage.setItem(STORAGE_KEYS.activePlaylistId, activePlaylist.id);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [activePlaylist.id]);

  useEffect(() => {
    writeJsonSafe(STORAGE_KEYS.favorites, Array.from(favorites));
  }, [favorites]);

  useEffect(() => {
    writeJsonSafe(STORAGE_KEYS.history, watchHistory.slice(0, 120));
  }, [watchHistory]);

  useEffect(() => {
    writeJsonSafe(STORAGE_KEYS.settings, settings);
    try {
      localStorage.setItem(
        'imstream_interface_layout',
        settings.interfaceLayout || 'modern_glass'
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    writeJsonSafe(STORAGE_KEYS.modifications, modificationsMap);
  }, [modificationsMap]);

  // Load active playlist media items & categories from IndexedDB cache or starter fallback
  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    fetchedMovieCatIdsRef.current = new Set();
    setMovieSyncState({
      loading: false,
      loadingCategoryId: null,
      statusText: null,
      error: null,
    });
    if (activePlaylist.id === STARTER_PLAYLIST_ID) {
      setItems([]);
      return;
    }

    const hydrateFromCache = (attempt = 0) => {
      Promise.all([
        loadPlaylistItemsFromCache(activePlaylist.id),
        loadPlaylistCategoriesFromCache(activePlaylist.id),
        loadFetchedMovieCategoryIds(activePlaylist.id),
      ]).then(([cachedItems, cachedCategories, fetchedCatIds]) => {
        if (cancelled) return;

        // Retry shortly if Android WebView IndexedDB wasn't mounted yet on first launch
        if (cachedItems.length === 0 && attempt < 2) {
          retryTimer = window.setTimeout(() => {
            if (!cancelled) hydrateFromCache(attempt + 1);
          }, attempt === 0 ? 500 : 1200);
          return;
        }

        setItems(cachedItems);
        fetchedMovieCatIdsRef.current = new Set(fetchedCatIds);
        const nextCategories =
          cachedItems.length > 0
            ? rebuildCategoriesFromItems(cachedItems, cachedCategories)
            : cachedCategories;
        if (nextCategories.length > 0) {
          const categoriesChanged =
            nextCategories.length !== cachedCategories.length ||
            nextCategories.some((cat, idx) => {
              const prev = cachedCategories[idx];
              return !prev || prev.id !== cat.id || prev.name !== cat.name;
            });
          if (categoriesChanged) {
            void savePlaylistCategoriesToCache(activePlaylist.id, nextCategories);
          }
          setPlaylists((prev) =>
            prev.map((pl) => {
              if (pl.id !== activePlaylist.id) return pl;
              if (pl.categories.length === 0 || categoriesChanged) {
                return { ...pl, categories: nextCategories };
              }
              return pl;
            })
          );
        }
      });
    };

    hydrateFromCache(0);

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [activePlaylist.id]);

  // Silent background XMLTV EPG pre-cache (runs 3s after switching playlist so startup stays instant)
  useEffect(() => {
    if (
      activePlaylist.id === STARTER_PLAYLIST_ID ||
      activePlaylist.sourceType === 'm3u_file'
    ) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void syncPlaylistBackgroundEpg(activePlaylist, controller.signal);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activePlaylist]);

  const recordWatchHistory = useCallback(
    (
      media: MediaItem,
      progressSeconds = 0,
      durationSeconds = 0,
      episodeLabel?: string
    ) => {
      setWatchHistory((prev) => {
        const existingIdx = prev.findIndex((h) => h.mediaId === media.id);
        const now = Date.now();
        if (existingIdx !== -1) {
          const existing = prev[existingIdx];
          const updated: WatchHistoryEntry = {
            ...existing,
            streamUrl: media.streamUrl || existing.streamUrl,
            watchCount: progressSeconds === 0 ? existing.watchCount + 1 : existing.watchCount,
            lastWatchedAt: now,
            progressSeconds:
              progressSeconds > 0 ? progressSeconds : existing.progressSeconds,
            durationSeconds:
              durationSeconds > 0 ? durationSeconds : existing.durationSeconds,
            episodeLabel: episodeLabel || existing.episodeLabel,
          };
          const next = [...prev];
          next[existingIdx] = updated;
          return next;
        }
        return [
          {
            mediaId: media.id,
            playlistId: media.playlistId,
            type: media.type,
            name: media.name,
            logo: media.logo,
            backdrop: media.backdrop,
            streamUrl: media.streamUrl,
            categoryName: media.categoryName,
            watchCount: 1,
            lastWatchedAt: now,
            progressSeconds,
            durationSeconds,
            episodeLabel,
          },
          ...prev,
        ];
      });
    },
    []
  );

  const handlePlayMedia = (
    media: MediaItem,
    episodeLabel?: string,
    forcedStreamMode?: 'auto' | 'shaka' | 'hls' | 'mpegts' | 'mp4' | 'transcode'
  ) => {
    if (settings.defaultPlayer === 'external_app') {
      launchExternalVlc(media.streamUrl);
      return;
    }
    const resolvedStreamMode =
      forcedStreamMode || (settings.defaultPlayer === 'builtin_vlc' ? 'transcode' : undefined);
    if (
      playingState &&
      playingState.item.type === 'live' &&
      media.type === 'live' &&
      playingState.item.id !== media.id
    ) {
      setPreviousChannel(playingState.item);
    }
    const existingHistory = watchHistory.find((h) => h.mediaId === media.id);
    recordWatchHistory(media, 0, 0, episodeLabel);
    setPlayingState({
      item: media,
      episodeLabel,
      initialProgressSeconds: existingHistory?.progressSeconds || 0,
      initialStreamMode: resolvedStreamMode,
    });
  };

  const handlePlayFeatured = (featured: FeaturedItem) => {
    const syntheticItem: MediaItem = {
      id: featured.id,
      playlistId: activePlaylist.id,
      type: featured.mediaType,
      name: featured.title,
      streamUrl: featured.streamUrl,
      backdrop: featured.backdrop,
      logo: featured.backdrop,
      categoryId: 'featured',
      categoryName: featured.genre,
      isSports: false,
      year: featured.year,
      rating: featured.rating,
      plot: featured.plot,
    };
    handlePlayMedia(syntheticItem);
  };

  const handlePlayEpisode = (
    seriesItem: MediaItem,
    ep: EpisodeItem,
    forcedStreamMode?: 'auto' | 'transcode'
  ) => {
    const epMedia: MediaItem = {
      ...seriesItem,
      streamUrl: ep.streamUrl,
      containerExtension: ep.containerExtension,
      backdrop: ep.thumbnail || seriesItem.backdrop,
    };
    const label = `S${String(ep.seasonNum).padStart(2, '0')}E${String(
      ep.episodeNum
    ).padStart(2, '0')}`;
    setDetailItem(null);
    handlePlayMedia(epMedia, label, forcedStreamMode);
  };

  const handleToggleFavorite = (mediaId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  };

  const ensureMovieCategoryLoaded = useCallback(
    async (categoryId: string, forceRefresh = false) => {
      if (
        activePlaylist.sourceType !== 'xtream' ||
        !categoryId.startsWith('movie:') ||
        !activePlaylist.serverUrl ||
        !activePlaylist.username ||
        !activePlaylist.password
      ) {
        return;
      }
      if (!forceRefresh && fetchedMovieCatIdsRef.current.has(categoryId)) {
        return;
      }
      if (
        !forceRefresh &&
        items.some((it) => it.type === 'movie' && it.categoryId === categoryId)
      ) {
        fetchedMovieCatIdsRef.current.add(categoryId);
        return;
      }

      const targetPlaylist = activePlaylist;
      const catName =
        targetPlaylist.categories.find((c) => c.id === categoryId)?.name || 'Category';
      setMovieSyncState({
        loading: false,
        loadingCategoryId: categoryId,
        statusText: `Loading ${catName}...`,
        error: null,
      });

      try {
        const res = await fetchXtreamVodStreamsByCategory(targetPlaylist, categoryId);
        if (activePlaylistIdRef.current !== targetPlaylist.id) return;

        fetchedMovieCatIdsRef.current.add(res.categoryId);

        setItems((prev) => {
          const nonTarget = prev.filter(
            (it) => !(it.type === 'movie' && it.categoryId === res.categoryId)
          );
          return [...nonTarget, ...res.items];
        });

        const totalMoviesInCache = res.allMoviesInCache.length;
        const updatedCats = targetPlaylist.categories.map((cat) =>
          cat.id === res.categoryId ? { ...cat, count: res.count } : cat
        );
        await savePlaylistCategoriesToCache(targetPlaylist.id, updatedCats);
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === targetPlaylist.id
              ? {
                  ...pl,
                  categories: updatedCats,
                  counts: {
                    ...pl.counts,
                    movie: totalMoviesInCache,
                  },
                }
              : pl
          )
        );

        setMovieSyncState({
          loading: false,
          loadingCategoryId: null,
          statusText: null,
          error: null,
        });
      } catch (err) {
        if (activePlaylistIdRef.current !== targetPlaylist.id) return;
        setMovieSyncState({
          loading: false,
          loadingCategoryId: null,
          statusText: null,
          error: err instanceof Error ? err.message : 'Failed to load category movies.',
        });
      }
    },
    [activePlaylist, items]
  );

  const handleSyncMovies = useCallback(async () => {
    if (activePlaylist.sourceType !== 'xtream') return;
    if (selectedCategoryId.startsWith('movie:')) {
      await ensureMovieCategoryLoaded(selectedCategoryId, true);
      return;
    }

    const targetPlaylist = activePlaylist;
    const movieCats = targetPlaylist.categories.filter((c) => c.type === 'movie');
    setMovieSyncState({
      loading: true,
      loadingCategoryId: null,
      statusText: 'Syncing Movies...',
      error: null,
    });

    try {
      if (movieCats.length === 0) {
        const step = await fetchXtreamMoviesStep(targetPlaylist, undefined, (u) => {
          if (activePlaylistIdRef.current === targetPlaylist.id) {
            setMovieSyncState((prev) => ({ ...prev, statusText: u.stage }));
          }
        });
        if (activePlaylistIdRef.current !== targetPlaylist.id) return;
        for (const id of step.fetchedCategoryIds) {
          fetchedMovieCatIdsRef.current.add(id);
        }
        const liveCats = targetPlaylist.categories.filter((c) => c.type === 'live');
        const seriesCats = targetPlaylist.categories.filter((c) => c.type === 'series');
        const mergedCats = [...liveCats, ...step.movieCategories, ...seriesCats];
        await savePlaylistCategoriesToCache(targetPlaylist.id, mergedCats);
        setItems((prev) => {
          const nonMovies = prev.filter((i) => i.type !== 'movie');
          return [...nonMovies, ...step.movieItems];
        });
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === targetPlaylist.id
              ? {
                  ...pl,
                  categories: mergedCats,
                  counts: { ...pl.counts, movie: step.movieItems.length },
                }
              : pl
          )
        );
        setMovieSyncState({
          loading: false,
          loadingCategoryId: null,
          statusText: null,
          error: step.error || null,
        });
        return;
      }

      const unfetched = movieCats.filter((c) => !fetchedMovieCatIdsRef.current.has(c.id));
      const batch = unfetched.length > 0 ? unfetched.slice(0, 5) : movieCats.slice(0, 3);
      let workingCats = [...targetPlaylist.categories];
      let latestMoviesCount = items.filter((i) => i.type === 'movie').length;
      let lastError: string | null = null;

      for (let i = 0; i < batch.length; i++) {
        if (activePlaylistIdRef.current !== targetPlaylist.id) return;
        const cat = batch[i];
        setMovieSyncState((prev) => ({
          ...prev,
          loadingCategoryId: cat.id,
          statusText: `Syncing ${i + 1}/${batch.length}: ${cat.name}...`,
        }));
        try {
          const res = await fetchXtreamVodStreamsByCategory(targetPlaylist, cat.id);
          if (activePlaylistIdRef.current !== targetPlaylist.id) return;
          fetchedMovieCatIdsRef.current.add(res.categoryId);
          latestMoviesCount = res.allMoviesInCache.length;
          workingCats = workingCats.map((c) =>
            c.id === res.categoryId ? { ...c, count: res.count } : c
          );
          setItems((prev) => {
            const nonTarget = prev.filter(
              (it) => !(it.type === 'movie' && it.categoryId === res.categoryId)
            );
            return [...nonTarget, ...res.items];
          });
        } catch (err) {
          lastError = err instanceof Error ? err.message : `Failed to sync ${cat.name}`;
        }
      }

      await savePlaylistCategoriesToCache(targetPlaylist.id, workingCats);
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === targetPlaylist.id
            ? {
                ...pl,
                categories: workingCats,
                counts: { ...pl.counts, movie: latestMoviesCount },
              }
            : pl
        )
      );

      setMovieSyncState({
        loading: false,
        loadingCategoryId: null,
        statusText: null,
        error: lastError,
      });
    } catch (err) {
      setMovieSyncState({
        loading: false,
        loadingCategoryId: null,
        statusText: null,
        error: err instanceof Error ? err.message : 'Failed to sync Movies.',
      });
    }
  }, [activePlaylist, ensureMovieCategoryLoaded, items, selectedCategoryId]);

  const handleSelectCatalogCategory = (categoryId: string) => {
    setSelectedCategoryId(categoryId);
    if (activeTab === 'movies' && categoryId.startsWith('movie:')) {
      void ensureMovieCategoryLoaded(categoryId);
    }
  };

  const handleNavigateTab = (tab: NavTab, categoryId?: string) => {
    setActiveTab(tab);
    setSettingsOpen(false);
    const nextCat = categoryId || 'all';
    setSelectedCategoryId(nextCat);
    if (tab === 'movies' && nextCat.startsWith('movie:')) {
      void ensureMovieCategoryLoaded(nextCat);
    }
    if (tab !== 'home') {
      setSearchOpen(false);
    }
  };

  const handleUpdateModification = (nextMod: PlaylistModification) => {
    setModificationsMap((prev) => ({
      ...prev,
      [activePlaylist.id]: nextMod,
    }));
  };

  const handleHideChannel = (mediaId: string) => {
    if (activeModification.hiddenChannelIds.includes(mediaId)) return;
    handleUpdateModification({
      ...activeModification,
      hiddenChannelIds: [...activeModification.hiddenChannelIds, mediaId],
    });
  };

  const handleExportBackup = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      playlists,
      activePlaylistId,
      favorites: Array.from(favorites),
      settings,
      modificationsMap,
    };
    const jsonString = JSON.stringify(payload, null, 2);
    const fileName = `imstream-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([jsonString], { type: 'application/json' });

    try {
      const file = new File([blob], fileName, { type: 'application/json' });
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'iMStream Backup',
          files: [file],
        });
        return;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    }

    if (Capacitor.isNativePlatform()) {
      try {
        await navigator.clipboard.writeText(jsonString);
        alert('Backup JSON copied to clipboard! Paste and save it in a notes or text file.');
      } catch {
        alert('Unable to export file on this device.');
      }
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (jsonText: string) => {
    const data = JSON.parse(jsonText) as {
      playlists?: PlaylistProfile[];
      activePlaylistId?: string;
      favorites?: string[];
      settings?: Partial<AppSettings>;
      modificationsMap?: Record<string, PlaylistModification>;
    };
    if (Array.isArray(data.playlists) && data.playlists.length > 0) {
      setPlaylists(data.playlists);
      if (data.activePlaylistId) setActivePlaylistId(data.activePlaylistId);
    }
    if (Array.isArray(data.favorites)) {
      setFavorites(new Set(data.favorites));
    }
    if (data.settings) {
      setSettings((prev) => ({ ...prev, ...data.settings }));
    }
    if (data.modificationsMap) {
      setModificationsMap(data.modificationsMap);
    }
  };

  const handlePlaylistAdded = async (profile: PlaylistProfile, newItems: MediaItem[]) => {
    await Promise.all([
      savePlaylistItemsToCache(profile.id, newItems),
      savePlaylistCategoriesToCache(profile.id, profile.categories),
    ]);
    setPlaylists((prev) => [profile, ...prev]);
    setActivePlaylistId(profile.id);
    setItems(newItems);
    setSelectedCategoryId('all');
    if (profile.counts.live > 0) {
      setActiveTab('live');
    } else if (profile.counts.movie > 0) {
      setActiveTab('movies');
    } else {
      setActiveTab('home');
    }
  };

  const handlePlaylistUpdated = useCallback(
    async (updatedProfile: PlaylistProfile, newItems?: MediaItem[]) => {
      await savePlaylistCategoriesToCache(updatedProfile.id, updatedProfile.categories);
      if (Array.isArray(newItems)) {
        await savePlaylistItemsToCache(updatedProfile.id, newItems);
      }
      setPlaylists((prev) =>
        prev.map((p) => (p.id === updatedProfile.id ? updatedProfile : p))
      );
      if (Array.isArray(newItems) && updatedProfile.id === activePlaylistIdRef.current) {
        setItems(newItems);
      }
    },
    []
  );

  const handleDeletePlaylist = async (playlistId: string) => {
    await deletePlaylistItemsFromCache(playlistId);
    setPlaylists((prev) => {
      const remaining = prev.filter((p) => p.id !== playlistId);
      if (activePlaylistId === playlistId) {
        setActivePlaylistId(remaining.length > 0 ? remaining[0].id : '');
        if (remaining.length === 0) {
          setItems([]);
        }
      }
      return remaining;
    });
  };

  const clearSyncDoneTimer = useCallback(() => {
    if (syncDoneTimerRef.current) {
      window.clearTimeout(syncDoneTimerRef.current);
      syncDoneTimerRef.current = null;
    }
  }, []);

  const showAppToast = useCallback(
    (message: string, variant: 'success' | 'error' = 'success') => {
      if (appToastTimerRef.current) {
        window.clearTimeout(appToastTimerRef.current);
      }
      setAppToast({ message, variant });
      appToastTimerRef.current = window.setTimeout(() => {
        setAppToast(null);
        appToastTimerRef.current = null;
      }, 3400);
    },
    []
  );

  const showPlaylistReadyToast = useCallback(
    (customToastText?: string) => {
      clearSyncDoneTimer();
      setSyncStatus({
        stage: customToastText || 'Playlist updated!',
        percent: 100,
        completed: true,
      });
      if (customToastText) {
        showAppToast(customToastText, 'success');
      }
      syncDoneTimerRef.current = window.setTimeout(() => {
        setSyncStatus((curr) => (curr?.completed ? null : curr));
        syncDoneTimerRef.current = null;
      }, 3000);
    },
    [clearSyncDoneTimer, showAppToast]
  );

  const handleCancelBackgroundSync = () => {
    clearSyncDoneTimer();
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    setIsRefreshingPlaylist(false);
    clearPersistedSyncStatus();
    setSyncStatus(null);
  };

  const handleStartXtreamConnect = (payload: {
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    useProxy: boolean;
  }) => {
    clearSyncDoneTimer();
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;

    // Immediately switch active screen to Home tab
    setSettingsOpen(false);
    setActiveTab('home');

    const playlistId = `xtream-${Date.now()}`;
    writePersistedSyncStatus({ inProgress: true, sourceId: playlistId, step: 'live' });
    setSyncStatus({ stage: 'Connecting portal...', percent: 2 });

    void (async () => {
      try {
        // Step 1 (0% -> 35%): Live TV categories & Live TV streams
        const { profile: liveProfile, liveItems } = await connectXtreamLiveFirst(
          {
            playlistId,
            name: payload.name,
            serverUrl: payload.serverUrl,
            username: payload.username,
            password: payload.password,
            useProxy: payload.useProxy,
          },
          controller.signal,
          ({ percent, stage }) => {
            if (!controller.signal.aborted) {
              setSyncStatus({ stage, percent });
            }
          }
        );
        if (controller.signal.aborted) return;

        // Save Live TV batch immediately and record next step for background resume
        await Promise.all([
          savePlaylistSectionBatched(liveProfile.id, 'live', liveItems),
          savePlaylistCategoriesToCache(liveProfile.id, liveProfile.categories),
        ]);
        const nextProfilesWithLive = [liveProfile, ...playlistsRef.current];
        writeJsonSafe(
          STORAGE_KEYS.playlists,
          nextProfilesWithLive.map((pl) => ({
            ...pl,
            categories: [],
          }))
        );
        try {
          localStorage.setItem(STORAGE_KEYS.activePlaylistId, liveProfile.id);
        } catch {}
        writePersistedSyncStatus({ inProgress: true, sourceId: liveProfile.id, step: 'movies' });

        setPlaylists((prev) => [liveProfile, ...prev.filter((p) => p.id !== liveProfile.id)]);
        setActivePlaylistId(liveProfile.id);
        setItems(liveItems);
        setSelectedCategoryId('all');

        // Step 2 (35% -> 70%): Movies categories & VOD streams (saved immediately when finished)
        const moviesStep = await fetchXtreamMoviesStep(
          liveProfile,
          controller.signal,
          ({ percent, stage }) => {
            if (!controller.signal.aborted) {
              setSyncStatus({ stage, percent });
            }
          }
        );
        if (controller.signal.aborted) return;

        const liveCategories = liveProfile.categories.filter((c) => c.type === 'live');
        const seriesFallbackCats = liveProfile.categories.filter((c) => c.type === 'series');
        const itemsAfterMovies = [...liveItems, ...moviesStep.movieItems];
        const catsAfterMovies = [
          ...liveCategories,
          ...moviesStep.movieCategories,
          ...seriesFallbackCats,
        ];

        const profileAfterMovies: PlaylistProfile = {
          ...liveProfile,
          categories: catsAfterMovies,
          lastSynced: Date.now(),
          counts: {
            live: liveItems.length,
            movie: moviesStep.movieItems.length,
            series: 0,
            sports: itemsAfterMovies.filter((i) => i.isSports).length,
          },
        };

        await Promise.all([
          savePlaylistSectionBatched(profileAfterMovies.id, 'movie', moviesStep.movieItems),
          savePlaylistCategoriesToCache(profileAfterMovies.id, catsAfterMovies),
        ]);
        writePersistedSyncStatus({
          inProgress: true,
          sourceId: profileAfterMovies.id,
          step: 'series',
        });
        if (activePlaylistIdRef.current === profileAfterMovies.id) {
          for (const cid of moviesStep.fetchedCategoryIds) {
            fetchedMovieCatIdsRef.current.add(cid);
          }
        }
        setPlaylists((prev) =>
          prev.map((p) => (p.id === profileAfterMovies.id ? profileAfterMovies : p))
        );
        if (activePlaylistIdRef.current === profileAfterMovies.id) {
          setItems(itemsAfterMovies);
        }

        // Step 3 (70% -> 100%): Series categories & Series streams (saved immediately when finished)
        const seriesStep = await fetchXtreamSeriesStep(
          profileAfterMovies,
          controller.signal,
          ({ percent, stage }) => {
            if (!controller.signal.aborted) {
              setSyncStatus({ stage, percent });
            }
          }
        );
        if (controller.signal.aborted) return;

        const fullItems = [...itemsAfterMovies, ...seriesStep.seriesItems];
        const fullCategories = [
          ...liveCategories,
          ...moviesStep.movieCategories,
          ...seriesStep.seriesCategories,
        ];

        const finalProfile: PlaylistProfile = {
          ...profileAfterMovies,
          categories: fullCategories,
          lastSynced: Date.now(),
          counts: {
            live: liveItems.length,
            movie: moviesStep.movieItems.length,
            series: seriesStep.seriesItems.length,
            sports: fullItems.filter((i) => i.isSports).length,
          },
        };

        await Promise.all([
          savePlaylistSectionBatched(finalProfile.id, 'series', seriesStep.seriesItems),
          savePlaylistCategoriesToCache(finalProfile.id, fullCategories),
        ]);
        clearPersistedSyncStatus();
        setPlaylists((prev) =>
          prev.map((p) => (p.id === finalProfile.id ? finalProfile : p))
        );
        if (activePlaylistIdRef.current === finalProfile.id) {
          setItems(fullItems);
        }

        if (moviesStep.error && moviesStep.movieItems.length === 0) {
          setSyncStatus({
            stage: '',
            percent: 0,
            error: `Live TV loaded (${liveItems.length}), but Movies failed: ${moviesStep.error}`,
          });
        } else {
          showPlaylistReadyToast('Playlist updated!');
        }
        void syncPlaylistBackgroundEpg(finalProfile, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        clearPersistedSyncStatus();
        const msg = err instanceof Error ? err.message : 'Failed to connect to Xtream server.';
        logDiagnostic('error', 'playlist-sync', 'Xtream connect failed', msg);
        setSyncStatus({
          stage: '',
          percent: 0,
          error: msg,
        });
      } finally {
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
      }
    })();
  };

  const syncActiveSource = useCallback(
    async (
      targetPlaylist: PlaylistProfile = activePlaylist,
      options?: { silentIfUnsupported?: boolean; resumeFromStep?: SyncStep }
    ) => {
      if (
        targetPlaylist.sourceType === 'starter' ||
        targetPlaylist.sourceType === 'm3u_file'
      ) {
        if (!options?.silentIfUnsupported) {
          setConnectModalTab('manage');
        }
        return;
      }

      const startStep: SyncStep =
        targetPlaylist.sourceType === 'm3u_url'
          ? 'm3u_url'
          : options?.resumeFromStep === 'movies' || options?.resumeFromStep === 'series'
            ? options.resumeFromStep
            : 'live';

      clearSyncDoneTimer();
      syncAbortRef.current?.abort();
      const controller = new AbortController();
      syncAbortRef.current = controller;

      setIsRefreshingPlaylist(true);
      writePersistedSyncStatus({
        inProgress: true,
        sourceId: targetPlaylist.id,
        step: startStep,
      });
      setSyncStatus({
        stage:
          startStep === 'movies'
            ? 'Resuming Movies sync...'
            : startStep === 'series'
              ? 'Resuming TV Shows sync...'
              : 'Syncing playlist...',
        percent: startStep === 'movies' ? 36 : startStep === 'series' ? 72 : 4,
      });

      try {
        if (targetPlaylist.sourceType === 'm3u_url' && targetPlaylist.m3uUrl) {
          const parsed = await parseM3USource(
            { url: targetPlaylist.m3uUrl, playlistId: targetPlaylist.id },
            controller.signal,
            ({ percent, stage }) => {
              if (!controller.signal.aborted) {
                setSyncStatus({ stage: stage || 'Syncing playlist...', percent });
              }
            }
          );
          if (controller.signal.aborted) return;

          const updatedProfile: PlaylistProfile = {
            ...targetPlaylist,
            lastSynced: Date.now(),
            categories: parsed.categories,
            counts: parsed.counts,
          };
          await handlePlaylistUpdated(updatedProfile, parsed.items);
          clearPersistedSyncStatus();
          showPlaylistReadyToast('Playlist updated!');
          void syncPlaylistBackgroundEpg(updatedProfile, controller.signal, true);
          return;
        }

        if (
          targetPlaylist.sourceType === 'xtream' &&
          targetPlaylist.serverUrl &&
          targetPlaylist.username &&
          targetPlaylist.password
        ) {
          // Load existing cached items/categories so resuming never wipes already-saved sections
          const [cachedItems, cachedCategories] =
            startStep === 'live'
              ? [[], []]
              : await Promise.all([
                  loadPlaylistItemsFromCache(targetPlaylist.id),
                  loadPlaylistCategoriesFromCache(targetPlaylist.id),
                ]);

          let liveProfile: PlaylistProfile =
            startStep === 'live'
              ? targetPlaylist
              : {
                  ...targetPlaylist,
                  categories:
                    cachedCategories.length > 0 ? cachedCategories : targetPlaylist.categories,
                };
          let liveItems: MediaItem[] = cachedItems.filter((i) => i.type === 'live');
          let existingMovies: MediaItem[] = cachedItems.filter((i) => i.type === 'movie');

          if (startStep === 'live') {
            const liveRes = await connectXtreamLiveFirst(
              {
                playlistId: targetPlaylist.id,
                name: targetPlaylist.name,
                serverUrl: targetPlaylist.serverUrl,
                username: targetPlaylist.username,
                password: targetPlaylist.password,
                useProxy: Capacitor.isNativePlatform() ? false : targetPlaylist.useProxy,
              },
              controller.signal,
              ({ percent, stage }) => {
                if (!controller.signal.aborted) {
                  setSyncStatus({ stage: stage || 'Syncing playlist...', percent });
                }
              }
            );
            if (controller.signal.aborted) return;

            liveProfile = liveRes.profile;
            liveItems = liveRes.liveItems;
            existingMovies = [];

            await Promise.all([
              savePlaylistSectionBatched(targetPlaylist.id, 'live', liveItems),
              savePlaylistCategoriesToCache(targetPlaylist.id, liveProfile.categories),
            ]);
            writePersistedSyncStatus({
              inProgress: true,
              sourceId: targetPlaylist.id,
              step: 'movies',
            });
            setPlaylists((prev) =>
              prev.map((p) => (p.id === targetPlaylist.id ? liveProfile : p))
            );
            if (activePlaylistIdRef.current === targetPlaylist.id) {
              setItems(liveItems);
            }
          }

          const liveCategories = liveProfile.categories.filter((c) => c.type === 'live');
          const seriesFallbackCats = liveProfile.categories.filter((c) => c.type === 'series');
          let movieItems: MediaItem[] = existingMovies;
          let movieCategories = liveProfile.categories.filter((c) => c.type === 'movie');
          let moviesError: string | undefined;
          let profileAfterMovies: PlaylistProfile = liveProfile;
          let itemsAfterMovies: MediaItem[] = [...liveItems, ...movieItems];

          if (startStep === 'live' || startStep === 'movies') {
            const moviesStep = await fetchXtreamMoviesStep(
              liveProfile,
              controller.signal,
              ({ percent, stage }) => {
                if (!controller.signal.aborted) {
                  setSyncStatus({ stage: stage || 'Syncing Movies...', percent });
                }
              }
            );
            if (controller.signal.aborted) return;

            movieItems = moviesStep.movieItems;
            movieCategories = moviesStep.movieCategories;
            moviesError = moviesStep.error;
            itemsAfterMovies = [...liveItems, ...movieItems];
            const catsAfterMovies = [
              ...liveCategories,
              ...movieCategories,
              ...seriesFallbackCats,
            ];
            profileAfterMovies = {
              ...liveProfile,
              categories: catsAfterMovies,
              lastSynced: Date.now(),
              counts: {
                live: liveItems.length,
                movie: movieItems.length,
                series: targetPlaylist.counts.series,
                sports: itemsAfterMovies.filter((i) => i.isSports).length,
              },
            };

            await Promise.all([
              savePlaylistSectionBatched(targetPlaylist.id, 'movie', movieItems),
              savePlaylistCategoriesToCache(targetPlaylist.id, catsAfterMovies),
            ]);
            writePersistedSyncStatus({
              inProgress: true,
              sourceId: targetPlaylist.id,
              step: 'series',
            });
            if (activePlaylistIdRef.current === targetPlaylist.id) {
              fetchedMovieCatIdsRef.current = new Set(moviesStep.fetchedCategoryIds);
            }
            setPlaylists((prev) =>
              prev.map((p) => (p.id === targetPlaylist.id ? profileAfterMovies : p))
            );
            if (activePlaylistIdRef.current === targetPlaylist.id) {
              setItems(itemsAfterMovies);
            }
          }

          const seriesStep = await fetchXtreamSeriesStep(
            profileAfterMovies,
            controller.signal,
            ({ percent, stage }) => {
              if (!controller.signal.aborted) {
                setSyncStatus({ stage: stage || 'Syncing TV Shows...', percent });
              }
            }
          );
          if (controller.signal.aborted) return;

          const fullItems = [...itemsAfterMovies, ...seriesStep.seriesItems];
          const fullCategories = [
            ...liveCategories,
            ...movieCategories,
            ...seriesStep.seriesCategories,
          ];
          const finalProfile: PlaylistProfile = {
            ...profileAfterMovies,
            categories: fullCategories,
            lastSynced: Date.now(),
            counts: {
              live: liveItems.length,
              movie: movieItems.length,
              series: seriesStep.seriesItems.length,
              sports: fullItems.filter((i) => i.isSports).length,
            },
          };

          await Promise.all([
            savePlaylistSectionBatched(targetPlaylist.id, 'series', seriesStep.seriesItems),
            savePlaylistCategoriesToCache(targetPlaylist.id, fullCategories),
          ]);
          clearPersistedSyncStatus();
          setPlaylists((prev) =>
            prev.map((p) => (p.id === targetPlaylist.id ? finalProfile : p))
          );
          if (activePlaylistIdRef.current === targetPlaylist.id) {
            setItems(fullItems);
          }

          if (moviesError && movieItems.length === 0) {
            setSyncStatus({
              stage: '',
              percent: 0,
              error: `Live TV updated (${liveItems.length}), but Movies failed: ${moviesError}`,
            });
          } else {
            showPlaylistReadyToast('Playlist updated!');
          }
          void syncPlaylistBackgroundEpg(finalProfile, controller.signal, true);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Failed to update playlist.';
        logDiagnostic('error', 'playlist-sync', 'Playlist sync failed', msg);
        setSyncStatus({
          stage: '',
          percent: 0,
          error: msg,
        });
        showAppToast(msg, 'error');
      } finally {
        setIsRefreshingPlaylist(false);
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
      }
    },
    [activePlaylist, clearSyncDoneTimer, handlePlaylistUpdated, showAppToast, showPlaylistReadyToast]
  );

  // Resume incomplete playlist sync automatically on startup, visibilitychange, or app resume
  const checkAndResumePendingSync = useCallback(() => {
    if (syncAbortRef.current !== null) return;
    const saved = readPersistedSyncStatus();
    if (!saved || !saved.inProgress || !saved.sourceId || saved.step === 'done') return;

    const target = playlistsRef.current.find((p) => p.id === saved.sourceId);
    if (!target) {
      clearPersistedSyncStatus();
      return;
    }
    if (target.sourceType !== 'xtream' && target.sourceType !== 'm3u_url') {
      clearPersistedSyncStatus();
      return;
    }
    void syncActiveSource(target, {
      silentIfUnsupported: true,
      resumeFromStep: saved.step,
    });
  }, [syncActiveSource]);

  // Startup check: resume interrupted sync first, otherwise obey autoUpdateOnLaunch
  useEffect(() => {
    if (hasRunStartupAutoSyncRef.current) return;
    hasRunStartupAutoSyncRef.current = true;

    const saved = readPersistedSyncStatus();
    if (saved && saved.inProgress && saved.sourceId && saved.step !== 'done') {
      const target = playlistsRef.current.find((p) => p.id === saved.sourceId);
      if (target && (target.sourceType === 'xtream' || target.sourceType === 'm3u_url')) {
        void syncActiveSource(target, {
          silentIfUnsupported: true,
          resumeFromStep: saved.step,
        });
        return;
      }
    }

    if (!settings.autoUpdateOnLaunch) return;
    if (activePlaylist.sourceType === 'xtream' || activePlaylist.sourceType === 'm3u_url') {
      void syncActiveSource(activePlaylist, { silentIfUnsupported: true });
    }
  }, [activePlaylist, settings.autoUpdateOnLaunch, syncActiveSource]);

  // Listen for visibilitychange / resume / Capacitor appStateChange to continue interrupted syncs
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndResumePendingSync();
      }
    };
    const onResume = () => {
      checkAndResumePendingSync();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('resume', onResume);
    window.addEventListener('focus', onResume);

    let removeAppStateListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      try {
        const sub = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            checkAndResumePendingSync();
          }
        });
        void sub.then((handle) => {
          removeAppStateListener = () => void handle.remove();
        });
      } catch {
        // Ignore if unsupported
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('resume', onResume);
      window.removeEventListener('focus', onResume);
      removeAppStateListener?.();
    };
  }, [checkAndResumePendingSync]);

  const handleStartM3uUrlConnect = (payload: {
    name: string;
    url: string;
    epgUrl?: string;
    useProxy: boolean;
  }) => {
    clearSyncDoneTimer();
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;

    // Immediately switch active screen to Home tab
    setSettingsOpen(false);
    setActiveTab('home');

    const playlistId = `m3u-${Date.now()}`;
    writePersistedSyncStatus({ inProgress: true, sourceId: playlistId, step: 'm3u_url' });
    setSyncStatus({ stage: 'Downloading M3U playlist...', percent: 5 });

    void (async () => {
      try {
        const parsed = await parseM3USource(
          { url: payload.url, playlistId },
          controller.signal,
          ({ percent, stage }) => {
            if (!controller.signal.aborted) {
              setSyncStatus({ stage, percent });
            }
          }
        );
        if (controller.signal.aborted) return;

        let defaultName = 'M3U Playlist';
        try {
          defaultName = new URL(payload.url).hostname;
        } catch {
          // Keep fallback
        }

        const profile: PlaylistProfile = {
          id: playlistId,
          name: payload.name || defaultName,
          sourceType: 'm3u_url',
          m3uUrl: payload.url,
          epgUrl: payload.epgUrl,
          useProxy: payload.useProxy,
          lastSynced: Date.now(),
          categories: parsed.categories,
          counts: parsed.counts,
        };

        setSyncStatus({ stage: 'Saving playlist library...', percent: 96 });
        await Promise.all([
          savePlaylistItemsToCache(profile.id, parsed.items),
          savePlaylistCategoriesToCache(profile.id, profile.categories),
        ]);
        clearPersistedSyncStatus();
        setPlaylists((prev) => [profile, ...prev]);
        setActivePlaylistId(profile.id);
        setItems(parsed.items);
        setSelectedCategoryId('all');
        showPlaylistReadyToast('Playlist updated!');
        void syncPlaylistBackgroundEpg(profile, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        clearPersistedSyncStatus();
        const msg = err instanceof Error ? err.message : 'Failed to load M3U playlist.';
        logDiagnostic('error', 'playlist-sync', 'M3U URL load failed', msg);
        setSyncStatus({
          stage: '',
          percent: 0,
          error: msg,
        });
      } finally {
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
      }
    })();
  };

  const handleStartM3uFileConnect = (payload: {
    name: string;
    content: string;
    useProxy: boolean;
  }) => {
    clearSyncDoneTimer();
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;

    // Immediately switch active screen to Home tab
    setSettingsOpen(false);
    setActiveTab('home');

    const playlistId = `m3u-file-${Date.now()}`;
    setSyncStatus({ stage: 'Reading M3U playlist...', percent: 10 });

    void (async () => {
      try {
        const parsed = await parseM3USource(
          { content: payload.content, playlistId },
          controller.signal,
          ({ percent, stage }) => {
            if (!controller.signal.aborted) {
              setSyncStatus({ stage, percent });
            }
          }
        );
        if (controller.signal.aborted) return;

        const profile: PlaylistProfile = {
          id: playlistId,
          name: payload.name || 'Local M3U List',
          sourceType: 'm3u_file',
          useProxy: payload.useProxy,
          lastSynced: Date.now(),
          categories: parsed.categories,
          counts: parsed.counts,
        };

        setSyncStatus({ stage: 'Saving playlist library...', percent: 96 });
        await Promise.all([
          savePlaylistItemsToCache(profile.id, parsed.items),
          savePlaylistCategoriesToCache(profile.id, profile.categories),
        ]);
        setPlaylists((prev) => [profile, ...prev]);
        setActivePlaylistId(profile.id);
        setItems(parsed.items);
        setSelectedCategoryId('all');
        showPlaylistReadyToast();
      } catch (err) {
        if (controller.signal.aborted) return;
        setSyncStatus({
          stage: '',
          percent: 0,
          error: err instanceof Error ? err.message : 'Failed to parse M3U content.',
        });
      } finally {
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
      }
    })();
  };

  const handleToggleProxy = (playlistId: string) => {
    setPlaylists((prev) =>
      prev.map((p) => (p.id === playlistId ? { ...p, useProxy: !p.useProxy } : p))
    );
  };

  const liveQueue = useMemo(() => {
    if (!playingState) return [];
    if (playingState.item.type === 'live') {
      return items.filter((i) => i.type === 'live');
    }
    return [];
  }, [items, playingState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (activeTab === 'home') {
          setSearchOpen((prev) => !prev);
        } else {
          const sectionInput = document.querySelector<HTMLInputElement>(
            'input[data-section-search="true"]'
          );
          sectionInput?.focus();
        }
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab]);

  const handleRegisterPlayerBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      playerBackHandlerRef.current = handler;
    },
    []
  );

  const handleRegisterAppMenuBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      appMenuBackHandlerRef.current = handler;
    },
    []
  );

  const handleRegisterSettingsBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      settingsBackHandlerRef.current = handler;
    },
    []
  );

  const handleRegisterPlaylistBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      playlistBackHandlerRef.current = handler;
    },
    []
  );

  const handleCheckForUpdates = useCallback(
    async (isManual: boolean) => {
      if (isManual) {
        setCheckingForUpdate(true);
        setUpdateStatusBanner(null);
      }
      try {
        const result = await checkForAppUpdate(CURRENT_APP_VERSION);
        if (result.status === 'update-available') {
          setUpdateInstallError(null);
          setIsDownloadingUpdate(false);
          setUpdateModalInfo(result.update);
          setUpdateStatusBanner(null);
        } else if (isManual) {
          const msg = result.message || 'You are up to date! (Latest version active)';
          setUpdateStatusBanner({ message: msg, variant: 'success' });
          showAppToast(msg, 'success');
        }
      } catch {
        if (isManual) {
          const msg = 'Unable to check for updates right now.';
          setUpdateStatusBanner({ message: msg, variant: 'error' });
          showAppToast(msg, 'error');
        }
      } finally {
        if (isManual) {
          setCheckingForUpdate(false);
        }
      }
    },
    [showAppToast]
  );

  useEffect(() => {
    if (hasRunBootUpdateCheckRef.current) return;
    hasRunBootUpdateCheckRef.current = true;
    void handleCheckForUpdates(false);
    return () => {
      if (appToastTimerRef.current) {
        window.clearTimeout(appToastTimerRef.current);
      }
    };
  }, [handleCheckForUpdates]);

  const handleUpdateNow = useCallback(async () => {
    if (!updateModalInfo || isDownloadingUpdate) return;
    const sha = updateModalInfo.webSha;
    setUpdateInstallError(null);
    setUpdateModalInfo(null);
    setIsDownloadingUpdate(true);
    setUpdateProgress(5);
    const timer = window.setInterval(() => {
      setUpdateProgress((prev) =>
        prev === null ? 5 : prev < 92 ? Math.min(92, prev + 7) : prev
      );
    }, 350);
    try {
      await applyInstantWebUpdate(sha);
      setUpdateProgress(100);
    } catch (err: any) {
      const detail = err?.message || (typeof err === 'string' ? err : JSON.stringify(err));
      setUpdateInstallError(`Update failed: ${detail || 'Unknown error'}`);
      setUpdateProgress(null);
    } finally {
      window.clearInterval(timer);
      setIsDownloadingUpdate(false);
    }
  }, [isDownloadingUpdate, updateModalInfo]);

  backActionRef.current = () => {
    if (licenseStatus.isTrialExpired) {
      return;
    }
    if (upgradeModalOpen) {
      setUpgradeModalOpen(false);
      return;
    }
    if (updateModalInfo !== null) {
      if (!isDownloadingUpdate) {
        setUpdateModalInfo(null);
      }
      return;
    }
    // 1 & 2 (Player internal): MultiView, MultiView Picker, Subtitle Search, Tracks Dialog, Channels Drawer, Info Overlay
    if (playingState && playerBackHandlerRef.current?.()) {
      return;
    }
    // 2 (App-level modals & sub-sheets): AppMenu, PlaylistModal, SearchModal, MediaDetailModal
    if (appMenuOpen) {
      if (appMenuBackHandlerRef.current?.()) return;
      setAppMenuOpen(false);
      return;
    }
    if (connectModalTab !== null) {
      if (playlistBackHandlerRef.current?.()) return;
      setConnectModalTab(null);
      return;
    }
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
        if (myListOpen) {
      setMyListOpen(false);
      return;
        }
    if (detailItem !== null) {
      setDetailItem(null);
      return;
    }
    // 3: Close Video Player or Settings (with sub-section back step)
    if (playingState !== null) {
      setPlayingState(null);
      return;
    }
    if (settingsOpen) {
      if (settingsBackHandlerRef.current?.()) return;
      setSettingsOpen(false);
      return;
    }
    // 4: Navigate back to Home tab if on Live, Movies, TV Shows, or Sports
    if (activeTab !== 'home') {
      setActiveTab('home');
      setSelectedCategoryId('all');
      return;
    }
    // 5: On Home tab, require pressing Back twice within 2 seconds to exit
    const now = Date.now();
    if (now - lastBackPressAtRef.current < 2000) {
      void CapacitorApp.exitApp();
      return;
    }
    lastBackPressAtRef.current = now;
    setExitToastVisible(true);
    if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
    exitToastTimerRef.current = window.setTimeout(() => {
      setExitToastVisible(false);
      exitToastTimerRef.current = null;
    }, 2000);
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let removeBackListener: (() => void) | undefined;

    try {
      const listenerPromise = CapacitorApp.addListener('backButton', () => {
        backActionRef.current();
      });
      void listenerPromise.then((handle) => {
        removeBackListener = () => void handle.remove();
      });
    } catch {
      // Ignore listener setup error on unsupported shells
    }

    return () => {
      removeBackListener?.();
      if (exitToastTimerRef.current) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (playingState) {
      document.documentElement.classList.add('player-active');
      document.body.classList.add('player-active');
    } else {
      document.documentElement.classList.remove('player-active');
      document.body.classList.remove('player-active');
    }
    return () => {
      document.documentElement.classList.remove('player-active');
      document.body.classList.remove('player-active');
    };
  }, [playingState]);

  return (
    <div
      className={`min-h-screen w-full max-w-none app-shell ${
        interfaceLayout === 'tivimate_grid' ? 'layout-tivimate' : ''
      } ${isAutoTvMode ? 'tv-widescreen' : ''} ${
        playingState ? 'bg-transparent' : 'bg-[#06070A]'
      } text-slate-100`}
    >
      {syncStatus && (
        <div className="fixed top-10 inset-x-0 px-4 z-[9999] pointer-events-auto">
          {syncStatus.error ? (
            <div
              className={`w-full rounded-2xl border border-rose-500/40 bg-[#120D12]/95 px-4 py-3 text-xs text-rose-200 shadow-2xl backdrop-blur-md ${
                isAutoTvMode ? 'max-w-none' : 'mx-auto max-w-lg md:max-w-none'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span className="truncate font-medium">{syncStatus.error}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSyncStatus(null);
                      setConnectModalTab('xtream');
                    }}
                    className="rounded-lg bg-rose-500/25 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/40"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyncStatus(null)}
                    aria-label="Dismiss error"
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-rose-300 hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : syncStatus.completed ? (
            <div
              className={`w-full rounded-2xl border border-emerald-500/40 bg-[#0C1714]/95 px-4 py-2.5 text-xs text-emerald-200 shadow-2xl backdrop-blur-md space-y-2 ${
                isAutoTvMode ? 'max-w-none' : 'mx-auto max-w-lg md:max-w-none'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="truncate font-semibold">
                    {syncStatus.stage || 'Playlist updated!'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearSyncDoneTimer();
                    setSyncStatus(null);
                  }}
                  aria-label="Dismiss notification"
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-emerald-300 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-full rounded-full bg-emerald-400" />
              </div>
            </div>
          ) : (
            <div
              className={`w-full rounded-2xl border border-blue-500/35 bg-[#0D1320]/95 px-4 py-3 text-xs text-blue-100 shadow-2xl backdrop-blur-md space-y-2 ${
                isAutoTvMode ? 'max-w-none' : 'mx-auto max-w-lg md:max-w-none'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0 text-blue-400" />
                  <span className="truncate font-bold text-sm">
                    {syncStatus.stage} · {syncStatus.percent}%
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelBackgroundSync}
                  className="shrink-0 rounded-lg border border-blue-400/30 bg-blue-600/20 px-2.5 py-1 text-xs font-semibold text-blue-100 hover:bg-blue-600/35"
                >
                  Cancel
                </button>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, syncStatus.percent))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main app layout wrapper - hidden while Video Player is active so nothing bleeds through */}
      <div
        style={{
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
        className={`app-layout-wrapper w-full max-w-none h-screen overflow-hidden ${playingState ? 'hidden' : ''} ${
          showTvSidebar ? 'flex h-screen w-full' : ''
        }`}
      >
        {showTvSidebar && (
          <TvNavigationRail
            activeTab={activeTab}
            settingsOpen={settingsOpen}
            activePlaylist={activePlaylist}
            onSelectTab={(tab) => handleNavigateTab(tab)}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenConnectModal={(tab = 'xtream') => setConnectModalTab(tab)}
            onOpenSettings={() => { setSettingsInitialSection('overview'); setSettingsOpen(true); }}
            onOpenMyList={() => setMyListOpen(true)}
          />
        )}

        <div
          data-tv-zone="content"
          className={
            showTvSidebar
              ? 'tv-main-column ml-[clamp(136px,19vw,220px)] w-[calc(100%-clamp(136px,19vw,220px))] md:ml-[220px] md:w-[calc(100%-220px)] max-w-none flex-1 min-w-0 flex flex-col h-screen overflow-y-auto overflow-x-hidden'
              : 'w-full max-w-none h-screen overflow-y-auto overflow-x-hidden flex flex-col'
          }
        >
          {!settingsOpen && (
          <HeaderBar
            activeTab={activeTab}
            onSelectTab={(tab) => handleNavigateTab(tab)}
            activePlaylist={activePlaylist}
            playlists={playlists}
            onSwitchPlaylist={(id) => {
              setActivePlaylistId(id);
              setSelectedCategoryId('all');
            }}
            onOpenConnectModal={(tab = 'xtream') => setConnectModalTab(tab)}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenSettings={() => { setSettingsInitialSection('overview'); setSettingsOpen(true); }}
            interfaceLayout={interfaceLayout}
            hasLeftSidebar={showTvSidebar}
          />
          )}
          <main className={`w-full ${Capacitor.isNativePlatform() ? 'pb-32' : ''}`}>
            {settingsOpen ? (
              <SettingsView
                settings={settings}
                onUpdateSettings={setSettings}
                activePlaylist={activePlaylist}
                items={items}
                modification={activeModification}
                onUpdateModification={handleUpdateModification}
                onClearWatchHistory={() => setWatchHistory([])}
                onRefreshPlaylist={() => void syncActiveSource(activePlaylist)}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onOpenSourcesModal={() => setConnectModalTab('manage')}
                onClose={() => setSettingsOpen(false)}
                initialSection={settingsInitialSection}
                onRegisterBackHandler={handleRegisterSettingsBackHandler}
                currentAppVersion={CURRENT_APP_VERSION}
                checkingForUpdate={checkingForUpdate}
                updateStatusBanner={updateStatusBanner}
                onCheckForUpdates={() => void handleCheckForUpdates(true)}
                licenseStatus={licenseStatus}
                onOpenUpgradeGate={() => setUpgradeModalOpen(true)}
                activeEffectiveLayout={interfaceLayout}
                onExplicitLayoutSelect={() => setLayoutExplicit(true)}
                isTvMode={showTvSidebar}
              />
            ) : activeTab === 'home' ? (
              <HomeView
                activePlaylist={activePlaylist}
                items={items}
                favorites={favorites}
                onToggleFavorite={handleToggleFavorite}
                watchHistory={watchHistory}
                settings={settings}
                modification={activeModification}
                onPlayMedia={(item) => {
                  if (item.type === 'series') setDetailItem(item);
                  else handlePlayMedia(item);
                }}
                onSelectMedia={(item) => setDetailItem(item)}
                onPlayFeatured={handlePlayFeatured}
                onNavigateTab={handleNavigateTab}
                onOpenConnectModal={(tab = 'xtream') => setConnectModalTab(tab)}
                onRefreshPlaylist={() => void syncActiveSource(activePlaylist)}
                isRefreshingPlaylist={isRefreshingPlaylist}
                interfaceLayout={interfaceLayout}
                isTvMode={showTvSidebar}
              />
            ) : (
              <MediaCatalogView
                mode={activeTab}
                activePlaylist={activePlaylist}
                items={items}
                selectedCategoryId={selectedCategoryId}
                onSelectCategoryId={handleSelectCatalogCategory}
                favorites={favorites}
                onToggleFavorite={handleToggleFavorite}
                onHideChannel={handleHideChannel}
                settings={settings}
                modification={activeModification}
                onPlayMedia={(item) => handlePlayMedia(item)}
                onSelectMovie={(item) => setDetailItem(item)}
                onSelectSeries={(item) => setDetailItem(item)}
                onOpenConnectModal={(tab = 'xtream') => setConnectModalTab(tab)}
                movieSyncLoading={movieSyncState.loading}
                loadingMovieCategoryId={movieSyncState.loadingCategoryId}
                movieSyncStatusText={movieSyncState.statusText}
                movieSyncError={movieSyncState.error}
                onSyncMovies={() => void handleSyncMovies()}
                onDismissMovieSyncError={() =>
                  setMovieSyncState((prev) => ({ ...prev, error: null }))
                }
                interfaceLayout={interfaceLayout}
                isTvMode={showTvSidebar}
              />
            )}
          </main>

          {!showTvSidebar && !settingsOpen && (
            <MobileBottomNav
              activeTab={activeTab}
              onSelectTab={(tab) => handleNavigateTab(tab)}
            />
          )}
        </div>
      </div>

      {appMenuOpen && (
        <AppMenuModal
          activePlaylistName={activePlaylist.name}
          onClose={() => setAppMenuOpen(false)}
          onManagePlaylists={() => setConnectModalTab('manage')}
          onOpenConnectSource={() => setConnectModalTab('xtream')}
          onOpenSettingsSection={(sec: SettingsJumpSection) => {
            setSettingsInitialSection(sec);
            setSettingsOpen(true);
          }}
          onRegisterBackHandler={handleRegisterAppMenuBackHandler}
          currentAppVersion={CURRENT_APP_VERSION}
        />
      )}

      {connectModalTab && (
        <PlaylistModal
          initialTab={connectModalTab}
          playlists={playlists}
          activePlaylistId={activePlaylist.id}
          onClose={() => setConnectModalTab(null)}
          onPlaylistAdded={handlePlaylistAdded}
          onPlaylistUpdated={handlePlaylistUpdated}
          onStartXtreamConnect={handleStartXtreamConnect}
          onStartM3uUrlConnect={handleStartM3uUrlConnect}
          onStartM3uFileConnect={handleStartM3uFileConnect}
          onSwitchPlaylist={(id) => {
            setActivePlaylistId(id);
            setSelectedCategoryId('all');
          }}
          onDeletePlaylist={handleDeletePlaylist}
          onForceUpdatePlaylist={(pl) => void syncActiveSource(pl)}
          onToggleProxy={handleToggleProxy}
          defaultProxyEnabled={settings.defaultProxyEnabled}
          onRegisterBackHandler={handleRegisterPlaylistBackHandler}
        />
      )}

      {searchOpen && (
        <SearchModal
          items={items}
          categories={activePlaylist.categories}
          playlistName={activePlaylist.name}
          onSelectMedia={(item) => {
            if (item.type === 'live') handlePlayMedia(item);
            else setDetailItem(item);
          }}
          onSelectCategory={(tab, categoryId) => handleNavigateTab(tab, categoryId)}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {myListOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="My List"
                    onKeyDown={(e) => {
            if (
              e.key === 'Escape' ||
              e.key === 'Backspace' ||
              e.key === 'GoBack' ||
              e.key === 'BrowserBack'
            ) {
              e.preventDefault();
              e.stopPropagation();
              setMyListOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex flex-col bg-[#080A10]/95 p-5 md:p-8 overflow-y-auto"
        >
          <div className="mx-auto w-full max-w-6xl space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl md:text-2xl font-bold text-white">
                ★ My List
              </h2>
              <button
                type="button"
                onClick={() => setMyListOpen(false)}
                className="min-h-[40px] rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-semibold text-white/90 transition hover:bg-white/15 focus:border-white focus:bg-white focus:text-slate-950 focus:outline-none"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'live', label: 'Live' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'series', label: 'Shows' },
                ] as const
              ).map((tab) => {
                const active = myListFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-mylist-tab={tab.id}
                    autoFocus={tab.id === 'all'}
                    onKeyDown={(e) => {
                      const order = ['all', 'live', 'movie', 'series'] as const;
                      const idx = order.indexOf(tab.id);
                      if (e.key === 'ArrowRight' && idx < order.length - 1) {
                        e.preventDefault();
                        e.stopPropagation();
                        document
                          .querySelector<HTMLElement>(
                            `[data-mylist-tab="${order[idx + 1]}"]`
                          )
                          ?.focus();
                      } else if (e.key === 'ArrowLeft' && idx > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        document
                          .querySelector<HTMLElement>(
                            `[data-mylist-tab="${order[idx - 1]}"]`
                          )
                          ?.focus();
                      }
                    }}
                    onClick={() => setMyListFilter(tab.id)}
                    className={`min-h-[38px] rounded-xl border px-3.5 text-xs sm:text-sm font-semibold transition focus:border-white focus:bg-white focus:text-slate-950 focus:outline-none ${
                      active
                        ? 'border-white/40 bg-white/20 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {(() => {
              const savedItems = items.filter(
                (item) =>
                  favorites.has(item.id) &&
                  (myListFilter === 'all' || item.type === myListFilter)
              );
              if (savedItems.length === 0) {
                return (
                  <p className="py-12 text-center text-sm text-slate-400">
                    No saved items in this tab yet.
                  </p>
                );
              }
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pb-10">
                  {savedItems.map((item) => {
                    const title =
                      (item as { title?: string; name?: string }).title ||
                      (item as { name?: string }).name ||
                      'Untitled';
                    const kindLabel =
                      item.type === 'live'
                        ? 'Live'
                        : item.type === 'movie'
                          ? 'Movie'
                          : 'Show';
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 p-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setMyListOpen(false);
                            if (item.type === 'live') handlePlayMedia(item);
                            else setDetailItem(item);
                          }}
                          className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/10 focus:bg-white focus:text-slate-950 focus:outline-none"
                        >
                          <div className="truncate text-sm font-semibold">
                            {title}
                          </div>
                          <div className="text-xs opacity-70">{kindLabel}</div>
                        </button>
                        <button
                          type="button"
                          title="Remove from My List"
                          onClick={() => handleToggleFavorite(item.id)}
                          className="min-h-[36px] min-w-[36px] shrink-0 rounded-lg border border-white/15 bg-white/10 text-sm text-amber-300 transition hover:bg-white/20 focus:border-white focus:bg-white focus:text-slate-950 focus:outline-none"
                        >
                          ★
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {detailItem && (
        <MediaDetailModal
          item={detailItem}
          playlist={activePlaylist}
          isFavorite={favorites.has(detailItem.id)}
          onToggleFavorite={handleToggleFavorite}
          onPlayMovie={(movie, forcedMode) => {
            setDetailItem(null);
            handlePlayMedia(movie, undefined, forcedMode);
          }}
          onPlayEpisode={handlePlayEpisode}
          onClose={() => setDetailItem(null)}
        />
      )}

      {playingState && (
        <VideoPlayerModal
          item={playingState.item}
          episodeLabel={playingState.episodeLabel}
          playlist={activePlaylist}
          settings={settings}
          isFavorite={favorites.has(playingState.item.id)}
          onToggleFavorite={handleToggleFavorite}
          initialProgressSeconds={playingState.initialProgressSeconds}
          initialStreamMode={playingState.initialStreamMode}
          previousChannel={previousChannel}
          channelQueue={liveQueue}
          onSwitchChannel={(ch) => handlePlayMedia(ch)}
          onProgressUpdate={recordWatchHistory}
          onClose={() => setPlayingState(null)}
          onRegisterBackHandler={handleRegisterPlayerBackHandler}
        />
      )}

      {updateModalInfo && (
        <UpdateAvailableModal
          update={updateModalInfo}
          isDownloading={isDownloadingUpdate}
          errorMessage={updateInstallError}
          onInstallUpdate={() => void handleUpdateNow()}
          onLater={() => {
            if (!isDownloadingUpdate) {
              setUpdateModalInfo(null);
            }
          }}
        />
      )}

      {(licenseStatus.isTrialExpired || upgradeModalOpen) && (
        <TrialExpiredGate
          allowDismiss={!licenseStatus.isTrialExpired}
          remainingLabel={licenseStatus.statusLabel}
          licenseConfig={{
            checkoutUrl: CHECKOUT_URL,
            productId: GUMROAD_PRODUCT_ID,
            masterUnlockCode: MASTER_UNLOCK_CODE,
          }}
          onUnlocked={() => {
            refreshLicenseStatus();
            setUpgradeModalOpen(false);
            showAppToast('Lifetime Pro Unlocked!', 'success');
          }}
          onDismiss={() => {
            if (!licenseStatus.isTrialExpired) {
              setUpgradeModalOpen(false);
            }
          }}
        />
      )}

      {appToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-24 sm:bottom-8 left-1/2 -translate-x-1/2 z-[10000] pointer-events-none px-4 w-full flex justify-center ${
            isAutoTvMode ? 'max-w-none' : 'max-w-md md:max-w-none'
          }`}
        >
          <div
            className={`inline-flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-semibold shadow-2xl backdrop-blur-md ${
              appToast.variant === 'error'
                ? 'border-rose-500/40 bg-[#1B1014]/95 text-rose-200'
                : 'border-emerald-500/40 bg-[#0D1A15]/95 text-emerald-200'
            }`}
          >
            {appToast.variant === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{appToast.message}</span>
          </div>
        </div>
      )}

      {exitToastVisible && !appToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 sm:bottom-8 left-1/2 -translate-x-1/2 z-[10000] pointer-events-none px-4"
        >
          <div className="rounded-2xl border border-white/15 bg-[#12151E]/95 px-4 py-2.5 text-xs font-semibold text-slate-200 shadow-2xl backdrop-blur-md">
            Press Back again to exit iMStream
          </div>
        </div>
      )}
            {updateProgress !== null && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 sm:bottom-8 left-1/2 z-[10000] w-[min(92vw,340px)] -translate-x-1/2 rounded-2xl border border-white/15 bg-[#0E131F]/95 px-4 py-2.5 shadow-xl backdrop-blur"
        >
          <div className="flex items-center justify-between gap-3 text-xs font-semibold text-white">
            <span>
              {updateProgress >= 100
                ? 'Update ready (100%)'
                : `Updating… ${updateProgress}%`}
            </span>
            {updateProgress >= 100 && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-slate-950 transition hover:bg-slate-200 focus:outline-none"
              >
                Restart
              </button>
            )}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-sky-400 transition-all duration-300"
              style={{ width: `${updateProgress}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
