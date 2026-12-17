import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { logDiagnostic } from './diagnosticService';

export interface OnlineSubtitleResult {
  id: string;
  url: string;
  lang: string;
  fileName: string;
  releaseName: string;
  openSubtitlesFileId?: number;
  source?: 'opensubtitles-rest' | 'opensubtitles-public' | 'subdl';
}

export interface OnlineSubtitleSearchResponse {
  imdbId: string | null;
  matchedTitle: string;
  matchedYear: string;
  subtitles: OnlineSubtitleResult[];
}

const ISO3_TO_ISO2: Record<string, string> = {
  eng: 'en',
  hin: 'hi',
  pan: 'pa',
  tel: 'te',
  tam: 'ta',
  spa: 'es',
  fre: 'fr',
  fra: 'fr',
  ara: 'ar',
  ger: 'de',
  deu: 'de',
  por: 'pt',
  ita: 'it',
  tur: 'tr',
  rus: 'ru',
  jpn: 'ja',
  kor: 'ko',
  chi: 'zh',
  zho: 'zh',
};

const ISO2_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_ISO2).map(([k, v]) => [v, k])
);

function normalizeLangCode(raw?: string): string {
  const clean = (raw || 'eng').trim().toLowerCase();
  return ISO2_TO_ISO3[clean] || clean;
}

function toIso2(lang: string): string {
  const clean = lang.trim().toLowerCase();
  if (clean === 'all') return '';
  return ISO3_TO_ISO2[clean] || (clean.length === 2 ? clean : clean.slice(0, 2));
}

