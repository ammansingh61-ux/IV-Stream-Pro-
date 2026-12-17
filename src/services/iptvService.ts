import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  CategoryItem,
  EpisodeItem,
  EpgListing,
  MediaItem,
  MediaSection,
  PlaylistProfile,
  SeriesDetail,
  XtreamServerInfo,
  XtreamUserInfo,
} from '../types/iptv';
import { detectIsSports, parseM3UContentAsync } from '../utils/m3uParser';

export interface SyncProgressUpdate {
  percent: number;
  stage: string;
}

const DB_NAME = 'velastream_media_cache';
const DB_VERSION = 3;
const STORE_NAME = 'playlist_items';
const CHUNK_STORE_NAME = 'playlist_item_chunks';
const CATEGORY_STORE_NAME = 'playlist_categories';
const IDB_BATCH_SIZE = 1000;

interface PlaylistChunkManifest {
  keysBySection: Record<MediaSection, string[]>;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(CHUNK_STORE_NAME)) {
        db.createObjectStore(CHUNK_STORE_NAME);
      }
      if (!db.objectStoreNames.contains(CATEGORY_STORE_NAME)) {
        db.createObjectStore(CATEGORY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(
  db: IDBDatabase,
  storeName: string,
  key: string,
  value: unknown
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDeleteKeys(
  db: IDBDatabase,
  storeName: string,
  keys: string[]
): Promise<void> {
  if (keys.length === 0) return;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const key of keys) {
      store.delete(key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function savePlaylistSectionBatched(
  playlistId: string,
  section: MediaSection,
  sectionItems: MediaItem[],
  batchSize = IDB_BATCH_SIZE
): Promise<void> {
  try {
    const db = await openCacheDb();
    const manifestKey = `${playlistId}:manifest`;
    const existingManifest = (await idbGet<PlaylistChunkManifest>(
      db,
      CHUNK_STORE_NAME,
      manifestKey
    )) || {
      keysBySection: { live: [], movie: [], series: [] },
    };

    const previousKeys = existingManifest.keysBySection[section] || [];
    const nextKeys: string[] = [];

    for (let offset = 0, batchIdx = 0; offset < sectionItems.length; offset += batchSize, batchIdx++) {
      const slice = sectionItems.slice(offset, offset + batchSize);
      const chunkKey = `${playlistId}:${section}:${batchIdx}`;
      await idbPut(db, CHUNK_STORE_NAME, chunkKey, slice);
      nextKeys.push(chunkKey);
    }

    const staleKeys = previousKeys.slice(nextKeys.length);
    if (staleKeys.length > 0) {
      await idbDeleteKeys(db, CHUNK_STORE_NAME, staleKeys);
    }

    const nextManifest: PlaylistChunkManifest = {
      keysBySection: {
        live: existingManifest.keysBySection.live || [],
        movie: existingManifest.keysBySection.movie || [],
        series: existingManifest.keysBySection.series || [],
        [section]: nextKeys,
      },
    };
    await idbPut(db, CHUNK_STORE_NAME, manifestKey, nextManifest);
  } catch {
    // Fallback silently if IndexedDB is unavailable
  }
}

export async function savePlaylistItemsToCache(
  playlistId: string,
  items: MediaItem[]
): Promise<void> {
  try {
    const live: MediaItem[] = [];
    const movie: MediaItem[] = [];
    const series: MediaItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.type === 'live') live.push(it);
      else if (it.type === 'movie') movie.push(it);
      else series.push(it);
    }
    await savePlaylistSectionBatched(playlistId, 'live', live, IDB_BATCH_SIZE);
    await savePlaylistSectionBatched(playlistId, 'movie', movie, IDB_BATCH_SIZE);
    await savePlaylistSectionBatched(playlistId, 'series', series, IDB_BATCH_SIZE);
  } catch {
    // Fallback silently if IndexedDB is unavailable
  }
}

export async function loadPlaylistSectionFromCache(
  playlistId: string,
  section: MediaSection
): Promise<MediaItem[]> {
  try {
    const db = await openCacheDb();
    if (db.objectStoreNames.contains(CHUNK_STORE_NAME)) {
      const manifest = await idbGet<PlaylistChunkManifest>(
        db,
        CHUNK_STORE_NAME,
        `${playlistId}:manifest`
      );
      if (manifest && manifest.keysBySection) {
        const keys = manifest.keysBySection[section] || [];
        if (keys.length === 0) return [];
        const loaded: MediaItem[] = [];
        for (const chunkKey of keys) {
          const chunk = await idbGet<MediaItem[]>(db, CHUNK_STORE_NAME, chunkKey);
          if (Array.isArray(chunk)) {
            for (let i = 0; i < chunk.length; i++) {
              loaded.push(chunk[i]);
            }
          }
        }
        return loaded;
      }
    }
    const legacy = await idbGet<MediaItem[]>(db, STORE_NAME, playlistId);
    return Array.isArray(legacy) ? legacy.filter((i) => i.type === section) : [];
  } catch {
    return [];
  }
}

export async function loadFetchedMovieCategoryIds(playlistId: string): Promise<string[]> {
  try {
    const db = await openCacheDb();
    const res = await idbGet<string[]>(db, CATEGORY_STORE_NAME, `${playlistId}:fetched_movie_cats`);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function saveFetchedMovieCategoryIds(
  playlistId: string,
  categoryIds: string[]
): Promise<void> {
  try {
    const db = await openCacheDb();
    const unique = Array.from(new Set(categoryIds));
    await idbPut(db, CATEGORY_STORE_NAME, `${playlistId}:fetched_movie_cats`, unique);
  } catch {
    // Fallback silently
  }
}

export async function mergeMovieCategoryItemsIntoCache(
  playlistId: string,
  categoryId: string,
  categoryMovies: MediaItem[]
): Promise<MediaItem[]> {
  const existingMovies = await loadPlaylistSectionFromCache(playlistId, 'movie');
  const incomingIds = new Set(categoryMovies.map((m) => m.id));
  const kept = existingMovies.filter(
    (m) => m.categoryId !== categoryId && !incomingIds.has(m.id)
  );
  const merged = [...kept, ...categoryMovies];
  await savePlaylistSectionBatched(playlistId, 'movie', merged, IDB_BATCH_SIZE);
  const prevCatIds = await loadFetchedMovieCategoryIds(playlistId);
  await saveFetchedMovieCategoryIds(playlistId, [...prevCatIds, categoryId]);
  return merged;
}

export async function loadPlaylistItemsFromCache(playlistId: string): Promise<MediaItem[]> {
  try {
    const db = await openCacheDb();
    if (db.objectStoreNames.contains(CHUNK_STORE_NAME)) {
      const manifest = await idbGet<PlaylistChunkManifest>(
        db,
        CHUNK_STORE_NAME,
        `${playlistId}:manifest`
      );
      if (manifest && manifest.keysBySection) {
        const allKeys = [
          ...(manifest.keysBySection.live || []),
          ...(manifest.keysBySection.movie || []),
          ...(manifest.keysBySection.series || []),
        ];
        if (allKeys.length === 0) return [];
        const loaded: MediaItem[] = [];
        for (const chunkKey of allKeys) {
          const chunk = await idbGet<MediaItem[]>(db, CHUNK_STORE_NAME, chunkKey);
          if (Array.isArray(chunk)) {
            for (let i = 0; i < chunk.length; i++) {
              loaded.push(chunk[i]);
            }
          }
        }
        return loaded;
      }
    }

    const legacy = await idbGet<MediaItem[]>(db, STORE_NAME, playlistId);
    return Array.isArray(legacy) ? legacy : [];
  } catch {
    return [];
  }
}

export async function savePlaylistCategoriesToCache(
  playlistId: string,
  categories: CategoryItem[]
): Promise<void> {
  try {
    const db = await openCacheDb();
    await idbPut(db, CATEGORY_STORE_NAME, playlistId, categories);
  } catch {
    // Fallback silently if IndexedDB is unavailable
  }
}

export async function loadPlaylistCategoriesFromCache(
  playlistId: string
): Promise<CategoryItem[]> {
  try {
    const db = await openCacheDb();
    const res = await idbGet<CategoryItem[]>(db, CATEGORY_STORE_NAME, playlistId);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function deletePlaylistItemsFromCache(playlistId: string): Promise<void> {
  try {
    const db = await openCacheDb();
    if (db.objectStoreNames.contains(CHUNK_STORE_NAME)) {
      const manifestKey = `${playlistId}:manifest`;
      const manifest = await idbGet<PlaylistChunkManifest>(db, CHUNK_STORE_NAME, manifestKey);
      const keysToDelete = [manifestKey];
      if (manifest?.keysBySection) {
        keysToDelete.push(
          ...(manifest.keysBySection.live || []),
          ...(manifest.keysBySection.movie || []),
          ...(manifest.keysBySection.series || [])
        );
      }
      await idbDeleteKeys(db, CHUNK_STORE_NAME, keysToDelete);
    }
    await new Promise<void>((resolve, reject) => {
      const storeNames = [STORE_NAME];
      if (db.objectStoreNames.contains(CATEGORY_STORE_NAME)) {
        storeNames.push(CATEGORY_STORE_NAME);
      }
      const tx = db.transaction(storeNames, 'readwrite');
      tx.objectStore(STORE_NAME).delete(playlistId);
      if (db.objectStoreNames.contains(CATEGORY_STORE_NAME)) {
        tx.objectStore(CATEGORY_STORE_NAME).delete(playlistId);
        tx.objectStore(CATEGORY_STORE_NAME).delete(`${playlistId}:fetched_movie_cats`);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export interface M3UConnectResponse {
  playlistId: string;
  items: MediaItem[];
  categories: CategoryItem[];
  counts: {
    live: number;
    movie: number;
    series: number;
    sports: number;
  };
}

function normalizeXtreamBase(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error('Invalid Xtream server URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid Xtream server URL. Use http:// or https://.');
  }
  let base = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  base = base.replace(/\/player_api\.php$/i, '').replace(/\/+$/, '');
  return base;
}

function withRequestTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  urlLabel: string,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Request cancelled', 'AbortError'));
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Connection timed out after ${Math.round(timeoutMs / 1000)}s for ${urlLabel}`));
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new DOMException('Request cancelled', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export async function fetchXtreamJson<T>(
  url: string,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<T> {
  const readTimeout = options?.timeoutMs ?? 30000;
  const connectTimeout = 15000;

  if (Capacitor.isNativePlatform()) {
    const response = await withRequestTimeout(
      CapacitorHttp.get({
        url,
        connectTimeout,
        readTimeout,
        headers: {
          'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
          Accept: 'application/json, text/plain, */*',
        },
      }),
      Math.max(readTimeout, 30000),
      url,
      options?.signal
    );

    const data = response.data;
    if (typeof data === 'string') {
      const trimmed = data.trim();
      if (trimmed.startsWith('<')) {
        throw new Error(
          `Server returned HTML instead of JSON (HTTP ${response.status}) for ${url}`
        );
      }
      if (response.status >= 400) {
        throw new Error(
          `Xtream server responded with HTTP ${response.status} for ${url}`
        );
      }
      if (!trimmed) {
        return [] as unknown as T;
      }
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        throw new Error(
          `Invalid JSON response (HTTP ${response.status}) from ${url}`
        );
      }
    }

    if (response.status >= 400) {
      throw new Error(
        `Xtream server responded with HTTP ${response.status} for ${url}`
      );
    }

    return data as T;
  }

  const res = await withRequestTimeout(
    fetch(url, {
      signal: options?.signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
    }),
    readTimeout,
    url,
    options?.signal
  );

  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (trimmed.startsWith('<')) {
    throw new Error(
      `Server returned HTML instead of JSON (HTTP ${res.status}) for ${url}`
    );
  }
  if (!res.ok) {
    throw new Error(`Xtream server responded with HTTP ${res.status} for ${url}`);
  }
  if (!trimmed) {
    return [] as unknown as T;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Invalid JSON response (HTTP ${res.status}) from ${url}`);
  }
}

export async function parseM3USource(
  payload: {
    url?: string;
    content?: string;
    playlistId?: string;
  },
  signal?: AbortSignal,
  onProgress?: (update: SyncProgressUpdate) => void
): Promise<M3UConnectResponse> {
  const targetId = payload.playlistId || `m3u-${Date.now()}`;

  if (typeof payload.content === 'string' && payload.content.trim().length > 0) {
    onProgress?.({ percent: 15, stage: 'Reading M3U playlist...' });
    const parsed = await parseM3UContentAsync(
      payload.content,
      targetId,
      (chunkPct) => {
        const mapped = Math.min(95, 20 + Math.round(chunkPct * 0.75));
        onProgress?.({ percent: mapped, stage: 'Parsing channels & VOD...' });
      },
      signal
    );
    return {
      playlistId: targetId,
      ...parsed,
    };
  }

  if (Capacitor.isNativePlatform()) {
    let rawText = typeof payload.content === 'string' ? payload.content : '';
    if (payload.url && !rawText) {
      onProgress?.({ percent: 10, stage: 'Downloading M3U playlist...' });
      const response = await withRequestTimeout(
        CapacitorHttp.get({
          url: payload.url.trim(),
          connectTimeout: 15000,
          readTimeout: 15000,
          headers: {
            'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
            Accept: '*/*',
          },
          responseType: 'text',
        }),
        45000,
        payload.url.trim(),
        signal
      );
      if (response.status >= 400) {
        throw new Error(
          `Playlist server returned HTTP ${response.status} for ${payload.url}`
        );
      }
      onProgress?.({ percent: 40, stage: 'Parsing channels & groups...' });
      rawText =
        typeof response.data === 'string'
          ? response.data
          : JSON.stringify(response.data ?? '');
      if (rawText.trim().startsWith('<') && !rawText.includes('#EXTINF')) {
        throw new Error(
          `Playlist URL returned HTML instead of M3U (HTTP ${response.status}) for ${payload.url}`
        );
      }
    }
    if (!rawText || rawText.trim().length === 0) {
      throw new Error('Playlist content is empty.');
    }
    const parsed = await parseM3UContentAsync(
      rawText,
      targetId,
      (chunkPct) => {
        const mapped = Math.min(95, 40 + Math.round(chunkPct * 0.55));
        onProgress?.({ percent: mapped, stage: 'Parsing channels & groups...' });
      },
      signal
    );
    return {
      playlistId: targetId,
      ...parsed,
    };
  }

  onProgress?.({ percent: 15, stage: 'Downloading M3U playlist...' });
  const res = await fetch('/api/m3u/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  onProgress?.({ percent: 75, stage: 'Parsing channels & groups...' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to parse M3U playlist.');
  }
  onProgress?.({ percent: 92, stage: 'Saving playlist library...' });
  return data as M3UConnectResponse;
}

interface RawXtreamCategory {
  category_id?: string | number;
  category_name?: string;
}

export interface XtreamConnectResult {
  normalizedServerUrl: string;
  accountInfo: XtreamUserInfo;
  serverInfo: XtreamServerInfo;
  categories: CategoryItem[];
}

function buildXtreamConnectResult(
  normalizedServerUrl: string,
  rawUser: Record<string, unknown>,
  rawServer: Record<string, unknown>,
  liveCategories: RawXtreamCategory[],
  vodCategories: RawXtreamCategory[],
  seriesCategories: RawXtreamCategory[],
  fallbackUsername: string
): XtreamConnectResult {
  const accountInfo: XtreamUserInfo = {
    username: String(rawUser.username || fallbackUsername),
    status: String(rawUser.status || 'Active'),
    expDate: rawUser.exp_date ? String(rawUser.exp_date) : undefined,
    isTrial: rawUser.is_trial ? String(rawUser.is_trial) : undefined,
    activeCons: rawUser.active_cons !== undefined ? String(rawUser.active_cons) : undefined,
    maxConnections:
      rawUser.max_connections !== undefined ? String(rawUser.max_connections) : undefined,
    createdAt: rawUser.created_at ? String(rawUser.created_at) : undefined,
    allowedOutputFormats: Array.isArray(rawUser.allowed_output_formats)
      ? rawUser.allowed_output_formats
      : ['m3u8', 'ts'],
  };

  const serverInfo: XtreamServerInfo = {
    url: String(rawServer.url || ''),
    port: String(rawServer.port || ''),
    httpsPort: rawServer.https_port ? String(rawServer.https_port) : undefined,
    serverProtocol: rawServer.server_protocol ? String(rawServer.server_protocol) : undefined,
    timezone: rawServer.timezone ? String(rawServer.timezone) : undefined,
    timeNow: rawServer.time_now ? String(rawServer.time_now) : undefined,
  };

  const categories: CategoryItem[] = [
    ...mapRawCategories(liveCategories, 'live'),
    ...mapRawCategories(vodCategories, 'movie'),
    ...mapRawCategories(seriesCategories, 'series'),
  ];

  return {
    normalizedServerUrl,
    accountInfo,
    serverInfo,
    categories,
  };
}

function mapRawCategories(list: RawXtreamCategory[], type: MediaSection): CategoryItem[] {
  return list.map((cat) => {
    const name = String(cat.category_name || 'Uncategorized').trim();
    const rawId = String(cat.category_id ?? name);
    return {
      id: `${type}:${rawId}`,
      name,
      type,
      count: 0,
      isSports: detectIsSports(name, name),
    };
  });
}

async function mapLiveStreamsToItemsAsync(
  playlist: PlaylistProfile,
  liveList: unknown[],
  categories: CategoryItem[]
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  const categoryNameLookup = new Map<string, string>();
  const categoryCountMap = new Map<string, number>();

  for (const cat of categories) {
    categoryNameLookup.set(cat.id, cat.name);
    categoryCountMap.set(cat.id, 0);
  }

  const base = (playlist.serverUrl || '').replace(/\/+$/, '');
  const u = encodeURIComponent(playlist.username || '');
  const p = encodeURIComponent(playlist.password || '');

  const allowedFormats = (playlist.accountInfo?.allowedOutputFormats || []).map((f) =>
    String(f).toLowerCase()
  );
  const preferTs =
    allowedFormats.length > 0 && !allowedFormats.includes('m3u8') && allowedFormats.includes('ts');
  const liveExt = preferTs ? 'ts' : 'm3u8';

  const items: MediaItem[] = [];

  for (let i = 0; i < liveList.length; i++) {
    if (i > 0 && i % 2500 === 0) {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
    const row = liveList[i] as Record<string, unknown>;
    const streamId = Number(row.stream_id || row.id || 0);
    const catIdsArr = Array.isArray(row.category_ids) ? row.category_ids : [];
    const rawCatId = String(row.category_id ?? catIdsArr[0] ?? 'uncategorized');
    const catKey = `live:${rawCatId}`;
    const catName = categoryNameLookup.get(catKey) || 'Live TV';
    const name = String(row.name || `Channel ${i + 1}`);
    const isSports = detectIsSports(name, catName);
    categoryCountMap.set(catKey, (categoryCountMap.get(catKey) || 0) + 1);

    items.push({
      id: `${playlist.id}-live-${streamId || i}`,
      playlistId: playlist.id,
      type: 'live',
      name,
      streamId,
      channelNumber: Number(row.num || i + 1),
      streamUrl: `${base}/live/${u}/${p}/${streamId}.${liveExt}`,
      logo: row.stream_icon ? String(row.stream_icon) : undefined,
      categoryId: catKey,
      categoryName: catName,
      isSports,
      epgChannelId: row.epg_channel_id ? String(row.epg_channel_id) : undefined,
      added: row.added ? String(row.added) : undefined,
      tvArchive: row.tv_archive === 1 || row.tv_archive === '1' || row.tv_archive === true,
      tvArchiveDuration: row.tv_archive_duration ? Number(row.tv_archive_duration) : undefined,
    });
  }

  const updatedCategories = categories.map((cat) => ({
    ...cat,
    count: categoryCountMap.get(cat.id) ?? cat.count,
  }));

  return { items, categories: updatedCategories };
}

function mapVodRowsToMediaItems(
  playlist: PlaylistProfile,
  vodList: unknown[],
  vodCategories: CategoryItem[],
  fallbackRawCatId?: string
): { items: MediaItem[]; categoryCounts: Map<string, number> } {
  const categoryNameLookup = new Map<string, string>();
  const categoryCountMap = new Map<string, number>();

  for (const cat of vodCategories) {
    categoryNameLookup.set(cat.id, cat.name);
    categoryCountMap.set(cat.id, 0);
  }

  const base = (playlist.serverUrl || '').replace(/\/+$/, '');
  const u = encodeURIComponent(playlist.username || '');
  const p = encodeURIComponent(playlist.password || '');

  const items: MediaItem[] = [];
  for (let i = 0; i < vodList.length; i++) {
    const row = vodList[i] as Record<string, unknown>;
    const streamId = Number(row.stream_id || row.vod_id || row.id || 0);
    const catIdsArr = Array.isArray(row.category_ids) ? row.category_ids : [];
    const rawCatId = String(
      row.category_id ?? catIdsArr[0] ?? fallbackRawCatId ?? 'uncategorized'
    );
    const catKey = `movie:${rawCatId}`;
    const catName = categoryNameLookup.get(catKey) || 'Movies';
    const name = String(row.name || row.title || `Movie ${i + 1}`);
    const ext = row.container_extension ? String(row.container_extension) : 'mp4';
    const poster = row.stream_icon ? String(row.stream_icon) : undefined;
    categoryCountMap.set(catKey, (categoryCountMap.get(catKey) || 0) + 1);

    items.push({
      id: `${playlist.id}-movie-${streamId || `${rawCatId}-${i}`}`,
      playlistId: playlist.id,
      type: 'movie',
      streamType: 'movie',
      name,
      streamId,
      streamUrl: `${base}/movie/${u}/${p}/${streamId}.${ext}`,
      logo: poster,
      poster,
      categoryId: catKey,
      categoryName: catName,
      isSports: detectIsSports(name, catName),
      rating: row.rating ? String(row.rating) : undefined,
      containerExtension: ext,
      added: row.added ? String(row.added) : undefined,
    });
  }

  return { items, categoryCounts: categoryCountMap };
}

async function mapVodStreamsToItemsAsync(
  playlist: PlaylistProfile,
  vodList: unknown[],
  vodCategories: CategoryItem[],
  onBatchProgress?: (processedCount: number, totalCount: number) => void
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  const { items, categoryCounts } = mapVodRowsToMediaItems(playlist, vodList, vodCategories);
  onBatchProgress?.(items.length, vodList.length);

  // Persist VOD catalog in 1,000-item batches into IndexedDB
  await savePlaylistSectionBatched(playlist.id, 'movie', items, IDB_BATCH_SIZE);

  const updatedCategories = vodCategories.map((cat) => ({
    ...cat,
    count: categoryCounts.get(cat.id) ?? cat.count,
  }));

  return { items, categories: updatedCategories };
}

async function mapSeriesStreamsToItemsAsync(
  playlist: PlaylistProfile,
  seriesList: unknown[],
  seriesCategories: CategoryItem[]
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  const categoryNameLookup = new Map<string, string>();
  const categoryCountMap = new Map<string, number>();

  for (const cat of seriesCategories) {
    categoryNameLookup.set(cat.id, cat.name);
    categoryCountMap.set(cat.id, 0);
  }

  const items: MediaItem[] = [];

  for (let i = 0; i < seriesList.length; i++) {
    if (i > 0 && i % 2500 === 0) {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
    const row = seriesList[i] as Record<string, unknown>;
    const seriesId = Number(row.series_id || row.id || 0);
    const catIdsArr = Array.isArray(row.category_ids) ? row.category_ids : [];
    const rawCatId = String(row.category_id ?? catIdsArr[0] ?? 'uncategorized');
    const catKey = `series:${rawCatId}`;
    const catName = categoryNameLookup.get(catKey) || 'Series';
    const name = String(row.name || row.title || `Series ${i + 1}`);
    categoryCountMap.set(catKey, (categoryCountMap.get(catKey) || 0) + 1);

    const backdrops = Array.isArray(row.backdrop_path) ? row.backdrop_path : [];
    items.push({
      id: `${playlist.id}-series-${seriesId || i}`,
      playlistId: playlist.id,
      type: 'series',
      name,
      streamId: seriesId,
      streamUrl: '',
      logo: row.cover ? String(row.cover) : undefined,
      backdrop: backdrops[0] ? String(backdrops[0]) : undefined,
      categoryId: catKey,
      categoryName: catName,
      isSports: detectIsSports(name, catName),
      rating: row.rating ? String(row.rating) : undefined,
      plot: row.plot ? String(row.plot) : undefined,
      genre: row.genre ? String(row.genre) : undefined,
      year: row.releaseDate ? String(row.releaseDate).slice(0, 4) : undefined,
    });
  }

  const updatedCategories = seriesCategories.map((cat) => ({
    ...cat,
    count: categoryCountMap.get(cat.id) ?? cat.count,
  }));

  return { items, categories: updatedCategories };
}

function normalizeXtreamListResponse(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if ('user_info' in obj) return [];
    const vals = Object.values(obj);
    if (vals.length > 0 && vals.every((v) => v && typeof v === 'object')) {
      return vals;
    }
  }
  return [];
}

async function callXtreamAction(
  serverUrl: string,
  username: string,
  password: string,
  action: string,
  signal?: AbortSignal,
  timeoutMs = 30000,
  throwOnError = false,
  extraParams?: Record<string, string>
): Promise<unknown[]> {
  if (Capacitor.isNativePlatform()) {
    const base = normalizeXtreamBase(serverUrl);
    const params = new URLSearchParams({
      username,
      password,
      action,
      ...(extraParams || {}),
    });
    const fullApiUrl = `${base}/player_api.php?${params.toString()}`;
    try {
      const data = await fetchXtreamJson<unknown>(fullApiUrl, {
        timeoutMs,
        signal,
      });
      return normalizeXtreamListResponse(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (
        throwOnError ||
        (err instanceof Error && err.message.includes('HTML instead of JSON'))
      ) {
        throw err;
      }
      return [];
    }
  }

  const res = await fetch('/api/xtream/streams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      serverUrl,
      username,
      password,
      action,
      categoryId: extraParams?.category_id,
    }),
    signal,
  });
  if (!res.ok) {
    if (throwOnError) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        (errBody as { error?: string }).error || `Xtream ${action} returned HTTP ${res.status}`
      );
    }
    return [];
  }
  const data = await res.json();
  return normalizeXtreamListResponse(data);
}

export async function connectXtreamPortal(
  params: {
    serverUrl: string;
    username: string;
    password: string;
  },
  signal?: AbortSignal
): Promise<XtreamConnectResult> {
  if (Capacitor.isNativePlatform()) {
    const base = normalizeXtreamBase(params.serverUrl);
    const authParams = new URLSearchParams({
      username: params.username,
      password: params.password,
    });
    const fullApiUrl = `${base}/player_api.php?${authParams.toString()}`;
    const authData = await fetchXtreamJson<{
      user_info?: Record<string, unknown>;
      server_info?: Record<string, unknown>;
    }>(fullApiUrl, { timeoutMs: 15000, signal });

    const userInfo = authData?.user_info;
    if (
      !userInfo ||
      (userInfo.auth !== 1 && userInfo.auth !== '1' && userInfo.status !== 'Active')
    ) {
      throw new Error(
        'Authentication failed. Check your Xtream username, password, or server URL.'
      );
    }

    const fetchCategory = async (action: string): Promise<RawXtreamCategory[]> => {
      try {
        const catUrl = `${base}/player_api.php?${authParams.toString()}&action=${action}`;
        const json = await fetchXtreamJson<unknown>(catUrl, { timeoutMs: 15000, signal });
        return Array.isArray(json) ? (json as RawXtreamCategory[]) : [];
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        return [];
      }
    };

    const [liveCategories, vodCategories, seriesCategories] = await Promise.all([
      fetchCategory('get_live_categories'),
      fetchCategory('get_vod_categories'),
      fetchCategory('get_series_categories'),
    ]);

    return buildXtreamConnectResult(
      base,
      userInfo,
      authData.server_info || {},
      liveCategories,
      vodCategories,
      seriesCategories,
      params.username
    );
  }

  const res = await fetch('/api/xtream/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to connect to Xtream Codes server.');
  }

  return buildXtreamConnectResult(
    data.normalizedServerUrl,
    data.userInfo || {},
    data.serverInfo || {},
    data.liveCategories || [],
    data.vodCategories || [],
    data.seriesCategories || [],
    params.username
  );
}

export async function connectXtreamLiveFirst(
  params: {
    playlistId: string;
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    useProxy: boolean;
  },
  signal?: AbortSignal,
  onProgress?: (update: SyncProgressUpdate) => void
): Promise<{
  profile: PlaylistProfile;
  liveItems: MediaItem[];
}> {
  let accountInfo: XtreamUserInfo;
  let serverInfo: XtreamServerInfo;
  let initialCategories: CategoryItem[] = [];

  if (Capacitor.isNativePlatform()) {
    onProgress?.({ percent: 6, stage: 'Authenticating portal...' });
    const base = normalizeXtreamBase(params.serverUrl);
    const authParams = new URLSearchParams({
      username: params.username,
      password: params.password,
    });
    const fullApiUrl = `${base}/player_api.php?${authParams.toString()}`;
    const authData = await fetchXtreamJson<{
      user_info?: Record<string, unknown>;
      server_info?: Record<string, unknown>;
    }>(fullApiUrl, { timeoutMs: 25000, signal });

    const userInfo = authData?.user_info;
    if (
      !userInfo ||
      (userInfo.auth !== 1 && userInfo.auth !== '1' && userInfo.status !== 'Active')
    ) {
      throw new Error(
        'Authentication failed. Check your Xtream username, password, or server URL.'
      );
    }

    const parsedAuth = buildXtreamConnectResult(
      base,
      userInfo,
      authData.server_info || {},
      [],
      [],
      [],
      params.username
    );
    accountInfo = parsedAuth.accountInfo;
    serverInfo = parsedAuth.serverInfo;

    // Step 1: Sequential Live TV categories -> Live TV streams (0% -> 35%)
    onProgress?.({ percent: 14, stage: 'Syncing Live TV categories...' });
    const liveCatsRaw = await callXtreamAction(
      base,
      params.username,
      params.password,
      'get_live_categories',
      signal,
      25000
    );

    onProgress?.({ percent: 24, stage: 'Syncing Live TV channels...' });
    const liveList = await callXtreamAction(
      base,
      params.username,
      params.password,
      'get_live_streams',
      signal,
      90000
    );

    initialCategories = mapRawCategories(liveCatsRaw as RawXtreamCategory[], 'live');
    const baseProfile: PlaylistProfile = {
      id: params.playlistId,
      name: params.name || new URL(base).hostname,
      sourceType: 'xtream',
      serverUrl: base,
      username: params.username,
      password: params.password,
      useProxy: params.useProxy,
      lastSynced: Date.now(),
      accountInfo,
      serverInfo,
      categories: initialCategories,
      counts: { live: 0, movie: 0, series: 0, sports: 0 },
    };

    const mapped = await mapLiveStreamsToItemsAsync(baseProfile, liveList, initialCategories);
    onProgress?.({ percent: 35, stage: 'Live TV ready' });
    return {
      profile: {
        ...baseProfile,
        categories: mapped.categories,
        counts: {
          live: mapped.items.length,
          movie: 0,
          series: 0,
          sports: mapped.items.filter((i) => i.isSports).length,
        },
      },
      liveItems: mapped.items,
    };
  }

  // Web mode: connect & fetch Live streams sequentially (0% -> 35%)
  onProgress?.({ percent: 10, stage: 'Authenticating portal...' });
  const conn = await connectXtreamPortal(
    {
      serverUrl: params.serverUrl,
      username: params.username,
      password: params.password,
    },
    signal
  );

  onProgress?.({ percent: 22, stage: 'Syncing Live TV channels...' });
  const baseProfile: PlaylistProfile = {
    id: params.playlistId,
    name: params.name || new URL(conn.normalizedServerUrl).hostname,
    sourceType: 'xtream',
    serverUrl: conn.normalizedServerUrl,
    username: params.username,
    password: params.password,
    useProxy: params.useProxy,
    lastSynced: Date.now(),
    accountInfo: conn.accountInfo,
    serverInfo: conn.serverInfo,
    categories: conn.categories,
    counts: { live: 0, movie: 0, series: 0, sports: 0 },
  };

  const liveList = await callXtreamAction(
    conn.normalizedServerUrl,
    params.username,
    params.password,
    'get_live_streams',
    signal,
    60000
  );
  const liveCategoriesOnly = conn.categories.filter((c) => c.type === 'live');
  const mapped = await mapLiveStreamsToItemsAsync(baseProfile, liveList, liveCategoriesOnly);
  const otherCats = conn.categories.filter((c) => c.type !== 'live');
  onProgress?.({ percent: 35, stage: 'Live TV ready' });

  return {
    profile: {
      ...baseProfile,
      categories: [...mapped.categories, ...otherCats],
      counts: {
        live: mapped.items.length,
        movie: 0,
        series: 0,
        sports: mapped.items.filter((i) => i.isSports).length,
      },
    },
    liveItems: mapped.items,
  };
}

export async function fetchXtreamVodStreamsByCategory(
  playlist: PlaylistProfile,
  categoryId: string,
  signal?: AbortSignal
): Promise<{
  items: MediaItem[];
  categoryId: string;
  count: number;
  allMoviesInCache: MediaItem[];
}> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    throw new Error('Missing Xtream portal credentials.');
  }
  const rawCatId = categoryId.startsWith('movie:') ? categoryId.slice(6) : categoryId;
  const catKey = `movie:${rawCatId}`;
  const vodList = await callXtreamAction(
    playlist.serverUrl,
    playlist.username,
    playlist.password,
    'get_vod_streams',
    signal,
    30000,
    true,
    { category_id: rawCatId }
  );
  const movieCats = playlist.categories.filter((c) => c.type === 'movie');
  const { items } = mapVodRowsToMediaItems(playlist, vodList, movieCats, rawCatId);
  const allMoviesInCache = await mergeMovieCategoryItemsIntoCache(playlist.id, catKey, items);
  return {
    items,
    categoryId: catKey,
    count: items.length,
    allMoviesInCache,
  };
}

// Step 2: Fetch get_vod_categories + first 3 Movie categories via category_id (35% -> 70%)
export async function fetchXtreamMoviesStep(
  playlist: PlaylistProfile,
  signal?: AbortSignal,
  onProgress?: (update: SyncProgressUpdate) => void
): Promise<{
  movieItems: MediaItem[];
  movieCategories: CategoryItem[];
  fetchedCategoryIds: string[];
  error?: string;
}> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    return {
      movieItems: [],
      movieCategories: playlist.categories.filter((c) => c.type === 'movie'),
      fetchedCategoryIds: [],
    };
  }

  try {
    onProgress?.({ percent: 40, stage: 'Syncing Movies categories...' });
    let movieCats = playlist.categories.filter((c) => c.type === 'movie');
    if (Capacitor.isNativePlatform() || movieCats.length === 0) {
      const vodCatsRaw = await callXtreamAction(
        playlist.serverUrl,
        playlist.username,
        playlist.password,
        'get_vod_categories',
        signal,
        30000,
        true
      );
      if (vodCatsRaw.length > 0) {
        movieCats = mapRawCategories(vodCatsRaw as RawXtreamCategory[], 'movie');
      }
    }

    if (movieCats.length === 0) {
      onProgress?.({ percent: 50, stage: 'Downloading Movies catalog...' });
      const vodList = await callXtreamAction(
        playlist.serverUrl,
        playlist.username,
        playlist.password,
        'get_vod_streams',
        signal,
        30000,
        true
      );
      const mapped = await mapVodStreamsToItemsAsync(playlist, vodList, movieCats);
      onProgress?.({ percent: 70, stage: 'Movies ready' });
      return {
        movieItems: mapped.items,
        movieCategories: mapped.categories,
        fetchedCategoryIds: [],
      };
    }

    // Automatically fetch the first 3 Movie categories so Movies load fast without timeouts
    const initialCats = movieCats.slice(0, 3);
    const collectedItems: MediaItem[] = [];
    const seenIds = new Set<string>();
    const fetchedCategoryIds: string[] = [];
    const categoryCountMap = new Map<string, number>();
    let lastError: string | undefined;

    for (let idx = 0; idx < initialCats.length; idx++) {
      if (signal?.aborted) {
        throw new DOMException('Request cancelled', 'AbortError');
      }
      const cat = initialCats[idx];
      const rawCatId = cat.id.startsWith('movie:') ? cat.id.slice(6) : cat.id;
      const pct = 46 + Math.round(((idx + 1) / initialCats.length) * 20);
      onProgress?.({
        percent: Math.min(66, pct),
        stage: `Syncing Movies (${idx + 1}/${initialCats.length}: ${cat.name})...`,
      });
      try {
        const catRows = await callXtreamAction(
          playlist.serverUrl,
          playlist.username,
          playlist.password,
          'get_vod_streams',
          signal,
          30000,
          true,
          { category_id: rawCatId }
        );
        const { items: catItems } = mapVodRowsToMediaItems(playlist, catRows, movieCats, rawCatId);
        fetchedCategoryIds.push(cat.id);
        categoryCountMap.set(cat.id, catItems.length);
        for (const item of catItems) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            collectedItems.push(item);
          }
        }
      } catch (catErr) {
        if (catErr instanceof DOMException && catErr.name === 'AbortError') throw catErr;
        lastError = catErr instanceof Error ? catErr.message : 'Failed to fetch movie category';
      }
    }

    await savePlaylistSectionBatched(playlist.id, 'movie', collectedItems, IDB_BATCH_SIZE);
    await saveFetchedMovieCategoryIds(playlist.id, fetchedCategoryIds);

    const updatedCategories = movieCats.map((cat) => ({
      ...cat,
      count: categoryCountMap.get(cat.id) ?? cat.count,
    }));

    onProgress?.({ percent: 70, stage: 'Movies synced' });

    return {
      movieItems: collectedItems,
      movieCategories: updatedCategories,
      fetchedCategoryIds,
      error: collectedItems.length === 0 ? lastError : undefined,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    onProgress?.({ percent: 70, stage: 'Movies step finished with partial data' });
    return {
      movieItems: [],
      movieCategories: playlist.categories.filter((c) => c.type === 'movie'),
      fetchedCategoryIds: [],
      error: err instanceof Error ? err.message : 'Failed to fetch movies',
    };
  }
}

