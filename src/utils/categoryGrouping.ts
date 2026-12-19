import type {
  CategoryItem,
  CustomGroup,
  MediaItem,
  MediaSection,
  NavTab,
} from '../types/iptv';

export interface GroupedCategoryMeta {
  id: string;
  name: string;
  count: number;
  isPinned?: boolean;
  isCustom?: boolean;
  isSports?: boolean;
}

export interface CategoryGroupingResult {
  normalizedItems: MediaItem[];
  categories: CategoryItem[];
  groupedItemsMap: Map<string, MediaItem[]>;
  allCount: number;
  favoritesCount: number;
}

const GENERIC_CATEGORY_NAMES = new Set([
  '',
  'uncategorized',
  'live tv',
  'live',
  'movies',
  'movie',
  'series',
  'tv shows',
  'vod',
  'unknown',
  'none',
]);

const AUTO_FOLDER_RULES: Array<{ name: string; keywords: string[] }> = [
  {
    name: 'Sports',
    keywords: [
      'sport',
      'football',
      'soccer',
      'nba',
      'nfl',
      'nhl',
      'mlb',
      'ufc',
      'mma',
      'boxing',
      'formula',
      'f1',
      'motorsport',
      'grand prix',
      'racing',
      'cricket',
      'tennis',
      'golf',
      'espn',
      'bein',
      'dazn',
      'arena',
      'match',
    ],
  },
  {
    name: 'News',
    keywords: [
      'news',
      'bbc',
      'cnn',
      'dw ',
      'dw english',
      'al jazeera',
      'bloomberg',
      'cnbc',
      'euronews',
      'sky news',
      'nasa',
      'weather',
      'documentary',
      'science',
      'public',
    ],
  },
  {
    name: 'Action',
    keywords: [
      'action',
      'war',
      'heist',
      'spy',
      'thriller',
      'mission',
      'combat',
      'steel',
      'strike',
      'escape',
      'chase',
    ],
  },
  {
    name: 'Sci-Fi',
    keywords: [
      'sci-fi',
      'scifi',
      'space',
      'orbital',
      'galaxy',
      'star',
      'cyber',
      'alien',
      'future',
      'station',
      'robot',
    ],
  },
  {
    name: 'Drama',
    keywords: [
      'drama',
      'crime',
      'noir',
      'mystery',
      'ledger',
      'ridge',
      'story',
      'family',
      'chronicles',
    ],
  },
  {
    name: 'Entertainment',
    keywords: [
      'comedy',
      'music',
      'kids',
      'animation',
      'anime',
      'cinema',
      'entertainment',
      'show',
    ],
  },
];

function slugifyFolder(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'general'
  );
}

function classifySmartDefaultFolder(item: MediaItem): string {
  const haystack = `${item.name || ''} ${item.genre || ''} ${item.plot || ''}`.toLowerCase();
  for (const rule of AUTO_FOLDER_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.name;
    }
  }
  return 'General';
}

function stripSectionPrefix(rawId?: string): string {
  if (!rawId) return '';
  return rawId.replace(/^(live|movie|series):/i, '').trim();
}

