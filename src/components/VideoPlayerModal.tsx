import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { StatusBar } from '@capacitor/status-bar';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import muxjs from 'mux.js';
import shaka from 'shaka-player';

const SystemVolume = registerPlugin<any>('SystemVolume');
const NativePlayer = registerPlugin<any>('NativePlayer');
import {
  AlertCircle,
  ArrowLeft,
  Captions,
  Cast,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Heart,
  History,
  Info,
  LayoutGrid,
  ListVideo,
  Lock,
  LockOpen,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scaling,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  Sun,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { buildPlayableUrl, fetchDualModeChannelEpg } from '../services/iptvService';
import { logDiagnostic, setLastActiveEngineLabel } from '../services/diagnosticService';
import {
  enterNativeOrWebPip,
  getNativeMediaVolume,
  lockNativeOrientation,
  setNativeMediaVolume,
  setNativeScreenBrightness,
} from '../services/nativeMediaService';
import {
  loadOnlineSubtitleText,
  searchOnlineSubtitles,
  type OnlineSubtitleResult,
} from '../services/subtitleService';
import { detectIsTVDevice, detectIsTVOrLandscape } from '../utils/device';
import { launchExternalVlc } from '../utils/m3uParser';
import type { AppSettings, EpgListing, MediaItem, PlaylistProfile } from '../types/iptv';
import { MediaArtwork } from './MediaArtwork';

const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface VideoPlayerModalProps {
  item: MediaItem;
  episodeLabel?: string;
  playlist: PlaylistProfile;
  settings: AppSettings;
  isFavorite?: boolean;
  onToggleFavorite?: (mediaId: string) => void;
  initialProgressSeconds?: number;
  initialStreamMode?: StreamFormatMode;
  previousChannel?: MediaItem | null;
  channelQueue: MediaItem[];
  onSwitchChannel: (item: MediaItem) => void;
  onProgressUpdate: (item: MediaItem, progressSec: number, durationSec: number, episodeLabel?: string) => void;
  onClose: () => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}

type StreamFormatMode = 'auto' | 'shaka' | 'hls' | 'mpegts' | 'mp4' | 'transcode';
type EnginePreference = 'primary' | 'secondary';
type TracksTab = 'video' | 'audio' | 'text';
type SubSize = 'sm' | 'md' | 'lg';
type AspectMode = 'fit' | 'fill' | 'stretch' | '16:9' | '4:3';

const ASPECT_MODES: Array<{ id: AspectMode; shortLabel: string; label: string }> = [
  { id: 'fit', shortLabel: 'Fit', label: 'Fit (Original)' },
  { id: 'fill', shortLabel: 'Fill', label: 'Fill / Zoom' },
  { id: 'stretch', shortLabel: 'Stretch', label: 'Stretch' },
  { id: '16:9', shortLabel: '16:9', label: '16:9 Force' },
  { id: '4:3', shortLabel: '4:3', label: '4:3 Force' },
];

interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

interface ProbeVideoMeta {
  width: number | null;
  height: number | null;
  bitRate: number | null;
  codec: string;
}

interface ProbeAudioTrack {
  streamOrder: number;
  language: string;
  title: string;
  codec: string;
  channels?: number;
  bitRate?: number | null;
}

interface ProbeSubtitleTrack {
  streamOrder: number;
  language: string;
  title: string;
  codec: string;
}

interface VideoLevelInfo {
  id: number;
  width?: number;
  height?: number;
  bitrate?: number;
  label: string;
  source: 'shaka' | 'hls' | 'native';
}

interface PlayerAudioTrackInfo {
  id: number;
  name: string;
  lang?: string;
  source: 'shaka' | 'hls' | 'native';
  rawShakaTrack?: shaka.extern.AudioTrack;
}

interface PlayerSubtitleTrackInfo {
  id: number;
  name: string;
  lang?: string;
  source: 'shaka' | 'hls' | 'native';
  rawShakaTrack?: shaka.extern.TextTrack;
}

interface CastableVideoElement extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

const SUBTITLE_LANGUAGES = [
  { code: 'all', label: 'All Languages' },
  { code: 'eng', label: 'English' },
  { code: 'hin', label: 'Hindi' },
  { code: 'pan', label: 'Punjabi' },
  { code: 'tel', label: 'Telugu' },
  { code: 'tam', label: 'Tamil' },
  { code: 'spa', label: 'Spanish' },
  { code: 'fre', label: 'French' },
  { code: 'ara', label: 'Arabic' },
  { code: 'ger', label: 'German' },
  { code: 'por', label: 'Portuguese' },
  { code: 'ita', label: 'Italian' },
  { code: 'tur', label: 'Turkish' },
];

const LANG_NAME_MAP: Record<string, string> = {
  en: 'English',
  eng: 'English',
  hi: 'Hindi',
  hin: 'Hindi',
  pa: 'Punjabi',
  pan: 'Punjabi',
  te: 'Telugu',
  tel: 'Telugu',
  ta: 'Tamil',
  tam: 'Tamil',
  ml: 'Malayalam',
  mal: 'Malayalam',
  kn: 'Kannada',
  kan: 'Kannada',
  bn: 'Bengali',
  ben: 'Bengali',
  mr: 'Marathi',
  mar: 'Marathi',
  ur: 'Urdu',
  urd: 'Urdu',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  ar: 'Arabic',
  ara: 'Arabic',
  pt: 'Portuguese',
  por: 'Portuguese',
  it: 'Italian',
  ita: 'Italian',
  tr: 'Turkish',
  tur: 'Turkish',
  ru: 'Russian',
  rus: 'Russian',
  ja: 'Japanese',
  jpn: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  chi: 'Chinese',
  zho: 'Chinese',
  und: 'Default',
};

let shakaPolyfillsInstalled = false;
function ensureShakaSetup() {
  if (typeof window !== 'undefined') {
    if (!window.muxjs) {
      window.muxjs = muxjs;
    }
    if (!shakaPolyfillsInstalled) {
      shaka.polyfill.installAll();
      shakaPolyfillsInstalled = true;
    }
  }
}

function detectBrowserHevcSupport(): boolean {
  if (typeof window === 'undefined' || typeof MediaSource === 'undefined') return false;
  try {
    return (
      MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
      MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.B0"')
    );
  } catch {
    return false;
  }
}

function formatLangLabel(code?: string): string {
  if (!code) return 'Default';
  const clean = code.toLowerCase().trim();
  return LANG_NAME_MAP[clean] || clean.toUpperCase();
}

function formatChannelsLabel(channels?: number): string {
  if (!channels) return '';
  if (channels === 1) return 'Mono';
  if (channels === 2) return 'Stereo';
  if (channels === 6) return '5.1';
  if (channels === 8) return '7.1';
  return `${channels}ch`;
}

function formatBitrateMbps(bps?: number | null): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return '';
  return `${(bps / 1_000_000).toFixed(2)} Mbps`;
}

function formatTrackBitrateShort(bps?: number | null): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return '';
  const mbps = bps >= 10_000 ? bps / 1_000_000 : bps / 1000;
  if (mbps >= 1) {
    return `${mbps.toFixed(1).replace(/\.0$/, '')} Mbps`;
  }
  const kbps = bps >= 1000 ? Math.round(bps / 1000) : Math.round(bps);
  return kbps > 0 ? `${kbps} kbps` : '';
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function cleanMediaTitleForSearch(rawTitle: string): string {
  return rawTitle
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/S\d{1,2}\s*E\d{1,2}/gi, ' ')
    .replace(/\b(4K|UHD|FHD|HD|SD|HEVC|H\.?265|H\.?264|1080p|720p|2160p|DUAL|ENG|HIN)\b/gi, ' ')
    .replace(/\|.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSeasonEpisode(episodeLabel?: string, itemName?: string): { season: string; episode: string } {
  const combined = `${episodeLabel || ''} ${itemName || ''}`;
  const match = combined.match(/S(\d{1,2})\s*E(\d{1,2})/i);
  if (match) {
    return { season: String(Number(match[1])), episode: String(Number(match[2])) };
  }
  return { season: '1', episode: '1' };
}

function parseTimestampToSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]) || 0;
    const m = Number(parts[1]) || 0;
    const s = Number(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]) || 0;
    const s = Number(parts[1]) || 0;
    return m * 60 + s;
  }
  return 0;
}

function parseSubtitleTextToCues(rawText: string): SubtitleCue[] {
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = clean.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const [rawStart, rawEndPart] = timeLine.split('-->');
    if (!rawStart || !rawEndPart) continue;
    const rawEnd = rawEndPart.trim().split(/\s+/)[0];

    const start = parseTimestampToSec(rawStart);
    const end = parseTimestampToSec(rawEnd);
    const body = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]+\}/g, '')
      .trim();

    if (body && end > start) {
      cues.push({ start, end, text: body });
    }
  }

  return cues;
}

function rewriteStreamExtension(rawUrl: string, targetExt: 'm3u8' | 'ts' | 'mp4'): string {
  const [pathPart, queryPart] = rawUrl.split('?');
  const suffix = queryPart ? `?${queryPart}` : '';
  if (/\.(m3u8|ts|mp4|mkv|avi|mov|m4v|flv)$/i.test(pathPart)) {
    return `${pathPart.replace(/\.(m3u8|ts|mp4|mkv|avi|mov|m4v|flv)$/i, `.${targetExt}`)}${suffix}`;
  }
  return rawUrl;
}

function resolveStreamConfig(
  rawUrl: string,
  itemType: MediaItem['type'],
  mode: StreamFormatMode,
  enginePref: EnginePreference,
  forceHlsForLive = false
): { effectiveRawUrl: string; engine: 'shaka' | 'hls' | 'mpegts' | 'native' | 'transcode' } {
  const pathOnly = rawUrl.split('?')[0].toLowerCase();
  const hasM3u8Ext = pathOnly.endsWith('.m3u8') || pathOnly.includes('.m3u8');
  const hasMpdExt = pathOnly.endsWith('.mpd') || pathOnly.includes('.mpd');
  const hasTsExt = pathOnly.endsWith('.ts') && !hasM3u8Ext;
  const hasDirectMp4Ext = /\.(mp4|webm|m4v|mov)$/i.test(pathOnly);
  const hasMkvOrLegacyExt = /\.(mkv|avi|flv|wmv)$/i.test(pathOnly);
  const isExtensionlessLive = itemType === 'live' && !hasM3u8Ext && !hasMpdExt && !hasTsExt && !hasDirectMp4Ext && !hasMkvOrLegacyExt;

  if (mode === 'transcode') {
    return { effectiveRawUrl: rawUrl, engine: 'transcode' };
  }
  if (mode === 'mp4') {
    const keepVodExt =
      itemType !== 'live' && (hasDirectMp4Ext || hasMkvOrLegacyExt);
    return {
      effectiveRawUrl: keepVodExt
        ? rawUrl
        : rewriteStreamExtension(rawUrl, 'mp4'),
      engine: 'native',
    };
  }
  if (mode === 'mpegts') {
    return {
      effectiveRawUrl: rewriteStreamExtension(rawUrl, 'ts'),
      engine: mpegts.getFeatureList().mseLivePlayback ? 'mpegts' : 'native',
    };
  }
  if (mode === 'shaka') {
    ensureShakaSetup();
    const rewritten = hasM3u8Ext || hasMpdExt ? rawUrl : rewriteStreamExtension(rawUrl, 'm3u8');
    return {
      effectiveRawUrl: rewritten,
      engine: shaka.Player.isBrowserSupported() ? 'shaka' : Hls.isSupported() ? 'hls' : 'native',
    };
  }
    if (
    itemType === 'live' &&
    (mode === 'hls' || (forceHlsForLive && mode === 'auto'))
  ) {
    return {
      effectiveRawUrl: hasM3u8Ext ? rawUrl : rewriteStreamExtension(rawUrl, 'm3u8'),
      engine: Hls.isSupported() ? 'hls' : 'native',
    };
  }

  // Secondary Engine (Shaka Adaptive + Server FFmpeg Remux / VLC-header mode)
  if (enginePref === 'secondary') {
    if (hasMkvOrLegacyExt) {
      return {
        effectiveRawUrl: rawUrl,
        engine: Capacitor.isNativePlatform() ? 'native' : 'transcode',
      };
    }
    if ((hasM3u8Ext || hasMpdExt || itemType === 'live') && !hasTsExt && !isExtensionlessLive) {
      ensureShakaSetup();
      if (shaka.Player.isBrowserSupported()) {
        return { effectiveRawUrl: rawUrl, engine: 'shaka' };
      }
    }
    if ((hasTsExt || isExtensionlessLive) && mpegts.getFeatureList().mseLivePlayback) {
      return { effectiveRawUrl: rawUrl, engine: 'mpegts' };
    }
    if ((hasM3u8Ext || itemType === 'live') && Hls.isSupported()) {
      return { effectiveRawUrl: rawUrl, engine: 'hls' };
    }
    return { effectiveRawUrl: rawUrl, engine: 'native' };
  }

  // Primary Engine (Fast Low-Latency hls.js -> 2s .ts fallback + mpegts.js + Hardware <video>)
  if (hasMpdExt) {
    ensureShakaSetup();
    if (shaka.Player.isBrowserSupported()) {
      return { effectiveRawUrl: rawUrl, engine: 'shaka' };
    }
  }
  if (itemType === 'live' && Hls.isSupported() && !hasTsExt) {
    return { effectiveRawUrl: rawUrl, engine: 'hls' };
  }
  if (itemType === 'live' && hasTsExt && Hls.isSupported()) {
    // Sub-second startup: try .m3u8 first on Xtream Live TV; initPlayer auto-falls back to .ts within 2s
    return { effectiveRawUrl: rewriteStreamExtension(rawUrl, 'm3u8'), engine: 'hls' };
  }
  if ((hasTsExt || isExtensionlessLive) && mpegts.getFeatureList().mseLivePlayback) {
    return { effectiveRawUrl: rawUrl, engine: 'mpegts' };
  }
  if ((hasM3u8Ext || itemType === 'live') && Hls.isSupported()) {
    return { effectiveRawUrl: rawUrl, engine: 'hls' };
  }
  return { effectiveRawUrl: rawUrl, engine: 'native' };
}