// Step 3: Fetch get_series_categories & get_series sequentially with error isolation (70% -> 100%)
export async function fetchXtreamSeriesStep(
  playlist: PlaylistProfile,
  signal?: AbortSignal,
  onProgress?: (update: SyncProgressUpdate) => void
): Promise<{
  seriesItems: MediaItem[];
  seriesCategories: CategoryItem[];
  error?: string;
}> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    return {
      seriesItems: [],
      seriesCategories: playlist.categories.filter((c) => c.type === 'series'),
    };
  }

  try {
    onProgress?.({ percent: 75, stage: 'Syncing Series categories...' });
    let seriesCats = playlist.categories.filter((c) => c.type === 'series');
    if (Capacitor.isNativePlatform() || seriesCats.length === 0) {
      const seriesCatsRaw = await callXtreamAction(
        playlist.serverUrl,
        playlist.username,
        playlist.password,
        'get_series_categories',
        signal,
        25000,
        false
      );
      if (seriesCatsRaw.length > 0) {
        seriesCats = mapRawCategories(seriesCatsRaw as RawXtreamCategory[], 'series');
      }
    }

    onProgress?.({ percent: 85, stage: 'Syncing Series...' });
    const seriesList = await callXtreamAction(
      playlist.serverUrl,
      playlist.username,
      playlist.password,
      'get_series',
      signal,
      90000,
      true
    );

    onProgress?.({ percent: 94, stage: 'Saving library...' });
    const mapped = await mapSeriesStreamsToItemsAsync(playlist, seriesList, seriesCats);
    onProgress?.({ percent: 98, stage: 'Finalizing...' });

    return {
      seriesItems: mapped.items,
      seriesCategories: mapped.categories,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    onProgress?.({ percent: 98, stage: 'Finalizing...' });
    return {
      seriesItems: [],
      seriesCategories: playlist.categories.filter((c) => c.type === 'series'),
      error: err instanceof Error ? err.message : 'Failed to fetch series',
    };
  }
}

