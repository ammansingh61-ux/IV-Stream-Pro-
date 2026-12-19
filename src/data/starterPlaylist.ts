import type { CategoryItem, FeaturedItem, MediaItem, PlaylistProfile } from '../types/iptv';

// Pure Bring-Your-Own-Playlist (BYOP) defaults — zero preloaded demo streams or channels.
export const STARTER_PLAYLIST_ID = 'no-playlist';

export const FEATURED_CAROUSEL_ITEMS: FeaturedItem[] = [];

export const STARTER_CATEGORIES: CategoryItem[] = [];

export const STARTER_MEDIA_ITEMS: MediaItem[] = [];

export const STARTER_PLAYLIST: PlaylistProfile = {
  id: STARTER_PLAYLIST_ID,
  name: 'No Playlist Added',
  sourceType: 'starter',
  useProxy: false,
  lastSynced: 0,
  categories: [],
  counts: {
    live: 0,
    movie: 0,
    series: 0,
    sports: 0,
  },
};
