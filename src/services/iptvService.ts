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
import { detectIsSports } from '../utils/m3uParser';

const DB_NAME = 'velastream_media_cache';
const DB_VERSION = 1;
const STORE_NAME = 'playlist_items';

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePlaylistItemsToCache(
  playlistId: string,
  items: MediaItem[]
): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(items, playlistId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback silently if IndexedDB is unavailable
  }
}

export async function loadPlaylistItemsFromCache(playlistId: string): Promise<MediaItem[]> {
  try {
    const db = await openCacheDb();
    return await new Promise<MediaItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(playlistId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deletePlaylistItemsFromCache(playlistId: string): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(playlistId);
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

export async function parseM3USource(payload: {
  url?: string;
  content?: string;
  playlistId?: string;
}): Promise<M3UConnectResponse> {
  const res = await fetch('/api/m3u/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to parse M3U playlist.');
  }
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

export async function connectXtreamPortal(params: {
  serverUrl: string;
  username: string;
  password: string;
}): Promise<XtreamConnectResult> {
  const res = await fetch('/api/xtream/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to connect to Xtream Codes server.');
  }

  const rawUser = data.userInfo || {};
  const rawServer = data.serverInfo || {};

  const accountInfo: XtreamUserInfo = {
    username: String(rawUser.username || params.username),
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

  const mapCategories = (
    list: RawXtreamCategory[],
    type: MediaSection
  ): CategoryItem[] =>
    list.map((cat) => {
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

  const categories: CategoryItem[] = [
    ...mapCategories(data.liveCategories || [], 'live'),
    ...mapCategories(data.vodCategories || [], 'movie'),
    ...mapCategories(data.seriesCategories || [], 'series'),
  ];

  return {
    normalizedServerUrl: data.normalizedServerUrl,
    accountInfo,
    serverInfo,
    categories,
  };
}

export async function fetchXtreamAllStreams(
  playlist: PlaylistProfile
): Promise<{ items: MediaItem[]; categories: CategoryItem[] }> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) {
    return { items: [], categories: playlist.categories };
  }

  const callAction = async (action: string) => {
    const res = await fetch('/api/xtream/streams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: playlist.serverUrl,
        username: playlist.username,
        password: playlist.password,
        action,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  };

  const [liveList, vodList, seriesList] = await Promise.all([
    callAction('get_live_streams'),
    callAction('get_vod_streams'),
    callAction('get_series'),
  ]);

  const categoryNameLookup = new Map<string, string>();
  const categoryCountMap = new Map<string, number>();

  for (const cat of playlist.categories) {
    categoryNameLookup.set(cat.id, cat.name);
    categoryCountMap.set(cat.id, 0);
  }

  const base = playlist.serverUrl.replace(/\/+$/, '');
  const u = encodeURIComponent(playlist.username);
  const p = encodeURIComponent(playlist.password);

  const allowedFormats = (playlist.accountInfo?.allowedOutputFormats || []).map((f) =>
    String(f).toLowerCase()
  );
  const preferTs =
    allowedFormats.length > 0 && !allowedFormats.includes('m3u8') && allowedFormats.includes('ts');
  const liveExt = preferTs ? 'ts' : 'm3u8';

  const items: MediaItem[] = [];

  // Live TV streams
  for (let i = 0; i < liveList.length; i++) {
    const row = liveList[i] as Record<string, unknown>;
    const streamId = Number(row.stream_id || 0);
    const rawCatId = String(row.category_id || 'uncategorized');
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
    });
  }

  // VOD Movie streams
  for (let i = 0; i < vodList.length; i++) {
    const row = vodList[i] as Record<string, unknown>;
    const streamId = Number(row.stream_id || 0);
    const rawCatId = String(row.category_id || 'uncategorized');
    const catKey = `movie:${rawCatId}`;
    const catName = categoryNameLookup.get(catKey) || 'Movies';
    const name = String(row.name || `Movie ${i + 1}`);
    const ext = row.container_extension ? String(row.container_extension) : 'mp4';
    categoryCountMap.set(catKey, (categoryCountMap.get(catKey) || 0) + 1);

    items.push({
      id: `${playlist.id}-movie-${streamId || i}`,
      playlistId: playlist.id,
      type: 'movie',
      name,
      streamId,
      streamUrl: `${base}/movie/${u}/${p}/${streamId}.${ext}`,
      logo: row.stream_icon ? String(row.stream_icon) : undefined,
      categoryId: catKey,
      categoryName: catName,
      isSports: detectIsSports(name, catName),
      rating: row.rating ? String(row.rating) : undefined,
      containerExtension: ext,
      added: row.added ? String(row.added) : undefined,
    });
  }

  // Series
  for (let i = 0; i < seriesList.length; i++) {
    const row = seriesList[i] as Record<string, unknown>;
    const seriesId = Number(row.series_id || 0);
    const rawCatId = String(row.category_id || 'uncategorized');
    const catKey = `series:${rawCatId}`;
    const catName = categoryNameLookup.get(catKey) || 'Series';
    const name = String(row.name || `Series ${i + 1}`);
    categoryCountMap.set(catKey, (categoryCountMap.get(catKey) || 0) + 1);

    const backdrops = Array.isArray(row.backdrop_path) ? row.backdrop_path : [];
    items.push({
      id: `${playlist.id}-series-${seriesId || i}`,
      playlistId: playlist.id,
      type: 'series',
      name,
      streamId: seriesId,
      streamUrl: '', // Loaded on demand via get_series_info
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

  const updatedCategories = playlist.categories.map((cat) => ({
    ...cat,
    count: categoryCountMap.get(cat.id) ?? cat.count,
  }));

  return { items, categories: updatedCategories };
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

  const data = (await res.json()) as {
    info?: Record<string, unknown>;
    episodes?: Record<string, Array<Record<string, unknown>>>;
  };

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

export async function fetchXtreamShortEpg(
  playlist: PlaylistProfile,
  streamId: number
): Promise<EpgListing[]> {
  if (!playlist.serverUrl || !playlist.username || !playlist.password) return [];
  try {
    const res = await fetch('/api/xtream/streams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: playlist.serverUrl,
        username: playlist.username,
        password: playlist.password,
        action: 'get_short_epg',
        streamId,
        limit: 4,
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { epg_listings?: Array<Record<string, unknown>> };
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
  if (!useProxy) return rawUrl;
  if (rawUrl.startsWith('/api/proxy/stream')) return rawUrl;
  return `/api/proxy/stream?url=${encodeURIComponent(rawUrl)}`;
}
