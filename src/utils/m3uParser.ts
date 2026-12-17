import type { CategoryItem, MediaItem, MediaSection } from '../types/iptv';

const SPORTS_KEYWORDS = [
  'sport',
  'sports',
  'football',
  'soccer',
  'nba',
  'nfl',
  'nhl',
  'mlb',
  'ufc',
  'mma',
  'boxing',
  'f1',
  'formula 1',
  'motorsport',
  'cricket',
  'tennis',
  'golf',
  'ppv',
  'bein',
  'espn',
  'dazn',
  'sky sports',
  'tnt sports',
  'eurosport',
  'premier league',
  'champions league',
];

const MOVIE_KEYWORDS = [
  'vod',
  'movie',
  'movies',
  'cinema',
  'film',
  'films',
  '4k uhd',
  'uhd movies',
  'netflix',
  'disney',
  'hbo',
  'box office',
];

const SERIES_KEYWORDS = [
  'series',
  'tv show',
  'tv shows',
  'episodes',
  'seasons',
  'anime',
  'kdrama',
  'sitcom',
];

export function detectIsSports(name: string, group: string): boolean {
  const combined = `${name} ${group}`.toLowerCase();
  return SPORTS_KEYWORDS.some((kw) => combined.includes(kw));
}

function classifyMediaType(url: string, name: string, group: string): MediaSection {
  const lowerUrl = url.toLowerCase();
  const lowerGroup = group.toLowerCase();
  const lowerName = name.toLowerCase();

  if (lowerUrl.includes('/series/') || /s\d{1,2}\s*e\d{1,2}/i.test(lowerName)) {
    return 'series';
  }
  if (lowerUrl.includes('/movie/') || /\.(mp4|mkv|avi|mov|m4v)(\?|$)/i.test(lowerUrl)) {
    return 'movie';
  }
  if (SERIES_KEYWORDS.some((kw) => lowerGroup.includes(kw))) {
    return 'series';
  }
  if (MOVIE_KEYWORDS.some((kw) => lowerGroup.includes(kw))) {
    return 'movie';
  }
  return 'live';
}

function extractAttr(line: string, attr: string): string | undefined {
  const regex = new RegExp(`${attr}\\s*=\\s*"([^"]*)"`, 'i');
  const match = line.match(regex);
  if (match && match[1]) return match[1].trim();

  const singleQuoteRegex = new RegExp(`${attr}\\s*=\\s*'([^']*)'`, 'i');
  const sqMatch = line.match(singleQuoteRegex);
  return sqMatch && sqMatch[1] ? sqMatch[1].trim() : undefined;
}

function sanitizeId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'uncategorized';
}

export interface ParsedM3UResult {
  items: MediaItem[];
  categories: CategoryItem[];
  counts: {
    live: number;
    movie: number;
    series: number;
    sports: number;
  };
}

export function parseM3UContent(content: string, playlistId: string): ParsedM3UResult {
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const items: MediaItem[] = [];
  const categoryMap = new Map<string, CategoryItem>();

  let currentExtInf: string | null = null;
  let currentGroupOverride: string | null = null;
  let channelIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      currentGroupOverride = null;
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      currentGroupOverride = line.slice('#EXTGRP:'.length).trim();
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Stream URL line
    if (/^https?:\/\//i.test(line) || line.startsWith('/')) {
      channelIdx += 1;
      const info = currentExtInf || '';
      const commaIdx = info.lastIndexOf(',');
      const rawTitle = commaIdx !== -1 ? info.slice(commaIdx + 1).trim() : '';

      const tvgId = extractAttr(info, 'tvg-id');
      const tvgName = extractAttr(info, 'tvg-name');
      const tvgLogo = extractAttr(info, 'tvg-logo');
      const groupTitle =
        currentGroupOverride || extractAttr(info, 'group-title') || 'Uncategorized';

      const displayName = rawTitle || tvgName || `Channel ${channelIdx}`;
      const mediaType = classifyMediaType(line, displayName, groupTitle);
      const isSports = detectIsSports(displayName, groupTitle);

      const categoryKey = `${mediaType}:${sanitizeId(groupTitle)}`;
      const existingCat = categoryMap.get(categoryKey);
      if (existingCat) {
        existingCat.count += 1;
        if (isSports) existingCat.isSports = true;
      } else {
        categoryMap.set(categoryKey, {
          id: categoryKey,
          name: groupTitle,
          type: mediaType,
          count: 1,
          isSports,
        });
      }

      const yearMatch = displayName.match(/\b(19\d{2}|20\d{2})\b/);
      const extMatch = line.match(/\.([a-z0-9]{2,5})(\?|$)/i);

      items.push({
        id: `${playlistId}-${mediaType}-${channelIdx}`,
        playlistId,
        type: mediaType,
        name: displayName,
        streamUrl: line,
        channelNumber: channelIdx,
        logo: tvgLogo,
        categoryId: categoryKey,
        categoryName: groupTitle,
        isSports,
        tvgId,
        epgChannelId: tvgId,
        year: yearMatch ? yearMatch[1] : undefined,
        containerExtension: extMatch ? extMatch[1].toLowerCase() : undefined,
      });

      currentExtInf = null;
      currentGroupOverride = null;
    }
  }

  const categories = Array.from(categoryMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  let live = 0;
  let movie = 0;
  let series = 0;
  let sports = 0;
  for (const item of items) {
    if (item.type === 'live') live += 1;
    else if (item.type === 'movie') movie += 1;
    else if (item.type === 'series') series += 1;
    if (item.isSports) sports += 1;
  }

  return {
    items,
    categories,
    counts: { live, movie, series, sports },
  };
}