export function groupItemsByCategory(params: {
  items: MediaItem[];
  playlistCategories: CategoryItem[];
  mode: Exclude<NavTab, 'home'>;
  favorites: Set<string>;
  hiddenCategorySet?: Set<string>;
  hiddenChannelSet?: Set<string>;
  pinnedCategorySet?: Set<string>;
  categoryOrder?: string[];
  customGroups?: CustomGroup[];
}): CategoryGroupingResult {
  const {
    items,
    playlistCategories,
    mode,
    favorites,
    hiddenCategorySet = new Set<string>(),
    hiddenChannelSet = new Set<string>(),
    pinnedCategorySet = new Set<string>(),
    categoryOrder = [],
    customGroups = [],
  } = params;

  const targetType: MediaSection | null =
    mode === 'live'
      ? 'live'
      : mode === 'movies'
        ? 'movie'
        : mode === 'series'
          ? 'series'
          : null;

  // Build quick lookup from playlist categories (by full ID and raw suffix ID)
  const catByFullId = new Map<string, CategoryItem>();
  const catByRawId = new Map<string, CategoryItem>();
  for (const cat of playlistCategories) {
    if (targetType && cat.type !== targetType) continue;
    if (hiddenCategorySet.has(cat.id)) continue;
    catByFullId.set(cat.id, cat);
    const raw = stripSectionPrefix(cat.id);
    if (raw) {
      catByRawId.set(`${cat.type}:${raw}`, cat);
      if (!catByRawId.has(raw)) catByRawId.set(raw, cat);
    }
  }

  // Filter items belonging to this mode
  const filteredBase = items.filter((item) => {
    if (hiddenChannelSet.has(item.id)) return false;
    if (hiddenCategorySet.has(item.categoryId)) return false;
    if (mode === 'live') return item.type === 'live';
    if (mode === 'movies') return item.type === 'movie';
    if (mode === 'series') return item.type === 'series';
    if (mode === 'sports') return item.isSports;
    return true;
  });

  const resolvedCategoryMap = new Map<string, CategoryItem>();
  const groupedItemsMap = new Map<string, MediaItem[]>();

  // Seed with known playlist categories (important for Xtream lazy-loaded Movie categories)
  for (const cat of playlistCategories) {
    if (targetType && cat.type !== targetType) continue;
    if (mode === 'sports' && !cat.isSports) continue;
    if (hiddenCategorySet.has(cat.id)) continue;
    resolvedCategoryMap.set(cat.id, { ...cat, count: 0 });
  }

  const normalizedItems: MediaItem[] = [];
  const itemCountsByCat = new Map<string, number>();

  for (const item of filteredBase) {
    const rawCatId = stripSectionPrefix(item.categoryId);
    const matchedCat =
      catByFullId.get(item.categoryId) ||
      catByRawId.get(`${item.type}:${rawCatId}`) ||
      catByRawId.get(rawCatId);

    const candidateGroup = (
      (item as MediaItem & { group?: string }).group ||
      item.categoryName ||
      ''
    ).trim();

    let resolvedId: string;
    let resolvedName: string;

    if (matchedCat && !GENERIC_CATEGORY_NAMES.has(matchedCat.name.toLowerCase())) {
      resolvedId = matchedCat.id;
      resolvedName = matchedCat.name;
    } else if (!GENERIC_CATEGORY_NAMES.has(candidateGroup.toLowerCase())) {
      resolvedId =
        item.categoryId && rawCatId && rawCatId !== 'uncategorized'
          ? item.categoryId
          : `${item.type}:${slugifyFolder(candidateGroup)}`;
      resolvedName = candidateGroup;
    } else if (
      rawCatId &&
      rawCatId.toLowerCase() !== 'uncategorized' &&
      rawCatId.toLowerCase() !== 'general' &&
      rawCatId.toLowerCase() !== 'all'
    ) {
      resolvedId = item.categoryId.includes(':') ? item.categoryId : `${item.type}:${rawCatId}`;
      resolvedName = `Category ${rawCatId}`;
    } else {
      const folderName = classifySmartDefaultFolder(item);
      resolvedId = `${item.type}:auto-${slugifyFolder(folderName)}`;
      resolvedName = folderName;
    }

    const normalizedItem: MediaItem =
      item.categoryId === resolvedId && item.categoryName === resolvedName
        ? item
        : {
            ...item,
            categoryId: resolvedId,
            categoryName: resolvedName,
          };

    normalizedItems.push(normalizedItem);
    itemCountsByCat.set(resolvedId, (itemCountsByCat.get(resolvedId) || 0) + 1);

    const list = groupedItemsMap.get(resolvedId);
    if (list) {
      list.push(normalizedItem);
    } else {
      groupedItemsMap.set(resolvedId, [normalizedItem]);
    }

    if (!resolvedCategoryMap.has(resolvedId)) {
      resolvedCategoryMap.set(resolvedId, {
        id: resolvedId,
        name: resolvedName,
        type: item.type,
        count: 0,
        isSports: item.isSports || resolvedName.toLowerCase() === 'sports',
      });
    }
  }

  // Reconcile counts: use live counted items when > 0, else retain server-provided count if any
  const mergedCategories: CategoryItem[] = [];
  for (const cat of resolvedCategoryMap.values()) {
    const counted = itemCountsByCat.get(cat.id) || 0;
    const orig = catByFullId.get(cat.id);
    const displayCount = counted > 0 ? counted : orig?.count || 0;
    // Skip empty leftover placeholder categories unless they are Xtream movie categories awaiting sync
    if (displayCount === 0 && counted === 0 && mode !== 'movies') {
      continue;
    }
    mergedCategories.push({
      ...cat,
      count: displayCount,
    });
  }

  const orderIdx = new Map<string, number>();
  categoryOrder.forEach((id, idx) => orderIdx.set(id, idx));

  mergedCategories.sort((a, b) => {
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

  const finalCategories: CategoryItem[] =
    mode === 'live' && customGroups.length > 0
      ? [
          ...customGroups.map((g) => ({
            id: g.id,
            name: g.name,
            type: 'live' as const,
            count: g.itemIds.filter((id) => !hiddenChannelSet.has(id)).length,
            isSports: false,
          })),
          ...mergedCategories,
        ]
      : mergedCategories;

  let favoritesCount = 0;
  for (const item of normalizedItems) {
    if (favorites.has(item.id)) favoritesCount += 1;
  }

  return {
    normalizedItems,
    categories: finalCategories,
    groupedItemsMap,
    allCount: normalizedItems.length,
    favoritesCount,
  };
}

/**
 * Rebuilds organized Live TV, Movie, and Series categories from saved MediaItems
 * using categoryName / group-title / categoryId (with smart folder fallback for
 * uncategorized entries) while preserving any valid existing category metadata.
 */
export function rebuildCategoriesFromItems(
  items: MediaItem[],
  existingCategories: CategoryItem[] = []
): CategoryItem[] {
  if (items.length === 0) return existingCategories;

  const existingById = new Map<string, CategoryItem>();
  const existingByRawId = new Map<string, CategoryItem>();

  for (const cat of existingCategories) {
    if (!cat || !cat.id) continue;
    existingById.set(cat.id, cat);
    const raw = stripSectionPrefix(cat.id);
    if (raw) {
      existingByRawId.set(`${cat.type}:${raw}`, cat);
      if (!existingByRawId.has(raw)) existingByRawId.set(raw, cat);
    }
  }

  const rebuiltMap = new Map<string, CategoryItem>();

  // Keep existing named categories (preserves lazy-loaded Xtream movie folders)
  for (const cat of existingCategories) {
    if (!cat || !cat.id || !cat.name) continue;
    if (GENERIC_CATEGORY_NAMES.has(cat.name.trim().toLowerCase())) continue;
    rebuiltMap.set(cat.id, { ...cat, count: 0 });
  }

  for (const item of items) {
    const rawCatId = stripSectionPrefix(item.categoryId);
    const matched =
      existingById.get(item.categoryId) ||
      existingByRawId.get(`${item.type}:${rawCatId}`) ||
      existingByRawId.get(rawCatId);

    const extItem = item as MediaItem & {
      group?: string;
      groupTitle?: string;
      category_name?: string;
    };
    const candidateGroup = (
      extItem.category_name ||
      extItem.groupTitle ||
      extItem.group ||
      item.categoryName ||
      ''
    ).trim();

    let resolvedId: string;
    let resolvedName: string;

    if (matched && !GENERIC_CATEGORY_NAMES.has(matched.name.trim().toLowerCase())) {
      resolvedId = matched.id;
      resolvedName = matched.name.trim();
    } else if (!GENERIC_CATEGORY_NAMES.has(candidateGroup.toLowerCase())) {
      resolvedId =
        item.categoryId && rawCatId && rawCatId.toLowerCase() !== 'uncategorized'
          ? item.categoryId.includes(':')
            ? item.categoryId
            : `${item.type}:${rawCatId}`
          : `${item.type}:${slugifyFolder(candidateGroup)}`;
      resolvedName = candidateGroup;
    } else if (
      rawCatId &&
      rawCatId.toLowerCase() !== 'uncategorized' &&
      rawCatId.toLowerCase() !== 'general' &&
      rawCatId.toLowerCase() !== 'all'
    ) {
      resolvedId = item.categoryId.includes(':') ? item.categoryId : `${item.type}:${rawCatId}`;
      resolvedName = `Category ${rawCatId}`;
    } else {
      const folderName = classifySmartDefaultFolder(item);
      resolvedId = `${item.type}:auto-${slugifyFolder(folderName)}`;
      resolvedName = folderName;
    }

    const existingEntry = rebuiltMap.get(resolvedId);
    const isSports =
      Boolean(item.isSports) ||
      Boolean(existingEntry?.isSports) ||
      resolvedName.toLowerCase().includes('sport');

    if (existingEntry) {
      existingEntry.count += 1;
      if (isSports) existingEntry.isSports = true;
    } else {
      rebuiltMap.set(resolvedId, {
        id: resolvedId,
        name: resolvedName,
        type: item.type,
        count: 1,
        isSports,
      });
    }
  }

  // Keep categories with items OR existing Xtream movie categories awaiting lazy sync
  const result: CategoryItem[] = [];
  for (const cat of rebuiltMap.values()) {
    const orig = existingById.get(cat.id);
    if (cat.count > 0) {
      result.push(cat);
    } else if (cat.type === 'movie' && orig) {
      result.push({ ...cat, count: orig.count || 0 });
    }
  }

  const sectionRank: Record<MediaSection, number> = {
    live: 0,
    movie: 1,
    series: 2,
  };

  result.sort((a, b) => {
    const sr = (sectionRank[a.type] ?? 3) - (sectionRank[b.type] ?? 3);
    if (sr !== 0) return sr;
    return a.name.localeCompare(b.name);
  });

  return result;
}