export async function fetchXtreamVodAndSeries(
  playlist: PlaylistProfile,
  liveItems: MediaItem[],
  signal?: AbortSignal,
  onProgress?: (update: SyncProgressUpdate) => void
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  const liveCategories = playlist.categories.filter((c) => c.type === 'live');
  const moviesStep = await fetchXtreamMoviesStep(playlist, signal, onProgress);
  const seriesStep = await fetchXtreamSeriesStep(playlist, signal, onProgress);

  return {
    items: [...liveItems, ...moviesStep.movieItems, ...seriesStep.seriesItems],
    categories: [
      ...liveCategories,
      ...moviesStep.movieCategories,
      ...seriesStep.seriesCategories,
    ],
  };
}

export async function fetchXtreamAllStreams(
  playlist: PlaylistProfile,
  signal?: AbortSignal
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    return { items: [], categories: playlist.categories };
  }

  // Execute sequentially with error isolation so large playlists never OOM Android
  const liveList = await callXtreamAction(
    playlist.serverUrl,
    playlist.username,
    playlist.password,
    'get_live_streams',
    signal,
    90000
  );
  const liveMapped = await mapLiveStreamsToItemsAsync(
    playlist,
    liveList,
    playlist.categories.filter((c) => c.type === 'live')
  );

  const moviesStep = await fetchXtreamMoviesStep(playlist, signal);
  const seriesStep = await fetchXtreamSeriesStep(playlist, signal);

  return {
    items: [...liveMapped.items, ...moviesStep.movieItems, ...seriesStep.seriesItems],
    categories: [
      ...liveMapped.categories,
      ...moviesStep.movieCategories,
      ...seriesStep.seriesCategories,
    ],
  };
}