export async function parseM3UContentAsync(
  content: string,
  playlistId: string,
  onProgress?: (percent: number, parsedCount: number) => void,
  signal?: AbortSignal
): Promise<ParsedM3UResult> {
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const totalLines = Math.max(lines.length, 1);
  const items: MediaItem[] = [];
  const categoryMap = new Map<string, CategoryItem>();

  let currentExtInf: string | null = null;
  let currentGroupOverride: string | null = null;
  let channelIdx = 0;
  const CHUNK_SIZE = 1500;
  let lastReportedPct = -1;

  for (let i = 0; i < lines.length; i++) {
    if (i > 0 && i % CHUNK_SIZE === 0) {
      if (signal?.aborted) {
        throw new DOMException('Request cancelled', 'AbortError');
      }
      const pct = Math.min(99, Math.round((i / totalLines) * 100));
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        onProgress?.(pct, channelIdx);
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }

    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      currentGroupOverride = null;
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      currentGroupOverride = line.slice('#EXTGRP:'.length).trim();
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (/^https?:\/\//i.test(line) || line.startsWith('/')) {
      channelIdx += 1;
      const info = currentExtInf || '';
      const commaIdx = info.lastIndexOf(',');
      const rawTitle = commaIdx !== -1 ? info.slice(commaIdx + 1).trim() : '';

      const tvgId = extractAttr(info, 'tvg-id');
      const tvgName = extractAttr(info, 'tvg-name');
      const tvgLogo = extractAttr(info, 'tvg-logo');
      const groupTitle =
        currentGroupOverride || extractAttr(info, 'group-title') || 'Uncategorized';

      const displayName = rawTitle || tvgName || `Channel ${channelIdx}`;
      const mediaType = classifyMediaType(line, displayName, groupTitle);
      const isSports = detectIsSports(displayName, groupTitle);

      const categoryKey = `${mediaType}:${sanitizeId(groupTitle)}`;
      const existingCat = categoryMap.get(categoryKey);
      if (existingCat) {
        existingCat.count += 1;
        if (isSports) existingCat.isSports = true;
      } else {
        categoryMap.set(categoryKey, {
          id: categoryKey,
          name: groupTitle,
          type: mediaType,
          count: 1,
          isSports,
        });
      }

      const yearMatch = displayName.match(/\b(19\d{2}|20\d{2})\b/);
      const extMatch = line.match(/\.([a-z0-9]{2,5})(\?|$)/i);

      items.push({
        id: `${playlistId}-${mediaType}-${channelIdx}`,
        playlistId,
        type: mediaType,
        name: displayName,
        streamUrl: line,
        channelNumber: channelIdx,
        logo: tvgLogo,
        categoryId: categoryKey,
        categoryName: groupTitle,
        isSports,
        tvgId,
        epgChannelId: tvgId,
        year: yearMatch ? yearMatch[1] : undefined,
        containerExtension: extMatch ? extMatch[1].toLowerCase() : undefined,
      });

      currentExtInf = null;
      currentGroupOverride = null;
    }
  }

  onProgress?.(100, channelIdx);

  const categories = Array.from(categoryMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  let live = 0;
  let movie = 0;
  let series = 0;
  let sports = 0;
  for (const item of items) {
    if (item.type === 'live') live += 1;
    else if (item.type === 'movie') movie += 1;
    else if (item.type === 'series') series += 1;
    if (item.isSports) sports += 1;
  }

  return {
    items,
    categories,
    counts: { live, movie, series, sports },
  };
}

export function launchExternalVlc(streamUrl: string) {
  let rawUrl = streamUrl;
  if (streamUrl.includes('url=')) {
    try {
      const u = new URL(streamUrl, window.location.origin);
      const target = u.searchParams.get('url');
      if (target) rawUrl = decodeURIComponent(target);
    } catch {
      // ignore
    }
  }

  const cleanUrl = rawUrl.replace(/^https?:\/\//i, '');
  const scheme = rawUrl.toLowerCase().startsWith('https') ? 'https' : 'http';
  const intentUri = `intent://${cleanUrl}#Intent;scheme=${scheme};type=video/*;package=org.videolan.vlc;end`;
  const vlcUri = `vlc://${rawUrl}`;

  const isAndroid = /android|firetv|silk/i.test(navigator.userAgent);
  if (isAndroid) {
    window.location.href = intentUri;
    setTimeout(() => {
      window.location.href = vlcUri;
    }, 400);
  } else {
    try {
      window.location.href = vlcUri;
      setTimeout(() => {
        window.open(rawUrl, '_blank');
      }, 500);
    } catch {
      window.open(rawUrl, '_blank');
    }
  }
}