function cleanTitleQuery(rawQuery: string): string {
  return rawQuery
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(\d{4}\)/g, ' ')
    .replace(/S\d{1,2}\s*E\d{1,2}/gi, ' ')
    .replace(/\|.*$/, '')
    .replace(/[^a-zA-Z0-9\s:'&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function nativeGetJson<T>(
  url: string,
  headers: Record<string, string> = {}
): Promise<T | null> {
  try {
    const res = await CapacitorHttp.get({
      url,
      connectTimeout: 12000,
      readTimeout: 15000,
      headers: {
        'User-Agent': 'NexaPlay v1.0',
        Accept: 'application/json, text/plain, */*',
        ...headers,
      },
    });
    if (res.status >= 400) {
      logDiagnostic('warn', 'subtitle', `HTTP ${res.status} for ${url}`);
      return null;
    }
    if (typeof res.data === 'string') {
      const trimmed = res.data.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('<')) {
        logDiagnostic('warn', 'subtitle', `HTML returned instead of JSON (HTTP ${res.status}) for ${url}`);
        return null;
      }
      return JSON.parse(trimmed) as T;
    }
    return (res.data as T) ?? null;
  } catch (err) {
    logDiagnostic(
      'error',
      'subtitle',
      `CapacitorHttp subtitle request failed for ${url}`,
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

async function resolveImdbMatchNative(
  rawQuery: string,
  mediaType: 'movie' | 'series'
): Promise<{ imdbId: string | null; matchedTitle: string; matchedYear: string }> {
  if (/^tt\d{5,}$/i.test(rawQuery.trim())) {
    return {
      imdbId: rawQuery.trim().toLowerCase(),
      matchedTitle: rawQuery.trim(),
      matchedYear: '',
    };
  }

  const cleaned = cleanTitleQuery(rawQuery);
  const searchTerm = (cleaned || rawQuery).toLowerCase();
  const firstCharMatch = searchTerm.match(/[a-z0-9]/);
  const firstChar = firstCharMatch ? firstCharMatch[0] : 'a';
  const slug = encodeURIComponent(searchTerm.replace(/\s+/g, '_'));
  const imdbUrl = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${slug}.json`;

  const imdbData = await nativeGetJson<{
    d?: Array<{ id?: string; l?: string; qid?: string; y?: number }>;
  }>(imdbUrl);

  const candidates = (imdbData?.d || []).filter((c) => c.id?.startsWith('tt'));
  const preferred =
    mediaType === 'series'
      ? candidates.find((c) => c.qid === 'tvSeries' || c.qid === 'tvMiniSeries') ||
        candidates[0]
      : candidates.find((c) => c.qid === 'movie' || c.qid === 'feature') || candidates[0];

  if (!preferred?.id) {
    return { imdbId: null, matchedTitle: cleaned || rawQuery, matchedYear: '' };
  }

  return {
    imdbId: preferred.id,
    matchedTitle: preferred.l || cleaned || rawQuery,
    matchedYear: preferred.y ? String(preferred.y) : '',
  };
}

export async function searchOnlineSubtitles(params: {
  query: string;
  type: 'movie' | 'series';
  season?: string;
  episode?: string;
  lang: string;
  apiKey?: string;
}): Promise<OnlineSubtitleSearchResponse> {
  const rawQuery = params.query.trim();
  const mediaType = params.type === 'series' ? 'series' : 'movie';
  const langFilter = (params.lang || 'all').trim().toLowerCase();

  if (!rawQuery) {
    throw new Error('Search query is required.');
  }

  if (!Capacitor.isNativePlatform()) {
    const qs = new URLSearchParams({
      q: rawQuery,
      type: mediaType,
      lang: langFilter,
    });
    if (mediaType === 'series') {
      qs.set('season', params.season || '1');
      qs.set('episode', params.episode || '1');
    }
    const res = await fetch(`/api/subtitles/search?${qs.toString()}`);
    const text = await res.text();
    if (text.trim().startsWith('<')) {
      throw new Error(`Subtitle search returned HTML (HTTP ${res.status}).`);
    }
    const data = JSON.parse(text) as OnlineSubtitleSearchResponse & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Subtitle search failed.');
    }
    return {
      imdbId: data.imdbId ?? null,
      matchedTitle: data.matchedTitle || rawQuery,
      matchedYear: data.matchedYear || '',
      subtitles: Array.isArray(data.subtitles) ? data.subtitles : [],
    };
  }

  // Native APK mode: Never call relative /api/... routes.
  const results: OnlineSubtitleResult[] = [];
  const apiKey = params.apiKey?.trim();
  const cleanedQuery = cleanTitleQuery(rawQuery) || rawQuery;

  // 1. Query OpenSubtitles REST API directly via CapacitorHttp.get when API key is configured
  if (apiKey) {
    const osRestParams = new URLSearchParams({
      query: cleanedQuery,
      type: mediaType === 'series' ? 'episode' : 'movie',
    });
    if (/^tt\d{5,}$/i.test(rawQuery)) {
      osRestParams.set('imdb_id', rawQuery.replace(/^tt/i, ''));
      osRestParams.delete('query');
    }
    const iso2 = toIso2(langFilter);
    if (iso2) osRestParams.set('languages', iso2);
    if (mediaType === 'series' && params.season && params.episode) {
      osRestParams.set('season_number', String(Number(params.season) || 1));
      osRestParams.set('episode_number', String(Number(params.episode) || 1));
    }

    const osRestData = await nativeGetJson<{
      data?: Array<{
        id?: string;
        attributes?: {
          language?: string;
          release?: string;
          files?: Array<{ file_id?: number; file_name?: string }>;
        };
      }>;
    }>(`https://api.opensubtitles.com/api/v1/subtitles?${osRestParams.toString()}`, {
      'Api-Key': apiKey,
      'X-User-Agent': 'NexaPlay v1.0',
    });

    for (const row of osRestData?.data || []) {
      const attrs = row.attributes;
      const file = attrs?.files?.[0];
      if (!file?.file_id) continue;
      results.push({
        id: `osrest-${row.id || file.file_id}`,
        url: `https://api.opensubtitles.com/api/v1/download?file_id=${file.file_id}`,
        lang: normalizeLangCode(attrs?.language),
        fileName: file.file_name || attrs?.release || `Subtitle #${file.file_id}`,
        releaseName: attrs?.release || '',
        openSubtitlesFileId: file.file_id,
        source: 'opensubtitles-rest',
      });
    }
  }

  // 2. Public fallback: IMDb match + OpenSubtitles public catalog (no API key required)
  const imdbMatch = await resolveImdbMatchNative(rawQuery, mediaType);
  if (results.length === 0 && imdbMatch.imdbId) {
    const subPathId =
      mediaType === 'series' && params.season && params.episode
        ? `${imdbMatch.imdbId}:${Number(params.season) || 1}:${Number(params.episode) || 1}`
        : imdbMatch.imdbId;

    const osPublicUrl = `https://opensubtitles-v3.strem.io/subtitles/${mediaType}/${encodeURIComponent(
      subPathId
    )}.json`;
    const osPublic = await nativeGetJson<{
      subtitles?: Array<{
        id?: string;
        url?: string;
        lang?: string;
        subtitleFileName?: string;
        movieReleaseName?: string;
        releaseFormat?: string;
      }>;
    }>(osPublicUrl);

    for (let idx = 0; idx < (osPublic?.subtitles || []).length; idx++) {
      const s = osPublic!.subtitles![idx];
      if (!s.url) continue;
      const normLang = normalizeLangCode(s.lang);
      if (langFilter && langFilter !== 'all' && normLang !== langFilter) continue;
      results.push({
        id: String(s.id || `ospub-${idx}`),
        url: String(s.url),
        lang: normLang,
        fileName: String(
          s.subtitleFileName || s.movieReleaseName || `Subtitle #${idx + 1}`
        ),
        releaseName: String(s.movieReleaseName || s.releaseFormat || ''),
        source: 'opensubtitles-public',
      });
    }
  }

  // 3. Secondary fallback: SubDL public endpoint if previous sources returned no results
  if (results.length === 0) {
    const subdlParams = new URLSearchParams({
      film_name: cleanedQuery,
      type: mediaType === 'series' ? 'tv' : 'movie',
      subs_per_page: '30',
    });
    if (imdbMatch.imdbId) subdlParams.set('imdb_id', imdbMatch.imdbId);
    const iso2 = toIso2(langFilter);
    if (iso2) subdlParams.set('languages', iso2.toUpperCase());
    if (mediaType === 'series' && params.season && params.episode) {
      subdlParams.set('season_number', String(Number(params.season) || 1));
      subdlParams.set('episode_number', String(Number(params.episode) || 1));
    }

    const subdlData = await nativeGetJson<{
      subtitles?: Array<{
        release_name?: string;
        name?: string;
        lang?: string;
        url?: string;
      }>;
    }>(`https://api.subdl.com/api/v1/subtitles?${subdlParams.toString()}`);

    for (let idx = 0; idx < (subdlData?.subtitles || []).length; idx++) {
      const s = subdlData!.subtitles![idx];
      if (!s.url) continue;
      const fullUrl = s.url.startsWith('http') ? s.url : `https://dl.subdl.com${s.url}`;
      const normLang = normalizeLangCode(s.lang);
      if (langFilter && langFilter !== 'all' && normLang !== langFilter) continue;
      results.push({
        id: `subdl-${idx}`,
        url: fullUrl,
        lang: normLang,
        fileName: String(s.name || s.release_name || `Subtitle #${idx + 1}`),
        releaseName: String(s.release_name || ''),
        source: 'subdl',
      });
    }
  }

  return {
    imdbId: imdbMatch.imdbId,
    matchedTitle: imdbMatch.matchedTitle,
    matchedYear: imdbMatch.matchedYear,
    subtitles: results.slice(0, 40),
  };
}

