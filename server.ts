import 'dotenv/config';
import { execFile, spawn } from 'child_process';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import { parseM3UContent } from './src/utils/m3uParser.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const PLAYER_USER_AGENT = 'VLC/3.0.18 LibVLC/3.0.18';

function validateExternalUrl(rawUrl: string): URL | null {
  try {
    const trimmed = rawUrl.trim();
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata endpoint
    if (host === '169.254.169.254' || host === 'metadata.google.internal') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeXtreamBase(rawUrl: string): string | null {
  const parsed = validateExternalUrl(rawUrl);
  if (!parsed) return null;
  // Strip trailing /player_api.php or slashes
  let base = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  base = base.replace(/\/player_api\.php$/i, '').replace(/\/+$/, '');
  return base;
}

const ALLOWED_XTREAM_ACTIONS = new Set([
  'get_live_categories',
  'get_live_streams',
  'get_vod_categories',
  'get_vod_streams',
  'get_series_categories',
  'get_series',
  'get_series_info',
  'get_vod_info',
  'get_short_epg',
  'get_simple_data_table',
]);

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 25000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': PLAYER_USER_AGENT,
        Accept: '*/*',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function rewriteM3u8Manifest(manifestText: string, baseUrl: string): string {
  const lines = manifestText.split(/\r?\n/);
  const rewritten = lines.map((rawLine) => {
    const line = rawLine.trim();
    if (!line) return rawLine;

    // Rewrite URI="..." inside EXT-X-KEY, EXT-X-MAP, EXT-X-MEDIA
    if (line.startsWith('#')) {
      return rawLine.replace(/URI="([^"]+)"/gi, (_m, uriValue: string) => {
        try {
          const resolved = new URL(uriValue, baseUrl).toString();
          return `URI="/api/proxy/stream?url=${encodeURIComponent(resolved)}"`;
        } catch {
          return `URI="${uriValue}"`;
        }
      });
    }

    try {
      const resolved = new URL(line, baseUrl).toString();
      return `/api/proxy/stream?url=${encodeURIComponent(resolved)}`;
    } catch {
      return rawLine;
    }
  });

  return rewritten.join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Parse M3U from remote URL or raw text
  app.post('/api/m3u/parse', async (req: Request, res: Response) => {
    try {
      const { url, content, playlistId } = req.body as {
        url?: string;
        content?: string;
        playlistId?: string;
      };

      const targetId = playlistId || `m3u-${Date.now()}`;
      let rawText = typeof content === 'string' ? content : '';

      if (url && typeof url === 'string' && !rawText) {
        const parsedUrl = validateExternalUrl(url);
        if (!parsedUrl) {
          res.status(400).json({ error: 'Invalid playlist URL. Use http:// or https://.' });
          return;
        }
        const upstream = await fetchWithTimeout(parsedUrl.toString(), {}, 30000);
        if (!upstream.ok) {
          res.status(502).json({
            error: `Playlist server returned HTTP ${upstream.status} ${upstream.statusText}`,
          });
          return;
        }
        rawText = await upstream.text();
      }

      if (!rawText || rawText.trim().length === 0) {
        res.status(400).json({ error: 'Playlist content is empty.' });
        return;
      }

      if (!rawText.includes('#EXTINF') && !rawText.includes('#EXTM3U') && !/https?:\/\//i.test(rawText)) {
        res.status(400).json({
          error: 'The provided source does not appear to be a valid M3U/M3U8 playlist.',
        });
        return;
      }

      const parsed = parseM3UContent(rawText, targetId);
      res.json({
        playlistId: targetId,
        ...parsed,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to parse M3U playlist';
      res.status(500).json({ error: message });
    }
  });

  // Authenticate Xtream Codes portal and fetch Live/VOD/Series categories
  app.post('/api/xtream/connect', async (req: Request, res: Response) => {
    try {
      const { serverUrl, username, password } = req.body as {
        serverUrl?: string;
        username?: string;
        password?: string;
      };

      if (!serverUrl || !username || !password) {
        res.status(400).json({ error: 'Server URL, username, and password are required.' });
        return;
      }

      const base = normalizeXtreamBase(serverUrl);
      if (!base) {
        res.status(400).json({ error: 'Invalid Xtream server URL.' });
        return;
      }

      const authParams = new URLSearchParams({ username, password });
      const authUrl = `${base}/player_api.php?${authParams.toString()}`;
      const authRes = await fetchWithTimeout(authUrl, {}, 20000);

      if (!authRes.ok) {
        res.status(502).json({
          error: `Xtream server responded with HTTP ${authRes.status}`,
        });
        return;
      }

      const authData = (await authRes.json()) as {
        user_info?: Record<string, unknown>;
        server_info?: Record<string, unknown>;
      };

      const userInfo = authData?.user_info;
      if (!userInfo || (userInfo.auth !== 1 && userInfo.auth !== '1' && userInfo.status !== 'Active')) {
        res.status(401).json({
          error: 'Authentication failed. Check your Xtream username, password, or server URL.',
        });
        return;
      }

      // Fetch all 3 category sets concurrently
      const fetchAction = async (action: string) => {
        try {
          const r = await fetchWithTimeout(
            `${base}/player_api.php?${authParams.toString()}&action=${action}`,
            {},
            20000
          );
          if (!r.ok) return [];
          const json = await r.json();
          return Array.isArray(json) ? json : [];
        } catch {
          return [];
        }
      };

      const [liveCategories, vodCategories, seriesCategories] = await Promise.all([
        fetchAction('get_live_categories'),
        fetchAction('get_vod_categories'),
        fetchAction('get_series_categories'),
      ]);

      res.json({
        normalizedServerUrl: base,
        userInfo,
        serverInfo: authData.server_info || {},
        liveCategories,
        vodCategories,
        seriesCategories,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to connect to Xtream server';
      res.status(500).json({ error: message });
    }
  });

  // Fetch Xtream streams, series info, vod info, or short EPG
  app.post('/api/xtream/streams', async (req: Request, res: Response) => {
    try {
      const { serverUrl, username, password, action, categoryId, streamId, seriesId, vodId, limit } =
        req.body as {
          serverUrl?: string;
          username?: string;
          password?: string;
          action?: string;
          categoryId?: string;
          streamId?: string | number;
          seriesId?: string | number;
          vodId?: string | number;
          limit?: number;
        };

      if (!serverUrl || !username || !password || !action) {
        res.status(400).json({ error: 'Missing required Xtream parameters.' });
        return;
      }

      if (!ALLOWED_XTREAM_ACTIONS.has(action)) {
        res.status(400).json({ error: 'Unsupported Xtream API action.' });
        return;
      }

      const base = normalizeXtreamBase(serverUrl);
      if (!base) {
        res.status(400).json({ error: 'Invalid Xtream server URL.' });
        return;
      }

      const params = new URLSearchParams({
        username,
        password,
        action,
      });
      if (categoryId && categoryId !== 'all') params.set('category_id', String(categoryId));
      if (streamId !== undefined) params.set('stream_id', String(streamId));
      if (seriesId !== undefined) params.set('series_id', String(seriesId));
      if (vodId !== undefined) params.set('vod_id', String(vodId));
      if (limit !== undefined) params.set('limit', String(limit));

      const timeoutMs =
        action === 'get_live_streams' ||
        action === 'get_vod_streams' ||
        action === 'get_series'
          ? 90000
          : 30000;
      const upstream = await fetchWithTimeout(`${base}/player_api.php?${params.toString()}`, {}, timeoutMs);
      if (!upstream.ok) {
        res.status(502).json({ error: `Xtream server returned HTTP ${upstream.status}` });
        return;
      }

      const data = await upstream.json();
      res.json(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load Xtream data';
      res.status(500).json({ error: message });
    }
  });

  const PROXY_USER_AGENTS = [
    'Lavf/60.3.100',
    'VLC/3.0.18 LibVLC/3.0.18',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  ];

  const inferMediaContentType = (urlStr: string, upstreamCt: string): string => {
    const cleanCt = upstreamCt.split(';')[0].trim().toLowerCase();
    if (cleanCt && cleanCt !== 'application/octet-stream' && cleanCt !== 'binary/octet-stream') {
      return upstreamCt;
    }
    const pathLower = urlStr.split('?')[0].toLowerCase();
    if (pathLower.endsWith('.mp4') || pathLower.endsWith('.m4v')) return 'video/mp4';
    if (pathLower.endsWith('.mkv')) return 'video/x-matroska';
    if (pathLower.endsWith('.webm')) return 'video/webm';
    if (pathLower.endsWith('.mov')) return 'video/quicktime';
    if (pathLower.endsWith('.avi')) return 'video/x-msvideo';
    if (pathLower.endsWith('.ts')) return 'video/mp2t';
    if (pathLower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl; charset=utf-8';
    return upstreamCt || 'application/octet-stream';
  };

  const hostUaCache = new Map<string, string>();

  const fetchStreamUpstream = async (
    url: string,
    extraHeaders: Record<string, string>,
    signal: AbortSignal
  ): Promise<globalThis.Response> => {
    let hostKey = '';
    try {
      hostKey = new URL(url).host.toLowerCase();
    } catch {
      hostKey = '';
    }
    const cachedUa = hostKey ? hostUaCache.get(hostKey) : undefined;
    const uaList = cachedUa
      ? [cachedUa, ...PROXY_USER_AGENTS.filter((u) => u !== cachedUa)]
      : PROXY_USER_AGENTS;

    let lastResponse: globalThis.Response | null = null;
    for (const ua of uaList) {
      const resp = await fetch(url, {
        headers: {
          ...extraHeaders,
          'User-Agent': ua,
          Accept: '*/*',
        },
        redirect: 'follow',
        signal,
      });
      lastResponse = resp;
      // Retry with next User-Agent only if upstream rejects with UA-sensitive status
      if (resp.status !== 403 && resp.status !== 406 && resp.status !== 415) {
        if (hostKey) {
          if (hostUaCache.size > 200) {
            const firstKey = hostUaCache.keys().next().value;
            if (firstKey) hostUaCache.delete(firstKey);
          }
          hostUaCache.set(hostKey, ua);
        }
        return resp;
      }
      await resp.body?.cancel().catch(() => {});
    }
    return lastResponse!;
  };

  interface VideoTrackMeta {
    width: number | null;
    height: number | null;
    bitRate: number | null;
    codec: string;
  }

  interface AudioTrackMeta {
    streamOrder: number;
    language: string;
    title: string;
    codec: string;
    channels?: number;
    bitRate?: number | null;
  }

  interface SubtitleTrackMeta {
    streamOrder: number;
    language: string;
    title: string;
    codec: string;
  }

  interface FfprobeSummary {
    videoCodec: string | null;
    audioCodec: string | null;
    formatName: string | null;
    duration: number | null;
    videoTrack: VideoTrackMeta | null;
    audioTracks: AudioTrackMeta[];
    embeddedSubtitles: SubtitleTrackMeta[];
  }

  const ffprobeCache = new Map<string, { at: number; info: FfprobeSummary }>();

  const probeWithFfprobe = async (targetUrl: string): Promise<FfprobeSummary | null> => {
    const cached = ffprobeCache.get(targetUrl);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      return cached.info;
    }

    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'quiet',
          '-print_format',
          'json',
          '-show_streams',
          '-show_format',
          '-probesize',
          '500000',
          '-analyzeduration',
          '1000000',
          '-user_agent',
          'Lavf/60.3.100',
          '-rw_timeout',
          '4500000',
          targetUrl,
        ],
        { timeout: 5500, maxBuffer: 2 * 1024 * 1024 }
      );
      const parsed = JSON.parse(stdout) as {
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          bit_rate?: string;
          channels?: number;
          tags?: { language?: string; title?: string };
        }>;
        format?: { format_name?: string; duration?: string; bit_rate?: string };
      };
      const allStreams = parsed.streams || [];
      const vStream = allStreams.find((s) => s.codec_type === 'video');
      const aStreams = allStreams.filter((s) => s.codec_type === 'audio');
      const sStreams = allStreams.filter((s) => s.codec_type === 'subtitle');
      const durNum = parsed.format?.duration ? Number(parsed.format.duration) : NaN;
      const formatBitRate = parsed.format?.bit_rate ? Number(parsed.format.bit_rate) : NaN;

      const vBitRate = vStream?.bit_rate
        ? Number(vStream.bit_rate)
        : Number.isFinite(formatBitRate)
          ? formatBitRate
          : null;

      const videoTrack: VideoTrackMeta | null = vStream
        ? {
            width: typeof vStream.width === 'number' ? vStream.width : null,
            height: typeof vStream.height === 'number' ? vStream.height : null,
            bitRate: Number.isFinite(vBitRate) ? vBitRate : null,
            codec: (vStream.codec_name || 'unknown').toLowerCase(),
          }
        : null;

      const audioTracks: AudioTrackMeta[] = aStreams.map((s, idx) => {
        const aBr = s.bit_rate ? Number(s.bit_rate) : NaN;
        return {
          streamOrder: idx,
          language: (s.tags?.language || 'und').toLowerCase(),
          title: s.tags?.title || `Audio ${idx + 1}`,
          codec: (s.codec_name || 'unknown').toLowerCase(),
          channels: s.channels,
          bitRate: Number.isFinite(aBr) ? aBr : null,
        };
      });

      const embeddedSubtitles: SubtitleTrackMeta[] = sStreams.map((s, idx) => ({
        streamOrder: idx,
        language: (s.tags?.language || 'und').toLowerCase(),
        title: s.tags?.title || `Subtitle ${idx + 1}`,
        codec: (s.codec_name || 'unknown').toLowerCase(),
      }));

      const info: FfprobeSummary = {
        videoCodec: vStream?.codec_name?.toLowerCase() || null,
        audioCodec: aStreams[0]?.codec_name?.toLowerCase() || null,
        formatName: parsed.format?.format_name?.toLowerCase() || null,
        duration: Number.isFinite(durNum) && durNum > 0 ? durNum : null,
        videoTrack,
        audioTracks,
        embeddedSubtitles,
      };
      if (ffprobeCache.size > 100) {
        const oldestKey = ffprobeCache.keys().next().value;
        if (oldestKey) ffprobeCache.delete(oldestKey);
      }
      ffprobeCache.set(targetUrl, { at: Date.now(), info });
      return info;
    } catch {
      return null;
    }
  };

  // Probe stream URL to report exact status/content-type/format without downloading full media
  app.get('/api/proxy/probe', async (req: Request, res: Response) => {
    try {
      const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
      const wantFfprobe = req.query.ffprobe === '1';
      const targetUrl = validateExternalUrl(rawTarget);
      if (!targetUrl) {
        res.status(400).json({ ok: false, error: 'Invalid URL' });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const pathLower = targetUrl.pathname.toLowerCase();
        const isLikelyVod = /\.(mp4|mkv|avi|mov|webm|m4v|flv)$/i.test(pathLower);
        const upstream = await fetchStreamUpstream(
          targetUrl.toString(),
          isLikelyVod ? { Range: 'bytes=0-1023' } : {},
          controller.signal
        );

        const rawCt = upstream.headers.get('content-type') || '';
        const finalUrl = upstream.url || targetUrl.toString();
        const contentType = inferMediaContentType(finalUrl, rawCt);
        let sample = '';
        let firstByte: number | null = null;

        if (upstream.body) {
          const reader = upstream.body.getReader();
          const { value } = await reader.read();
          if (value && value.length > 0) {
            firstByte = value[0];
            sample = Buffer.from(value.slice(0, 256)).toString('utf8');
          }
          await reader.cancel().catch(() => {});
        }

        const isM3u8 =
          sample.trimStart().replace(/^\uFEFF/, '').startsWith('#EXTM3U') ||
          contentType.toLowerCase().includes('mpegurl') ||
          finalUrl.toLowerCase().includes('.m3u8');
        const isTs = firstByte === 0x47 || contentType.toLowerCase().includes('mp2t');

        let mediaInfo: FfprobeSummary | null = null;
        if (wantFfprobe && upstream.ok && !isM3u8) {
          mediaInfo = await probeWithFfprobe(finalUrl);
        }

        res.json({
          ok: upstream.ok,
          status: upstream.status,
          statusText: upstream.statusText,
          contentType,
          finalUrl,
          detectedFormat: isM3u8 ? 'hls' : isTs ? 'mpegts' : 'other',
          videoCodec: mediaInfo?.videoCodec ?? null,
          audioCodec: mediaInfo?.audioCodec ?? null,
          duration: mediaInfo?.duration ?? null,
          videoTrack: mediaInfo?.videoTrack ?? null,
          audioTracks: mediaInfo?.audioTracks ?? [],
          embeddedSubtitles: mediaInfo?.embeddedSubtitles ?? [],
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection failed';
      res.json({ ok: false, status: 0, error: message });
    }
  });

  // Real-time H.264/AAC fragmented-MP4 compatibility transcode/remux for HEVC, AC3/EAC3, or MKV streams
  app.get('/api/proxy/transcode', async (req: Request, res: Response) => {
    const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
    const targetUrl = validateExternalUrl(rawTarget);
    if (!targetUrl) {
      res.status(400).json({ error: 'Invalid stream URL.' });
      return;
    }

    const isLive = req.query.live === '1';
    const clientSupportsHevc = req.query.hevc === '1';
    const startSecRaw = Number(req.query.start || 0);
    const startSec = Number.isFinite(startSecRaw) && startSecRaw > 0 ? startSecRaw : 0;
    const audioIdxRaw = Number(req.query.audioIdx ?? 0);
    const audioIdx = Number.isInteger(audioIdxRaw) && audioIdxRaw >= 0 ? audioIdxRaw : 0;

    let probeInfo: FfprobeSummary | null = null;
    try {
      probeInfo = await probeWithFfprobe(targetUrl.toString());
    } catch {
      probeInfo = null;
    }

    const isHevcSource =
      probeInfo?.videoCodec === 'hevc' || probeInfo?.videoCodec === 'h265';
    const canCopyHevc = clientSupportsHevc && isHevcSource;
    const canCopyVideo = probeInfo?.videoCodec === 'h264' || canCopyHevc;
    const isMp4Container = Boolean(
      probeInfo?.formatName &&
        (probeInfo.formatName.includes('mp4') || probeInfo.formatName.includes('mov'))
    );
    const selectedAudio = probeInfo?.audioTracks[audioIdx] || probeInfo?.audioTracks[0];
    const canCopyAudio = selectedAudio?.codec === 'aac' && isMp4Container;

    const args: string[] = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-probesize',
      '800000',
      '-analyzeduration',
      '1200000',
      '-fflags',
      '+genpts+discardcorrupt',
      '-threads',
      '0',
      '-user_agent',
      'Lavf/60.3.100',
      '-rw_timeout',
      '12000000',
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '3',
    ];

    if (!isLive && startSec > 0) {
      args.push('-ss', String(startSec));
    }

    args.push('-i', targetUrl.toString(), '-map', '0:v:0', '-map', `0:a:${audioIdx}?`);

    if (canCopyVideo) {
      args.push('-c:v', 'copy');
      if (canCopyHevc) {
        args.push('-tag:v', 'hvc1');
      }
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'zerolatency',
        '-crf',
        '26',
        '-g',
        '48',
        '-keyint_min',
        '48',
        '-sc_threshold',
        '0',
        '-maxrate',
        '2200k',
        '-bufsize',
        '4400k',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        "scale='min(854,iw)':-2"
      );
    }

    // Always transcode audio to standard AAC stereo to guarantee browser MSE compatibility (preventing AC3/EAC3 unsupported errors)
    args.push('-c:a', 'aac', '-ac', '2', '-b:a', '160k');

    args.push(
      '-max_muxing_queue_size',
      '1024',
      '-f',
      'mp4',
      '-frag_duration',
      '500000',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      'pipe:1'
    );

    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let headersSent = false;
    let stderrBuf = '';

    const startupTimer = setTimeout(() => {
      if (!headersSent) {
        ff.kill('SIGKILL');
        if (!res.headersSent) {
          res.status(504).send('Timed out starting stream transcode.');
        }
      }
    }, 25000);

    res.on('close', () => {
      clearTimeout(startupTimer);
      if (!ff.killed) {
        ff.kill('SIGKILL');
      }
    });

    ff.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 2000) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    ff.stdout.on('data', (chunk: Buffer) => {
      if (!headersSent) {
        headersSent = true;
        clearTimeout(startupTimer);
        res.status(200);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
      if (!res.writableEnded) {
        const ok = res.write(chunk);
        if (!ok) {
          ff.stdout.pause();
          res.once('drain', () => ff.stdout.resume());
        }
      }
    });

    ff.on('error', (err) => {
      clearTimeout(startupTimer);
      if (!res.headersSent) {
        res.status(502).send(`FFmpeg error: ${err.message}`);
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    ff.on('close', (code) => {
      clearTimeout(startupTimer);
      if (!headersSent && !res.headersSent) {
        res
          .status(502)
          .send(stderrBuf.trim() || `FFmpeg exited with code ${String(code)}`);
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });

  // Stream & HLS manifest proxy for CORS-free / HTTP->HTTPS playback
  app.use('/api/proxy/stream', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
      const targetUrl = validateExternalUrl(rawTarget);
      if (!targetUrl) {
        res.status(400).json({ error: 'Invalid stream URL.' });
        return;
      }

      const forwardHeaders: Record<string, string> = {};
      if (req.headers.range) {
        forwardHeaders.Range = req.headers.range;
      }

      const controller = new AbortController();
      // Abort upstream only if the client closes before response finishes
      res.on('close', () => {
        if (!res.writableEnded) {
          controller.abort();
        }
      });

      const upstream = await fetchStreamUpstream(
        targetUrl.toString(),
        forwardHeaders,
        controller.signal
      );

      const finalUrl = upstream.url || targetUrl.toString();
      const rawContentType = upstream.headers.get('content-type') || '';
      const contentType = inferMediaContentType(finalUrl, rawContentType);

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, Accept-Ranges');

      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => {});
        res
          .status(upstream.status)
          .send(`Upstream stream error: HTTP ${upstream.status} ${upstream.statusText}`);
        return;
      }

      if (req.method === 'HEAD') {
        await upstream.body?.cancel().catch(() => {});
        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
        res.setHeader('Accept-Ranges', acceptRanges);
        res.end();
        return;
      }

      if (!upstream.body) {
        res.status(upstream.status).end();
        return;
      }

      // Zero-copy fast path for Range requests and direct binary media segments (.ts/.mp4/.mkv/.m4s)
      const finalPathLower = finalUrl.split('?')[0].toLowerCase();
      const isKnownBinarySegment =
        Boolean(req.headers.range) ||
        /\.(ts|m4s|mp4|mkv|avi|mov|webm|m4v|mp3|aac|vtt|srt)$/i.test(finalPathLower);
      const isPlaylistExt = /\.(m3u8|m3u)$/i.test(finalPathLower);

      if (isKnownBinarySegment && !isPlaylistExt) {
        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
        res.setHeader('Accept-Ranges', acceptRanges);

        const nodeStream = Readable.fromWeb(
          upstream.body as Parameters<typeof Readable.fromWeb>[0]
        );
        nodeStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        nodeStream.pipe(res);
        return;
      }

      const reader = upstream.body.getReader();
      const firstRead = await reader.read();
      const firstChunk = firstRead.value ? Buffer.from(firstRead.value) : Buffer.alloc(0);

      // Sniff first bytes so redirected/tokenized manifests without .m3u8 extension still get rewritten
      const headText = firstChunk.slice(0, 512).toString('utf8').replace(/^\uFEFF/, '').trimStart();
      const looksLikeExtM3u = headText.startsWith('#EXTM3U');
      const headerLooksM3u8 =
        contentType.toLowerCase().includes('mpegurl') ||
        contentType.toLowerCase().includes('m3u') ||
        finalUrl.toLowerCase().includes('.m3u8');

      // Only treat as manifest if it actually looks like M3U text (avoid corrupting raw TS bytes on .m3u8 URLs)
      const isTsBinary = firstChunk.length > 0 && firstChunk[0] === 0x47 && !looksLikeExtM3u;

      if (!isTsBinary && (looksLikeExtM3u || headerLooksM3u8)) {
        const chunks: Buffer[] = [firstChunk];
        let totalBytes = firstChunk.length;
        let done = firstRead.done;

        while (!done && totalBytes < 5 * 1024 * 1024) {
          const next = await reader.read();
          done = next.done;
          if (next.value) {
            const buf = Buffer.from(next.value);
            chunks.push(buf);
            totalBytes += buf.length;
          }
        }

        const fullBuf = Buffer.concat(chunks);
        const text = fullBuf.toString('utf8');
        if (text.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U') || headerLooksM3u8) {
          const rewritten = rewriteM3u8Manifest(text, finalUrl);
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(rewritten);
          return;
        }

        // Not actually an M3U8 manifest (e.g. binary media), forward buffered + remaining
        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        res.write(fullBuf);
        if (done) {
          res.end();
          return;
        }
      } else {
        res.status(upstream.status);
        res.setHeader('Content-Type', isTsBinary ? 'video/mp2t' : contentType);
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
        res.setHeader('Accept-Ranges', acceptRanges);

        if (firstChunk.length > 0) {
          res.write(firstChunk);
        }
        if (firstRead.done) {
          res.end();
          return;
        }
      }

      // Stream remaining chunks cleanly
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              if (!res.writableEnded) res.end();
              break;
            }
            if (value) {
              const canContinue = res.write(Buffer.from(value));
              if (!canContinue) {
                await new Promise<void>((resolve) => res.once('drain', resolve));
              }
            }
          }
        } catch {
          if (!res.writableEnded) res.end();
        }
      };
      void pump();
    } catch (error) {
      if (!res.headersSent) {
        const message = error instanceof Error ? error.message : 'Stream proxy error';
        res.status(502).json({ error: message });
      }
    }
  });

  function convertSrtToWebVtt(rawText: string): string {
    const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (clean.trimStart().startsWith('WEBVTT')) {
      return clean;
    }
    const blocks = clean.split(/\n{2,}/);
    const vttBlocks: string[] = [];
    for (const block of blocks) {
      const lines = block.split('\n').filter((l) => l.trim().length > 0);
      if (lines.length === 0) continue;
      // Strip leading numeric sequence number line if followed by timestamp line
      let startIdx = 0;
      if (/^\d+$/.test(lines[0].trim()) && lines[1] && lines[1].includes('-->')) {
        startIdx = 1;
      }
      const bodyLines = lines.slice(startIdx).map((line) => {
        if (line.includes('-->')) {
          return line.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
        }
        return line;
      });
      if (bodyLines.length > 0) {
        vttBlocks.push(bodyLines.join('\n'));
      }
    }
    return `WEBVTT\n\n${vttBlocks.join('\n\n')}\n`;
  }

  // Online subtitle search via IMDb suggestion lookup + OpenSubtitles public catalog
  app.get('/api/subtitles/search', async (req: Request, res: Response) => {
    try {
      const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const mediaType = req.query.type === 'series' ? 'series' : 'movie';
      const season = typeof req.query.season === 'string' ? req.query.season.trim() : '';
      const episode = typeof req.query.episode === 'string' ? req.query.episode.trim() : '';
      const langFilter =
        typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : 'all';

      if (!rawQuery) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      let imdbId = '';
      let matchedTitle = rawQuery;
      let matchedYear = '';

      if (/^tt\d{5,}$/i.test(rawQuery)) {
        imdbId = rawQuery.toLowerCase();
      } else {
        const cleaned = rawQuery
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/\(\d{4}\)/g, ' ')
          .replace(/S\d{1,2}E\d{1,2}/gi, ' ')
          .replace(/\|.*$/, '')
          .replace(/[^a-zA-Z0-9\s:'&-]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const searchTerm = (cleaned || rawQuery).toLowerCase();
        const firstCharMatch = searchTerm.match(/[a-z0-9]/);
        const firstChar = firstCharMatch ? firstCharMatch[0] : 'a';
        const slug = encodeURIComponent(searchTerm.replace(/\s+/g, '_'));
        const imdbUrl = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${slug}.json`;

        const imdbRes = await fetchWithTimeout(imdbUrl, {}, 12000);
        if (imdbRes.ok) {
          const imdbData = (await imdbRes.json()) as {
            d?: Array<{ id?: string; l?: string; qid?: string; y?: number }>;
          };
          const candidates = (imdbData.d || []).filter((c) => c.id?.startsWith('tt'));
          const preferred =
            mediaType === 'series'
              ? candidates.find((c) => c.qid === 'tvSeries' || c.qid === 'tvMiniSeries') ||
                candidates[0]
              : candidates.find((c) => c.qid === 'movie' || c.qid === 'feature') || candidates[0];
          if (preferred?.id) {
            imdbId = preferred.id;
            matchedTitle = preferred.l || rawQuery;
            matchedYear = preferred.y ? String(preferred.y) : '';
          }
        }
      }

      if (!imdbId) {
        res.json({ imdbId: null, matchedTitle, matchedYear, subtitles: [] });
        return;
      }

      const subPathId =
        mediaType === 'series' && season && episode
          ? `${imdbId}:${Number(season)}:${Number(episode)}`
          : imdbId;
      const osUrl = `https://opensubtitles-v3.strem.io/subtitles/${mediaType}/${encodeURIComponent(
        subPathId
      )}.json`;

      const subRes = await fetchWithTimeout(osUrl, {}, 15000);
      if (!subRes.ok) {
        res.json({ imdbId, matchedTitle, matchedYear, subtitles: [] });
        return;
      }

      const subData = (await subRes.json()) as {
        subtitles?: Array<{
          id?: string;
          url?: string;
          lang?: string;
          subtitleFileName?: string;
          movieReleaseName?: string;
          releaseFormat?: string;
        }>;
      };

      const rawList = Array.isArray(subData.subtitles) ? subData.subtitles : [];
      const filtered = rawList
        .filter((s) => {
          if (!s.url) return false;
          if (langFilter && langFilter !== 'all') {
            return (s.lang || '').toLowerCase() === langFilter;
          }
          return true;
        })
        .slice(0, 40)
        .map((s, idx) => ({
          id: String(s.id || idx),
          url: String(s.url),
          lang: String(s.lang || 'eng').toLowerCase(),
          fileName: String(
            s.subtitleFileName || s.movieReleaseName || `Subtitle #${idx + 1}`
          ),
          releaseName: String(s.movieReleaseName || s.releaseFormat || ''),
        }));

      res.json({
        imdbId,
        matchedTitle,
        matchedYear,
        subtitles: filtered,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Subtitle search failed';
      res.status(500).json({ error: message });
    }
  });

  // Load external .srt / .vtt subtitle and serve normalized UTF-8 WebVTT
  app.get('/api/subtitles/load', async (req: Request, res: Response) => {
    try {
      const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
      const targetUrl = validateExternalUrl(rawTarget);
      if (!targetUrl) {
        res.status(400).send('Invalid subtitle URL.');
        return;
      }

      const upstream = await fetchWithTimeout(targetUrl.toString(), {}, 15000);
      if (!upstream.ok) {
        res.status(upstream.status).send(`Subtitle server error: HTTP ${upstream.status}`);
        return;
      }
      const rawText = await upstream.text();
      const vtt = convertSrtToWebVtt(rawText);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(vtt);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load subtitle';
      res.status(502).send(message);
    }
  });

  // Extract embedded subtitle track from MKV/MP4 stream as WebVTT
  app.get('/api/subtitles/extract', (req: Request, res: Response) => {
    const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
    const targetUrl = validateExternalUrl(rawTarget);
    if (!targetUrl) {
      res.status(400).send('Invalid stream URL.');
      return;
    }
    const subIdxRaw = Number(req.query.subIdx ?? 0);
    const subIdx = Number.isInteger(subIdxRaw) && subIdxRaw >= 0 ? subIdxRaw : 0;

    const ff = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-user_agent',
        'Lavf/60.3.100',
        '-rw_timeout',
        '10000000',
        '-i',
        targetUrl.toString(),
        '-map',
        `0:s:${subIdx}`,
        '-f',
        'webvtt',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const chunks: Buffer[] = [];
    let errText = '';
    const timer = setTimeout(() => {
      ff.kill('SIGKILL');
    }, 25000);

    res.on('close', () => {
      clearTimeout(timer);
      if (!ff.killed) ff.kill('SIGKILL');
    });

    ff.stdout.on('data', (c: Buffer) => chunks.push(c));
    ff.stderr.on('data', (c: Buffer) => {
      if (errText.length < 1000) errText += c.toString('utf8');
    });
    ff.on('close', (code) => {
      clearTimeout(timer);
      if (res.headersSent) return;
      if (chunks.length > 0) {
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.send(Buffer.concat(chunks).toString('utf8'));
      } else {
        res.status(502).send(errText.trim() || `Subtitle extraction failed (${String(code)})`);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`iMStream server listening on http://localhost:${PORT}`);
  });
}

startServer();
