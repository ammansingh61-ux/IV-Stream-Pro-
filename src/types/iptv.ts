export type MediaSection = 'live' | 'movie' | 'series';

export type HomeFilter = 'all' | 'vod' | 'live' | 'sports';

export type NavTab = 'home' | 'live' | 'movies' | 'series' | 'sports';

export type AppInterfaceLayout = 'modern_glass' | 'tivimate_grid' | 'cinema_netflix';

export interface XtreamUserInfo {
  username: string;
  status: string;
  expDate?: string;
  isTrial?: string;
  activeCons?: string;
  maxConnections?: string;
  createdAt?: string;
  allowedOutputFormats?: string[];
}

export interface XtreamServerInfo {
  url: string;
  port: string;
  httpsPort?: string;
  serverProtocol?: string;
  timezone?: string;
  timeNow?: string;
}

export interface CategoryItem {
  id: string;
  name: string;
  type: MediaSection;
  count: number;
  isSports: boolean;
}

export interface MediaItem {
  id: string;
  playlistId: string;
  type: MediaSection;
  name: string;
  streamUrl: string;
  streamId?: number;
  seriesId?: number;
  channelNumber?: number;
  logo?: string;
  poster?: string;
  backdrop?: string;
  streamType?: MediaSection;
  categoryId: string;
  categoryName: string;
  isSports: boolean;
  tvgId?: string;
  epgChannelId?: string;
  rating?: string;
  year?: string;
  plot?: string;
  genre?: string;
  duration?: string;
  containerExtension?: string;
  added?: string;
  tvArchive?: boolean;
  tvArchiveDuration?: number;
}

export interface EpisodeItem {
  id: string;
  episodeNum: number;
  seasonNum: number;
  title: string;
  streamUrl: string;
  containerExtension?: string;
  duration?: string;
  plot?: string;
  thumbnail?: string;
}

export interface SeriesDetail {
  seriesId: string;
  name: string;
  cover?: string;
  backdrop?: string;
  plot?: string;
  genre?: string;
  year?: string;
  rating?: string;
  seasons: Record<string, EpisodeItem[]>;
}

export interface EpgListing {
  id: string;
  title: string;
  description?: string;
  start: string;
  end: string;
  startTimestamp?: number;
  stopTimestamp?: number;
}

export interface PlaylistProfile {
  id: string;
  name: string;
  sourceType: 'm3u_url' | 'm3u_file' | 'xtream' | 'starter';
  m3uUrl?: string;
  epgUrl?: string;
  serverUrl?: string;
  username?: string;
  password?: string;
  useProxy: boolean;
  lastSynced: number;
  accountInfo?: XtreamUserInfo;
  serverInfo?: XtreamServerInfo;
  categories: CategoryItem[];
  fetchedMovieCategoryIds?: string[];
  counts: {
    live: number;
    movie: number;
    series: number;
    sports: number;
  };
}

export interface WatchHistoryEntry {
  mediaId: string;
  playlistId: string;
  type: MediaSection;
  name: string;
  logo?: string;
  backdrop?: string;
  streamUrl: string;
  categoryName: string;
  watchCount: number;
  lastWatchedAt: number;
  progressSeconds: number;
  durationSeconds: number;
  episodeLabel?: string;
}

export interface FeaturedItem {
  id: string;
  title: string;
  subtitle: string;
  typeLabel: 'TV Show' | 'Movie' | 'Live Sports';
  year: string;
  genre: string;
  rating: string;
  backdrop: string;
  streamUrl: string;
  mediaType: MediaSection;
  plot: string;
}

export interface AppSettings {
  autoUpdateOnLaunch: boolean;
  showChannelNumbers: boolean;
  defaultProxyEnabled: boolean;
  bufferMode: 'fast' | 'balanced' | 'stable';
  defaultAspect: 'fit' | 'fill';
  resumeVodProgress: boolean;
  showContinueWatching: boolean;
  autoPlayNextEpisode: boolean;
  startupTab: NavTab;
  showQuickZapBar: boolean;
  playerEngine?: 'primary' | 'secondary';
  forceHlsForLive?: boolean;
  defaultPlayer?: 'builtin_auto' | 'builtin_exoplayer' | 'builtin_vlc' | 'external_app';
  openSubtitlesApiKey?: string;
  interfaceLayout?: AppInterfaceLayout;
}

export interface CustomGroup {
  id: string;
  name: string;
  itemIds: string[];
}

export interface PlaylistModification {
  hiddenCategoryIds: string[];
  pinnedCategoryIds: string[];
  categoryOrder: string[];
  hiddenChannelIds: string[];
  customGroups: CustomGroup[];
}