export async function fetchXtreamSeriesDetail(
  playlist: PlaylistProfile,
  seriesItem: MediaItem
): Promise<SeriesDetail> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password || !seriesItem.streamId) {
    return {
      seriesId: String(seriesItem.streamId || seriesItem.id),
      name: seriesItem.name,
      cover: seriesItem.logo,
      backdrop: seriesItem.backdrop,
      plot: seriesItem.plot,
      genre: seriesItem.genre,
      year: seriesItem.year,
      rating: seriesItem.rating,
      seasons: seriesItem.streamUrl
        ? {
            '1': [
              {
                id: seriesItem.id,
                episodeNum: 1,
                seasonNum: 1,
                title: seriesItem.name,
                streamUrl: seriesItem.streamUrl,
                thumbnail: seriesItem.backdrop || seriesItem.logo,
              },
            ],
          }
        : {},
    };
  }

  let data: {
    info?: Record<string, unknown>;
    episodes?: Record<string, Array<Record<string, unknown>>>;
  };

  if (Capacitor.isNativePlatform()) {
    const baseUrl = normalizeXtreamBase(playlist.serverUrl);
    const params = new URLSearchParams({
      username: playlist.username,
      password: playlist.password,
      action: 'get_series_info',
      series_id: String(seriesItem.streamId),
    });
    data = await fetchXtreamJson<{
      info?: Record<string, unknown>;
      episodes?: Record<string, Array<Record<string, unknown>>>;
    }>(`${baseUrl}/player_api.php?${params.toString()}`);
  } else {
    const res = await fetch('/api/xtream/streams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: playlist.serverUrl,
        username: playlist.username,
        password: playlist.password,
        action: 'get_series_info',
        seriesId: seriesItem.streamId,
      }),
    });

    if (!res.ok) {
      throw new Error('Could not load series episodes.');
    }

    data = (await res.json()) as {
      info?: Record<string, unknown>;
      episodes?: Record<string, Array<Record<string, unknown>>>;
    };
  }

  const base = playlist.serverUrl.replace(/\/+$/, '');
  const u = encodeURIComponent(playlist.username);
  const p = encodeURIComponent(playlist.password);

  const seasons: Record<string, EpisodeItem[]> = {};
  const rawEpisodes = data.episodes || {};

  for (const [seasonKey, epList] of Object.entries(rawEpisodes)) {
    if (!Array.isArray(epList)) continue;
    seasons[seasonKey] = epList.map((ep, idx) => {
      const epId = String(ep.id || `${seriesItem.streamId}-${seasonKey}-${idx}`);
      const ext = ep.container_extension ? String(ep.container_extension) : 'mp4';
      const epInfo = (ep.info || {}) as Record<string, unknown>;
      return {
        id: epId,
        episodeNum: Number(ep.episode_num || idx + 1),
        seasonNum: Number(ep.season || seasonKey || 1),
        title: String(ep.title || `Episode ${ep.episode_num || idx + 1}`),
        streamUrl: `${base}/series/${u}/${p}/${epId}.${ext}`,
        containerExtension: ext,
        duration: epInfo.duration ? String(epInfo.duration) : undefined,
        plot: epInfo.plot ? String(epInfo.plot) : undefined,
        thumbnail: epInfo.movie_image ? String(epInfo.movie_image) : seriesItem.backdrop,
      };
    });
  }

  const info = data.info || {};
  const backdrops = Array.isArray(info.backdrop_path) ? info.backdrop_path : [];

  return {
    seriesId: String(seriesItem.streamId),
    name: String(info.name || seriesItem.name),
    cover: info.cover ? String(info.cover) : seriesItem.logo,
    backdrop: backdrops[0] ? String(backdrops[0]) : seriesItem.backdrop,
    plot: info.plot ? String(info.plot) : seriesItem.plot,
    genre: info.genre ? String(info.genre) : seriesItem.genre,
    year: info.releaseDate ? String(info.releaseDate).slice(0, 4) : seriesItem.year,
    rating: info.rating ? String(info.rating) : seriesItem.rating,
    seasons,
  };
}