export function VideoPlayerModal({
  item,
  episodeLabel,
  playlist,
  settings,
  isFavorite = false,
  onToggleFavorite,
  initialProgressSeconds = 0,
  initialStreamMode,
  previousChannel,
  channelQueue,
  onSwitchChannel,
  onProgressUpdate,
  onClose,
  onRegisterBackHandler,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shakaRef = useRef<shaka.Player | null>(null);
  const shakaVariantTracksRef = useRef<shaka.extern.Track[]>([]);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const subFileInputRef = useRef<HTMLInputElement>(null);

  const didInitialSeekRef = useRef(false);
  const triedProxyRef = useRef(false);
  const triedShakaFallbackRef = useRef(false);
  const triedMpegtsRef = useRef(false);
  const triedHlsRef = useRef(false);
  const triedTranscodeRef = useRef(false);
  const probedBackgroundRef = useRef(false);
  const activeRawUrlRef = useRef(item.streamUrl);
  const diagnoseRef = useRef<((reason: string, mediaCode?: number) => Promise<void>) | null>(null);
  const initialProgressRef = useRef(initialProgressSeconds);
  const resumeEnabledRef = useRef(settings.resumeVodProgress);
  const seekFlashTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const lockHintTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const aspectBadgeTimerRef = useRef<number | null>(null);
  const gestureHudTimerRef = useRef<number | null>(null);
  const isSeekingRef = useRef(false);
  const isDraggingScrubberRef = useRef(false);
  const seekCooldownUntilRef = useRef(0);
  const seekUnlockTimerRef = useRef<number | null>(null);
  const seekCommitTimerRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const isPortraitRef = useRef(false);
  const portraitCardRef = useRef<HTMLDivElement | null>(null);
  const portraitTopBarRef = useRef<HTMLDivElement | null>(null);
  const lastAppliedPortraitRef = useRef<boolean | null>(null);
  const brightnessPillPointerIdRef = useRef<number | null>(null);
  const volumePillPointerIdRef = useRef<number | null>(null);
  const hasPlaybackStartedRef = useRef(false);
  const lastProgressTimeRef = useRef(0);
  const lastDecodedFramesRef = useRef(0);
  const mseErrorCleanupRef = useRef<(() => void) | null>(null);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const suppressNextStageClickRef = useRef(false);
  const gestureStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    zone: 'left' | 'right' | 'center';
    isLeftEdge: boolean;
    gestureAxis: 'vertical' | 'edge_drawer' | null;
    initialValue: number;
    stageHeight: number;
  } | null>(null);

  initialProgressRef.current = initialProgressSeconds;
  resumeEnabledRef.current = settings.resumeVodProgress;

  const supportsHevc = useMemo(() => detectBrowserHevcSupport(), []);

  // Stream & Engine State
  const [enginePref, setEnginePref] = useState<EnginePreference>(
    settings.playerEngine || 'primary'
  );
  const [useProxy, setUseProxy] = useState(() => {
    if (Capacitor.isNativePlatform()) return false;
    const isHttpsProgressive =
      item.streamUrl.toLowerCase().startsWith('https://') &&
      /\.(mp4|m4v|webm|mov)(\?|$)/i.test(item.streamUrl);
    return isHttpsProgressive ? false : playlist.useProxy;
  });
  const [streamMode, setStreamMode] = useState<StreamFormatMode>(
    () =>
      initialStreamMode ||
      (!Capacitor.isNativePlatform() && settings.defaultPlayer === 'builtin_vlc'
        ? 'transcode'
        : 'auto')
  );
  const [activeEngineLabel, setActiveEngineLabel] = useState<
    'Shaka' | 'HLS' | 'TS' | 'MP4' | 'Remux' | 'Direct'
  >('Shaka');
  const [transcodeStartSec, setTranscodeStartSec] = useState(0);
  const [transcodeDuration, setTranscodeDuration] = useState(0);
  const [selectedTranscodeAudioIdx, setSelectedTranscodeAudioIdx] = useState(0);
  const [catchupOverrideUrl, setCatchupOverrideUrl] = useState<string | null>(null);
  const [catchupTitle, setCatchupTitle] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [landscapeForced, setLandscapeForced] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [isLandscapeMedia, setIsLandscapeMedia] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(orientation: landscape)').matches ||
        window.innerWidth > window.innerHeight
      : false
  );
  const [aspectMode, setAspectMode] = useState<AspectMode>(
    settings.defaultAspect === 'fill' ? 'fill' : 'fit'
  );
  const [aspectBadge, setAspectBadge] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(1);
  const [brightnessAuto, setBrightnessAuto] = useState(true);
  const [volumeLevel, setVolumeLevel] = useState(1);
  const [gestureHud, setGestureHud] = useState<{
    type: 'brightness' | 'volume';
    percent: number;
  } | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [liveSeekableRange, setLiveSeekableRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryToken, setRetryToken] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);



  useEffect(() => {
    document.documentElement.classList.add('player-active');
    document.body.classList.add('player-active');
    if (Capacitor.isNativePlatform()) {
      StatusBar.hide().catch(() => {});
      const fetchInitialVolume = async () => {
        try {
          if (NativePlayer && typeof NativePlayer.getVolume === 'function') {
            const res = await NativePlayer.getVolume();
            if (res && typeof res.level === 'number') {
              const vol = res.level > 1 ? res.level / 100 : res.level;
              setVolumeLevel(Math.max(0, Math.min(1, vol)));
              return;
            }
          }
        } catch {}
        try {
          if (SystemVolume && typeof SystemVolume.getVolume === 'function') {
            const res = await SystemVolume.getVolume();
            if (res && typeof res.level === 'number') {
              const vol = res.level > 1 ? res.level / 100 : res.level;
              setVolumeLevel(Math.max(0, Math.min(1, vol)));
            } else if (res && typeof res.volume === 'number') {
              setVolumeLevel(Math.max(0, Math.min(1, res.volume)));
            }
          }
        } catch {}
      };
      void fetchInitialVolume();
    }
    return () => {
      document.documentElement.classList.remove('player-active');
      document.body.classList.remove('player-active');
      if (Capacitor.isNativePlatform()) {
        StatusBar.show().catch(() => {});
        if (!detectIsTVDevice()) {
          void ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => {});
        }
        try {
          if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
            void NativePlayer.setImmersive({ enabled: false });
          }
          if (NativePlayer && typeof NativePlayer.stop === 'function') {
            void NativePlayer.stop();
          }
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  // HUD, Info, MultiView & Screen Lock
  const [showHud, setShowHud] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [showUnlockHint, setShowUnlockHint] = useState(false);
  const [showInfoOverlay, setShowInfoOverlay] = useState(false);
  const [showChannelsDrawer, setShowChannelsDrawer] = useState(false);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [multiViewOpen, setMultiViewOpen] = useState(false);
  const [multiViewChannels, setMultiViewChannels] = useState<Array<MediaItem | null>>([
    null,
    null,
    null,
  ]);
  const [multiViewMuted, setMultiViewMuted] = useState<boolean[]>([false, true, true, true]);
  const [multiViewPickerSlot, setMultiViewPickerSlot] = useState<number | null>(null);
  const [multiViewSearch, setMultiViewSearch] = useState('');
  const [epgListings, setEpgListings] = useState<EpgListing[]>([]);
  const [epgLoading, setEpgLoading] = useState(false);
  const [epgStatus, setEpgStatus] = useState<string | null>(null);
  const [epgNowTick, setEpgNowTick] = useState(() => Math.floor(Date.now() / 1000));
  const [seekFlash, setSeekFlash] = useState<{ label: string; side: 'left' | 'right' } | null>(null);
  const [playerToast, setPlayerToast] = useState<string | null>(null);

  const userPausedRef = useRef(false);
  const wasPlayingRef = useRef(false);

  // Video / Audio / Text Track Metadata
  const [levels, setLevels] = useState<VideoLevelInfo[]>([]);
  const [activeLevel, setActiveLevel] = useState<number>(-1);
  const [videoDisabled, setVideoDisabled] = useState(false);
  const [playerAudioTracks, setPlayerAudioTracks] = useState<PlayerAudioTrackInfo[]>([]);
  const [activePlayerAudio, setActivePlayerAudio] = useState<number>(-1);
  const [playerSubTracks, setPlayerSubTracks] = useState<PlayerSubtitleTrackInfo[]>([]);
  const [activePlayerSub, setActivePlayerSub] = useState<number>(-1);

  const [probeVideoTrack, setProbeVideoTrack] = useState<ProbeVideoMeta | null>(null);
  const [probeAudioTracks, setProbeAudioTracks] = useState<ProbeAudioTrack[]>([]);
  const [probeSubTracks, setProbeSubTracks] = useState<ProbeSubtitleTrack[]>([]);

  // Active Custom Subtitle State
  const [subCues, setSubCues] = useState<SubtitleCue[]>([]);
  const [activeCustomSubId, setActiveCustomSubId] = useState<string | null>(null);
  const [activeCustomSubLabel, setActiveCustomSubLabel] = useState<string | null>(null);
  const [subOffsetSec, setSubOffsetSec] = useState(0);
  const [subSize, setSubSize] = useState<SubSize>('md');

  // "Select tracks" Dialog (Video | Audio | Text)
  const [tracksDialogOpen, setTracksDialogOpen] = useState(false);
  const [tracksTab, setTracksTab] = useState<TracksTab>('video');
  const [draftVideoChoice, setDraftVideoChoice] = useState<string>('auto');
  const [draftAudioChoice, setDraftAudioChoice] = useState<string>('auto');
  const [draftTextChoice, setDraftTextChoice] = useState<string>('none');

  // Online Subtitle Search Dialog
  const [subSearchOpen, setSubSearchOpen] = useState(false);
  const [subSearchQuery, setSubSearchQuery] = useState(() => cleanMediaTitleForSearch(item.name));
  const [subSearchSeason, setSubSearchSeason] = useState(() => parseSeasonEpisode(episodeLabel, item.name).season);
  const [subSearchEpisode, setSubSearchEpisode] = useState(() => parseSeasonEpisode(episodeLabel, item.name).episode);
  const [subSearchLang, setSubSearchLang] = useState('eng');
  const [subResults, setSubResults] = useState<OnlineSubtitleResult[]>([]);
  const [subImdbMatch, setSubImdbMatch] = useState<{ title: string; year: string } | null>(null);
  const [subSearching, setSubSearching] = useState(false);
  const [subLoadingId, setSubLoadingId] = useState<string | null>(null);
  const [subSearchError, setSubSearchError] = useState<string | null>(null);

  // Reset per-channel state when switching streams
  useEffect(() => {
    const isHttpsProgressive =
      item.streamUrl.toLowerCase().startsWith('https://') &&
      /\.(mp4|m4v|webm|mov)(\?|$)/i.test(item.streamUrl);
    setUseProxy(Capacitor.isNativePlatform() ? false : isHttpsProgressive ? false : playlist.useProxy);
    setStreamMode(
      initialStreamMode ||
        (!Capacitor.isNativePlatform() && settings.defaultPlayer === 'builtin_vlc'
          ? 'transcode'
          : 'auto')
    );
    setCatchupOverrideUrl(null);
    setCatchupTitle(null);
    setLiveSeekableRange(null);
    setTranscodeStartSec(0);
    setTranscodeDuration(0);
    setSelectedTranscodeAudioIdx(0);
    setPlaybackRate(1);
    setCopiedUrl(false);
    setVideoDisabled(false);
    setLevels([]);
    setActiveLevel(-1);
    setPlayerAudioTracks([]);
    setActivePlayerAudio(-1);
    setPlayerSubTracks([]);
    setActivePlayerSub(-1);
    setProbeVideoTrack(null);
    setProbeAudioTracks([]);
    setProbeSubTracks([]);
    setSubCues([]);
    setActiveCustomSubId(null);
    setActiveCustomSubLabel(null);
    setSubOffsetSec(0);
    setSubSearchQuery(cleanMediaTitleForSearch(item.name));
    const parsedSe = parseSeasonEpisode(episodeLabel, item.name);
    setSubSearchSeason(parsedSe.season);
    setSubSearchEpisode(parsedSe.episode);
    setSubResults([]);
    setSubImdbMatch(null);
    setSubSearchError(null);
    triedProxyRef.current = false;
    triedShakaFallbackRef.current = false;
    triedMpegtsRef.current = false;
    triedHlsRef.current = false;
    triedTranscodeRef.current = false;
    probedBackgroundRef.current = false;
  }, [episodeLabel, initialStreamMode, item.id, item.name, item.streamUrl, playlist.useProxy, settings.defaultPlayer]);

  const clearLoadingState = useCallback(() => {
    if (waitingTimerRef.current) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    hasPlaybackStartedRef.current = true;
    setLoading(false);
  }, []);

  const cleanupEngines = useCallback(async () => {
    if (waitingTimerRef.current) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (mseErrorCleanupRef.current) {
      mseErrorCleanupRef.current();
      mseErrorCleanupRef.current = null;
    }
    if (shakaRef.current) {
      const player = shakaRef.current;
      shakaRef.current = null;
      shakaVariantTracksRef.current = [];
      try {
        await player.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.pause();
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch {
        // Ignore cleanup errors
      }
      mpegtsRef.current = null;
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setPlayerToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setPlayerToast(null);
    }, 3200);
  }, []);

    const revealHud = useCallback(() => {
    setShowHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    const delay = document.documentElement.classList.contains('tv-mode') ? 10000 : 4000;
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, delay);
  }, []);

  useEffect(() => {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    const onRemoteKey = () => revealHud();
    window.addEventListener('keydown', onRemoteKey, true);
    return () => window.removeEventListener('keydown', onRemoteKey, true);
  }, [revealHud]);

  // Live EPG clock ticker (updates program progress bar every 30s)
  useEffect(() => {
    const id = window.setInterval(() => {
      setEpgNowTick(Math.floor(Date.now() / 1000));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const loadChannelEpg = useCallback(
    async (forceRefresh = false) => {
      if (item.type !== 'live') {
        setEpgListings([]);
        setEpgStatus(null);
        setEpgLoading(false);
        return;
      }
      setEpgLoading(true);
      setEpgStatus(forceRefresh ? 'Refreshing live EPG...' : 'Loading EPG...');
      try {
        const res = await fetchDualModeChannelEpg(playlist, item, forceRefresh);
        setEpgListings(res.listings);
        if (res.listings.length > 0) {
          setEpgStatus(
            res.source === 'short_epg'
              ? 'Live EPG'
              : res.source === 'xmltv_cache'
                ? 'Cached XMLTV Guide'
                : 'EPG Table'
          );
        } else if (res.error) {
          setEpgStatus(`EPG unavailable: ${res.error}`);
        } else {
          setEpgStatus('No EPG reported for this channel');
        }
      } catch (err) {
        setEpgStatus(err instanceof Error ? err.message : 'Failed to load EPG');
      } finally {
        setEpgLoading(false);
      }
    },
    [item, playlist]
  );

  // Load Dual-Mode EPG automatically when switching live channels
  useEffect(() => {
    let cancelled = false;
    if (item.type !== 'live') {
      setEpgListings([]);
      setEpgStatus(null);
      setEpgLoading(false);
      return;
    }
    setEpgLoading(true);
    setEpgStatus('Loading EPG...');
    fetchDualModeChannelEpg(playlist, item, false).then((res) => {
      if (cancelled) return;
      setEpgListings(res.listings);
      if (res.listings.length > 0) {
        setEpgStatus(
          res.source === 'short_epg'
            ? 'Live EPG'
            : res.source === 'xmltv_cache'
              ? 'Cached XMLTV Guide'
              : 'EPG Table'
        );
      } else if (res.error) {
        setEpgStatus(`EPG unavailable: ${res.error}`);
      } else {
        setEpgStatus('No EPG reported for this channel');
      }
      setEpgLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [item, playlist]);

  const syncNativeVideoElementTracks = useCallback(() => {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          audioTracks?: ArrayLike<{
            id?: string;
            label?: string;
            language?: string;
            enabled?: boolean;
          }>;
        })
      | null;
    if (!v) return;

    if (!shakaRef.current && !hlsRef.current) {
      const nativeAudio = v.audioTracks;
      if (nativeAudio && nativeAudio.length > 0) {
        const list: PlayerAudioTrackInfo[] = [];
        let activeId = -1;
        for (let i = 0; i < nativeAudio.length; i++) {
          const t = nativeAudio[i];
          if (t.enabled && activeId === -1) activeId = i;
          list.push({
            id: i,
            name: t.label || formatLangLabel(t.language) || `Audio ${i + 1}`,
            lang: t.language,
            source: 'native',
          });
        }
        setPlayerAudioTracks(list);
        if (activeId >= 0) setActivePlayerAudio(activeId);
      }

      const nativeTexts = v.textTracks;
      if (nativeTexts && nativeTexts.length > 0) {
        const list: PlayerSubtitleTrackInfo[] = [];
        let activeId = -1;
        for (let i = 0; i < nativeTexts.length; i++) {
          const t = nativeTexts[i];
          if (t.mode === 'showing' && activeId === -1) activeId = i;
          list.push({
            id: i,
            name: t.label || formatLangLabel(t.language) || `Subtitle ${i + 1}`,
            lang: t.language,
            source: 'native',
          });
        }
        setPlayerSubTracks(list);
        if (activeId >= 0) setActivePlayerSub(activeId);
      }
    }
  }, []);

  // Background track probe for VOD (Web server mode only — never call /api/* on native APK)
  const fetchStreamTracksMetadata = useCallback(async (rawTarget: string) => {
    syncNativeVideoElementTracks();
    if (Capacitor.isNativePlatform()) return;
    try {
      const res = await fetch(
        `/api/proxy/probe?url=${encodeURIComponent(rawTarget)}&ffprobe=1`
      );
      if (!res.ok) return;
      const text = await res.text();
      if (text.trim().startsWith('<')) return;
      const data = JSON.parse(text) as {
        videoTrack?: ProbeVideoMeta | null;
        audioTracks?: ProbeAudioTrack[];
        embeddedSubtitles?: ProbeSubtitleTrack[];
        duration?: number | null;
      };
      if (data.videoTrack) setProbeVideoTrack(data.videoTrack);
      if (Array.isArray(data.audioTracks)) setProbeAudioTracks(data.audioTracks);
      if (Array.isArray(data.embeddedSubtitles)) setProbeSubTracks(data.embeddedSubtitles);
      if (data.duration && item.type !== 'live') {
        setTranscodeDuration((prev) => (prev > 0 ? prev : data.duration || 0));
      }
    } catch {
      // Ignore silent probe errors
    }
  }, [item.type, syncNativeVideoElementTracks]);

  // Attach primary (Shaka) / secondary (Remux/HLS.js/MPEGTS) playback engine
  useEffect(() => {
    // On Android native (single-player mode), ExoPlayer NativePlayer is the sole playback engine.
    // Never initialize HTML5 <video>, hls.js, mpegts.js, or Shaka in the background.
    if (Capacitor.isNativePlatform() && !multiViewOpen) {
      void cleanupEngines();
      const v = videoRef.current;
      if (v) {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {}
      }
      return;
    }

    const video = videoRef.current;
    const targetUrl = catchupOverrideUrl || item.streamUrl;
    if (!video || !targetUrl) return;

    let cancelled = false;

    const initPlayer = async () => {
      await cleanupEngines();
      if (cancelled) return;

      setErrorMsg(null);
      hasPlaybackStartedRef.current = false;
      lastProgressTimeRef.current = 0;
      lastDecodedFramesRef.current = 0;
      setLoading(true);
      setLevels([]);
      setActiveLevel(-1);
      setPlayerAudioTracks([]);
      setActivePlayerAudio(-1);
      setPlayerSubTracks([]);
      setActivePlayerSub(-1);
      setCurrentTime(0);
      setDuration(0);

      const effectiveMode: StreamFormatMode =
        Capacitor.isNativePlatform() && streamMode === 'transcode' ? 'auto' : streamMode;

      const { effectiveRawUrl, engine } = resolveStreamConfig(
        targetUrl,
        item.type,
        effectiveMode,
        enginePref,
        settings.forceHlsForLive
      );
      activeRawUrlRef.current = effectiveRawUrl;

      const transcodeQuery = new URLSearchParams({
        url: effectiveRawUrl,
        live: item.type === 'live' ? '1' : '0',
        audioIdx: String(selectedTranscodeAudioIdx),
        hevc: supportsHevc ? '1' : '0',
      });
      if (item.type !== 'live' && transcodeStartSec > 0) {
        transcodeQuery.set('start', String(Math.floor(transcodeStartSec)));
      }

      const playableUrl =
        engine === 'transcode' && !Capacitor.isNativePlatform()
          ? `/api/proxy/transcode?${transcodeQuery.toString()}`
          : buildPlayableUrl(effectiveRawUrl, useProxy);

      const extMatch = effectiveRawUrl.split('?')[0].match(/\.([a-z0-9]+)$/i);
      const extUpper = extMatch ? extMatch[1].toUpperCase() : '';
      const nextEngineLabel: 'Shaka' | 'HLS' | 'TS' | 'MP4' | 'Remux' | 'Direct' =
        engine === 'transcode'
          ? 'Remux'
          : engine === 'shaka'
            ? 'Shaka'
            : engine === 'mpegts'
              ? 'TS'
              : engine === 'hls'
                ? 'HLS'
                : extUpper === 'MP4'
                  ? 'MP4'
                  : 'Direct';
      setActiveEngineLabel(nextEngineLabel);
      setLastActiveEngineLabel(
        `${nextEngineLabel} (${Capacitor.isNativePlatform() ? 'Direct Native' : useProxy ? 'Proxy' : 'Direct'})`
      );

      didInitialSeekRef.current = false;

      const diagnoseFailure = async (fallbackReason: string, mediaCode?: number) => {
        if (Capacitor.isNativePlatform()) {
          if (!triedHlsRef.current && Hls.isSupported()) {
            triedHlsRef.current = true;
            setStreamMode('hls');
            return;
          }
          if (!triedShakaFallbackRef.current && shaka.Player.isBrowserSupported()) {
            triedShakaFallbackRef.current = true;
            setStreamMode('shaka');
            return;
          }
          if (!cancelled) {
            setLoading(false);
            setErrorMsg(
              `${fallbackReason} Tap "Open in VLC / External Player" for unsupported MKV/AC3 codecs.`
            );
          }
          return;
        }

        if (streamMode !== 'transcode') {
          setStreamMode('transcode');
          showToast('Switched to Built-in VLC Engine for codec compatibility');
          return;
        }

        if (settings.defaultPlayer === 'external_app') {
          setLoading(false);
          launchExternalVlc(effectiveRawUrl || item.streamUrl);
          showToast('Opening external player...');
          return;
        }

        try {
          const res = await fetch(
            `/api/proxy/probe?url=${encodeURIComponent(effectiveRawUrl)}&ffprobe=1`
          );
          if (!res.ok) {
            if (!cancelled) {
              setLoading(false);
              setErrorMsg(fallbackReason);
            }
            return;
          }
          const probe = (await res.json()) as {
            ok?: boolean;
            status?: number;
            statusText?: string;
            contentType?: string;
            detectedFormat?: string;
            videoCodec?: string | null;
            audioCodec?: string | null;
            duration?: number | null;
            videoTrack?: ProbeVideoMeta | null;
            audioTracks?: ProbeAudioTrack[];
            embeddedSubtitles?: ProbeSubtitleTrack[];
            error?: string;
          };
          if (cancelled) return;

          if (probe.videoTrack) setProbeVideoTrack(probe.videoTrack);
          if (Array.isArray(probe.audioTracks)) setProbeAudioTracks(probe.audioTracks);
          if (Array.isArray(probe.embeddedSubtitles)) setProbeSubTracks(probe.embeddedSubtitles);

          if (probe.status && probe.status >= 400) {
            setLoading(false);
            const hint =
              probe.status === 403 || probe.status === 401 || probe.status === 451
                ? 'Provider blocked the proxy or rejected credentials — try Retry Direct or check active connections.'
                : probe.status === 404
                  ? 'Stream endpoint returned 404 Not Found — try switching format or updating the playlist.'
                  : 'Provider returned an upstream error. Try toggling Direct/Proxy or format.';
            setErrorMsg(
              `Upstream HTTP ${probe.status}${probe.statusText ? ` (${probe.statusText})` : ''}. ${hint}`
            );
            return;
          }
          if (probe.error) {
            setLoading(false);
            setErrorMsg(
              `Could not reach stream server (${probe.error}). ${
                useProxy ? 'Try Retry Direct if the stream only works on your local network.' : 'Try Retry with Proxy.'
              }`
            );
            return;
          }

          if (probe.ok && !triedTranscodeRef.current && engine !== 'transcode') {
            triedTranscodeRef.current = true;
            if (probe.duration && item.type !== 'live') {
              setTranscodeDuration(probe.duration);
            }
            setStreamMode('transcode');
            return;
          }

          setLoading(false);
          if (probe.ok && (mediaCode === 3 || mediaCode === 4)) {
            const codecDetails =
              probe.videoCodec || probe.audioCodec
                ? ` (${[probe.videoCodec, probe.audioCodec].filter(Boolean).join(' / ').toUpperCase()})`
                : '';
            const containerNote = extUpper || probe.contentType || 'this video';
            setErrorMsg(
              `Stream is reachable (HTTP ${probe.status})${codecDetails}, but playback of ${containerNote} failed. Try Secondary Remux mode or copy URL into VLC.`
            );
            return;
          }
          setErrorMsg(fallbackReason);
        } catch {
          if (!cancelled) {
            setLoading(false);
            setErrorMsg(fallbackReason);
          }
        }
      };
      diagnoseRef.current = diagnoseFailure;

      const applyResumeIfNeeded = () => {
        const savedPos = initialProgressRef.current;
        if (
          !didInitialSeekRef.current &&
          resumeEnabledRef.current &&
          item.type !== 'live' &&
          savedPos > 5 &&
          Number.isFinite(video.duration) &&
          savedPos < video.duration - 10
        ) {
          didInitialSeekRef.current = true;
          video.currentTime = savedPos;
        }
      };

      if (engine === 'shaka') {
        ensureShakaSetup();
        const player = new shaka.Player();
        shakaRef.current = player;

        const bufferingGoal =
          settings.bufferMode === 'fast'
            ? 12
            : settings.bufferMode === 'stable'
              ? 60
              : 24;

        player.configure({
          streaming: {
            rebufferingGoal: 0.4,
            bufferingGoal,
            bufferBehind: 20,
            startAtSegmentBoundary: false,
            ignoreTextStreamFailures: true,
            retryParameters: {
              maxAttempts: 4,
              baseDelay: 400,
              backoffFactor: 1.5,
              fuzzFactor: 0.2,
              timeout: 15000,
            },
          },
          abr: {
            enabled: true,
            defaultBandwidthEstimate: 6_000_000,
          },
        });

        const syncShakaTracks = () => {
          if (cancelled || shakaRef.current !== player) return;
          const variants = player.getVariantTracks();
          shakaVariantTracksRef.current = variants;

          // Deduplicate video levels by height/bandwidth
          const seenKeys = new Set<string>();
          const uniqueLevels: VideoLevelInfo[] = [];
          for (const v of variants) {
            const key = `${v.width || 0}x${v.height || 0}-${Math.round((v.bandwidth || 0) / 10000)}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            const resPart =
              v.width && v.height
                ? `${v.width} × ${v.height}`
                : v.height
                  ? `${v.height}p`
                  : `Stream ${v.id}`;
            const ratePart = formatBitrateMbps(v.bandwidth);
            uniqueLevels.push({
              id: v.id,
              width: v.width ?? undefined,
              height: v.height ?? undefined,
              bitrate: v.bandwidth,
              label: ratePart ? `${resPart}, ${ratePart}` : resPart,
              source: 'shaka',
            });
          }
          setLevels(uniqueLevels);

          const audios = player.getAudioTracks();
          setPlayerAudioTracks(
            audios.map((a, idx) => {
              const lang = formatLangLabel(a.language);
              const ch = formatChannelsLabel(a.channelsCount ?? undefined);
              const parts = [a.label || lang || `Audio ${idx + 1}`, ch].filter(Boolean);
              return {
                id: a.id ?? idx,
                name: parts.join(', '),
                lang: a.language,
                source: 'shaka',
                rawShakaTrack: a,
              };
            })
          );
          const activeAud = audios.find((a) => a.active);
          if (activeAud && typeof activeAud.id === 'number') {
            setActivePlayerAudio(activeAud.id);
          }

          const texts = player.getTextTracks();
          setPlayerSubTracks(
            texts.map((t) => ({
              id: t.id,
              name: t.label || formatLangLabel(t.language) || `Subtitle ${t.id}`,
              lang: t.language,
              source: 'shaka',
              rawShakaTrack: t,
            }))
          );
          const activeTxt = texts.find((t) => t.active);
          setActivePlayerSub(activeTxt ? activeTxt.id : -1);
        };

        player.addEventListener('trackschanged', syncShakaTracks);
        player.addEventListener('variantchanged', syncShakaTracks);
        player.addEventListener('error', (evt) => {
          if (cancelled || shakaRef.current !== player) return;
          const detail = (evt as CustomEvent<{ code?: number; category?: number }>).detail;
          logDiagnostic('error', 'player:shaka', `Shaka error code ${String(detail?.code || 'unknown')} on ${item.name}`);
          if (!useProxy && !triedProxyRef.current) {
            triedProxyRef.current = true;
            setUseProxy(true);
            return;
          }
          if (!triedShakaFallbackRef.current && Hls.isSupported()) {
            triedShakaFallbackRef.current = true;
            setStreamMode('hls');
            return;
          }
          void diagnoseFailure(
            `Adaptive stream error (code ${String(detail?.code || 'unknown')}). Try switching to Secondary Remux or HLS.`
          );
        });

        try {
          await player.attach(video);
          if (cancelled) return;
          await player.load(playableUrl);
          if (cancelled) return;
          syncShakaTracks();
          applyResumeIfNeeded();
          video.play().catch(() => {});
        } catch (shakaErr) {
          if (cancelled) return;
          logDiagnostic(
            'warn',
            'player:shaka',
            `Shaka load failed for ${item.name}`,
            shakaErr instanceof Error ? shakaErr.message : String(shakaErr)
          );
          if (!useProxy && !triedProxyRef.current) {
            triedProxyRef.current = true;
            setUseProxy(true);
            return;
          }
          if (!triedShakaFallbackRef.current && Hls.isSupported()) {
            triedShakaFallbackRef.current = true;
            setStreamMode('hls');
            return;
          }
          if (
            item.type === 'live' &&
            !triedMpegtsRef.current &&
            mpegts.getFeatureList().mseLivePlayback
          ) {
            triedMpegtsRef.current = true;
            setStreamMode('mpegts');
            return;
          }
          void diagnoseFailure('Stream failed to initialize in Shaka Engine.');
        }
      } else if (engine === 'mpegts' && mpegts.getFeatureList().mseLivePlayback) {
        triedMpegtsRef.current = true;
        const player = mpegts.createPlayer(
          {
            type: 'mpegts',
            isLive: item.type === 'live',
            url: playableUrl,
          },
          {
            enableWorker: true,
            enableStashBuffer: false,
            stashInitialSize: 128,
            liveBufferLatencyChasing: true,
            liveSync: item.type === 'live' && settings.bufferMode !== 'stable',
            liveSyncMaxLatency: 3.5,
            liveSyncTargetLatency: 1.5,
            liveSyncPlaybackRate: 1.08,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 20,
            autoCleanupMinBackwardDuration: 10,
            lazyLoadMaxDuration: 3 * 60,
            seekType: 'range',
          }
        );
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        player.load();

        const onMseError = (evt: ErrorEvent) => {
          if (cancelled) return;
          const msg = evt.message || '';
          if (
            msg.includes('addSourceBuffer') ||
            msg.includes('ac-3') ||
            msg.includes('MediaMSEError') ||
            msg.includes('MSEController')
          ) {
            logDiagnostic('warn', 'player:mpegts', `MSE error on ${item.name}: ${msg}`);
            if (!triedHlsRef.current && Hls.isSupported()) {
              triedHlsRef.current = true;
              setStreamMode('hls');
              showToast('Auto-switching to HLS...');
            } else if (!Capacitor.isNativePlatform() && streamMode !== 'transcode') {
              setStreamMode('transcode');
              showToast('Switched to Built-in VLC Engine');
            }
          }
        };
        window.addEventListener('error', onMseError);
        mseErrorCleanupRef.current = () => {
          window.removeEventListener('error', onMseError);
        };

        player.on(mpegts.Events.ERROR, (_type, detail) => {
          if (cancelled) return;
          logDiagnostic('error', 'player:mpegts', `MPEG-TS error on ${item.name}: ${String(detail)}`);
          if (!triedHlsRef.current && Hls.isSupported()) {
            triedHlsRef.current = true;
            setStreamMode('hls');
            return;
          }
          if (!Capacitor.isNativePlatform() && streamMode !== 'transcode') {
            setStreamMode('transcode');
            showToast('Switched to Built-in VLC Engine');
            return;
          }
          void diagnoseFailure(
            `MPEG-TS stream error (${String(detail)}). Try switching format mode or toggling Proxy.`
          );
        });
        player.on(mpegts.Events.STATISTICS_INFO, (stats: { decodedFrames?: number; speed?: number }) => {
          if (cancelled) return;
          const decoded = stats.decodedFrames ?? 0;
          const framesAdvanced = decoded > lastDecodedFramesRef.current;
          if (decoded > 0) {
            lastDecodedFramesRef.current = decoded;
          }
          if (
            framesAdvanced ||
            decoded > 0 ||
            (!video.paused && video.readyState >= 2 && (video.currentTime > 0 || (stats.speed ?? 0) > 0))
          ) {
            clearLoadingState();
          }
        });
        player.on(mpegts.Events.MEDIA_INFO, () => {
          if (cancelled) return;
          if (video.paused && !userPausedRef.current) {
            video.play().catch(() => {});
          }
          if (video.readyState >= 2 || video.currentTime > 0) {
            clearLoadingState();
          }
        });
        video.play().catch(() => {});
      } else if (engine === 'hls' && Hls.isSupported()) {
        triedHlsRef.current = true;
        const fastStartup = settings.bufferMode !== 'stable';
        const maxBufferLength = fastStartup ? 6 : 30;
        const maxMaxBufferLength = fastStartup ? 15 : 60;

        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: fastStartup,
          maxBufferLength,
          maxMaxBufferLength,
          backBufferLength: 12,
          startLevel: -1,
          fragLoadingTimeOut: 8000,
          liveSyncDurationCount: settings.bufferMode === 'fast' ? 2 : 3,
          startFragPrefetch: true,
          progressive: true,
          nudgeOffset: 0.1,
          nudgeMaxRetry: 5,
          abrEwmaDefaultEstimate: 6_000_000,
          fragLoadingMaxRetry: 6,
          manifestLoadingMaxRetry: 4,
          levelLoadingMaxRetry: 4,
        });
        hlsRef.current = hls;

        // 2-second watchdog for Live TV: auto-fallback to .ts (mpegts) if .m3u8 stalls on initial load
        let liveHlsFallbackTimer: number | null = null;
        if (
          item.type === 'live' &&
          effectiveMode === 'auto' &&
          !triedMpegtsRef.current &&
          mpegts.getFeatureList().mseLivePlayback
        ) {
          liveHlsFallbackTimer = window.setTimeout(() => {
            liveHlsFallbackTimer = null;
            if (!cancelled && !hasPlaybackStartedRef.current && hlsRef.current === hls) {
              triedMpegtsRef.current = true;
              logDiagnostic('warn', 'player:hls', `Live HLS stalled >2s for ${item.name}; auto-falling back to MPEG-TS (.ts)`);
              setStreamMode('mpegts');
            }
          }, 2000);
        }

        const clearLiveFallbackTimer = () => {
          if (liveHlsFallbackTimer !== null) {
            window.clearTimeout(liveHlsFallbackTimer);
            liveHlsFallbackTimer = null;
          }
        };

        const prevCleanup = mseErrorCleanupRef.current;
        mseErrorCleanupRef.current = () => {
          clearLiveFallbackTimer();
          prevCleanup?.();
        };

        hls.loadSource(playableUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          clearLiveFallbackTimer();
          const parsedLevels: VideoLevelInfo[] = data.levels.map((lvl, idx) => {
            const resPart =
              lvl.width && lvl.height
                ? `${lvl.width} × ${lvl.height}`
                : lvl.height
                  ? `${lvl.height}p`
                  : `Track ${idx + 1}`;
            const ratePart = formatBitrateMbps(lvl.bitrate);
            return {
              id: idx,
              width: lvl.width,
              height: lvl.height,
              bitrate: lvl.bitrate,
              label: ratePart ? `${resPart}, ${ratePart}` : resPart,
              source: 'hls',
            };
          });
          setLevels(parsedLevels);
          applyResumeIfNeeded();
          if (!userPausedRef.current) {
            video.play().catch(() => {});
          }
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_evt, data) => {
          setPlayerAudioTracks(
            (data.audioTracks || []).map((t, idx) => ({
              id: typeof t.id === 'number' ? t.id : idx,
              name: t.name || formatLangLabel(t.lang) || `Audio ${idx + 1}`,
              lang: t.lang,
              source: 'hls',
            }))
          );
          setActivePlayerAudio(hls.audioTrack);
        });

        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_evt, data) => {
          setActivePlayerAudio(data.id);
        });

        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_evt, data) => {
          setPlayerSubTracks(
            (data.subtitleTracks || []).map((t, idx) => ({
              id: typeof t.id === 'number' ? t.id : idx,
              name: t.name || formatLangLabel(t.lang) || `Subtitle ${idx + 1}`,
              lang: t.lang,
              source: 'hls',
            }))
          );
          setActivePlayerSub(hls.subtitleTrack);
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (cancelled || !data.fatal) return;
          clearLiveFallbackTimer();
          logDiagnostic('error', 'player:hls', `HLS fatal error (${data.details}) on ${item.name}`);

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !useProxy && !triedProxyRef.current && !Capacitor.isNativePlatform()) {
            triedProxyRef.current = true;
            setUseProxy(true);
            return;
          }

          if (
            item.type === 'live' &&
            !triedMpegtsRef.current &&
            mpegts.getFeatureList().mseLivePlayback
          ) {
            triedMpegtsRef.current = true;
            setStreamMode('mpegts');
            return;
          }

          if (!Capacitor.isNativePlatform() && streamMode !== 'transcode') {
            setStreamMode('transcode');
            showToast('Switched to Built-in VLC Engine for compatibility');
            return;
          }

          void diagnoseFailure(
            `Playback failed (${data.details}). ${
              useProxy ? 'Check stream availability or try Direct mode.' : 'Try enabling Proxy mode or switching to TS.'
            }`
          );
        });
      } else {
        video.src = playableUrl;
        video.onloadedmetadata = () => {
          applyResumeIfNeeded();
          if (!userPausedRef.current) {
            video.play().catch(() => {});
          }
        };
        if (!userPausedRef.current) {
          video.play().catch(() => {
            setIsPlaying(false);
          });
        }
      }
    };

    void initPlayer();

    return () => {
      cancelled = true;
      void cleanupEngines();
    };
  }, [
    catchupOverrideUrl,
    cleanupEngines,
    enginePref,
    item.id,
    item.streamUrl,
    item.type,
    multiViewOpen,
    retryToken,
    selectedTranscodeAudioIdx,
    settings.bufferMode,
    settings.forceHlsForLive,
    streamMode,
    supportsHevc,
    transcodeStartSec,
    useProxy,
  ]);

  const currentIdx = channelQueue.findIndex((c) => c.id === item.id);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < channelQueue.length - 1;
  const canSeekVod = item.type !== 'live';

  const effectivePlaybackSec =
    streamMode === 'transcode' ? transcodeStartSec + currentTime : currentTime;
  const effectiveDurationSec =
    streamMode === 'transcode' && transcodeDuration > 0 ? transcodeDuration : duration;

  currentTimeRef.current = currentTime;
  durationRef.current = duration;

  const lockSeekingWindow = useCallback((unlockDelayMs = 500) => {
    isSeekingRef.current = true;
    seekCooldownUntilRef.current = Math.max(
      seekCooldownUntilRef.current,
      Date.now() + unlockDelayMs
    );
    if (seekUnlockTimerRef.current) {
      window.clearTimeout(seekUnlockTimerRef.current);
    }
    seekUnlockTimerRef.current = window.setTimeout(() => {
      if (!isDraggingScrubberRef.current) {
        isSeekingRef.current = false;
      }
      seekUnlockTimerRef.current = null;
    }, unlockDelayMs);
  }, []);

  const performSeekTo = useCallback(
    async (targetSeconds: number) => {
      if (item.type === 'live') return;

      const maxDur =
        streamMode === 'transcode' && transcodeDuration > 0
          ? transcodeDuration
          : durationRef.current > 0
            ? durationRef.current
            : videoRef.current && Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0
              ? videoRef.current.duration
              : Infinity;

      const clampedTarget = Math.max(0, Math.min(maxDur, targetSeconds));
      lockSeekingWindow(500);

      if (Capacitor.isNativePlatform() && !multiViewOpen) {
        setCurrentTime(clampedTarget);
        currentTimeRef.current = clampedTarget;
        try {
          if (NativePlayer && typeof NativePlayer.seekTo === 'function') {
            await NativePlayer.seekTo({ seconds: clampedTarget });
          }
        } catch {}
        // Wait 500ms after seekTo finishes before resuming getPosition() polling
        seekCooldownUntilRef.current = Date.now() + 500;
        lockSeekingWindow(500);
        return;
      }

      if (streamMode === 'transcode') {
        setTranscodeStartSec(Math.floor(clampedTarget));
        setCurrentTime(0);
        currentTimeRef.current = 0;
        lockSeekingWindow(500);
        return;
      }

      const video = videoRef.current;
      if (video) {
        video.currentTime = clampedTarget;
      }
      setCurrentTime(clampedTarget);
      currentTimeRef.current = clampedTarget;
      lockSeekingWindow(500);
    },
    [item.type, lockSeekingWindow, multiViewOpen, streamMode, transcodeDuration]
  );

  const scheduleSeekCommit = useCallback(
    (targetSeconds: number, immediate = false) => {
      isSeekingRef.current = true;
      if (seekCommitTimerRef.current) {
        window.clearTimeout(seekCommitTimerRef.current);
        seekCommitTimerRef.current = null;
      }
      if (immediate) {
        isDraggingScrubberRef.current = false;
        setCurrentTime(targetSeconds);
        currentTimeRef.current = targetSeconds;
        void performSeekTo(targetSeconds);
      } else {
        setCurrentTime(targetSeconds);
        currentTimeRef.current = targetSeconds;
        // While user is actively dragging the slider, pause polling and wait for release
        if (isDraggingScrubberRef.current) {
          return;
        }
        seekCommitTimerRef.current = window.setTimeout(() => {
          seekCommitTimerRef.current = null;
          void performSeekTo(targetSeconds);
        }, 120);
      }
    },
    [performSeekTo]
  );

  const activeSubtitleText = useMemo(() => {
    if (subCues.length === 0) return '';
    const lookupSec = effectivePlaybackSec - subOffsetSec;
    const matches = subCues.filter((c) => lookupSec >= c.start && lookupSec <= c.end);
    return matches.map((m) => m.text).join('\n');
  }, [effectivePlaybackSec, subCues, subOffsetSec]);

  const togglePlay = useCallback(() => {
    if (Capacitor.isNativePlatform() && !multiViewOpen) {
      if (isPlaying) {
        userPausedRef.current = true;
        setIsPlaying(false);
        try { if (NativePlayer?.pause) void NativePlayer.pause(); } catch {}
      } else {
        userPausedRef.current = false;
        setIsPlaying(true);
        try { if (NativePlayer?.resume) void NativePlayer.resume(); } catch {}
      }
      revealHud();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      video.play().catch(() => {});
    } else {
      userPausedRef.current = true;
      video.pause();
    }
    revealHud();
  }, [isPlaying, multiViewOpen, revealHud]);

  const stopPlayback = useCallback(() => {
    if (seekUnlockTimerRef.current) window.clearTimeout(seekUnlockTimerRef.current);
    if (seekCommitTimerRef.current) window.clearTimeout(seekCommitTimerRef.current);
    const video = videoRef.current;
    if (item.type !== 'live') {
      if (Capacitor.isNativePlatform() && !multiViewOpen) {
        onProgressUpdate(item, currentTimeRef.current, durationRef.current, episodeLabel);
      } else if (video) {
        const effectivePos =
          streamMode === 'transcode' ? transcodeStartSec + video.currentTime : video.currentTime;
        const effectiveDur =
          streamMode === 'transcode' && transcodeDuration > 0
            ? transcodeDuration
            : video.duration || 0;
        onProgressUpdate(item, effectivePos, effectiveDur, episodeLabel);
      }
    }
    if (video) {
      userPausedRef.current = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (Capacitor.isNativePlatform()) {
      try {
        if (NativePlayer && typeof NativePlayer.stop === 'function') void NativePlayer.stop();
        if (NativePlayer && typeof NativePlayer.setImmersive === 'function') void NativePlayer.setImmersive({ enabled: false });
        if (!detectIsTVDevice()) {
          ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => {});
        }
        StatusBar.show().catch(() => {});
      } catch {}
    } else {
      void lockNativeOrientation('unlock');
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    void cleanupEngines();
    onClose();
  }, [
    cleanupEngines,
    episodeLabel,
    item,
    multiViewOpen,
    onClose,
    onProgressUpdate,
    streamMode,
    transcodeDuration,
    transcodeStartSec,
  ]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      if (item.type === 'live') return;

      const baseSec =
        Capacitor.isNativePlatform() && !multiViewOpen
          ? currentTimeRef.current
          : streamMode === 'transcode'
            ? transcodeStartSec + (videoRef.current?.currentTime || 0)
            : videoRef.current?.currentTime ?? currentTimeRef.current;

      const maxDur =
        streamMode === 'transcode' && transcodeDuration > 0
          ? transcodeDuration
          : durationRef.current > 0
            ? durationRef.current
            : videoRef.current && Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0
              ? videoRef.current.duration
              : Math.max(0, baseSec + Math.max(deltaSec, 0));

      const next = Math.max(0, Math.min(maxDur, baseSec + deltaSec));
      void performSeekTo(next);

      setSeekFlash({
        label: deltaSec < 0 ? `${deltaSec}s` : `+${deltaSec}s`,
        side: deltaSec < 0 ? 'left' : 'right',
      });
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
      seekFlashTimerRef.current = window.setTimeout(() => setSeekFlash(null), 650);
    },
    [item.type, multiViewOpen, performSeekTo, streamMode, transcodeDuration, transcodeStartSec]
  );

  const toggleMute = useCallback(() => {
    if (Capacitor.isNativePlatform() && !multiViewOpen) {
      const nextMuted = !isMuted;
      setIsMuted(nextMuted);
      const targetPct = nextMuted ? 0 : Math.max(10, Math.round(volumeLevel * 100));
      try {
        if (NativePlayer && typeof NativePlayer.setVolume === 'function') {
          void NativePlayer.setVolume({ level: targetPct });
        }
      } catch {}
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  }, [isMuted, multiViewOpen, volumeLevel]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement && !landscapeForced) {
      setLandscapeForced(true);
      await lockNativeOrientation('landscape');
      await el.requestFullscreen().catch(() => {});
    } else {
      setLandscapeForced(false);
      if (!detectIsTVDevice()) {
        await lockNativeOrientation('portrait');
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    }
  }, [landscapeForced]);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      const entered = await enterNativeOrWebPip(video);
      if (!entered) {
        showToast('Picture-in-Picture kept audio active in background');
      }
    } catch {
      showToast('Picture-in-Picture unavailable on this device');
    }
  }, [showToast]);

  const handleCastToTv = async () => {
    const video = videoRef.current as CastableVideoElement | null;
    if (!video) return;
    try {
      if (video.remote && typeof video.remote.prompt === 'function') {
        await video.remote.prompt();
        return;
      }
      if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
        video.webkitShowPlaybackTargetPicker();
        return;
      }
      showToast('Use your browser Cast menu or connect a Chromecast / AirPlay display.');
    } catch {
      showToast('No Cast device selected or browser Cast is unavailable for this stream.');
    }
  };

  const switchFormatMode = (nextMode: StreamFormatMode) => {
    triedMpegtsRef.current = true;
    triedHlsRef.current = true;
    if (nextMode === 'transcode') {
      triedTranscodeRef.current = true;
    }
    setStreamMode(nextMode);
    setRetryToken((t) => t + 1);
  };

  const toggleEnginePreference = () => {
    const next: EnginePreference = enginePref === 'primary' ? 'secondary' : 'primary';
    setEnginePref(next);
    setStreamMode('auto');
    triedShakaFallbackRef.current = false;
    triedTranscodeRef.current = false;
    setRetryToken((t) => t + 1);
    showToast(
      next === 'primary'
        ? 'Switched to Primary Engine (Fast HLS & MPEG-TS)'
        : 'Switched to Secondary Engine (Shaka & Remux Compat)'
    );
  };

  const fetchNativeTracks = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || multiViewOpen || !NativePlayer) return;

    if (typeof NativePlayer.getVideoTracks === 'function') {
      try {
        const videoRes = await NativePlayer.getVideoTracks();
        const videoTracks = Array.isArray(videoRes?.tracks) ? videoRes.tracks : [];
        setLevels(
          videoTracks.map(
            (
              t: {
                index?: number;
                width?: number;
                height?: number;
                bitrate?: number;
                bitRate?: number;
                label?: string;
                name?: string;
              },
              i: number
            ): VideoLevelInfo => {
              const bitrate = t.bitrate ?? t.bitRate;
              const bitrateStr = formatTrackBitrateShort(bitrate);
              const rawLabel = (t.label || t.name || '').trim();
              let label = '';
              if (t.height && t.height > 0) {
                label = bitrateStr ? `${t.height}p (${bitrateStr})` : `${t.height}p`;
              } else if (rawLabel) {
                const hasMbps = /mbps|kbps/i.test(rawLabel);
                label = bitrateStr && !hasMbps ? `${rawLabel} (${bitrateStr})` : rawLabel;
              } else if (t.width && t.width > 0) {
                label = bitrateStr ? `${t.width}px (${bitrateStr})` : `${t.width}px`;
              } else {
                label = bitrateStr ? `Track ${i + 1} (${bitrateStr})` : `Track ${i + 1}`;
              }
              return {
                id: typeof t.index === 'number' ? t.index : i,
                width: t.width,
                height: t.height,
                bitrate,
                label,
                source: 'native',
              };
            }
          )
        );
      } catch {
        // Ignore native video track query errors
      }
    }

    if (typeof NativePlayer.getAudioTracks === 'function') {
      try {
        const audioRes = await NativePlayer.getAudioTracks();
        const audioTracks = Array.isArray(audioRes?.tracks) ? audioRes.tracks : [];
        setPlayerAudioTracks(
          audioTracks.map(
            (
              t: {
                index?: number;
                label?: string;
                name?: string;
                language?: string;
                lang?: string;
                channels?: number;
                channelCount?: number;
              },
              i: number
            ): PlayerAudioTrackInfo => {
              const langCode = (t.language || t.lang || '').trim();
              const isRealLang = langCode.length > 0 && langCode.toLowerCase() !== 'und';
              const formattedLang = isRealLang ? formatLangLabel(langCode) : '';
              const rawLabel = (t.label || t.name || '').trim();
              const chLabel = formatChannelsLabel(t.channels ?? t.channelCount);

              let baseLabel = '';
              if (
                rawLabel &&
                rawLabel.toLowerCase() !== 'und' &&
                rawLabel.toLowerCase() !== langCode.toLowerCase()
              ) {
                baseLabel = rawLabel;
              } else if (formattedLang) {
                baseLabel = formattedLang;
              } else {
                baseLabel = `Audio ${i + 1}`;
              }

              if (chLabel && !baseLabel.toLowerCase().includes(chLabel.toLowerCase())) {
                baseLabel = `${baseLabel} (${chLabel})`;
              }

              return {
                id: typeof t.index === 'number' ? t.index : i,
                name: baseLabel,
                lang: langCode,
                source: 'native',
              };
            }
          )
        );
      } catch {
        // Ignore native audio track query errors
      }
    }

    if (typeof NativePlayer.getSubtitleTracks === 'function') {
      try {
        const subRes = await NativePlayer.getSubtitleTracks();
        const textTracks = Array.isArray(subRes?.tracks) ? subRes.tracks : [];
        setPlayerSubTracks(
          textTracks.map(
            (
              t: {
                index?: number;
                label?: string;
                name?: string;
                language?: string;
                lang?: string;
              },
              i: number
            ): PlayerSubtitleTrackInfo => {
              const langCode = (t.language || t.lang || '').trim();
              const isRealLang = langCode.length > 0 && langCode.toLowerCase() !== 'und';
              const formattedLang = isRealLang ? formatLangLabel(langCode) : '';
              const rawLabel = (t.label || t.name || '').trim();
              const label =
                rawLabel && rawLabel.toLowerCase() !== 'und' && rawLabel.toLowerCase() !== langCode.toLowerCase()
                  ? rawLabel
                  : formattedLang || `Subtitle ${i + 1}`;
              return {
                id: typeof t.index === 'number' ? t.index : i,
                name: label,
                lang: langCode,
                source: 'native',
              };
            }
          )
        );
      } catch {
        // Ignore native subtitle query errors
      }
    }
  }, [multiViewOpen]);

  // Open "Select tracks" modal (Settings icon / Audio / CC button)
  const openTracksDialog = (initialTab: TracksTab = 'video') => {
    syncNativeVideoElementTracks();
    setTracksTab(initialTab);

    if (videoDisabled) {
      setDraftVideoChoice('none');
    } else if (levels.length > 0 && activeLevel >= 0) {
      const activeLvlObj = levels.find((l) => l.id === activeLevel);
      setDraftVideoChoice(activeLvlObj ? `${activeLvlObj.source}:${activeLevel}` : 'auto');
    } else {
      setDraftVideoChoice('auto');
    }

    if (isMuted) {
      setDraftAudioChoice('none');
    } else if (playerAudioTracks.length > 0 && activePlayerAudio >= 0) {
      const tr = playerAudioTracks.find((a) => a.id === activePlayerAudio);
      setDraftAudioChoice(tr ? `${tr.source}:${activePlayerAudio}` : 'auto');
    } else if (probeAudioTracks.length > 0 && streamMode === 'transcode') {
      setDraftAudioChoice(`probe:${selectedTranscodeAudioIdx}`);
    } else {
      setDraftAudioChoice('auto');
    }

    if (activeCustomSubId) {
      setDraftTextChoice(activeCustomSubId);
    } else if (playerSubTracks.length > 0 && activePlayerSub >= 0) {
      const sub = playerSubTracks.find((s) => s.id === activePlayerSub);
      setDraftTextChoice(sub ? `${sub.source}:${activePlayerSub}` : 'none');
    } else {
      setDraftTextChoice('none');
    }

    setTracksDialogOpen(true);

    if (Capacitor.isNativePlatform() && !multiViewOpen) {
      void fetchNativeTracks();
    }

    if (item.type !== 'live' && !probedBackgroundRef.current) {
      probedBackgroundRef.current = true;
      void fetchStreamTracksMetadata(activeRawUrlRef.current);
    }
  };

  const applyTrackImmediate = async (
    kind: TracksTab,
    choice: string,
    closeAfter = false
  ) => {
    const video = videoRef.current as
      | (HTMLVideoElement & {
          audioTracks?: ArrayLike<{ enabled: boolean }>;
        })
      | null;

    if (kind === 'video') {
      setDraftVideoChoice(choice);
      if (choice === 'none') {
        setVideoDisabled(true);
      } else {
        setVideoDisabled(false);
        if (choice === 'auto') {
          setActiveLevel(-1);
          if (Capacitor.isNativePlatform() && !multiViewOpen) {
            try {
              if (NativePlayer && typeof NativePlayer.setVideoTrack === 'function') {
                void NativePlayer.setVideoTrack({ index: -1 });
              }
            } catch {}
          }
          if (shakaRef.current) shakaRef.current.configure({ abr: { enabled: true } });
          if (hlsRef.current) hlsRef.current.currentLevel = -1;
        } else if (choice.startsWith('native:')) {
          const trackIdx = Number(choice.slice(7));
          setActiveLevel(trackIdx);
          if (Capacitor.isNativePlatform() && !multiViewOpen) {
            try {
              if (NativePlayer && typeof NativePlayer.setVideoTrack === 'function') {
                void NativePlayer.setVideoTrack({ index: trackIdx });
              }
            } catch {}
          }
        } else if (choice.startsWith('shaka:')) {
          const trackId = Number(choice.slice(6));
          const variant = shakaVariantTracksRef.current.find((v) => v.id === trackId);
          if (shakaRef.current && variant) {
            shakaRef.current.configure({ abr: { enabled: false } });
            shakaRef.current.selectVariantTrack(variant, true, 1);
            setActiveLevel(trackId);
          }
        } else if (choice.startsWith('hls:')) {
          const lvl = Number(choice.slice(4));
          setActiveLevel(lvl);
          if (hlsRef.current) hlsRef.current.currentLevel = lvl;
        }
      }
      if (closeAfter) setTracksDialogOpen(false);
      return;
    }

    if (kind === 'audio') {
      setDraftAudioChoice(choice);
      if (choice === 'none') {
        if (video) video.muted = true;
        setIsMuted(true);
        if (Capacitor.isNativePlatform() && !multiViewOpen) {
          try {
            if (NativePlayer && typeof NativePlayer.setAudioTrack === 'function') {
              void NativePlayer.setAudioTrack({ index: -2 });
            }
          } catch {}
        }
      } else {
        if (video && video.muted) {
          video.muted = false;
        }
        setIsMuted(false);
        if (choice === 'auto') {
          setActivePlayerAudio(-1);
          if (Capacitor.isNativePlatform() && !multiViewOpen) {
            try {
              if (NativePlayer && typeof NativePlayer.setAudioTrack === 'function') {
                void NativePlayer.setAudioTrack({ index: -1 });
              }
            } catch {}
          } else if (
            shakaRef.current &&
            playerAudioTracks.length > 0 &&
            playerAudioTracks[0].rawShakaTrack
          ) {
            shakaRef.current.selectAudioTrack(playerAudioTracks[0].rawShakaTrack);
            setActivePlayerAudio(playerAudioTracks[0].id);
          } else if (hlsRef.current && playerAudioTracks.length > 0) {
            hlsRef.current.audioTrack = 0;
            setActivePlayerAudio(0);
          } else if (video?.audioTracks && video.audioTracks.length > 0) {
            for (let i = 0; i < video.audioTracks.length; i++) {
              video.audioTracks[i].enabled = i === 0;
            }
            setActivePlayerAudio(0);
          } else if (streamMode === 'transcode' && selectedTranscodeAudioIdx !== 0) {
            setTranscodeStartSec(Math.floor(effectivePlaybackSec));
            setSelectedTranscodeAudioIdx(0);
          }
        } else if (choice.startsWith('shaka:')) {
          const trackId = Number(choice.slice(6));
          const track = playerAudioTracks.find((a) => a.id === trackId);
          if (shakaRef.current && track?.rawShakaTrack) {
            shakaRef.current.selectAudioTrack(track.rawShakaTrack);
            setActivePlayerAudio(trackId);
          }
        } else if (choice.startsWith('hls:')) {
          const trackId = Number(choice.slice(4));
          if (hlsRef.current) {
            hlsRef.current.audioTrack = trackId;
            setActivePlayerAudio(trackId);
          }
        } else if (choice.startsWith('native:')) {
          const trackIdx = Number(choice.slice(7));
          setActivePlayerAudio(trackIdx);
          if (Capacitor.isNativePlatform() && !multiViewOpen) {
            try {
              if (NativePlayer && typeof NativePlayer.setAudioTrack === 'function') {
                void NativePlayer.setAudioTrack({ index: trackIdx });
              }
            } catch {}
          } else if (video?.audioTracks) {
            for (let i = 0; i < video.audioTracks.length; i++) {
              video.audioTracks[i].enabled = i === trackIdx;
            }
          }
        } else if (choice.startsWith('probe:')) {
          const audioIdx = Number(choice.slice(6));
          if (
            Number.isInteger(audioIdx) &&
            (streamMode !== 'transcode' || audioIdx !== selectedTranscodeAudioIdx)
          ) {
            setTranscodeStartSec(Math.floor(effectivePlaybackSec));
            setCurrentTime(0);
            setSelectedTranscodeAudioIdx(audioIdx);
            triedTranscodeRef.current = true;
            setStreamMode('transcode');
            showToast(
              `Switching audio to ${formatLangLabel(probeAudioTracks[audioIdx]?.language)}...`
            );
          }
        }
      }
      if (closeAfter) setTracksDialogOpen(false);
      return;
    }

    // kind === 'text'
    setDraftTextChoice(choice);
    if (choice === 'none') {
      setSubCues([]);
      setActiveCustomSubId(null);
      setActiveCustomSubLabel(null);
      if (Capacitor.isNativePlatform() && !multiViewOpen) {
        try {
          if (NativePlayer && typeof NativePlayer.setSubtitleTrack === 'function') {
            void NativePlayer.setSubtitleTrack({ index: -1 });
          }
        } catch {}
      }
      if (shakaRef.current) {
        shakaRef.current.selectTextTrack(null);
      }
      if (hlsRef.current) {
        hlsRef.current.subtitleTrack = -1;
      }
      if (video?.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          video.textTracks[i].mode = 'disabled';
        }
      }
      setActivePlayerSub(-1);
    } else if (choice === 'auto') {
      if (playerSubTracks.length > 0) {
        const englishTrack = playerSubTracks.find((t) => {
          const lang = (t.lang || '').toLowerCase();
          const name = (t.name || '').toLowerCase();
          return (
            lang === 'en' ||
            lang === 'eng' ||
            lang.startsWith('en-') ||
            lang.includes('english') ||
            name.includes('english')
          );
        });
        const chosen = englishTrack || playerSubTracks[0];
        if (chosen.source === 'native' && Capacitor.isNativePlatform() && !multiViewOpen) {
          try {
            if (NativePlayer && typeof NativePlayer.setSubtitleTrack === 'function') {
              void NativePlayer.setSubtitleTrack({ index: chosen.id });
            }
          } catch {}
          setActivePlayerSub(chosen.id);
        } else if (chosen.source === 'shaka' && shakaRef.current && chosen.rawShakaTrack) {
          shakaRef.current.selectTextTrack(chosen.rawShakaTrack);
          setActivePlayerSub(chosen.id);
        } else if (chosen.source === 'hls' && hlsRef.current) {
          hlsRef.current.subtitleTrack = chosen.id;
          hlsRef.current.subtitleDisplay = true;
          setActivePlayerSub(chosen.id);
        } else if (chosen.source === 'native' && video?.textTracks) {
          for (let i = 0; i < video.textTracks.length; i++) {
            video.textTracks[i].mode = i === chosen.id ? 'showing' : 'disabled';
          }
          setActivePlayerSub(chosen.id);
        }
        setSubCues([]);
        setActiveCustomSubId(null);
      } else if (probeSubTracks.length > 0) {
        await loadEmbeddedSubtitle(probeSubTracks[0]);
      } else if (Capacitor.isNativePlatform() && !multiViewOpen) {
        try {
          if (NativePlayer && typeof NativePlayer.setSubtitleTrack === 'function') {
            void NativePlayer.setSubtitleTrack({ index: 0 });
          }
        } catch {}
        setActivePlayerSub(0);
      }
    } else if (choice.startsWith('shaka:')) {
      const subId = Number(choice.slice(6));
      const sub = playerSubTracks.find((s) => s.id === subId);
      if (shakaRef.current && sub?.rawShakaTrack) {
        shakaRef.current.selectTextTrack(sub.rawShakaTrack);
        setActivePlayerSub(subId);
      }
      setSubCues([]);
      setActiveCustomSubId(null);
    } else if (choice.startsWith('hls:')) {
      const subId = Number(choice.slice(4));
      if (hlsRef.current) {
        hlsRef.current.subtitleTrack = subId;
        hlsRef.current.subtitleDisplay = true;
        setActivePlayerSub(subId);
      }
      setSubCues([]);
      setActiveCustomSubId(null);
    } else if (choice.startsWith('native:')) {
      const subIdx = Number(choice.slice(7));
      if (Capacitor.isNativePlatform() && !multiViewOpen) {
        try {
          if (NativePlayer && typeof NativePlayer.setSubtitleTrack === 'function') {
            void NativePlayer.setSubtitleTrack({ index: subIdx });
          }
        } catch {}
        setActivePlayerSub(subIdx);
      } else if (video?.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          video.textTracks[i].mode = i === subIdx ? 'showing' : 'disabled';
        }
        setActivePlayerSub(subIdx);
      }
      setSubCues([]);
      setActiveCustomSubId(null);
    } else if (choice.startsWith('embedded:')) {
      const subOrder = Number(choice.slice(9));
      const track = probeSubTracks.find((s) => s.streamOrder === subOrder);
      if (track) {
        await loadEmbeddedSubtitle(track);
      }
    }

    if (closeAfter) setTracksDialogOpen(false);
  };

  const loadEmbeddedSubtitle = async (track: ProbeSubtitleTrack) => {
    if (Capacitor.isNativePlatform()) {
      showToast('Use Search Online or .SRT/.VTT upload on Android.');
      return;
    }
    try {
      showToast(`Loading ${formatLangLabel(track.language)} subtitles...`);
      const res = await fetch(
        `/api/subtitles/extract?url=${encodeURIComponent(activeRawUrlRef.current)}&subIdx=${
          track.streamOrder
        }`
      );
      if (!res.ok) {
        showToast('Could not extract embedded subtitle track.');
        return;
      }
      const vttText = await res.text();
      const parsed = parseSubtitleTextToCues(vttText);
      if (parsed.length === 0) {
        showToast('No readable text cues found in embedded subtitle track.');
        return;
      }
      if (shakaRef.current) shakaRef.current.selectTextTrack(null);
      if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
      setSubCues(parsed);
      setActiveCustomSubId(`embedded:${track.streamOrder}`);
      setActiveCustomSubLabel(`${formatLangLabel(track.language)} (Embedded)`);
      showToast(`Loaded ${formatLangLabel(track.language)} subtitles`);
    } catch {
      showToast('Failed to extract embedded subtitle.');
    }
  };

  const runOnlineSubtitleSearch = async () => {
    const q = subSearchQuery.trim();
    if (!q) return;
    setSubSearching(true);
    setSubSearchError(null);
    try {
      const data = await searchOnlineSubtitles({
        query: q,
        type: item.type === 'series' ? 'series' : 'movie',
        season: subSearchSeason || '1',
        episode: subSearchEpisode || '1',
        lang: subSearchLang,
        apiKey: settings.openSubtitlesApiKey,
      });
      setSubImdbMatch(
        data.imdbId
          ? { title: data.matchedTitle || q, year: data.matchedYear || '' }
          : null
      );
      setSubResults(Array.isArray(data.subtitles) ? data.subtitles : []);
      if (!data.subtitles || data.subtitles.length === 0) {
        setSubSearchError(
          'No subtitles found for that title/language. Try shortening the movie name or switching language to All.'
        );
      }
    } catch (err) {
      setSubSearchError(err instanceof Error ? err.message : 'Subtitle search error.');
    } finally {
      setSubSearching(false);
    }
  };

  const handleLoadOnlineSubtitle = async (sub: OnlineSubtitleResult) => {
    setSubLoadingId(sub.id);
    setSubSearchError(null);
    try {
      const vttText = await loadOnlineSubtitleText(sub, settings.openSubtitlesApiKey);
      const parsed = parseSubtitleTextToCues(vttText);
      if (parsed.length === 0) {
        throw new Error('Subtitle file contained no cues.');
      }
      if (shakaRef.current) shakaRef.current.selectTextTrack(null);
      if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
      setSubCues(parsed);
      setActiveCustomSubId(`custom:online-${sub.id}`);
      setActiveCustomSubLabel(`${formatLangLabel(sub.lang)} · Online`);
      setDraftTextChoice(`custom:online-${sub.id}`);
      setSubSearchOpen(false);
      showToast(`Subtitles loaded (${formatLangLabel(sub.lang)})`);
    } catch (err) {
      setSubSearchError(err instanceof Error ? err.message : 'Failed to load subtitle.');
    } finally {
      setSubLoadingId(null);
    }
  };

  const handleLocalSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSubtitleTextToCues(text);
      if (parsed.length === 0) {
        showToast('No readable cues found in subtitle file.');
        return;
      }
      if (shakaRef.current) shakaRef.current.selectTextTrack(null);
      if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
      setSubCues(parsed);
      setActiveCustomSubId('custom:local');
      setActiveCustomSubLabel(file.name);
      setDraftTextChoice('custom:local');
      setTracksDialogOpen(false);
      showToast(`Loaded ${file.name}`);
    } catch {
      showToast('Failed to read subtitle file.');
    }
  };

  // Sync playback speed to video element
  useEffect(() => {
    const video = videoRef.current;
    if (video && item.type !== 'live') {
      video.playbackRate = playbackRate;
    }
  }, [item.type, playbackRate, retryToken, streamMode]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        tracksDialogOpen ||
        subSearchOpen
      ) {
        if (e.key === 'Escape' || e.key === 'Backspace') {
          if (
            !(
              e.target instanceof HTMLInputElement ||
              e.target instanceof HTMLTextAreaElement
            ) ||
            e.key === 'Escape'
          ) {
            setTracksDialogOpen(false);
            setSubSearchOpen(false);
          }
        }
        return;
      }
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        stopPlayback();
        return;
      }
      if (isLocked) {
        return;
      }
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName?.toLowerCase();
      const isControlFocused =
        activeTag === 'button' || activeTag === 'a' || activeTag === 'select' || activeTag === 'input';

      revealHud();

      if (e.key === 'Enter') {
        if (!isControlFocused) {
          e.preventDefault();
          const playBtn = document.querySelector<HTMLButtonElement>(
            '[data-player-ui="true"] button[aria-label*="Play"], [data-player-ui="true"] button[aria-label*="Pause"], [data-player-ui="true"] button'
          );
          if (playBtn) {
            playBtn.focus();
          } else {
            togglePlay();
          }
        }
        return;
      }

      // When a player icon/button is focused on Fire Stick, let Arrow keys move the blue focus box freely
      if (isControlFocused && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        return;
      }

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if ((e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') && canSeekVod) {
        e.preventDefault();
        seekBy(-10);
      } else if ((e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') && canSeekVod) {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      } else if (e.key.toLowerCase() === 's') {
        stopPlayback();
      } else if (e.key === 'ArrowUp' && hasPrev) {
        e.preventDefault();
        onSwitchChannel(channelQueue[currentIdx - 1]);
      } else if (e.key === 'ArrowDown' && hasNext) {
        e.preventDefault();
        onSwitchChannel(channelQueue[currentIdx + 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    canSeekVod,
    channelQueue,
    currentIdx,
    hasNext,
    hasPrev,
    isLocked,
    onSwitchChannel,
    revealHud,
    seekBy,
    stopPlayback,
    subSearchOpen,
    toggleFullscreen,
    toggleMute,
    togglePlay,
    tracksDialogOpen,
  ]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Safeguard: never leave the loading overlay visible once video frames/time are advancing
  useEffect(() => {
    if (!loading || errorMsg) return;
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || v.ended || v.readyState < 2) return;
      const decodedFrames =
        typeof v.getVideoPlaybackQuality === 'function'
          ? v.getVideoPlaybackQuality().totalVideoFrames
          : 0;
      if (
        v.currentTime > 0.05 ||
        v.currentTime > lastProgressTimeRef.current ||
        decodedFrames > lastDecodedFramesRef.current
      ) {
        if (v.currentTime > 0) lastProgressTimeRef.current = v.currentTime;
        if (decodedFrames > 0) lastDecodedFramesRef.current = decodedFrames;
        clearLoadingState();
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [clearLoadingState, errorMsg, loading]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      StatusBar.hide().catch(() => {});
    }
    return () => {
      if (Capacitor.isNativePlatform()) {
        StatusBar.show().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    revealHud();
    void getNativeMediaVolume(videoRef.current).then((vol) => {
      setVolumeLevel(vol);
    });
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (waitingTimerRef.current) window.clearTimeout(waitingTimerRef.current);
      if (aspectBadgeTimerRef.current) window.clearTimeout(aspectBadgeTimerRef.current);
      if (gestureHudTimerRef.current) window.clearTimeout(gestureHudTimerRef.current);
    };
  }, [revealHud]);

  // Instant Portrait vs Landscape Viewport & matchMedia Transition (no black screen delay)
  useEffect(() => {
    const landscapeMql =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: landscape)')
        : null;

    const applyOrientationNow = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isLandscapeNow =
        detectIsTVDevice() || Boolean(landscapeMql?.matches) || w > h;

      if (isLandscapeNow) {
        // Immediately hide portrait info card underneath with zero React animation delay
        if (portraitCardRef.current) {
          portraitCardRef.current.style.display = 'none';
        }
        if (portraitTopBarRef.current) {
          portraitTopBarRef.current.style.display = 'none';
        }
        if (Capacitor.isNativePlatform() && !multiViewOpen) {
          if (lastAppliedPortraitRef.current !== false) {
            lastAppliedPortraitRef.current = false;
            try {
              if (NativePlayer && typeof NativePlayer.setPortrait === 'function') {
                void NativePlayer.setPortrait({ isPortrait: false });
              }
              if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
                void NativePlayer.setImmersive({ enabled: true });
              }
            } catch {}
          }
        }
      } else {
        if (portraitCardRef.current) {
          portraitCardRef.current.style.display = '';
        }
        if (portraitTopBarRef.current) {
          portraitTopBarRef.current.style.display = '';
        }
      }

      setIsLandscapeMedia(isLandscapeNow);
      setViewportSize({ width: w, height: h });
      if (w >= h && w >= 720) {
        setLandscapeForced(false);
      }
    };

    applyOrientationNow();
    window.addEventListener('resize', applyOrientationNow);
    window.addEventListener('orientationchange', applyOrientationNow);
    if (landscapeMql) {
      if (typeof landscapeMql.addEventListener === 'function') {
        landscapeMql.addEventListener('change', applyOrientationNow);
      } else if (typeof landscapeMql.addListener === 'function') {
        landscapeMql.addListener(applyOrientationNow);
      }
    }
    return () => {
      window.removeEventListener('resize', applyOrientationNow);
      window.removeEventListener('orientationchange', applyOrientationNow);
      if (landscapeMql) {
        if (typeof landscapeMql.removeEventListener === 'function') {
          landscapeMql.removeEventListener('change', applyOrientationNow);
        } else if (typeof landscapeMql.removeListener === 'function') {
          landscapeMql.removeListener(applyOrientationNow);
        }
      }
    };
  }, [multiViewOpen]);

  // Keep Playing Outside the App: Auto Picture-in-Picture + MediaSession + Background Resume
  useEffect(() => {
    wasPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: catchupTitle || item.name,
          artist: epgListings[0]?.title || item.categoryName || 'iMStream',
          album: playlist.name,
          artwork: item.logo ? [{ src: item.logo, sizes: '256x256', type: 'image/png' }] : [],
        });
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
        navigator.mediaSession.setActionHandler('play', () => {
          userPausedRef.current = false;
          videoRef.current?.play().catch(() => {});
        });
        navigator.mediaSession.setActionHandler('pause', () => {
          userPausedRef.current = true;
          videoRef.current?.pause();
        });
        navigator.mediaSession.setActionHandler('previoustrack', hasPrev ? () => {
          onSwitchChannel(channelQueue[currentIdx - 1]);
        } : null);
        navigator.mediaSession.setActionHandler('nexttrack', hasNext ? () => {
          onSwitchChannel(channelQueue[currentIdx + 1]);
        } : null);
      } catch {
        // Ignore MediaSession unsupported browsers
      }
    }
  }, [catchupTitle, channelQueue, currentIdx, epgListings, hasNext, hasPrev, isPlaying, item.categoryName, item.logo, item.name, onSwitchChannel, playlist.name]);

  useEffect(() => {
    const triggerBackgroundPip = () => {
      const video = videoRef.current;
      if (!video || (!wasPlayingRef.current && video.paused)) return;
      void enterNativeOrWebPip(video);
    };

    const onVisibility = () => {
      if (document.hidden) {
        triggerBackgroundPip();
      } else if (wasPlayingRef.current && !userPausedRef.current && videoRef.current?.paused) {
        videoRef.current.play().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', triggerBackgroundPip);

    let removeCapListener: (() => void) | undefined;
    const capApp = (
      window as unknown as {
        Capacitor?: {
          Plugins?: {
            App?: {
              addListener?: (
                evt: string,
                cb: (state: { isActive: boolean }) => void
              ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
            };
          };
        };
      }
    ).Capacitor?.Plugins?.App;

    if (capApp && typeof capApp.addListener === 'function') {
      try {
        const res = capApp.addListener('appStateChange', (state) => {
          if (!state.isActive) {
            triggerBackgroundPip();
          } else if (wasPlayingRef.current && !userPausedRef.current && videoRef.current?.paused) {
            videoRef.current.play().catch(() => {});
          }
        });
        if (res && typeof (res as Promise<{ remove: () => Promise<void> }>).then === 'function') {
          void (res as Promise<{ remove: () => Promise<void> }>).then((handle) => {
            removeCapListener = () => void handle.remove();
          });
        } else if (res && typeof (res as { remove: () => void }).remove === 'function') {
          removeCapListener = () => (res as { remove: () => void }).remove();
        }
      } catch {
        // Ignore Capacitor App plugin listener error
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', triggerBackgroundPip);
      removeCapListener?.();
    };
  }, []);

  const cycleAspectMode = useCallback(() => {
    setAspectMode((prev) => {
      const idx = ASPECT_MODES.findIndex((m) => m.id === prev);
      const next = ASPECT_MODES[(idx + 1) % ASPECT_MODES.length];
      setAspectBadge(next.label);
      if (aspectBadgeTimerRef.current) window.clearTimeout(aspectBadgeTimerRef.current);
      aspectBadgeTimerRef.current = window.setTimeout(() => setAspectBadge(null), 1800);
      return next.id;
    });
    revealHud();
  }, [revealHud]);

  const handleHardwareBack = useCallback((): boolean => {
    if (multiViewPickerSlot !== null) {
      setMultiViewPickerSlot(null);
      return true;
    }
    if (multiViewOpen) {
      setMultiViewOpen(false);
      return true;
    }
    if (subSearchOpen) {
      setSubSearchOpen(false);
      return true;
    }
    if (tracksDialogOpen) {
      setTracksDialogOpen(false);
      return true;
    }
    if (showChannelsDrawer) {
      setShowChannelsDrawer(false);
      return true;
    }
    if (showInfoOverlay) {
      setShowInfoOverlay(false);
      return true;
    }
    return false;
  }, [
    multiViewOpen,
    multiViewPickerSlot,
    showChannelsDrawer,
    showInfoOverlay,
    subSearchOpen,
    tracksDialogOpen,
  ]);

  useEffect(() => {
    onRegisterBackHandler?.(handleHardwareBack);
    return () => {
      onRegisterBackHandler?.(null);
    };
  }, [handleHardwareBack, onRegisterBackHandler]);

  const applyBrightnessChange = useCallback((val: number | 'auto') => {
    if (val === 'auto') {
      setBrightnessAuto(true);
      setBrightness(1);
      setNativeScreenBrightness('auto');
      return;
    }
    const clamped = Math.max(0.2, Math.min(1, val));
    setBrightnessAuto(false);
    setBrightness(clamped);
    setNativeScreenBrightness(clamped);
  }, []);

  const applyVolumeChange = useCallback(async (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeLevel(clamped);
    setIsMuted(clamped === 0);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = clamped === 0;
    }
    if (Capacitor.isNativePlatform()) {
      const pct = Math.round(clamped * 100);
      try {
        if (NativePlayer && typeof NativePlayer.setVolume === 'function') {
          await NativePlayer.setVolume({ level: pct });
        } else if (SystemVolume && typeof SystemVolume.setVolume === 'function') {
          await SystemVolume.setVolume({ level: pct });
        }
      } catch {
        // Fallback
      }
    }
    void setNativeMediaVolume(clamped, videoRef.current);
  }, []);

  const enterLandscapeFullscreen = useCallback(async () => {
    setIsFullscreen(true);
    if (Capacitor.isNativePlatform()) {
      try {
        await ScreenOrientation.unlock();
        await StatusBar.hide();
        if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
          await NativePlayer.setImmersive({ enabled: true });
        }
        if (NativePlayer && typeof NativePlayer.setPortrait === 'function') {
          await NativePlayer.setPortrait({ isPortrait: false });
        } else if (NativePlayer && typeof NativePlayer.updateLayout === 'function') {
          await NativePlayer.updateLayout({
            isPortrait: false,
            width: window.innerWidth,
            height: window.innerHeight,
          });
        }
      } catch {
        // Ignore
      }
    } else {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Ignore
      }
    }
  }, []);

  const exitLandscapeFullscreen = useCallback(async () => {
    if (detectIsTVDevice()) {
      setIsFullscreen(true);
      if (Capacitor.isNativePlatform()) {
        try {
          if (NativePlayer && typeof NativePlayer.setPortrait === 'function') {
            await NativePlayer.setPortrait({ isPortrait: false });
          }
          if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
            await NativePlayer.setImmersive({ enabled: true });
          }
        } catch {}
      }
      return;
    }
    setIsFullscreen(false);
    if (Capacitor.isNativePlatform()) {
      try {
        await ScreenOrientation.lock({ orientation: 'portrait' });
        await StatusBar.show();
        if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
          await NativePlayer.setImmersive({ enabled: false });
        }
        if (NativePlayer && typeof NativePlayer.setPortrait === 'function') {
          await NativePlayer.setPortrait({ isPortrait: true });
        } else if (NativePlayer && typeof NativePlayer.updateLayout === 'function') {
          const h = Math.round((window.innerWidth * 9) / 16);
          await NativePlayer.updateLayout({
            isPortrait: true,
            width: window.innerWidth,
            height: h,
          });
        }
      } catch {
        // Ignore
      }
    } else {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
    }
  }, []);

  // Automatic physical phone tilt / orientation sensor rotation listener
  useEffect(() => {
    let landscapeTimer: number | null = null;
    let portraitTimer: number | null = null;

    const handleOrientationChange = (e: DeviceOrientationEvent) => {
      const beta = e.beta;
      const gamma = e.gamma;
      if (beta === null || gamma === null) return;

      if (Math.abs(gamma) > 45 && Math.abs(beta) < 45) {
        if (!landscapeTimer && !isFullscreen) {
          landscapeTimer = window.setTimeout(() => {
            void enterLandscapeFullscreen();
          }, 400);
        }
        if (portraitTimer) {
          window.clearTimeout(portraitTimer);
          portraitTimer = null;
        }
      } else if (Math.abs(beta) > 50) {
        if (!portraitTimer && isFullscreen) {
          portraitTimer = window.setTimeout(() => {
            void exitLandscapeFullscreen();
          }, 400);
        }
        if (landscapeTimer) {
          window.clearTimeout(landscapeTimer);
          landscapeTimer = null;
        }
      }
    };

    let tiltTimer: number | null = null;
    let pendingOrientation: 'landscape' | 'portrait' | null = null;
    let lockCooldownUntil = 0;

    const handleDeviceMotion = (e: DeviceMotionEvent) => {
      if (Date.now() < lockCooldownUntil) return;

      const acc = e.accelerationIncludingGravity;
      if (!acc || acc.x === null || acc.y === null) return;

      const absX = Math.abs(acc.x);
      const absY = Math.abs(acc.y);

      // Ignore when phone is lying flat on a table
      if (absX < 5 && absY < 5) return;

      const target: 'landscape' | 'portrait' | null =
        absX > 6.8 && absY < 4.8 ? 'landscape' :
        absY > 5.2 && absX < 4.5 ? 'portrait' : null;

      if (!target) return;

      // Check actual current screen dimensions
      const currentlyLandscape = window.innerWidth > window.innerHeight;
      if ((target === 'landscape' && currentlyLandscape) || (target === 'portrait' && !currentlyLandscape)) {
        pendingOrientation = null;
        if (tiltTimer) {
          window.clearTimeout(tiltTimer);
          tiltTimer = null;
        }
        return;
      }

      if (pendingOrientation === target) return;
      pendingOrientation = target;

      if (tiltTimer) window.clearTimeout(tiltTimer);
      tiltTimer = window.setTimeout(async () => {
        pendingOrientation = null;
        lockCooldownUntil = Date.now() + 1800;
        try {
          if (target === 'landscape') {
            await ScreenOrientation.lock({ orientation: 'landscape' });
            setIsFullscreen(true);
          } else {
            await ScreenOrientation.lock({ orientation: 'portrait' });
            setIsFullscreen(false);
          }
        } catch {
          // Ignore on desktop browsers
        }
      }, 350);
    };

    if (typeof window !== 'undefined' && 'DeviceMotionEvent' in window) {
      window.addEventListener('devicemotion', handleDeviceMotion);
    }

    return () => {
      if (tiltTimer) window.clearTimeout(tiltTimer);
      if (landscapeTimer) window.clearTimeout(landscapeTimer);
      if (portraitTimer) window.clearTimeout(portraitTimer);
      if (typeof window !== 'undefined' && 'DeviceMotionEvent' in window) {
        window.removeEventListener('devicemotion', handleDeviceMotion);
      }
    };

  }, [enterLandscapeFullscreen, exitLandscapeFullscreen, isFullscreen]);

  const isTvOrLandscape =
    detectIsTVDevice() ||
    isLandscapeMedia ||
    (typeof window !== 'undefined' && window.innerWidth > window.innerHeight);

  const isPortraitLayout =
    !isTvOrLandscape &&
    !isFullscreen &&
    !landscapeForced &&
    !multiViewOpen &&
    viewportSize.height > viewportSize.width &&
    viewportSize.width < 900;

  isPortraitRef.current = isPortraitLayout;

  // Native ExoPlayer lifecycle bridge for instant playback on Android (NEVER restart on orientation changes)
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || multiViewOpen) return;

    const rawDirectUrl =
      item.type === 'live' && playlist.serverUrl && playlist.username && playlist.password && item.streamId
        ? `${playlist.serverUrl.replace(/\/+$/, '')}/live/${encodeURIComponent(playlist.username)}/${encodeURIComponent(playlist.password)}/${item.streamId}.ts`
        : (catchupOverrideUrl || item.streamUrl);

    activeRawUrlRef.current = rawDirectUrl;
    const screenW = typeof window !== 'undefined' ? window.innerWidth : 1080;
    const screenH = typeof window !== 'undefined' ? window.innerHeight : 1920;
    const initPortrait =
      isTvOrLandscape || screenW > screenH ? false : isPortraitRef.current;
    const boxHeight = initPortrait ? Math.round((screenW * 9) / 16) : screenH;

    let cancelled = false;
    setCurrentTime(0);
    setDuration(0);
    currentTimeRef.current = 0;
    durationRef.current = 0;
    userPausedRef.current = false;

    try {
      if (NativePlayer && typeof NativePlayer.play === 'function') {
        void Promise.resolve(
          NativePlayer.play({
            url: rawDirectUrl,
            headers: {
              'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
            },
            isPortrait: initPortrait,
            height: boxHeight,
            width: screenW,
            mode: aspectMode,
          })
        ).then(async () => {
          if (cancelled) return;
          if (
            item.type !== 'live' &&
            resumeEnabledRef.current &&
            initialProgressRef.current > 10 &&
            typeof NativePlayer.seekTo === 'function'
          ) {
            isSeekingRef.current = true;
            setCurrentTime(initialProgressRef.current);
            currentTimeRef.current = initialProgressRef.current;
            await NativePlayer.seekTo({ seconds: initialProgressRef.current }).catch(() => {});
            seekCooldownUntilRef.current = Date.now() + 500;
            lockSeekingWindow(500);
          }
          void fetchNativeTracks();
        });
        clearLoadingState();
        setIsPlaying(true);
      }
    } catch {
      // Fallback
    }

    // For Movies and Series, re-query ExoPlayer embedded tracks after 1.5s
    // so tracks parsed asynchronously after playback starts appear automatically.
    let subDelayTimer: number | null = null;
    if (item.type !== 'live') {
      subDelayTimer = window.setTimeout(() => {
        if (!cancelled) {
          void fetchNativeTracks();
        }
      }, 1500);
    }

    return () => {
      cancelled = true;
      if (subDelayTimer !== null) {
        window.clearTimeout(subDelayTimer);
      }
      try {
        if (NativePlayer && typeof NativePlayer.stop === 'function') {
          void NativePlayer.stop();
        }
      } catch {}
    };
    // Intentionally omit isPortraitLayout & aspectMode so rotating NEVER stops or restarts playback
  }, [
    catchupOverrideUrl,
    clearLoadingState,
    item.id,
    item.streamId,
    item.streamUrl,
    item.type,
    lockSeekingWindow,
    multiViewOpen,
    playlist.password,
    playlist.serverUrl,
    playlist.username,
    retryToken,
  ]);

  // Zero-delay sizing, immersive mode, & resize mode updates when orientation or screen fit changes
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || multiViewOpen) return;
    try {
      const screenW = typeof window !== 'undefined' ? window.innerWidth : 1080;
      const screenH = typeof window !== 'undefined' ? window.innerHeight : 1920;
      const targetPortrait =
        isTvOrLandscape || screenW > screenH ? false : isPortraitLayout;
      const boxHeight = targetPortrait ? Math.round((screenW * 9) / 16) : screenH;
      if (lastAppliedPortraitRef.current !== targetPortrait) {
        lastAppliedPortraitRef.current = targetPortrait;
        if (NativePlayer && typeof NativePlayer.setPortrait === 'function') {
          void NativePlayer.setPortrait({ isPortrait: targetPortrait });
        } else if (NativePlayer && typeof NativePlayer.updateLayout === 'function') {
          void NativePlayer.updateLayout({
            isPortrait: targetPortrait,
            height: boxHeight,
            width: screenW,
          });
        }
        if (NativePlayer && typeof NativePlayer.setImmersive === 'function') {
          void NativePlayer.setImmersive({ enabled: !targetPortrait });
        }
      }
      if (NativePlayer && typeof NativePlayer.setResizeMode === 'function') {
        void NativePlayer.setResizeMode({ mode: aspectMode });
      }
    } catch {}
  }, [aspectMode, isPortraitLayout, isTvOrLandscape, multiViewOpen]);

  // Poll Native ExoPlayer position every 1s unless a user seek lock is active
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || multiViewOpen) return;
    let disposed = false;
    let saveTick = 0;

    const pollPosition = async () => {
      if (
        disposed ||
        isDraggingScrubberRef.current ||
        isSeekingRef.current ||
        Date.now() < seekCooldownUntilRef.current
      ) {
        return;
      }
      if (!NativePlayer || typeof NativePlayer.getPosition !== 'function') return;
      try {
        const res = await NativePlayer.getPosition();
        if (
          disposed ||
          isDraggingScrubberRef.current ||
          isSeekingRef.current ||
          Date.now() < seekCooldownUntilRef.current ||
          !res
        ) {
          return;
        }

        const rawPosMs =
          typeof res.positionMs === 'number'
            ? res.positionMs
            : typeof res.position === 'number'
              ? res.position * 1000
              : 0;
        const rawDurMs =
          typeof res.durationMs === 'number'
            ? res.durationMs
            : typeof res.duration === 'number'
              ? res.duration * 1000
              : 0;

        const posSec = Math.max(0, rawPosMs / 1000);
        const durSec = Math.max(0, rawDurMs / 1000);

        if (durSec > 0) {
          setDuration(durSec);
          durationRef.current = durSec;
        }
        if (Number.isFinite(posSec)) {
          setCurrentTime(posSec);
          currentTimeRef.current = posSec;
        }

        saveTick += 1;
        if (item.type !== 'live' && saveTick % 5 === 0 && posSec > 2) {
          onProgressUpdate(item, posSec, durSec, episodeLabel);
        }
      } catch {
        // Ignore transient bridge polling errors
      }
    };

    const timer = window.setInterval(() => {
      void pollPosition();
    }, 1000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [episodeLabel, item, multiViewOpen, onProgressUpdate]);

  const barsVisible =
    !isLocked &&
    (showHud ||
      !isPlaying ||
      Boolean(errorMsg) ||
      tracksDialogOpen ||
      subSearchOpen ||
      showChannelsDrawer ||
      showInfoOverlay);

  const filteredDrawerChannels = useMemo(() => {
    const q = drawerSearch.trim().toLowerCase();
    if (!q) return channelQueue.slice(0, 150);
    return channelQueue
      .filter(
        (ch) =>
          ch.name.toLowerCase().includes(q) || ch.categoryName.toLowerCase().includes(q)
      )
      .slice(0, 150);
  }, [channelQueue, drawerSearch]);

  const filteredMultiViewCandidates = useMemo(() => {
    const q = multiViewSearch.trim().toLowerCase();
    const list = q
      ? channelQueue.filter(
          (ch) =>
            ch.name.toLowerCase().includes(q) || ch.categoryName.toLowerCase().includes(q)
        )
      : channelQueue;
    return list.slice(0, 80);
  }, [channelQueue, multiViewSearch]);

  const handleOpenMultiView = useCallback(() => {
    setMultiViewChannels((prev) => {
      if (prev.some(Boolean)) return prev;
      const others = channelQueue.filter((c) => c.id !== item.id);
      return [others[0] || null, others[1] || null, others[2] || null];
    });
    setMultiViewOpen((o) => !o);
  }, [channelQueue, item.id]);

  const handlePlayCatchupProgram = (epg: EpgListing) => {
    if (
      playlist.sourceType !== 'xtream' ||
      !playlist.serverUrl ||
      !playlist.username ||
      !playlist.password ||
      !item.streamId ||
      !epg.startTimestamp
    ) {
      showToast('Catch-Up archive metadata unavailable for this program.');
      return;
    }
    const base = playlist.serverUrl.replace(/\/+$/, '');
    const u = encodeURIComponent(playlist.username);
    const p = encodeURIComponent(playlist.password);
    const startDate = new Date(epg.startTimestamp * 1000);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const startFormatted = `${startDate.getFullYear()}-${pad2(
      startDate.getMonth() + 1
    )}-${pad2(startDate.getDate())}:${pad2(startDate.getHours())}-${pad2(
      startDate.getMinutes()
    )}`;
    const durationMins =
      epg.stopTimestamp && epg.stopTimestamp > epg.startTimestamp
        ? Math.max(15, Math.round((epg.stopTimestamp - epg.startTimestamp) / 60))
        : 60;
    const archiveUrl = `${base}/timeshift/${u}/${p}/${durationMins}/${startFormatted}/${item.streamId}.m3u8`;
    setCatchupOverrideUrl(archiveUrl);
    setCatchupTitle(`Catch-Up: ${epg.title}`);
    setShowChannelsDrawer(false);
    setRetryToken((t) => t + 1);
    showToast(`Loading Catch-Up: ${epg.title}`);
  };

  const anyModalOpen =
    tracksDialogOpen ||
    subSearchOpen ||
    showChannelsDrawer ||
    showInfoOverlay ||
    multiViewPickerSlot !== null;

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLocked || errorMsg || multiViewOpen || anyModalOpen) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-player-ui="true"]')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const relX = offsetX / Math.max(rect.width, 1);
    const isLeftEdge = offsetX <= 52 && item.type === 'live' && channelQueue.length > 0;
    const zone: 'left' | 'right' | 'center' =
      relX <= 0.45 ? 'left' : relX >= 0.55 ? 'right' : 'center';

    if (zone === 'center' && !isLeftEdge) {
      gestureStateRef.current = null;
      return;
    }

    gestureStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      zone,
      isLeftEdge,
      gestureAxis: null,
      initialValue:
        zone === 'left' ? brightness : volumeLevel,
      stageHeight: Math.max(rect.height, 220),
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (anyModalOpen) {
      gestureStateRef.current = null;
      return;
    }
    const g = gestureStateRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.gestureAxis) {
      if (g.isLeftEdge && dx >= 32 && Math.abs(dx) > Math.abs(dy)) {
        g.gestureAxis = 'edge_drawer';
        suppressNextStageClickRef.current = true;
        setShowChannelsDrawer(true);
        gestureStateRef.current = null;
        return;
      }
      if (Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy)) {
        gestureStateRef.current = null;
        return;
      }
      if (Math.abs(dy) < 14 || g.zone === 'center') return;
      g.gestureAxis = 'vertical';
      suppressNextStageClickRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
    }

    if (g.gestureAxis !== 'vertical') return;

    if (gestureHudTimerRef.current) {
      window.clearTimeout(gestureHudTimerRef.current);
      gestureHudTimerRef.current = null;
    }

    const sensitivity = Math.max(160, g.stageHeight * 0.55);
    const deltaRatio = -dy / sensitivity;

    if (g.zone === 'left') {
      const nextBrightness = Math.max(0.2, Math.min(1, g.initialValue + deltaRatio));
      applyBrightnessChange(nextBrightness);
      revealHud();
    } else if (g.zone === 'right') {
      const nextVol = Math.max(0, Math.min(1, g.initialValue + deltaRatio));
      applyVolumeChange(nextVol);
      revealHud();
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureStateRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureStateRef.current = null;

    if (g.gestureAxis === 'vertical') {
      gestureHudTimerRef.current = window.setTimeout(() => {
        setGestureHud(null);
      }, 850);
      window.setTimeout(() => {
        suppressNextStageClickRef.current = false;
      }, 100);
    }
  };

  const handleVideoStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (anyModalOpen) return;
    if (suppressNextStageClickRef.current) {
      suppressNextStageClickRef.current = false;
      return;
    }

    if (isLocked) {
      setShowUnlockHint(true);
      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
      lockHintTimerRef.current = window.setTimeout(() => setShowUnlockHint(false), 3000);
      return;
    }

    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(rect.width, 1);

    if (canSeekVod && lastTapRef.current && now - lastTapRef.current.time < 300) {
      if (relX < 0.35) {
        seekBy(-10);
        lastTapRef.current = null;
        return;
      }
      if (relX > 0.65) {
        seekBy(10);
        lastTapRef.current = null;
        return;
      }
    }
    lastTapRef.current = { time: now, x: relX };

    if (showHud && isPlaying) {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      setShowHud(false);
    } else {
      revealHud();
    }
  };

  const probeVideoLabel = useMemo(() => {
    if (!probeVideoTrack) return null;
    const dims =
      probeVideoTrack.width && probeVideoTrack.height
        ? `${probeVideoTrack.width} × ${probeVideoTrack.height}`
        : probeVideoTrack.codec.toUpperCase();
    const rate = formatBitrateMbps(probeVideoTrack.bitRate);
    return rate ? `${dims}, ${rate}` : dims;
  }, [probeVideoTrack]);

  const currentEpg = epgListings[0] || null;
  const currentEpgProgress = useMemo(() => {
    if (!currentEpg?.startTimestamp || !currentEpg?.stopTimestamp) return 0;
    const total = currentEpg.stopTimestamp - currentEpg.startTimestamp;
    if (total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round(((epgNowTick - currentEpg.startTimestamp) / total) * 100)));
  }, [currentEpg, epgNowTick]);

  const epgTimeFormat = (ts?: number, fallbackStr?: string): string => {
    if (ts && Number.isFinite(ts) && ts > 0) {
      const d = new Date(ts * 1000);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (fallbackStr) {
      const match = fallbackStr.match(/\b(\d{2}:\d{2})/);
      if (match) return match[1];
    }
    return '';
  };

  const renderVideoStageOverlays = (compactPortrait: boolean) => (
    <>
      {/* Brightness Scrim Overlay */}
      {brightness < 0.99 && (
        <div
          className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-75"
          style={{ opacity: Math.max(0, (1 - brightness) * 0.85) }}
        />
      )}

      {videoDisabled && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
          <Volume2 className="h-9 w-9 text-blue-400 mb-2" />
          <span className="text-xs sm:text-sm font-medium text-slate-300">Audio Only Mode</span>
        </div>
      )}

      {/* Synced WebVTT / SRT Subtitle Overlay */}
      {activeSubtitleText && !errorMsg && (
        <div
          className={`pointer-events-none absolute inset-x-4 z-10 flex justify-center transition-all duration-200 ${
            compactPortrait
              ? 'bottom-3'
              : barsVisible
                ? 'bottom-28 sm:bottom-32'
                : 'bottom-6 sm:bottom-10'
          }`}
        >
          <div
            className={`max-w-3xl whitespace-pre-line rounded-xl bg-black/75 px-3.5 py-1.5 text-center font-medium leading-snug text-white shadow-lg ${
              subSize === 'sm'
                ? 'text-xs sm:text-sm'
                : subSize === 'lg'
                  ? 'text-lg sm:text-2xl'
                  : 'text-sm sm:text-lg'
            }`}
          >
            {activeSubtitleText}
          </div>
        </div>
      )}

      {/* Double-tap Seek Side Flash */}
      {seekFlash && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-xl bg-black/75 px-4 py-2 font-mono text-sm font-bold text-white backdrop-blur-md ${
            seekFlash.side === 'left' ? 'left-6' : 'right-6'
          }`}
        >
          {seekFlash.label}
        </div>
      )}

      {/* Aspect Ratio / Screen Fit Badge */}
      {aspectBadge && (
        <div className="pointer-events-none absolute top-14 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-white/15 bg-black/80 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xl backdrop-blur-md">
          Screen Fit: {aspectBadge}
        </div>
      )}


      {/* Toast Notification */}
      {playerToast && (
        <div
          className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 rounded-xl border border-white/15 bg-[#10141F]/95 px-4 py-2 text-xs font-medium text-slate-200 shadow-xl ${
            compactPortrait ? 'bottom-3' : barsVisible ? 'bottom-28' : 'bottom-8'
          }`}
        >
          {playerToast}
        </div>
      )}

      {/* Loading Spinner (Opaque dark backdrop before first frame to hide Android default grey play poster) */}
      {loading && !errorMsg && !Capacitor.isNativePlatform() && (
        <div
          className={`pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center ${
            hasPlaybackStartedRef.current ? 'bg-[#09090b]/70 backdrop-blur-[2px]' : 'bg-[#09090b]'
          }`}
        >
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-blue-500" />
          <span className="mt-2.5 text-xs font-medium text-slate-300">
            {streamMode === 'transcode'
              ? 'Starting fast stream remux...'
              : `Loading stream (${activeEngineLabel})...`}
          </span>
        </div>
      )}
    </>
  );

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-40 flex flex-col text-white select-none ${
        Capacitor.isNativePlatform() && !multiViewOpen
          ? isPortraitLayout ? 'bg-transparent pt-[max(env(safe-area-inset-top),28px)]' : 'bg-transparent'
          : isPortraitLayout ? 'bg-[#09090b] pt-[env(safe-area-inset-top)]' : 'bg-[#09090b]'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${item.name}`}
    >
      <input
        ref={subFileInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        onChange={handleLocalSubtitleFile}
        className="hidden"
      />

      {/* Video Stage (16:9 top box in Portrait, Fullscreen in Landscape, 2x2 Grid in MultiView) */}
      <div
        className={
          multiViewOpen
            ? `relative flex-1 bg-[#09090b] overflow-hidden grid grid-cols-2 grid-rows-2 gap-1 px-1 pb-1 ${
                Capacitor.isNativePlatform() ? 'pt-10' : 'pt-1'
              }`
            : isPortraitLayout
              ? `relative w-full aspect-video shrink-0 flex items-center justify-center overflow-hidden touch-none ${
                  Capacitor.isNativePlatform() && !multiViewOpen ? 'bg-transparent' : 'bg-[#09090b]'
                }`
              : `relative flex-1 flex items-center justify-center overflow-hidden touch-none ${
                  Capacitor.isNativePlatform() && !multiViewOpen ? 'bg-transparent' : 'bg-[#09090b]'
                }`
        }
        onMouseMove={() => {
          if (!isLocked && isPlaying && !anyModalOpen) revealHud();
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
        onClick={handleVideoStageClick}
      >
        <div
          className={
            multiViewOpen
              ? 'relative h-full w-full flex items-center justify-center overflow-hidden rounded-lg border border-blue-500/60 bg-[#09090b]'
              : `relative h-full w-full flex items-center justify-center overflow-hidden ${
                  Capacitor.isNativePlatform() && !multiViewOpen ? 'bg-transparent' : 'bg-[#09090b]'
                }`
          }
        >
          <video
            ref={videoRef}
            preload="auto"
            poster={TRANSPARENT_POSTER}
            playsInline
            onPlay={(e) => {
              userPausedRef.current = false;
              setIsPlaying(true);
              if (e.currentTarget.readyState >= 2 || e.currentTarget.currentTime > 0) {
                clearLoadingState();
              }
              if (videoRef.current && item.type !== 'live') {
                videoRef.current.playbackRate = playbackRate;
              }
            }}
            onPlaying={() => {
              setIsPlaying(true);
              clearLoadingState();
            }}
            onLoadedMetadata={() => {
              const vw = videoRef.current?.videoWidth || 0;
const vh = videoRef.current?.videoHeight || 0;
if (vw > 0 && vh > 0) {
  const videoRatio = vw / vh;
  const screenRatio = window.innerWidth / window.innerHeight;
  const isNarrow4x3 = videoRatio < 1.5 && screenRatio > 1.65 && screenRatio < 1.9;
  setAspectMode(isNarrow4x3 ? 'stretch' : 'fit');
}
              if (item.type !== 'live' && !userPausedRef.current && videoRef.current?.paused) {
                videoRef.current.play().catch(() => {});
              }
            }}
            onLoadedData={() => {
              syncNativeVideoElementTracks();
              if (videoRef.current && videoRef.current.readyState >= 2) {
                clearLoadingState();
              }
            }}
            onCanPlay={() => {
              clearLoadingState();
              syncNativeVideoElementTracks();
              if (item.type !== 'live' && !userPausedRef.current && videoRef.current?.paused) {
                videoRef.current.play().catch(() => {});
              }
              if (
                item.type !== 'live' &&
                !probedBackgroundRef.current &&
                !shakaRef.current &&
                !hlsRef.current
              ) {
                probedBackgroundRef.current = true;
                void fetchStreamTracksMetadata(activeRawUrlRef.current);
              }
            }}
            onCanPlayThrough={clearLoadingState}
            onSeeked={(e) => {
              const v = e.currentTarget;
              if (!v.paused && v.readyState >= 2) {
                clearLoadingState();
              }
            }}
            onProgress={(e) => {
              const v = e.currentTarget;
              if (!v.paused && v.readyState >= 2 && v.currentTime > 0.05) {
                clearLoadingState();
              }
              if (item.type === 'live' && v.seekable && v.seekable.length > 0) {
                const start = v.seekable.start(0);
                const end = v.seekable.end(v.seekable.length - 1);
                if (Number.isFinite(start) && Number.isFinite(end) && end - start > 4) {
                  setLiveSeekableRange({ start, end });
                }
              }
            }}
            onPause={() => {
              if (document.hidden && !userPausedRef.current && videoRef.current) {
                videoRef.current.play().catch(() => {});
                return;
              }
              setIsPlaying(false);
              setShowHud(true);
            }}
            onWaiting={(e) => {
              const v = e.currentTarget;
              if (!hasPlaybackStartedRef.current) {
                setLoading(true);
                return;
              }
              const startTime = v.currentTime;
              const startFrames =
                typeof v.getVideoPlaybackQuality === 'function'
                  ? v.getVideoPlaybackQuality().totalVideoFrames
                  : 0;
              if (waitingTimerRef.current) {
                window.clearTimeout(waitingTimerRef.current);
              }
              waitingTimerRef.current = window.setTimeout(() => {
                waitingTimerRef.current = null;
                const current = videoRef.current;
                if (!current || current.paused || current.ended) return;
                const currentFrames =
                  typeof current.getVideoPlaybackQuality === 'function'
                    ? current.getVideoPlaybackQuality().totalVideoFrames
                    : 0;
                if (
                  current.readyState < 3 &&
                  current.currentTime === startTime &&
                  currentFrames === startFrames
                ) {
                  setLoading(true);
                }
              }, 800);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.currentTime > 0.05 || v.currentTime !== lastProgressTimeRef.current) {
                lastProgressTimeRef.current = v.currentTime;
                if (v.readyState >= 2 || v.currentTime > 0.05) {
                  clearLoadingState();
                }
              }
              setCurrentTime(v.currentTime);
              if (Number.isFinite(v.duration)) {
                setDuration(v.duration);
              }
              if (item.type === 'live' && v.seekable && v.seekable.length > 0) {
                const start = v.seekable.start(0);
                const end = v.seekable.end(v.seekable.length - 1);
                if (Number.isFinite(start) && Number.isFinite(end) && end - start > 4) {
                  setLiveSeekableRange({ start, end });
                }
              }
              if (item.type !== 'live' && Math.floor(v.currentTime) % 5 === 0) {
                const effectivePos =
                  streamMode === 'transcode' ? transcodeStartSec + v.currentTime : v.currentTime;
                const effectiveDur =
                  streamMode === 'transcode' && transcodeDuration > 0
                    ? transcodeDuration
                    : v.duration || 0;
                onProgressUpdate(item, effectivePos, effectiveDur, episodeLabel);
              }
            }}
            onError={(e) => {
              if (shakaRef.current || hlsRef.current || mpegtsRef.current) return;
              const mediaCode = e.currentTarget.error?.code;
              logDiagnostic(
                'error',
                'player:video',
                `Native HTMLVideoElement error (code ${String(mediaCode || 'unknown')}) on ${item.name}`
              );
              setLoading(false);
              if (!useProxy && !triedProxyRef.current && !Capacitor.isNativePlatform()) {
                triedProxyRef.current = true;
                setUseProxy(true);
                return;
              }
              const reason =
                'Unable to decode or reach this stream URL. Try switching Engine, format mode, or opening in VLC.';
              if (diagnoseRef.current) {
                void diagnoseRef.current(reason, mediaCode);
              } else {
                setErrorMsg(reason);
              }
            }}
            onVolumeChange={(e) => {
              setVolumeLevel(e.currentTarget.volume);
              setIsMuted(e.currentTarget.muted);
            }}
            style={{
              filter: brightness < 0.99 ? `brightness(${brightness})` : undefined,
            }}
            className={`pointer-events-none z-0 transition-opacity duration-200 ${
              Capacitor.isNativePlatform() && !multiViewOpen
                ? 'opacity-0 bg-transparent'
                : videoDisabled ? 'opacity-0 bg-[#09090b]' : 'opacity-100 bg-[#09090b]'
            } ${
              aspectMode === 'fit'
                ? 'h-full w-full object-contain'
                : aspectMode === 'fill'
                  ? 'h-full w-full object-cover'
                  : aspectMode === 'stretch'
                    ? 'h-full w-full object-fill'
                    : aspectMode === '16:9'
                      ? 'w-full max-h-full aspect-video object-fill'
                      : 'h-full max-w-full aspect-[4/3] object-fill'
            }`}
          />

          {renderVideoStageOverlays(isPortraitLayout || multiViewOpen)}

          {multiViewOpen && (
            <div
              data-player-ui="true"
              className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none"
            >
              <span className="truncate rounded-md bg-black/75 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                1 · {item.name}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMultiViewMuted((prev) => {
                    const next = [...prev];
                    next[0] = !next[0];
                    if (videoRef.current) videoRef.current.muted = next[0];
                    setIsMuted(next[0]);
                    return next;
                  });
                }}
                className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-lg bg-black/75 text-white hover:bg-blue-600"
                aria-label="Toggle slot 1 audio"
              >
                {multiViewMuted[0] || isMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-blue-400" />
                )}
              </button>
            </div>
          )}
        </div>

        {/* MultiView Tiles 2, 3, 4 */}
        {multiViewOpen &&
          [0, 1, 2].map((slotIdx) => {
            const tileChannel = multiViewChannels[slotIdx];
            const tileMuted = multiViewMuted[slotIdx + 1] ?? true;
            return (
              <div
                key={`mv-slot-${slotIdx}`}
                data-player-ui="true"
                onClick={(e) => e.stopPropagation()}
                className="relative h-full w-full overflow-hidden rounded-lg border border-white/12 bg-[#0D1017] flex items-center justify-center"
              >
                {tileChannel ? (
                  <>
                    <MultiViewMiniPlayer
                      channel={tileChannel}
                      useProxy={useProxy}
                      muted={tileMuted}
                    />
                    <div className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMultiViewPickerSlot(slotIdx)}
                        className="truncate rounded-md bg-black/75 px-2 py-1 text-[11px] font-semibold text-white hover:bg-black"
                      >
                        {slotIdx + 2} · {tileChannel.name}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setMultiViewMuted((prev) => {
                              const next = [...prev];
                              next[slotIdx + 1] = !next[slotIdx + 1];
                              return next;
                            })
                          }
                          aria-label={`Mute screen ${slotIdx + 2}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/75 text-white hover:bg-blue-600"
                        >
                          {tileMuted ? (
                            <VolumeX className="h-3.5 w-3.5 text-slate-300" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5 text-blue-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchChannel(tileChannel);
                            setMultiViewOpen(false);
                          }}
                          title="Focus full screen"
                          aria-label="Focus channel"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/75 text-white hover:bg-blue-600"
                        >
                          <Maximize className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMultiViewPickerSlot(slotIdx)}
                    className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/20 px-4 py-3 text-xs font-semibold text-slate-300 hover:border-blue-400 hover:text-white"
                  >
                    <LayoutGrid className="h-5 w-5 text-blue-400" />
                    <span>+ Add Screen {slotIdx + 2}</span>
                  </button>
                )}
              </div>
            );
          })}

        {multiViewOpen && (
          <div
            data-player-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-20 left-1/2 z-30 -translate-x-1/2 flex items-center gap-2 rounded-full border border-white/15 bg-black/85 px-4 py-2 shadow-2xl backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => setMultiViewOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white hover:text-blue-300"
            >
              <X className="h-4 w-4 text-rose-400" />
              <span>Exit MultiView</span>
            </button>
          </div>
        )}

        {/* Floating Back and TXT / Settings buttons on Portrait 16:9 Cutout */}
        {isPortraitLayout && !multiViewOpen && (
          <div
            ref={portraitTopBarRef}
            data-player-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="absolute top-0 inset-x-0 z-30 flex items-center justify-between p-3 pt-8 pointer-events-auto"
          >
            <button
              type="button"
              onClick={stopPlayback}
              aria-label="Back"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 backdrop-blur-sm shadow-md transition-transform active:scale-95"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            {canSeekVod ? (
              <button
                type="button"
                onClick={() => openTracksDialog('text')}
                aria-label="Subtitles and Captions"
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold tracking-wider backdrop-blur-sm shadow-md transition-transform active:scale-95 ${
                  subCues.length > 0 || activePlayerSub >= 0
                    ? 'bg-blue-600/85 text-white border border-blue-400/50'
                    : 'bg-black/65 text-white border border-white/15 hover:bg-black/85'
                }`}
              >
                <Captions className="h-4 w-4" />
                <span>TXT</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openTracksDialog('video')}
                aria-label="Player Settings"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 backdrop-blur-sm shadow-md transition-transform active:scale-95"
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Unlock Floating Button when Screen Locked */}
        {!isPortraitLayout && isLocked && showUnlockHint && (
          <button
            type="button"
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              setIsLocked(false);
              setShowUnlockHint(false);
              revealHud();
            }}
            className="absolute bottom-8 right-6 z-30 inline-flex items-center gap-2 rounded-xl border border-white/20 bg-black/80 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black"
          >
            <LockOpen className="h-4 w-4 text-blue-400" />
            <span>Tap to Unlock</span>
          </button>
        )}

        {/* LANDSCAPE FULLSCREEN HUD OVERLAY (iMPlayer Style) */}
        {!isPortraitLayout && !multiViewOpen && (
          <>
            {/* Top Bar */}
            <div
              data-player-ui="true"
              onClick={(e) => e.stopPropagation()}
              className={`absolute top-0 inset-x-0 z-40 flex items-center justify-between gap-2 bg-gradient-to-b from-black/90 via-black/60 to-transparent px-4 pt-3 pb-7 sm:px-6 transition-opacity duration-200 ${
                barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={stopPlayback}
                  aria-label="Back"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/10"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {item.type === 'live' && !catchupOverrideUrl && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        LIVE
                      </span>
                    )}
                    {catchupOverrideUrl && (
                      <span className="inline-flex items-center rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        CATCH-UP
                      </span>
                    )}
                    <h2 className="truncate font-display text-base sm:text-lg font-bold text-white">
                      {catchupTitle || item.name}
                      {episodeLabel ? ` · ${episodeLabel}` : ''}
                    </h2>
                  </div>
                  <p className="truncate text-xs text-slate-300">
                    {currentEpg
                      ? `Now: ${currentEpg.title}${
                          epgTimeFormat(currentEpg.startTimestamp, currentEpg.start)
                            ? ` (${epgTimeFormat(currentEpg.startTimestamp, currentEpg.start)}–${epgTimeFormat(
                                currentEpg.stopTimestamp,
                                currentEpg.end
                              )})`
                            : ''
                        }`
                      : item.type === 'movie'
                        ? `Movie${item.categoryName ? ` · ${item.categoryName}` : ''}`
                        : item.type === 'series'
                          ? `Series${item.categoryName ? ` · ${item.categoryName}` : ''}`
                          : item.categoryName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowInfoOverlay((s) => !s)}
                  title="Stream & Program Info"
                  aria-label="Info"
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                    showInfoOverlay
                      ? 'bg-blue-600/35 text-blue-300'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Info className="h-4 w-4" />
                </button>

                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleFavorite(item.id);
                      showToast(isFavorite ? 'Removed from Favorites' : 'Added to Favorites');
                    }}
                    title="Toggle Favorite"
                    aria-label="Favorite"
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                  >
                    <Heart
                      className={`h-4 w-4 ${
                        isFavorite ? 'fill-rose-500 text-rose-500' : 'text-slate-200'
                      }`}
                    />
                  </button>
                )}

                <button
                  type="button"
                  onClick={cycleAspectMode}
                  title="Aspect Ratio / Screen Fit"
                  aria-label="Aspect Ratio"
                  className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                >
                  <Scaling className="h-4 w-4" />
                </button>

                {canSeekVod ? (
                  <button
                    type="button"
                    onClick={() => openTracksDialog('text')}
                    title="Subtitles & Captions"
                    aria-label="Subtitles TXT"
                    className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold tracking-wider transition-colors ${
                      subCues.length > 0 || activePlayerSub >= 0
                        ? 'bg-blue-600/45 text-blue-200 border border-blue-400/40'
                        : 'bg-white/10 text-slate-100 hover:bg-white/20'
                    }`}
                  >
                    <Captions className="h-4 w-4" />
                    <span>TXT</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openTracksDialog('text')}
                    title="Subtitles & Captions"
                    aria-label="Subtitles"
                    className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                      subCues.length > 0 || activePlayerSub >= 0
                        ? 'bg-blue-600/35 text-blue-300'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Captions className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={togglePiP}
                  title="Picture-in-Picture"
                  aria-label="Picture in Picture"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>

                {!canSeekVod && (
                  <button
                    type="button"
                    onClick={() => openTracksDialog('video')}
                    title="Player Settings & Tracks"
                    aria-label="Settings"
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={stopPlayback}
                  aria-label="Close video player"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Left Side: Vertical Brightness Pill Slider with AUTO Toggle */}
            <div
              data-player-ui="true"
              onClick={(e) => e.stopPropagation()}
              className={`absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-2 rounded-2xl border border-white/15 bg-black/65 px-2.5 py-3 backdrop-blur-md transition-opacity duration-200 touch-none select-none ${
                barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              <Sun className="h-4 w-4 text-amber-300" />
              <div
                role="slider"
                tabIndex={0}
                aria-label="Screen Brightness"
                aria-valuemin={20}
                aria-valuemax={100}
                aria-valuenow={Math.round(brightness * 100)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  brightnessPillPointerIdRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = 0.2 + Math.max(0, Math.min(1, ratio)) * 0.8;
                  applyBrightnessChange(next);
                  setGestureHud({ type: 'brightness', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onPointerMove={(e) => {
                  if (brightnessPillPointerIdRef.current !== e.pointerId) return;
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = 0.2 + Math.max(0, Math.min(1, ratio)) * 0.8;
                  applyBrightnessChange(next);
                  setGestureHud({ type: 'brightness', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onPointerUp={(e) => {
                  if (brightnessPillPointerIdRef.current !== e.pointerId) return;
                  brightnessPillPointerIdRef.current = null;
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {}
                  if (gestureHudTimerRef.current) window.clearTimeout(gestureHudTimerRef.current);
                  gestureHudTimerRef.current = window.setTimeout(() => setGestureHud(null), 900);
                }}
                onPointerCancel={() => {
                  brightnessPillPointerIdRef.current = null;
                  setGestureHud(null);
                }}
                onTouchStart={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (!t) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (t.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = 0.2 + Math.max(0, Math.min(1, ratio)) * 0.8;
                  applyBrightnessChange(next);
                  setGestureHud({ type: 'brightness', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onTouchMove={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (!t) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (t.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = 0.2 + Math.max(0, Math.min(1, ratio)) * 0.8;
                  applyBrightnessChange(next);
                  setGestureHud({ type: 'brightness', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  applyBrightnessChange(0.2 + Math.max(0, Math.min(1, ratio)) * 0.8);
                  revealHud();
                }}
                className="relative h-28 w-4 cursor-pointer overflow-hidden rounded-full bg-white/20 touch-none select-none"
              >
                <div
                  className="pointer-events-none absolute bottom-0 inset-x-0 rounded-full bg-gradient-to-t from-amber-500 to-amber-300"
                  style={{ height: `${Math.round(((brightness - 0.2) / 0.8) * 100)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  applyBrightnessChange(brightnessAuto ? 0.8 : 'auto');
                  revealHud();
                }}
                className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase ${
                  brightnessAuto
                    ? 'bg-amber-400 text-black'
                    : 'bg-white/15 text-slate-200 hover:bg-white/25'
                }`}
              >
                AUTO
              </button>
            </div>

            {/* Right Side: Single Vertical Volume Pill Slider with Mute Toggle / Percentage */}
            <div
              data-player-ui="true"
              onClick={(e) => e.stopPropagation()}
              className={`absolute right-3 sm:right-5 mr-6 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-2 rounded-2xl border border-white/15 bg-black/65 px-2.5 py-3 backdrop-blur-md transition-opacity duration-200 touch-none select-none ${
                barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              {volumeLevel === 0 || isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-blue-400" />
              )}
              <div
                role="slider"
                tabIndex={0}
                aria-label="Media Volume"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(volumeLevel * 100)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  volumePillPointerIdRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = Math.max(0, Math.min(1, ratio));
                  void applyVolumeChange(next);
                  setGestureHud({ type: 'volume', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onPointerMove={(e) => {
                  if (volumePillPointerIdRef.current !== e.pointerId) return;
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = Math.max(0, Math.min(1, ratio));
                  void applyVolumeChange(next);
                  setGestureHud({ type: 'volume', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onPointerUp={(e) => {
                  if (volumePillPointerIdRef.current !== e.pointerId) return;
                  volumePillPointerIdRef.current = null;
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {}
                  if (gestureHudTimerRef.current) window.clearTimeout(gestureHudTimerRef.current);
                  gestureHudTimerRef.current = window.setTimeout(() => setGestureHud(null), 900);
                }}
                onPointerCancel={() => {
                  volumePillPointerIdRef.current = null;
                  setGestureHud(null);
                }}
                onTouchStart={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (!t) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (t.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = Math.max(0, Math.min(1, ratio));
                  void applyVolumeChange(next);
                  setGestureHud({ type: 'volume', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onTouchMove={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (!t) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (t.clientY - rect.top) / Math.max(rect.height, 1);
                  const next = Math.max(0, Math.min(1, ratio));
                  void applyVolumeChange(next);
                  setGestureHud({ type: 'volume', percent: Math.round(next * 100) });
                  revealHud();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
                  void applyVolumeChange(Math.max(0, Math.min(1, ratio)));
                  revealHud();
                }}
                className="relative h-28 w-4 cursor-pointer overflow-hidden rounded-full bg-white/20 touch-none select-none"
              >
                <div
                  className="pointer-events-none absolute bottom-0 inset-x-0 rounded-full bg-gradient-to-t from-blue-600 to-cyan-400"
                  style={{ height: `${Math.round(volumeLevel * 100)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  void applyVolumeChange(volumeLevel > 0 ? 0 : 1);
                  revealHud();
                }}
                className="rounded-md bg-white/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase text-slate-200 hover:bg-white/25"
              >
                {Math.round(volumeLevel * 100)}%
              </button>
            </div>

            {/* Center Transport Controls: Prev, -10s, Play/Pause, +10s, Next */}
            <div
              data-player-ui="true"
              onClick={(e) => e.stopPropagation()}
              className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40 flex items-center gap-3 sm:gap-5 transition-opacity duration-200 ${
                barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                disabled={!hasPrev}
                aria-label="Previous channel or episode"
                onClick={() => {
                  if (hasPrev) onSwitchChannel(channelQueue[currentIdx - 1]);
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 border border-white/15 text-white backdrop-blur-md hover:bg-white/20 disabled:opacity-35"
              >
                <SkipBack className="h-5 w-5" />
              </button>

              <button
                type="button"
                disabled={!canSeekVod && !liveSeekableRange}
                aria-label="Rewind 10 seconds"
                onClick={() => {
                  if (canSeekVod) {
                    seekBy(-10);
                  } else if (liveSeekableRange && videoRef.current) {
                    const next = Math.max(
                      liveSeekableRange.start,
                      videoRef.current.currentTime - 10
                    );
                    videoRef.current.currentTime = next;
                    setCurrentTime(next);
                  }
                  revealHud();
                }}
                className="flex h-11 w-11 flex-col items-center justify-center rounded-full bg-black/55 border border-white/15 text-white backdrop-blur-md hover:bg-white/20 disabled:opacity-35"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="text-[9px] font-bold leading-none mt-0.5 tabular-nums">10</span>
              </button>

              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-600/90 border border-white/25 text-white shadow-2xl backdrop-blur-md hover:bg-blue-500 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" />
                ) : (
                  <Play className="h-7 w-7 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                disabled={!canSeekVod && !liveSeekableRange}
                aria-label="Forward 10 seconds"
                onClick={() => {
                  if (canSeekVod) {
                    seekBy(10);
                  } else if (liveSeekableRange && videoRef.current) {
                    const next = Math.min(
                      liveSeekableRange.end,
                      videoRef.current.currentTime + 10
                    );
                    videoRef.current.currentTime = next;
                    setCurrentTime(next);
                  }
                  revealHud();
                }}
                className="flex h-11 w-11 flex-col items-center justify-center rounded-full bg-black/55 border border-white/15 text-white backdrop-blur-md hover:bg-white/20 disabled:opacity-35"
              >
                <RotateCw className="h-4 w-4" />
                <span className="text-[9px] font-bold leading-none mt-0.5 tabular-nums">10</span>
              </button>

              <button
                type="button"
                disabled={!hasNext}
                aria-label="Next channel or episode"
                onClick={() => {
                  if (hasNext) onSwitchChannel(channelQueue[currentIdx + 1]);
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 border border-white/15 text-white backdrop-blur-md hover:bg-white/20 disabled:opacity-35"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>

            {/* Stream / Program Info Popover */}
            {showInfoOverlay && (
              <div
                data-player-ui="true"
                onClick={(e) => e.stopPropagation()}
                className="absolute top-16 right-4 sm:right-6 z-40 w-80 max-w-[85vw] rounded-2xl border border-white/15 bg-[#0E121B]/92 p-4 text-xs shadow-2xl backdrop-blur-xl space-y-2.5"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-display text-sm font-bold text-white">Stream Details</span>
                  <button
                    type="button"
                    onClick={() => setShowInfoOverlay(false)}
                    className="p-1 text-slate-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-1.5 text-slate-300">
                  <p>
                    <span className="text-slate-400">Title:</span> {catchupTitle || item.name}
                  </p>
                  <p>
                    <span className="text-slate-400">Engine:</span> {activeEngineLabel} ({enginePref === 'primary' ? 'Primary' : 'Compat'})
                  </p>
                  {probeVideoLabel && (
                    <p>
                      <span className="text-slate-400">Video:</span> {probeVideoLabel}
                    </p>
                  )}
                  <p>
                    <span className="text-slate-400">Screen Fit:</span>{' '}
                    {ASPECT_MODES.find((m) => m.id === aspectMode)?.label}
                  </p>
                  {currentEpg && (
                    <p className="pt-1 text-slate-200 border-t border-white/10">
                      <span className="text-blue-400 font-semibold">Now:</span> {currentEpg.title}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      toggleEnginePreference();
                      setShowInfoOverlay(false);
                    }}
                    className="rounded-lg border border-blue-500/40 bg-blue-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-blue-200 hover:bg-blue-600/35"
                  >
                    Switch Engine
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCastToTv()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
                  >
                    <Cast className="h-3 w-3" />
                    <span>Cast</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => launchExternalVlc(activeRawUrlRef.current || item.streamUrl)}
                    className="inline-flex items-center gap-1 rounded-lg border border-orange-500/40 bg-orange-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-orange-200 hover:bg-orange-600/30"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>VLC</span>
                  </button>
                </div>
              </div>
            )}

            {/* Bottom Bar */}
            <div
              data-player-ui="true"
              onClick={(e) => e.stopPropagation()}
              className={`absolute bottom-0 inset-x-0 z-40 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 pt-8 pb-3.5 sm:px-6 space-y-2.5 transition-opacity duration-200 ${
                barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Live Timeshift / EPG Progress / VOD Seek Bar */}
              {item.type === 'live' && (liveSeekableRange || catchupOverrideUrl) ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-slate-300 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <History className="h-3 w-3" />
                      <span>
                        {catchupOverrideUrl
                          ? 'Catch-Up Replay'
                          : `Timeshift (${Math.round(
                              Math.max(0, (liveSeekableRange?.end ?? currentTime) - currentTime)
                            )}s behind live)`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (catchupOverrideUrl) {
                          setCatchupOverrideUrl(null);
                          setCatchupTitle(null);
                          setRetryToken((t) => t + 1);
                        } else if (liveSeekableRange && videoRef.current) {
                          videoRef.current.currentTime = Math.max(
                            liveSeekableRange.start,
                            liveSeekableRange.end - 1
                          );
                        }
                      }}
                      className="rounded-md bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-500/35"
                    >
                      GO LIVE
                    </button>
                  </div>
                  {liveSeekableRange && (
                    <input
                      type="range"
                      aria-label="Live Timeshift Seek"
                      min={liveSeekableRange.start}
                      max={liveSeekableRange.end}
                      value={Math.min(
                        liveSeekableRange.end,
                        Math.max(liveSeekableRange.start, currentTime)
                      )}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        if (videoRef.current) videoRef.current.currentTime = next;
                        setCurrentTime(next);
                        revealHud();
                      }}
                      className="w-full accent-amber-400 cursor-pointer h-1.5"
                    />
                  )}
                </div>
              ) : item.type === 'live' && currentEpg ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 tabular-nums">
                    <span className="truncate pr-3 text-slate-200">{currentEpg.title}</span>
                    <span className="shrink-0 text-slate-400">
                      {epgTimeFormat(currentEpg.startTimestamp, currentEpg.start)} –{' '}
                      {epgTimeFormat(currentEpg.stopTimestamp, currentEpg.end)}
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${currentEpgProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {canSeekVod && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono font-semibold text-white tabular-nums">
                    <span>{formatTime(effectivePlaybackSec)}</span>
                    <span className="text-slate-400">
                      {effectiveDurationSec > 0 ? formatTime(effectiveDurationSec) : '00:00'}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Seek position"
                    min={0}
                    max={effectiveDurationSec > 0 ? effectiveDurationSec : 100}
                    value={
                      effectiveDurationSec > 0
                        ? Math.min(effectiveDurationSec, effectivePlaybackSec)
                        : 0
                    }
                    disabled={effectiveDurationSec <= 0}
                    onPointerDown={() => {
                      isDraggingScrubberRef.current = true;
                      isSeekingRef.current = true;
                    }}
                    onTouchStart={() => {
                      isDraggingScrubberRef.current = true;
                      isSeekingRef.current = true;
                    }}
                    onMouseDown={() => {
                      isDraggingScrubberRef.current = true;
                      isSeekingRef.current = true;
                    }}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      scheduleSeekCommit(next, false);
                      revealHud();
                    }}
                    onPointerUp={(e) => {
                      const next = Number((e.currentTarget as HTMLInputElement).value);
                      isDraggingScrubberRef.current = false;
                      scheduleSeekCommit(next, true);
                    }}
                    onTouchEnd={(e) => {
                      const next = Number((e.currentTarget as HTMLInputElement).value);
                      isDraggingScrubberRef.current = false;
                      scheduleSeekCommit(next, true);
                    }}
                    onMouseUp={(e) => {
                      const next = Number((e.currentTarget as HTMLInputElement).value);
                      isDraggingScrubberRef.current = false;
                      scheduleSeekCommit(next, true);
                    }}
                    onPointerCancel={() => {
                      isDraggingScrubberRef.current = false;
                    }}
                    onTouchCancel={() => {
                      isDraggingScrubberRef.current = false;
                    }}
                    className="w-full accent-blue-500 cursor-pointer h-1.5"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1.5 shrink-0">
                  {canSeekVod && (
                    <button
                      type="button"
                      tabIndex={0}
                      aria-label="Rewind 10 seconds"
                      title="Rewind 10s"
                      onClick={() => {
                        seekBy(-10);
                        revealHud();
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>-10s</span>
                    </button>
                  )}

                  <button
                    type="button"
                    tabIndex={0}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    title={isPlaying ? 'Pause' : 'Play'}
                    onClick={() => {
                      togglePlay();
                      revealHud();
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current ml-0.5" />
                    )}
                  </button>

                  {canSeekVod && (
                    <button
                      type="button"
                      tabIndex={0}
                      aria-label="Forward 10 seconds"
                      title="Forward 10s"
                      onClick={() => {
                        seekBy(10);
                        revealHud();
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>+10s</span>
                    </button>
                  )}
{!document.documentElement.classList.contains('tv-mode') && ( 
                 <button
                    type="button"
                    tabIndex={0}
                    aria-label="Lock Screen"
                    title="Lock player controls"
                    onClick={() => {
                      if (document.documentElement.classList.contains('tv-mode')) return;
                      setIsLocked(true);
                      setShowUnlockHint(true);
                      if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
                      lockHintTimerRef.current = window.setTimeout(
                        () => setShowUnlockHint(false),
                        2200
                      );
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <Lock className="h-4 w-4" />
                  </button>
                   )}
                  <button
                    type="button"
                    tabIndex={0}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    onClick={() => {
                      toggleMute();
                      revealHud();
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={cycleAspectMode}
                    title="Cycle Screen Fit / Aspect Ratio"
                    aria-label="Screen Fit"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold text-slate-200 hover:bg-white/20 whitespace-nowrap"
                  >
                    <Scaling className="h-4 w-4 text-blue-400" />
                    <span>{ASPECT_MODES.find((m) => m.id === aspectMode)?.shortLabel ?? 'Fit'}</span>
                  </button>

                  {canSeekVod && (
                    <>
                      <select
                        aria-label="Playback Speed"
                        value={playbackRate}
                        onChange={(e) => setPlaybackRate(Number(e.target.value))}
                        className="min-h-[40px] rounded-xl border border-white/15 bg-[#121620] px-2 text-xs font-semibold text-white focus:outline-none tabular-nums"
                      >
                        {SPEED_OPTIONS.map((spd) => (
                          <option key={spd} value={spd}>
                            {spd}x
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setSubSearchOpen(true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold text-blue-300 hover:bg-white/20 whitespace-nowrap"
                      >
                        <Captions className="h-4 w-4" />
                        <span>Subtitles</span>
                      </button>
                    </>
                  )}

                  {previousChannel && previousChannel.id !== item.id && (
                    <button
                      type="button"
                      onClick={() => onSwitchChannel(previousChannel)}
                      title={`Recall ${previousChannel.name}`}
                      className="hidden md:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-medium text-slate-200 hover:bg-white/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-blue-400" />
                      <span>Last Ch</span>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    onClick={toggleFullscreen}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
                  >
                    {isFullscreen ? (
                      <Minimize className="h-4 w-4" />
                    ) : (
                      <Maximize className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {/* Bottom-Right iMPlayer Quick Action Pills: Open MultiView & More Channels */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenMultiView}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/15 bg-white/12 px-3.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/20 whitespace-nowrap"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-blue-400" />
                    <span>Open MultiView</span>
                  </button>
                  {channelQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowChannelsDrawer((s) => !s)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-blue-500/40 bg-blue-600/25 px-3.5 text-xs font-semibold text-blue-100 backdrop-blur-md hover:bg-blue-600/40 whitespace-nowrap"
                    >
                      <ListVideo className="h-3.5 w-3.5" />
                      <span>More Channels</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* PORTRAIT MODE SPLIT-VIEW: Control Toolbar + Channel/Movie Info + Live EPG Schedule */}
      {isPortraitLayout && !multiViewOpen && (
        <div
          ref={portraitCardRef}
          className="flex-1 min-h-0 flex flex-col bg-[#09090b]"
        >
          {/* VOD Seek Bar or Live Timeshift Bar */}
          {canSeekVod && (
            <div className="border-b border-white/8 bg-[#0D1017] px-4 pt-2.5 pb-2 space-y-1">
              <input
                type="range"
                aria-label="Seek position"
                min={0}
                max={effectiveDurationSec > 0 ? effectiveDurationSec : 100}
                value={
                  effectiveDurationSec > 0
                    ? Math.min(effectiveDurationSec, effectivePlaybackSec)
                    : 0
                }
                disabled={effectiveDurationSec <= 0}
                onPointerDown={() => {
                  isDraggingScrubberRef.current = true;
                  isSeekingRef.current = true;
                }}
                onTouchStart={() => {
                  isDraggingScrubberRef.current = true;
                  isSeekingRef.current = true;
                }}
                onMouseDown={() => {
                  isDraggingScrubberRef.current = true;
                  isSeekingRef.current = true;
                }}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  scheduleSeekCommit(next, false);
                }}
                onPointerUp={(e) => {
                  const next = Number((e.currentTarget as HTMLInputElement).value);
                  isDraggingScrubberRef.current = false;
                  scheduleSeekCommit(next, true);
                }}
                onTouchEnd={(e) => {
                  const next = Number((e.currentTarget as HTMLInputElement).value);
                  isDraggingScrubberRef.current = false;
                  scheduleSeekCommit(next, true);
                }}
                onMouseUp={(e) => {
                  const next = Number((e.currentTarget as HTMLInputElement).value);
                  isDraggingScrubberRef.current = false;
                  scheduleSeekCommit(next, true);
                }}
                onPointerCancel={() => {
                  isDraggingScrubberRef.current = false;
                }}
                onTouchCancel={() => {
                  isDraggingScrubberRef.current = false;
                }}
                className="w-full accent-blue-500 cursor-pointer h-1.5"
              />
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                <span>{formatTime(effectivePlaybackSec)}</span>
                <span>{effectiveDurationSec > 0 ? formatTime(effectiveDurationSec) : '00:00'}</span>
              </div>
            </div>
          )}

          {item.type === 'live' && (liveSeekableRange || catchupOverrideUrl) && (
            <div className="border-b border-white/8 bg-[#0D1017] px-4 py-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-amber-300 tabular-nums">
                <span>
                  {catchupOverrideUrl
                    ? 'Catch-Up Replay'
                    : `Timeshift (${Math.round(
                        Math.max(0, (liveSeekableRange?.end ?? currentTime) - currentTime)
                      )}s behind live)`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (catchupOverrideUrl) {
                      setCatchupOverrideUrl(null);
                      setCatchupTitle(null);
                      setRetryToken((t) => t + 1);
                    } else if (liveSeekableRange && videoRef.current) {
                      videoRef.current.currentTime = Math.max(
                        liveSeekableRange.start,
                        liveSeekableRange.end - 1
                      );
                    }
                  }}
                  className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300"
                >
                  GO LIVE
                </button>
              </div>
              {liveSeekableRange && (
                <input
                  type="range"
                  aria-label="Live Timeshift Seek"
                  min={liveSeekableRange.start}
                  max={liveSeekableRange.end}
                  value={Math.min(
                    liveSeekableRange.end,
                    Math.max(liveSeekableRange.start, currentTime)
                  )}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (videoRef.current) videoRef.current.currentTime = next;
                    setCurrentTime(next);
                  }}
                  className="w-full accent-amber-400 cursor-pointer h-1.5"
                />
              )}
            </div>
          )}

          {/* Sleek Horizontally Scrollable Control Toolbar (fits all 7 buttons without clipping) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap border-b border-white/10 bg-[#0F131C] px-2.5 py-2">
            <button
              type="button"
              tabIndex={0}
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-500 active:scale-95"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>

            {canSeekVod && (
              <>
                <button
                  type="button"
                  tabIndex={0}
                  onClick={() => seekBy(-10)}
                  aria-label="Rewind 10s"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  tabIndex={0}
                  onClick={() => seekBy(10)}
                  aria-label="Forward 10s"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
              </>
            )}

            <button
              type="button"
              tabIndex={0}
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-blue-400" />
              )}
            </button>

            <button
              type="button"
              tabIndex={0}
              onClick={cycleAspectMode}
              aria-label="Aspect Ratio"
              className="flex h-10 shrink-0 px-2.5 items-center justify-center gap-1 rounded-xl bg-white/8 text-xs font-semibold text-slate-200 hover:bg-white/15 whitespace-nowrap"
            >
              <Scaling className="h-4 w-4 text-blue-400" />
              <span>{ASPECT_MODES.find((m) => m.id === aspectMode)?.shortLabel ?? 'Fit'}</span>
            </button>

            <button
              type="button"
              tabIndex={0}
              onClick={togglePiP}
              aria-label="Picture in Picture"
              title="Picture-in-Picture"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleOpenMultiView}
              aria-label="MultiView"
              title="Open MultiView"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
            >
              <LayoutGrid className="h-4 w-4 text-blue-400" />
            </button>

            <button
              type="button"
              onClick={() => openTracksDialog('text')}
              aria-label="Subtitles and Captions"
              title="Subtitles (TXT)"
              className="flex h-10 shrink-0 px-2.5 items-center justify-center gap-1 rounded-xl bg-white/8 text-xs font-bold text-slate-200 hover:bg-white/15 whitespace-nowrap"
            >
              <Captions className="h-4 w-4 text-blue-400" />
              <span>TXT</span>
            </button>

            <button
              type="button"
              onClick={() => openTracksDialog('video')}
              aria-label="Player Settings & Tracks"
              title="Settings & Audio Tracks"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200 hover:bg-white/15"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="Rotate to Landscape Fullscreen"
              title="Landscape Fullscreen"
              className="flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl bg-blue-600/20 border border-blue-500/40 px-2.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/35 whitespace-nowrap"
            >
              <Maximize className="h-4 w-4" />
              <span>Full</span>
            </button>
          </div>

          {/* Scrollable Channel / Movie Identity + Current Program + Live EPG List */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#09090b] pb-24">
            {/* Channel / Movie Header Card */}
            <div className="flex items-start gap-3.5 rounded-2xl border border-white/8 bg-[#11151F] p-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#171C28]">
                <MediaArtwork
                  src={item.logo || item.backdrop}
                  alt={item.name}
                  type={item.type}
                  className="h-full w-full"
                  imgClassName="h-full w-full object-contain p-1"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-bold text-white leading-snug">
                  {catchupTitle || item.name}
                  {episodeLabel ? ` · ${episodeLabel}` : ''}
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {item.categoryName}
                  {item.year ? ` · ${item.year}` : ''}
                  {item.rating ? ` · ★ ${item.rating}` : ''}
                  {` · ${activeEngineLabel}`}
                </p>
                {currentEpg ? (
                  <p className="mt-1.5 text-xs font-medium text-blue-300">
                    Now: {currentEpg.title}
                  </p>
                ) : item.type === 'live' && epgStatus ? (
                  <p className="mt-1.5 text-[11px] text-slate-400">{epgStatus}</p>
                ) : null}
              </div>
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite(item.id);
                    showToast(isFavorite ? 'Removed from Favorites' : 'Added to Favorites');
                  }}
                  aria-label="Toggle Favorite"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#161B28] hover:bg-[#1E2436]"
                >
                  <Heart
                    className={`h-4 w-4 ${
                      isFavorite ? 'fill-rose-500 text-rose-500' : 'text-slate-300'
                    }`}
                  />
                </button>
              )}
            </div>

            {/* Quick Channel Zap / Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {hasPrev && (
                <button
                  type="button"
                  onClick={() => onSwitchChannel(channelQueue[currentIdx - 1])}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#131823] px-3.5 text-xs font-semibold text-slate-200 hover:bg-[#1A2130]"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Previous</span>
                </button>
              )}
              {hasNext && (
                <button
                  type="button"
                  onClick={() => onSwitchChannel(channelQueue[currentIdx + 1])}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#131823] px-3.5 text-xs font-semibold text-slate-200 hover:bg-[#1A2130]"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
              {channelQueue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowChannelsDrawer(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-500/35 bg-blue-600/18 px-3.5 text-xs font-semibold text-blue-200 hover:bg-blue-600/30"
                >
                  <ListVideo className="h-4 w-4" />
                  <span>Channels ({channelQueue.length})</span>
                </button>
              )}
              {canSeekVod && (
                <button
                  type="button"
                  onClick={() => setSubSearchOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#131823] px-3.5 text-xs font-semibold text-blue-300 hover:bg-[#1A2130]"
                >
                  <Captions className="h-4 w-4" />
                  <span>Search Subtitles</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => launchExternalVlc(activeRawUrlRef.current || item.streamUrl)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-orange-500/30 bg-orange-500/12 px-3.5 text-xs font-semibold text-orange-200 hover:bg-orange-500/20"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open in VLC</span>
              </button>
            </div>

            {/* Current Program Progress OR VOD Synopsis */}
            {item.type === 'live' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-white">
                      Live EPG Schedule
                    </h3>
                    {epgStatus && (
                      <p className="text-[11px] text-slate-400 truncate">{epgStatus}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.tvArchive && (
                      <span className="text-[11px] font-semibold text-amber-300">
                        Catch-Up
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={epgLoading}
                      onClick={() => void loadChannelEpg(true)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#141925] px-3 text-xs font-semibold text-slate-200 hover:bg-[#1B2233] disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 text-blue-400 ${epgLoading ? 'animate-spin' : ''}`} />
                      <span>{epgLoading ? 'Loading...' : 'Refresh EPG'}</span>
                    </button>
                  </div>
                </div>

                {epgListings.length > 0 ? (
                  <div className="space-y-2">
                    {epgListings.map((epg, idx) => {
                      const startStr = epgTimeFormat(epg.startTimestamp, epg.start);
                      const endStr = epgTimeFormat(epg.stopTimestamp, epg.end);
                      const isCurrent = idx === 0;
                      const isNext = idx === 1;
                      return (
                        <div
                          key={`${epg.id}-${idx}`}
                          className={`rounded-2xl border p-3.5 ${
                            isCurrent
                              ? 'border-blue-500/40 bg-blue-600/10'
                              : 'border-white/8 bg-[#11151F]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                                <span className={isCurrent ? 'font-bold text-blue-300' : 'text-slate-400'}>
                                  {startStr && endStr ? `${startStr} – ${endStr}` : isCurrent ? 'Live Now' : 'Upcoming'}
                                </span>
                                {isCurrent && (
                                  <span className="text-[10px] font-bold uppercase text-emerald-400">
                                    Current Show
                                  </span>
                                )}
                                {isNext && (
                                  <span className="text-[10px] font-bold uppercase text-slate-400">
                                    Next Up
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-sm font-semibold text-white">
                                {epg.title}
                              </p>
                              {epg.description && (
                                <p className="mt-1 text-xs text-slate-400 line-clamp-2 leading-relaxed">
                                  {epg.description}
                                </p>
                              )}
                            </div>

                            {item.tvArchive && epg.startTimestamp && (
                              <button
                                type="button"
                                onClick={() => handlePlayCatchupProgram(epg)}
                                className="shrink-0 min-h-[36px] rounded-xl border border-amber-500/40 bg-amber-500/18 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                              >
                                Replay
                              </button>
                            )}
                          </div>

                          {isCurrent && currentEpgProgress > 0 && (
                            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                                style={{ width: `${currentEpgProgress}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/8 bg-[#11151F] px-4 py-6 text-center space-y-2">
                    <p className="text-xs text-slate-300">
                      {epgLoading
                        ? 'Fetching program schedule from server...'
                        : epgStatus || `No EPG program listings reported by this portal for ${item.name}.`}
                    </p>
                    {!epgLoading && (
                      <button
                        type="button"
                        onClick={() => void loadChannelEpg(true)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-blue-500/35 bg-blue-600/20 px-3 text-xs font-semibold text-blue-200 hover:bg-blue-600/35"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Try Full EPG Sync</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-white/8 bg-[#11151F] p-4 space-y-2">
                <h3 className="font-display text-sm font-bold text-white">Overview</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {item.plot || 'Tap Settings or Audio/Text above to configure audio tracks, screen fit, and online subtitles.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MultiView Channel Picker Modal */}
      {multiViewPickerSlot !== null && (
        <div
          data-player-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setMultiViewPickerSlot(null);
          }}
          className="pointer-events-auto fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden rounded-3xl border border-white/12 bg-[#11151F] text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <span className="font-display text-sm font-bold">
                Choose Channel for Screen {multiViewPickerSlot + 2}
              </span>
              <button
                type="button"
                onClick={() => setMultiViewPickerSlot(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3 border-b border-white/10">
              <input
                type="search"
                value={multiViewSearch}
                onChange={(e) => setMultiViewSearch(e.target.value)}
                placeholder="Search channels..."
                className="w-full min-h-[40px] rounded-xl border border-white/12 bg-black/40 px-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredMultiViewCandidates.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setMultiViewChannels((prev) => {
                      const next = [...prev];
                      next[multiViewPickerSlot] = ch;
                      return next;
                    });
                    setMultiViewPickerSlot(null);
                  }}
                  className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs hover:bg-white/10"
                >
                  <span className="truncate font-semibold text-white">{ch.name}</span>
                  <span className="shrink-0 text-[10px] text-slate-400">{ch.categoryName}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Full-Stage Overlay Container for Error, Channels Drawer, Tracks & Subtitle Search */}
      <div className="pointer-events-none fixed inset-0 z-[9999]">

        {/* Error Overlay */}
        {errorMsg && (
          <div
            data-player-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute inset-0 z-[9999] flex items-center justify-center bg-black/85 p-6"
          >
            <div className="max-w-md rounded-2xl border border-white/10 bg-[#11151F] p-6 text-center space-y-4">
              <AlertCircle className="mx-auto h-9 w-9 text-rose-400" />
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-bold text-white">
                  Stream Playback Interrupted
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">{errorMsg}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    triedProxyRef.current = true;
                    setUseProxy((p) => !p);
                    setRetryToken((t) => t + 1);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{useProxy ? 'Retry Direct' : 'Retry with Proxy'}</span>
                </button>
                {streamMode !== 'transcode' && (
                  <button
                    type="button"
                    onClick={() => switchFormatMode('transcode')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                  >
                    <span>Try Built-in VLC Engine</span>
                  </button>
                )}
                {item.type === 'live' ? (
                  <button
                    type="button"
                    onClick={() => switchFormatMode(activeEngineLabel === 'TS' ? 'shaka' : 'mpegts')}
                    className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    {activeEngineLabel === 'TS' ? 'Try Shaka HLS' : 'Try MPEG-TS (.ts)'}
                  </button>
                ) : (
                  <>
                    {!activeRawUrlRef.current.split('?')[0].toLowerCase().endsWith('.mp4') && (
                      <button
                        type="button"
                        onClick={() => switchFormatMode('mp4')}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        Try .mp4
                      </button>
                    )}
                    {activeEngineLabel !== 'Shaka' && (
                      <button
                        type="button"
                        onClick={() => switchFormatMode('shaka')}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        Try Shaka HLS
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    launchExternalVlc(activeRawUrlRef.current || item.streamUrl);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-600/20 px-4 py-2 text-xs font-semibold text-orange-200 hover:bg-orange-600/30"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in VLC / External Player</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(activeRawUrlRef.current).catch(() => {});
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 2000);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedUrl ? 'Copied Raw URL' : 'Copy Direct URL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  Reconnect
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Slide-Out Overlay Channel Zapper & Live EPG Drawer (Left Edge Swipe or Channels Button) */}
        {showChannelsDrawer && (
          <div
            data-player-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setShowChannelsDrawer(false);
            }}
            className={`pointer-events-auto absolute inset-0 z-[9999] flex bg-black/35 ${
              Capacitor.isNativePlatform() ? 'pt-8 pb-10' : ''
            }`}
          >
            <div className="h-full w-80 max-w-[85vw] border-r border-white/15 bg-[#0B0E14]/90 backdrop-blur-xl flex flex-col shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <span className="font-display text-sm font-bold text-white">
                  Channels ({channelQueue.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowChannelsDrawer(false)}
                  aria-label="Close channel drawer"
                  className="p-1.5 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-2.5 border-b border-white/10">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={drawerSearch}
                    onChange={(e) => setDrawerSearch(e.target.value)}
                    placeholder="Filter channels or group..."
                    className="w-full min-h-[36px] rounded-xl border border-white/12 bg-black/50 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {item.type === 'live' && (
                <div className="border-b border-white/10 bg-blue-950/35 px-4 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-400">
                      Live EPG Guide
                    </p>
                    <div className="flex items-center gap-1.5">
                      {item.tvArchive && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          Catch-Up
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={epgLoading}
                        onClick={() => void loadChannelEpg(true)}
                        aria-label="Refresh EPG"
                        className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-200 hover:bg-white/20"
                      >
                        <RefreshCw className={`h-3 w-3 ${epgLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                    </div>
                  </div>
                  {epgListings.length > 0 ? (
                    epgListings.slice(0, 3).map((epg, idx) => (
                      <div key={epg.id} className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-slate-200 flex-1">
                          <span className="text-slate-400 mr-1.5">
                            {idx === 0 ? 'Now:' : 'Next:'}
                          </span>
                          {epg.title}
                        </p>
                        {item.tvArchive && epg.startTimestamp && (
                          <button
                            type="button"
                            onClick={() => handlePlayCatchupProgram(epg)}
                            className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/35"
                          >
                            Replay
                          </button>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      {epgLoading ? 'Loading EPG...' : epgStatus || 'No EPG reported'}
                    </p>
                  )}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredDrawerChannels.map((ch) => {
                  const active = ch.id === item.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        onSwitchChannel(ch);
                        setShowChannelsDrawer(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{ch.name}</p>
                        <p
                          className={`truncate text-[10px] ${
                            active ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {ch.categoryName}
                        </p>
                      </div>
                      {ch.tvArchive && (
                        <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          REC
                        </span>
                      )}
                    </button>
                  );
                })}
                {filteredDrawerChannels.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No matching channels.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* "Select tracks" Dialog (Video | Audio | Text tabs — taps apply immediately) */}
        {tracksDialogOpen && (
          <div
            data-player-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setTracksDialogOpen(false);
            }}
            className="pointer-events-auto absolute inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-md overflow-hidden rounded-3xl border border-white/12 bg-[#23262B]/95 text-white shadow-2xl">
              <div className="flex items-center justify-between px-6 pt-5 pb-3">
                <h3 className="font-display text-lg font-bold text-white">Select tracks</h3>
                <button
                  type="button"
                  onClick={() => setTracksDialogOpen(false)}
                  aria-label="Close tracks dialog"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 border-b border-white/10 bg-[#14171D]">
                {(['video', 'audio', 'text'] as TracksTab[]).map((tab) => {
                  const active = tracksTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setTracksTab(tab);
                        if (Capacitor.isNativePlatform() && !multiViewOpen) {
                          void fetchNativeTracks();
                        }
                      }}
                      className={`relative py-3 text-sm font-semibold capitalize transition-colors ${
                        active ? 'text-blue-400' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {tab}
                      {active && (
                        <span className="absolute bottom-0 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-full bg-blue-500" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-white/8">
                {tracksTab === 'video' && (
                  <>
                    <TrackRadioRow
                      label="Auto"
                      selected={draftVideoChoice === 'auto'}
                      onSelect={() => void applyTrackImmediate('video', 'auto')}
                    />
                    {levels.map((lvl) => (
                      <TrackRadioRow
                        key={`${lvl.source}:${lvl.id}`}
                        label={lvl.label}
                        selected={draftVideoChoice === `${lvl.source}:${lvl.id}`}
                        onSelect={() =>
                          void applyTrackImmediate('video', `${lvl.source}:${lvl.id}`)
                        }
                      />
                    ))}
                    {levels.length === 0 && probeVideoLabel && (
                      <TrackRadioRow
                        label={probeVideoLabel}
                        selected={draftVideoChoice === 'auto'}
                        onSelect={() => void applyTrackImmediate('video', 'auto')}
                      />
                    )}
                    <TrackRadioRow
                      label="None (Audio Only)"
                      selected={draftVideoChoice === 'none'}
                      onSelect={() => void applyTrackImmediate('video', 'none')}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 bg-black/20">
                      <span className="text-xs text-slate-400">Engine</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            toggleEnginePreference();
                            setTracksDialogOpen(false);
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                            enginePref === 'secondary'
                              ? 'border-emerald-500/50 bg-emerald-600/20 text-emerald-300'
                              : 'border-blue-500/50 bg-blue-600/20 text-blue-300'
                          }`}
                        >
                          {enginePref === 'primary' ? 'Primary (HLS/TS)' : 'Secondary (Shaka)'}
                        </button>
                        {!Capacitor.isNativePlatform() && (
                          <button
                            type="button"
                            onClick={() => {
                              triedProxyRef.current = true;
                              setUseProxy((p) => !p);
                              setTracksDialogOpen(false);
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                              useProxy
                                ? 'border-blue-500/50 bg-blue-600/20 text-blue-300'
                                : 'border-white/15 bg-white/5 text-slate-300'
                            }`}
                          >
                            Proxy: {useProxy ? 'On' : 'Off'}
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {tracksTab === 'audio' && (
                  <>
                    <TrackRadioRow
                      label="None (Mute)"
                      selected={draftAudioChoice === 'none'}
                      onSelect={() => void applyTrackImmediate('audio', 'none')}
                    />
                    <TrackRadioRow
                      label="Auto"
                      selected={draftAudioChoice === 'auto'}
                      onSelect={() => void applyTrackImmediate('audio', 'auto')}
                    />
                    {playerAudioTracks.map((tr) => {
                      const langLabel =
                        tr.lang && tr.lang.toLowerCase() !== 'und'
                          ? formatLangLabel(tr.lang)
                          : '';
                      const label =
                        tr.source === 'native' ||
                        !langLabel ||
                        tr.name.toLowerCase().includes(langLabel.toLowerCase())
                          ? tr.name
                          : `${tr.name} (${langLabel})`;
                      return (
                        <TrackRadioRow
                          key={`${tr.source}:${tr.id}`}
                          label={label}
                          selected={draftAudioChoice === `${tr.source}:${tr.id}`}
                          onSelect={() =>
                            void applyTrackImmediate('audio', `${tr.source}:${tr.id}`)
                          }
                        />
                      );
                    })}
                    {playerAudioTracks.length === 0 &&
                      probeAudioTracks.map((tr) => {
                        const lang = formatLangLabel(tr.language);
                        const ch = formatChannelsLabel(tr.channels);
                        const br = formatBitrateMbps(tr.bitRate);
                        const parts = [
                          lang !== 'Default' ? lang : tr.title,
                          ch || tr.codec.toUpperCase(),
                          br,
                        ].filter(Boolean);
                        return (
                          <TrackRadioRow
                            key={tr.streamOrder}
                            label={parts.join(', ')}
                            selected={draftAudioChoice === `probe:${tr.streamOrder}`}
                            onSelect={() =>
                              void applyTrackImmediate('audio', `probe:${tr.streamOrder}`)
                            }
                          />
                        );
                      })}
                    {playerAudioTracks.length === 0 && probeAudioTracks.length === 0 && (
                      <div className="px-6 py-3 text-xs text-slate-400">
                        Default stereo audio active for this stream.
                      </div>
                    )}
                  </>
                )}

                {tracksTab === 'text' && (
                  <>
                    <TrackRadioRow
                      label="None (Off)"
                      selected={draftTextChoice === 'none'}
                      onSelect={() => void applyTrackImmediate('text', 'none')}
                    />
                    <TrackRadioRow
                      label="Auto"
                      selected={draftTextChoice === 'auto'}
                      onSelect={() => void applyTrackImmediate('text', 'auto')}
                    />
                    {activeCustomSubId && activeCustomSubLabel && (
                      <TrackRadioRow
                        label={activeCustomSubLabel}
                        selected={draftTextChoice === activeCustomSubId}
                        onSelect={() =>
                          void applyTrackImmediate('text', activeCustomSubId)
                        }
                      />
                    )}
                    {playerSubTracks.map((sub) => {
                      const langLabel =
                        sub.lang && sub.lang.toLowerCase() !== 'und'
                          ? formatLangLabel(sub.lang)
                          : '';
                      const label =
                        sub.source === 'native' ||
                        !langLabel ||
                        sub.name.toLowerCase().includes(langLabel.toLowerCase())
                          ? sub.name
                          : `${sub.name} (${langLabel})`;
                      return (
                        <TrackRadioRow
                          key={`${sub.source}:${sub.id}`}
                          label={label}
                          selected={draftTextChoice === `${sub.source}:${sub.id}`}
                          onSelect={() =>
                            void applyTrackImmediate('text', `${sub.source}:${sub.id}`)
                          }
                        />
                      );
                    })}
                    {probeSubTracks.map((sub) => (
                      <TrackRadioRow
                        key={sub.streamOrder}
                        label={`${formatLangLabel(sub.language)}${
                          sub.title && sub.title !== `Subtitle ${sub.streamOrder + 1}`
                            ? ` · ${sub.title}`
                            : ''
                        }`}
                        selected={draftTextChoice === `embedded:${sub.streamOrder}`}
                        onSelect={() =>
                          void applyTrackImmediate('text', `embedded:${sub.streamOrder}`)
                        }
                      />
                    ))}

                    <div className="px-6 py-3.5 space-y-3 bg-black/25">
                      {playerSubTracks.length === 0 && probeSubTracks.length === 0 && (
                        <p className="text-[11px] text-slate-400">
                          No built-in subtitle tracks found in this video. Use online search or upload a file below.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTracksDialogOpen(false);
                            setSubSearchOpen(true);
                            void runOnlineSubtitleSearch();
                          }}
                          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                            playerSubTracks.length === 0 && probeSubTracks.length === 0
                              ? 'bg-blue-600 text-white hover:bg-blue-500'
                              : 'border border-white/15 bg-white/8 text-slate-200 hover:bg-white/15'
                          }`}
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>Auto-Search Online Subtitles</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => subFileInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>.SRT / .VTT</span>
                        </button>
                      </div>

                      {subCues.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400">Sync:</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSubOffsetSec((s) => Math.max(-10, Number((s - 0.5).toFixed(1))))
                              }
                              className="rounded-lg bg-white/10 px-2 py-1 font-mono hover:bg-white/20"
                            >
                              -0.5s
                            </button>
                            <span className="font-mono text-slate-200 min-w-[42px] text-center">
                              {subOffsetSec > 0 ? `+${subOffsetSec}s` : `${subOffsetSec}s`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSubOffsetSec((s) => Math.min(10, Number((s + 0.5).toFixed(1))))
                              }
                              className="rounded-lg bg-white/10 px-2 py-1 font-mono hover:bg-white/20"
                            >
                              +0.5s
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <span className="text-slate-400 mr-1">Size:</span>
                            {(['sm', 'md', 'lg'] as SubSize[]).map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setSubSize(sz)}
                                className={`rounded-lg px-2 py-1 text-[11px] font-bold uppercase ${
                                  subSize === sz
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-white/10 text-slate-300 hover:bg-white/20'
                                }`}
                              >
                                {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-white/10 px-6 py-3.5 bg-[#1E2126]">
                <button
                  type="button"
                  onClick={() => setTracksDialogOpen(false)}
                  className="rounded-xl bg-white/10 px-4 py-1.5 text-xs font-bold tracking-wider text-slate-200 hover:bg-white/20 uppercase"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setTracksDialogOpen(false)}
                  className="rounded-xl bg-blue-600 px-5 py-1.5 text-xs font-bold tracking-wider text-white hover:bg-blue-500 uppercase"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Online Subtitle Search Modal */}
        {subSearchOpen && (
          <div
            data-player-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setSubSearchOpen(false);
            }}
            className="pointer-events-auto absolute inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/12 bg-[#141720] text-white shadow-2xl flex flex-col max-h-[85vh]">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Search Online Subtitles
                  </h3>
                  <p className="text-xs text-slate-400">
                    Search OpenSubtitles or upload a local .srt / .vtt file
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubSearchOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 space-y-3 border-b border-white/10">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={subSearchQuery}
                    onChange={(e) => setSubSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void runOnlineSubtitleSearch();
                    }}
                    placeholder="Movie or show title (or IMDb tt...)"
                    className="min-w-[180px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <select
                    aria-label="Subtitle Language"
                    value={subSearchLang}
                    onChange={(e) => setSubSearchLang(e.target.value)}
                    className="rounded-xl border border-white/15 bg-[#0D1017] px-3 py-2 text-xs font-medium text-white focus:outline-none"
                  >
                    {SUBTITLE_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                {item.type === 'series' && (
                  <div className="flex items-center gap-2 text-xs">
                    <label className="text-slate-400">Season</label>
                    <input
                      type="number"
                      min={1}
                      value={subSearchSeason}
                      onChange={(e) => setSubSearchSeason(e.target.value)}
                      className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-white"
                    />
                    <label className="text-slate-400 ml-2">Episode</label>
                    <input
                      type="number"
                      min={1}
                      value={subSearchEpisode}
                      onChange={(e) => setSubSearchEpisode(e.target.value)}
                      className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-white"
                    />
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={subSearching}
                    onClick={() => void runOnlineSubtitleSearch()}
                    className="inline-flex flex-1 min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{subSearching ? 'Searching...' : 'Search Subtitles'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => subFileInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Load File</span>
                  </button>
                  {subCues.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubCues([]);
                        setActiveCustomSubId(null);
                        setActiveCustomSubLabel(null);
                        setDraftTextChoice('none');
                        showToast('Subtitles turned off');
                      }}
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      Disable
                    </button>
                  )}
                </div>

                {subImdbMatch && (
                  <p className="text-xs text-slate-400">
                    Matched: <span className="text-slate-200 font-medium">{subImdbMatch.title}</span>
                    {subImdbMatch.year ? ` (${subImdbMatch.year})` : ''}
                  </p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {subSearchError && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                    {subSearchError}
                  </div>
                )}

                {subResults.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-300">
                          {formatLangLabel(sub.lang)}
                        </span>
                        <span className="truncate text-xs font-semibold text-white">
                          {sub.fileName}
                        </span>
                      </div>
                      {sub.releaseName && sub.releaseName !== sub.fileName && (
                        <p className="truncate text-[11px] text-slate-400 mt-0.5">
                          {sub.releaseName}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={subLoadingId === sub.id}
                      onClick={() => void handleLoadOnlineSubtitle(sub)}
                      className="shrink-0 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {subLoadingId === sub.id ? 'Loading...' : 'Load'}
                    </button>
                  </div>
                ))}

                {!subSearching && !subSearchError && subResults.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Tap <span className="text-slate-200 font-semibold">Search Subtitles</span> above to find subtitles for this video.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MultiViewMiniPlayer({
  channel,
  useProxy,
  muted,
}: {
  channel: MediaItem;
  useProxy: boolean;
  muted: boolean;
}) {
  const miniRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = miniRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let tsPlayer: mpegts.Player | null = null;
    const rawUrl = channel.streamUrl;
    const playable = buildPlayableUrl(rawUrl, useProxy);
    const lower = rawUrl.split('?')[0].toLowerCase();

    if (lower.endsWith('.ts') && mpegts.getFeatureList().mseLivePlayback) {
      tsPlayer = mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url: playable },
        { enableStashBuffer: true, stashInitialSize: 64 }
      );
      tsPlayer.attachMediaElement(video);
      tsPlayer.load();
      video.play().catch(() => {});
    } else if (Hls.isSupported() && (lower.includes('.m3u8') || channel.type === 'live')) {
      const hlsUrl = lower.endsWith('.ts') ? playable : buildPlayableUrl(rewriteStreamExtension(rawUrl, 'm3u8'), useProxy);
      hls = new Hls({ lowLatencyMode: true, maxBufferLength: 10 });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
    } else {
      video.src = playable;
      video.play().catch(() => {});
    }

    return () => {
      if (hls) {
        try {
          hls.destroy();
        } catch {
          // Ignore cleanup
        }
      }
      if (tsPlayer) {
        try {
          tsPlayer.destroy();
        } catch {
          // Ignore cleanup
        }
      }
    };
  }, [channel.streamUrl, channel.type, useProxy]);

  useEffect(() => {
    if (miniRef.current) {
      miniRef.current.muted = muted;
    }
  }, [muted]);

  return (
    <video
      ref={miniRef}
      autoPlay
      playsInline
      muted={muted}
      className="h-full w-full object-cover"
    />
  );
}

function TrackRadioRow({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-4 px-6 py-3.5 text-left text-sm font-medium text-slate-100 hover:bg-white/5 transition-colors"
    >
      <span className="truncate">{label}</span>
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
          selected ? 'border-rose-500' : 'border-slate-400'
        }`}
      >
        {selected && <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />}
      </span>
    </button>
  );
}