export async function loadOnlineSubtitleText(
  sub: OnlineSubtitleResult,
  apiKey?: string
): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const res = await fetch(`/api/subtitles/load?url=${encodeURIComponent(sub.url)}`);
    if (!res.ok) {
      logDiagnostic('error', 'subtitle', `Web subtitle load failed (HTTP ${res.status}) for ${sub.url}`);
      throw new Error('Could not download subtitle file.');
    }
    const text = await res.text();
    if (text.trim().startsWith('<')) {
      logDiagnostic('error', 'subtitle', `Web subtitle load returned HTML for ${sub.url}`);
      throw new Error('Subtitle server returned HTML instead of subtitle text.');
    }
    return text;
  }

  let downloadUrl = sub.url;

  if (sub.openSubtitlesFileId && apiKey?.trim()) {
    const dlRes = await CapacitorHttp.post({
      url: 'https://api.opensubtitles.com/api/v1/download',
      connectTimeout: 12000,
      readTimeout: 15000,
      headers: {
        'Api-Key': apiKey.trim(),
        'User-Agent': 'NexaPlay v1.0',
        'X-User-Agent': 'NexaPlay v1.0',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      data: { file_id: sub.openSubtitlesFileId },
    });
    if (dlRes.status >= 400) {
      logDiagnostic('error', 'subtitle', `OpenSubtitles download failed (HTTP ${dlRes.status})`);
      throw new Error(`OpenSubtitles download failed (HTTP ${dlRes.status}).`);
    }
    const dlJson =
      typeof dlRes.data === 'string'
        ? (JSON.parse(dlRes.data) as { link?: string })
        : (dlRes.data as { link?: string });
    if (!dlJson?.link) {
      logDiagnostic('error', 'subtitle', 'OpenSubtitles returned empty download link');
      throw new Error('OpenSubtitles did not return a download link.');
    }
    downloadUrl = dlJson.link;
  }

  const fileRes = await CapacitorHttp.get({
    url: downloadUrl,
    connectTimeout: 12000,
    readTimeout: 20000,
    headers: {
      'User-Agent': 'NexaPlay v1.0',
      Accept: '*/*',
    },
    responseType: 'text',
  });

  if (fileRes.status >= 400) {
    logDiagnostic('error', 'subtitle', `Subtitle download HTTP ${fileRes.status} for ${downloadUrl}`);
    throw new Error(`Could not download subtitle file (HTTP ${fileRes.status}).`);
  }

  const text =
    typeof fileRes.data === 'string'
      ? fileRes.data
      : JSON.stringify(fileRes.data ?? '');
  if (text.trim().startsWith('<')) {
    logDiagnostic('error', 'subtitle', `Subtitle download returned HTML instead of text for ${downloadUrl}`);
    throw new Error('Subtitle link returned HTML instead of .srt/.vtt text.');
  }
  return text;
}