export async function fetchXtreamAccountInfo(
  playlist: PlaylistProfile
): Promise<{ accountInfo: XtreamUserInfo; serverInfo: XtreamServerInfo }> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    throw new Error('Missing Xtream portal credentials.');
  }
  if (Capacitor.isNativePlatform()) {
    const base = normalizeXtreamBase(playlist.serverUrl);
    const params = new URLSearchParams({
      username: playlist.username,
      password: playlist.password,
    });
    const authData = await fetchXtreamJson<{
      user_info?: Record<string, unknown>;
      server_info?: Record<string, unknown>;
    }>(`${base}/player_api.php?${params.toString()}`, { timeoutMs: 25000 });
    const parsed = buildXtreamConnectResult(
      base,
      authData.user_info || {},
      authData.server_info || {},
      [],
      [],
      [],
      playlist.username
    );
    return { accountInfo: parsed.accountInfo, serverInfo: parsed.serverInfo };
  }

  const conn = await connectXtreamPortal({
    serverUrl: playlist.serverUrl,
    username: playlist.username,
    password: playlist.password,
  });
  return { accountInfo: conn.accountInfo, serverInfo: conn.serverInfo };
}

export async function fetchXtreamShortEpg(
  playlist: PlaylistProfile,
  streamId: number
): Promise<EpgListing[]> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) return [];
  try {
    let data: { epg_listings?: Array<Record<string, unknown>> };
    if (Capacitor.isNativePlatform()) {
      const baseUrl = normalizeXtreamBase(playlist.serverUrl);
      const params = new URLSearchParams({
        username: playlist.username,
        password: playlist.password,
        action: 'get_short_epg',
        stream_id: String(streamId),
        limit: '12',
      });
      data = await fetchXtreamJson<{ epg_listings?: Array<Record<string, unknown>> }>(
        `${baseUrl}/player_api.php?${params.toString()}`
      );
    } else {
      const res = await fetch('/api/xtream/streams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: playlist.serverUrl,
          username: playlist.username,
          password: playlist.password,
          action: 'get_short_epg',
          streamId,
          limit: 12,
        }),
      });
      if (!res.ok) return [];
      data = (await res.json()) as { epg_listings?: Array<Record<string, unknown>> };
    }
    const listings = data.epg_listings || [];
    return listings.map((item, idx) => {
      let decodedTitle = String(item.title || 'Program');
      let decodedDesc = item.description ? String(item.description) : undefined;
      try {
        if (/^[A-Za-z0-9+/=]+$/.test(decodedTitle) && decodedTitle.length > 8) {
          decodedTitle = atob(decodedTitle);
        }
        if (decodedDesc && /^[A-Za-z0-9+/=]+$/.test(decodedDesc) && decodedDesc.length > 8) {
          decodedDesc = atob(decodedDesc);
        }
      } catch {
        // Keep raw string if not base64
      }
      return {
        id: String(item.id || idx),
        title: decodedTitle,
        description: decodedDesc,
        start: String(item.start || ''),
        end: String(item.end || ''),
        startTimestamp: item.start_timestamp ? Number(item.start_timestamp) : undefined,
        stopTimestamp: item.stop_timestamp ? Number(item.stop_timestamp) : undefined,
      };
    });
  } catch {
    return [];
  }
}

export function buildPlayableUrl(rawUrl: string, useProxy: boolean): string {
  if (!rawUrl) return '';
  if (Capacitor.isNativePlatform() || !useProxy) return rawUrl;
  if (rawUrl.startsWith('/api/proxy/stream')) return rawUrl;
  return `/api/proxy/stream?url=${encodeURIComponent(rawUrl)}`;
}
