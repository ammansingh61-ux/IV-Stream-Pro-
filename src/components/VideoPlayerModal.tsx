import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import muxjs from 'mux.js';
import shaka from 'shaka-player';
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
  History,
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
  Shield,
  Sliders,
  Square,
  Sun,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { buildPlayableUrl, fetchXtreamShortEpg } from '../services/iptvService';
import {
  loadOnlineSubtitleText,
  searchOnlineSubtitles,
  type OnlineSubtitleResult,
} from '../services/subtitleService';
import { launchExternalVlc } from '../utils/m3uParser';
import type { AppSettings, EpgListing, MediaItem, PlaylistProfile } from '../types/iptv';

interface VideoPlayerModalProps {
  item: MediaItem;
  episodeLabel?: string;
  playlist: PlaylistProfile;
  settings: AppSettings;
  initialProgressSeconds?: number;
  initialStreamMode?: StreamFormatMode;
  previousChannel?: MediaItem | null;
  channelQueue: MediaItem[];
  onSwitchChannel: (item: MediaItem) => void;
  onProgressUpdate: (item: MediaItem, progressSec: number, durationSec: number, episodeLabel?: string) => void;
  onClose: () => void;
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
  source: 'shaka' | 'hls';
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
    return { effectiveRawUrl: rewriteStreamExtension(rawUrl, 'mp4'), engine: 'native' };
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
  if (mode === 'hls' || (itemType === 'live' && forceHlsForLive && mode === 'auto')) {
    return {
      effectiveRawUrl: hasM3u8Ext ? rawUrl : rewriteStreamExtension(rawUrl, 'm3u8'),
      engine: Hls.isSupported() ? 'hls' : 'native',
    };
  }

  // Secondary Engine (Shaka Adaptive + Server FFmpeg Remux / VLC-header mode)
  if (enginePref === 'secondary') {
    if (hasMkvOrLegacyExt) {
      return { effectiveRawUrl: rawUrl, engine: 'transcode' };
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

  // Primary Engine (Fast Low-Latency hls.js + mpegts.js + Hardware <video>)
  if (hasMpdExt) {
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

export function VideoPlayerModal({
  item,
  episodeLabel,
  playlist,
  settings,
  initialProgressSeconds = 0,
  initialStreamMode,
  previousChannel,
  channelQueue,
  onSwitchChannel,
  onProgressUpdate,
  onClose,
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
  const [aspectMode, setAspectMode] = useState<AspectMode>(
    settings.defaultAspect === 'fill' ? 'fill' : 'fit'
  );
  const [aspectBadge, setAspectBadge] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(1);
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

  // HUD & Screen Lock
  const [showHud, setShowHud] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [showUnlockHint, setShowUnlockHint] = useState(false);
  const [showChannelsDrawer, setShowChannelsDrawer] = useState(false);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [epgListings, setEpgListings] = useState<EpgListing[]>([]);
  const [seekFlash, setSeekFlash] = useState<{ label: string; side: 'left' | 'right' } | null>(null);
  const [playerToast, setPlayerToast] = useState<string | null>(null);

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
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, 3500);
  }, []);

  // Load short EPG for Xtream Live channels
  useEffect(() => {
    let cancelled = false;
    if (playlist.sourceType === 'xtream' && item.type === 'live' && item.streamId) {
      fetchXtreamShortEpg(playlist, item.streamId).then((res) => {
        if (!cancelled) setEpgListings(res);
      });
    } else {
      setEpgListings([]);
    }
    return () => {
      cancelled = true;
    };
  }, [item.streamId, item.type, playlist]);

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
      setActiveEngineLabel(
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
                  : 'Direct'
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
        } catch {
          if (cancelled) return;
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
            enableWorker: false,
            enableStashBuffer: true,
            stashInitialSize: item.type === 'live' ? 128 : 384,
            liveBufferLatencyChasing: false,
            liveSync: item.type === 'live' && settings.bufferMode === 'fast',
            liveSyncMaxLatency: 3.5,
            liveSyncTargetLatency: 1.8,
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
            if (!triedHlsRef.current && Hls.isSupported()) {
              triedHlsRef.current = true;
              setStreamMode('hls');
              showToast('Auto-switching to HLS...');
            } else if (streamMode !== 'transcode') {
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
          if (!triedHlsRef.current && Hls.isSupported()) {
            triedHlsRef.current = true;
            setStreamMode('hls');
            return;
          }
          if (streamMode !== 'transcode') {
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
          if (video.paused) {
            video.play().catch(() => {});
          }
          if (video.readyState >= 2 || video.currentTime > 0) {
            clearLoadingState();
          }
        });
        video.play().catch(() => {});
      } else if (engine === 'hls' && Hls.isSupported()) {
        triedHlsRef.current = true;
        const maxBufferLength =
          settings.bufferMode === 'fast'
            ? 10
            : settings.bufferMode === 'stable'
              ? 45
              : 18;
        const maxMaxBufferLength =
          settings.bufferMode === 'fast'
            ? 20
            : settings.bufferMode === 'stable'
              ? 90
              : 35;

        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: settings.bufferMode !== 'stable',
          maxBufferLength,
          maxMaxBufferLength,
          backBufferLength: 15,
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
        hls.loadSource(playableUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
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
          video.play().catch(() => {});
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

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !useProxy && !triedProxyRef.current) {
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

          if (streamMode !== 'transcode') {
            setStreamMode('transcode');
            showToast('Switched to Built-in VLC Engine for compatibility');
            return;
          }

          void diagnoseFailure(
            `Playback failed (${data.details}). ${
              useProxy ? 'Check stream availability or try Direct mode.' : 'Try enabling Proxy mode.'
            }`
          );
        });
      } else {
        video.src = playableUrl;
        video.onloadedmetadata = () => applyResumeIfNeeded();
        video.play().catch(() => {
          setIsPlaying(false);
        });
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

  const activeSubtitleText = useMemo(() => {
    if (subCues.length === 0) return '';
    const lookupSec = effectivePlaybackSec - subOffsetSec;
    const matches = subCues.filter((c) => lookupSec >= c.start && lookupSec <= c.end);
    return matches.map((m) => m.text).join('\n');
  }, [effectivePlaybackSec, subCues, subOffsetSec]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealHud();
  }, [revealHud]);

  const stopPlayback = useCallback(() => {
    const video = videoRef.current;
    if (video && item.type !== 'live') {
      const effectivePos =
        streamMode === 'transcode' ? transcodeStartSec + video.currentTime : video.currentTime;
      const effectiveDur =
        streamMode === 'transcode' && transcodeDuration > 0
          ? transcodeDuration
          : video.duration || 0;
      onProgressUpdate(item, effectivePos, effectiveDur, episodeLabel);
    }
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    void cleanupEngines();
    onClose();
  }, [
    cleanupEngines,
    episodeLabel,
    item,
    onClose,
    onProgressUpdate,
    streamMode,
    transcodeDuration,
    transcodeStartSec,
  ]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const video = videoRef.current;
      if (!video || item.type === 'live') return;

      if (streamMode === 'transcode') {
        const currentAbs = transcodeStartSec + (video.currentTime || 0);
        const maxDur = transcodeDuration > 0 ? transcodeDuration : currentAbs + Math.max(deltaSec, 0);
        const next = Math.max(0, Math.min(maxDur, Math.floor(currentAbs + deltaSec)));
        setTranscodeStartSec(next);
        setCurrentTime(0);
      } else {
        const maxDur =
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
        const next = Math.max(0, Math.min(maxDur, video.currentTime + deltaSec));
        video.currentTime = next;
        setCurrentTime(next);
      }

      setSeekFlash({
        label: deltaSec < 0 ? `${deltaSec}s` : `+${deltaSec}s`,
        side: deltaSec < 0 ? 'left' : 'right',
      });
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
      seekFlashTimerRef.current = window.setTimeout(() => setSeekFlash(null), 650);
    },
    [item.type, streamMode, transcodeDuration, transcodeStartSec]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  }, []);

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP unsupported errors
    }
  };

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

    if (item.type !== 'live' && !probedBackgroundRef.current) {
      probedBackgroundRef.current = true;
      void fetchStreamTracksMetadata(activeRawUrlRef.current);
    }
  };

  const applyTrackImmediate = async (
    kind: TracksTab,
    choice: string,
    closeAfter = true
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
          if (shakaRef.current) shakaRef.current.configure({ abr: { enabled: true } });
          if (hlsRef.current) hlsRef.current.currentLevel = -1;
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
      } else {
        if (video && video.muted) {
          video.muted = false;
          setIsMuted(false);
        }
        if (choice === 'auto') {
          if (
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
          if (video?.audioTracks) {
            for (let i = 0; i < video.audioTracks.length; i++) {
              video.audioTracks[i].enabled = i === trackIdx;
            }
            setActivePlayerAudio(trackIdx);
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
        const first = playerSubTracks[0];
        if (first.source === 'shaka' && shakaRef.current && first.rawShakaTrack) {
          shakaRef.current.selectTextTrack(first.rawShakaTrack);
          setActivePlayerSub(first.id);
        } else if (first.source === 'hls' && hlsRef.current) {
          hlsRef.current.subtitleTrack = first.id;
          hlsRef.current.subtitleDisplay = true;
          setActivePlayerSub(first.id);
        } else if (first.source === 'native' && video?.textTracks) {
          for (let i = 0; i < video.textTracks.length; i++) {
            video.textTracks[i].mode = i === first.id ? 'showing' : 'disabled';
          }
          setActivePlayerSub(first.id);
        }
        setSubCues([]);
        setActiveCustomSubId(null);
      } else if (probeSubTracks.length > 0) {
        await loadEmbeddedSubtitle(probeSubTracks[0]);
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
      if (video?.textTracks) {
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
        tracksDialogOpen ||
        subSearchOpen
      ) {
        if (e.key === 'Escape') {
          setTracksDialogOpen(false);
          setSubSearchOpen(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        stopPlayback();
      } else if (isLocked) {
        return;
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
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
    revealHud();
    if (videoRef.current) {
      setVolumeLevel(videoRef.current.volume);
    }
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

  const applyNativeBrightness = useCallback((val: number) => {
    try {
      const plugins = (
        window as unknown as {
          Capacitor?: {
            Plugins?: Record<
              string,
              { setBrightness?: (opts: { brightness: number }) => Promise<void> }
            >;
          };
        }
      ).Capacitor?.Plugins;
      const plugin = plugins?.ScreenBrightness;
      if (plugin && typeof plugin.setBrightness === 'function') {
        void plugin.setBrightness({ brightness: val });
      }
    } catch {
      // Ignore if native plugin is unavailable
    }
  }, []);

  const barsVisible =
    !isLocked &&
    (showHud ||
      !isPlaying ||
      Boolean(errorMsg) ||
      tracksDialogOpen ||
      subSearchOpen ||
      showChannelsDrawer);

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

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLocked || errorMsg || tracksDialogOpen || subSearchOpen || showChannelsDrawer) {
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
        zone === 'left' ? brightness : (videoRef.current?.volume ?? volumeLevel),
      stageHeight: Math.max(rect.height, 240),
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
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
      if (Math.abs(dy) < 15 || g.zone === 'center') return;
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

    const sensitivity = Math.max(180, g.stageHeight * 0.55);
    const deltaRatio = -dy / sensitivity;

    if (g.zone === 'left') {
      const nextBrightness = Math.max(0.2, Math.min(1, g.initialValue + deltaRatio));
      setBrightness(nextBrightness);
      applyNativeBrightness(nextBrightness);
      setGestureHud({
        type: 'brightness',
        percent: Math.round(nextBrightness * 100),
      });
    } else if (g.zone === 'right') {
      const nextVol = Math.max(0, Math.min(1, g.initialValue + deltaRatio));
      setVolumeLevel(nextVol);
      const video = videoRef.current;
      if (video) {
        video.volume = nextVol;
        if (nextVol > 0 && video.muted) {
          video.muted = false;
          setIsMuted(false);
        } else if (nextVol === 0) {
          setIsMuted(true);
        }
      }
      setGestureHud({
        type: 'volume',
        percent: Math.round(nextVol * 100),
      });
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureStateRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureStateRef.current = null;

    if (g.gestureAxis === 'vertical') {
      gestureHudTimerRef.current = window.setTimeout(() => {
        setGestureHud(null);
      }, 750);
      window.setTimeout(() => {
        suppressNextStageClickRef.current = false;
      }, 100);
    }
  };

  const handleVideoStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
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

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none"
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

      <div
        className="relative flex-1 flex items-center justify-center overflow-hidden bg-black touch-none"
        onMouseMove={() => {
          if (!isLocked && isPlaying) revealHud();
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
        onClick={handleVideoStageClick}
      >
        <video
          ref={videoRef}
          preload="auto"
          playsInline
          onPlay={(e) => {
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
          onLoadedData={() => {
            syncNativeVideoElementTracks();
            if (videoRef.current && videoRef.current.readyState >= 2) {
              clearLoadingState();
            }
          }}
          onCanPlay={() => {
            clearLoadingState();
            syncNativeVideoElementTracks();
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
            setLoading(false);
            if (!useProxy && !triedProxyRef.current) {
              triedProxyRef.current = true;
              setUseProxy(true);
              return;
            }
            const reason =
              'Unable to decode or reach this stream URL. Try switching Engine, Proxy mode, or copying the stream URL.';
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
            ...(aspectMode === '16:9'
              ? {
                  width: 'min(100vw, calc(100vh * 16 / 9))',
                  height: 'min(100vh, calc(100vw * 9 / 16))',
                }
              : aspectMode === '4:3'
                ? {
                    width: 'min(100vw, calc(100vh * 4 / 3))',
                    height: 'min(100vh, calc(100vw * 3 / 4))',
                  }
                : undefined),
          }}
          className={`pointer-events-none z-0 transition-opacity duration-200 ${
            videoDisabled ? 'opacity-0' : 'opacity-100'
          } ${
            aspectMode === 'fit'
              ? 'h-full w-full object-contain'
              : aspectMode === 'fill'
                ? 'h-full w-full object-cover'
                : aspectMode === 'stretch'
                  ? 'h-full w-full object-fill'
                  : 'object-fill'
          }`}
        />

        {/* Brightness Scrim Overlay (guarantees dimming on hardware video layers) */}
        {brightness < 0.99 && (
          <div
            className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-75"
            style={{ opacity: Math.max(0, (1 - brightness) * 0.85) }}
          />
        )}

        {videoDisabled && !errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
            <Volume2 className="h-10 w-10 text-blue-400 mb-2" />
            <span className="text-sm font-medium text-slate-300">Audio Only Mode</span>
          </div>
        )}

        {/* Synced React WebVTT / SRT Subtitle Overlay */}
        {activeSubtitleText && !errorMsg && (
          <div
            className={`pointer-events-none absolute inset-x-4 z-10 flex justify-center transition-all duration-200 ${
              barsVisible ? 'bottom-28 sm:bottom-32' : 'bottom-6 sm:bottom-10'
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

        {/* Double-tap Seek Side Flash Only */}
        {seekFlash && (
          <div
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-xl bg-black/75 px-4 py-2 font-mono text-sm font-bold text-white backdrop-blur-md ${
              seekFlash.side === 'left' ? 'left-8' : 'right-8'
            }`}
          >
            {seekFlash.label}
          </div>
        )}

        {/* Aspect Ratio / Screen Fit Badge */}
        {aspectBadge && (
          <div className="pointer-events-none absolute top-20 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-white/15 bg-black/80 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-md">
            Screen Fit: {aspectBadge}
          </div>
        )}

        {/* Vertical Brightness & Volume Swipe Gesture HUD */}
        {gestureHud && (
          <div
            className={`pointer-events-none absolute top-1/2 z-30 -translate-y-1/2 flex flex-col items-center gap-2.5 rounded-2xl border border-white/15 bg-black/80 px-3.5 py-4 shadow-2xl backdrop-blur-md ${
              gestureHud.type === 'brightness' ? 'left-6 sm:left-12' : 'right-6 sm:right-12'
            }`}
          >
            {gestureHud.type === 'brightness' ? (
              <Sun className="h-5 w-5 text-amber-300" />
            ) : gestureHud.percent === 0 ? (
              <VolumeX className="h-5 w-5 text-rose-400" />
            ) : (
              <Volume2 className="h-5 w-5 text-blue-400" />
            )}
            <div className="relative h-32 w-2 overflow-hidden rounded-full bg-white/20">
              <div
                className={`absolute bottom-0 inset-x-0 rounded-full ${
                  gestureHud.type === 'brightness'
                    ? 'bg-gradient-to-t from-amber-500 to-amber-300'
                    : 'bg-gradient-to-t from-blue-600 to-cyan-400'
                }`}
                style={{ height: `${gestureHud.percent}%` }}
              />
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-white">
              {gestureHud.percent}%
            </span>
          </div>
        )}

        {/* Toast Notification */}
        {playerToast && (
          <div
            className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 rounded-xl border border-white/15 bg-[#10141F]/95 px-4 py-2 text-xs font-medium text-slate-200 shadow-xl ${
              barsVisible ? 'bottom-28' : 'bottom-8'
            }`}
          >
            {playerToast}
          </div>
        )}

        {/* Loading Spinner */}
        {loading && !errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/35">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-blue-500" />
            <span className="mt-3 text-xs font-medium text-slate-300">
              {streamMode === 'transcode'
                ? 'Starting fast stream remux...'
                : `Loading stream (${activeEngineLabel})...`}
            </span>
          </div>
        )}

        {/* Unlock Floating Button when Screen Locked */}
        {isLocked && showUnlockHint && (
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

        {/* Top Player Overlay Bar */}
        <div
          data-player-ui="true"
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-0 inset-x-0 z-50 flex items-center justify-between gap-2 bg-gradient-to-b from-black/95 via-black/65 to-transparent px-4 pt-3 pb-6 sm:px-6 transition-opacity duration-200 ${
            barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={stopPlayback}
              aria-label="Back"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/10"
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
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    CATCH-UP
                  </span>
                )}
                <h2 className="truncate font-display text-base sm:text-lg font-bold text-white">
                  {catchupTitle || item.name}
                  {episodeLabel ? ` · ${episodeLabel}` : ''}
                </h2>
              </div>
              <p className="truncate text-xs text-slate-300">
                {item.type === 'movie'
                  ? 'Movie'
                  : item.type === 'series'
                    ? 'Series'
                    : item.categoryName}
                {item.type !== 'live' && item.categoryName ? ` · ${item.categoryName}` : ''}
                {epgListings[0] ? ` · Now: ${epgListings[0].title}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 overflow-x-auto no-scrollbar">
            {item.type === 'live' && channelQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setShowChannelsDrawer((s) => !s)}
                title="Open Channel & EPG Drawer"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-600/20 px-3 text-xs font-semibold text-blue-200 hover:bg-blue-600/35 whitespace-nowrap"
              >
                <ListVideo className="h-4 w-4" />
                <span>Channels</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleEnginePreference}
              title="Switch between Primary (Fast HLS/TS) and Secondary (Shaka/Remux Compat)"
              className={`hidden md:inline-flex min-h-[36px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                enginePref === 'secondary'
                  ? 'border-emerald-500/50 bg-emerald-600/25 text-emerald-300'
                  : 'border-blue-500/40 bg-blue-600/20 text-blue-200 hover:bg-blue-600/30'
              }`}
            >
              {enginePref === 'primary' ? `Engine: ${activeEngineLabel}` : `Compat: ${activeEngineLabel}`}
            </button>

            <button
              type="button"
              onClick={() => openTracksDialog('audio')}
              title="Audio Track"
              aria-label="Select Audio Track"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/15 whitespace-nowrap"
            >
              <Volume2 className="h-4 w-4 text-blue-400" />
              <span className="hidden sm:inline">Audio</span>
            </button>

            <button
              type="button"
              onClick={() => openTracksDialog('text')}
              title="Subtitles & Captions"
              aria-label="Subtitles and Captions"
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subCues.length > 0 || activePlayerSub >= 0
                  ? 'bg-blue-600/25 text-blue-300 border-blue-500/40'
                  : 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/15'
              }`}
            >
              <Captions className="h-4 w-4" />
              <span className="hidden sm:inline">Text</span>
            </button>

            <button
              type="button"
              onClick={() => openTracksDialog('video')}
              title="Video Quality & Tracks"
              aria-label="Track Settings"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-white/15 bg-white/8 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/15 whitespace-nowrap"
            >
              <Sliders className="h-4 w-4 text-blue-400" />
              <span className="hidden sm:inline">Quality</span>
            </button>

            <button
              type="button"
              onClick={handleCastToTv}
              title="Cast to TV"
              aria-label="Cast to TV"
              className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
            >
              <Cast className="h-4 w-4" />
            </button>

            {!Capacitor.isNativePlatform() && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triedProxyRef.current = true;
                    setUseProxy((p) => !p);
                  }}
                  title="Toggle Stream Proxy"
                  className={`hidden md:inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    useProxy
                      ? 'border-blue-500/50 bg-blue-600/20 text-blue-300'
                      : 'border-white/15 bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>{useProxy ? 'Proxy' : 'Direct'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (streamMode === 'transcode') {
                      setStreamMode('auto');
                      showToast('Switched to Built-in ExoPlayer Engine');
                    } else {
                      setStreamMode('transcode');
                      showToast('Switched to Built-in VLC Engine');
                    }
                  }}
                  title="Toggle between Built-in ExoPlayer and Built-in VLC Engine"
                  aria-label="Switch Built-in Engine"
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    streamMode === 'transcode'
                      ? 'border-amber-500/60 bg-amber-500/25 text-amber-300'
                      : 'border-blue-500/50 bg-blue-600/20 text-blue-300 hover:bg-blue-600/30'
                  }`}
                >
                  <span>{streamMode === 'transcode' ? 'Built-in VLC' : 'ExoPlayer'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={stopPlayback}
              aria-label="Close video player"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Bottom Player Overlay Bar */}
        <div
          data-player-ui="true"
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 inset-x-0 z-50 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-4 pt-8 pb-3 sm:px-6 space-y-2.5 transition-opacity duration-200 ${
            barsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          {item.type === 'live' && (liveSeekableRange || catchupOverrideUrl) && (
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
          )}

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
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (streamMode === 'transcode') {
                    setTranscodeStartSec(Math.floor(next));
                    setCurrentTime(0);
                  } else {
                    if (videoRef.current) videoRef.current.currentTime = next;
                    setCurrentTime(next);
                  }
                  revealHud();
                }}
                className="w-full accent-blue-500 cursor-pointer h-1.5"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {settings.showQuickZapBar && hasPrev && (
                <button
                  type="button"
                  aria-label="Previous channel"
                  onClick={() => onSwitchChannel(channelQueue[currentIdx - 1])}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              {canSeekVod && (
                <button
                  type="button"
                  aria-label="Rewind 10 seconds"
                  title="Rewind 10s"
                  onClick={() => {
                    seekBy(-10);
                    revealHud();
                  }}
                  className="inline-flex h-10 min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-slate-100 hover:bg-white/20 active:scale-95"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>10</span>
                </button>
              )}

              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                title={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-500 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                aria-label="Stop"
                title="Stop playback"
                onClick={stopPlayback}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-rose-300 hover:bg-rose-500/25 hover:text-rose-200 active:scale-95"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>

              {canSeekVod && (
                <>
                  <button
                    type="button"
                    aria-label="Forward 10 seconds"
                    title="Forward 10s"
                    onClick={() => {
                      seekBy(10);
                      revealHud();
                    }}
                    className="inline-flex h-10 min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-slate-100 hover:bg-white/20 active:scale-95"
                  >
                    <span>10</span>
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Forward 30 seconds"
                    title="Skip 30s"
                    onClick={() => {
                      seekBy(30);
                      revealHud();
                    }}
                    className="hidden sm:inline-flex h-10 min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-slate-100 hover:bg-white/20 active:scale-95"
                  >
                    <span>+30s</span>
                  </button>
                </>
              )}

              {settings.showQuickZapBar && hasNext && (
                <button
                  type="button"
                  aria-label="Next channel"
                  onClick={() => onSwitchChannel(channelQueue[currentIdx + 1])}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}

              {settings.showQuickZapBar &&
                previousChannel &&
                previousChannel.id !== item.id && (
                  <button
                    type="button"
                    onClick={() => onSwitchChannel(previousChannel)}
                    title={`Recall ${previousChannel.name}`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-medium text-slate-200 hover:bg-white/20"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-blue-400" />
                    <span className="hidden sm:inline">Last Ch</span>
                  </button>
                )}

              <button
                type="button"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                onClick={toggleMute}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-label="Lock Screen"
                title="Lock player controls"
                onClick={() => {
                  setIsLocked(true);
                  setShowUnlockHint(true);
                  if (lockHintTimerRef.current) window.clearTimeout(lockHintTimerRef.current);
                  lockHintTimerRef.current = window.setTimeout(
                    () => setShowUnlockHint(false),
                    2200
                  );
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <Lock className="h-4 w-4" />
              </button>

              {canSeekVod && (
                <select
                  aria-label="Playback Speed"
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value))}
                  className="min-h-[38px] rounded-xl border border-white/15 bg-[#121620] px-2 text-xs font-semibold text-white focus:outline-none tabular-nums"
                >
                  {SPEED_OPTIONS.map((spd) => (
                    <option key={spd} value={spd}>
                      {spd}x
                    </option>
                  ))}
                </select>
              )}

              {canSeekVod && (
                <button
                  type="button"
                  onClick={() => setSubSearchOpen(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-blue-400 hover:bg-white/15 whitespace-nowrap"
                >
                  <Captions className="h-4 w-4" />
                  <span>Search Subtitles</span>
                </button>
              )}

              <button
                type="button"
                onClick={cycleAspectMode}
                title="Cycle Screen Fit / Aspect Ratio"
                aria-label="Screen Fit"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-2.5 sm:px-3 text-xs font-semibold text-slate-200 hover:bg-white/15 whitespace-nowrap"
              >
                <Scaling className="h-3.5 w-3.5 text-blue-400" />
                <span>{ASPECT_MODES.find((m) => m.id === aspectMode)?.shortLabel ?? 'Fit'}</span>
              </button>

              <button
                type="button"
                aria-label="Picture in Picture"
                onClick={togglePiP}
                className="hidden sm:flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>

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
          </div>
        </div>

        {/* Error Overlay */}
        {errorMsg && (
          <div
            data-player-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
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
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setShowChannelsDrawer(false);
            }}
            className="absolute inset-0 z-50 flex bg-black/35"
          >
            <div className="h-full w-80 max-w-[85vw] border-r border-white/15 bg-[#0B0E14]/80 backdrop-blur-xl flex flex-col shadow-2xl">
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

              {epgListings.length > 0 && (
                <div className="border-b border-white/10 bg-blue-950/35 px-4 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-400">
                      Live EPG Guide
                    </p>
                    {item.tvArchive && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        Catch-Up
                      </span>
                    )}
                  </div>
                  {epgListings.slice(0, 3).map((epg, idx) => (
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
                  ))}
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
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setTracksDialogOpen(false);
            }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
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
                      onClick={() => setTracksTab(tab)}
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
                      label="None (Audio Only)"
                      selected={draftVideoChoice === 'none'}
                      onSelect={() => void applyTrackImmediate('video', 'none')}
                    />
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
                    {playerAudioTracks.map((tr) => (
                      <TrackRadioRow
                        key={`${tr.source}:${tr.id}`}
                        label={`${tr.name}${tr.lang ? ` (${formatLangLabel(tr.lang)})` : ''}`}
                        selected={draftAudioChoice === `${tr.source}:${tr.id}`}
                        onSelect={() =>
                          void applyTrackImmediate('audio', `${tr.source}:${tr.id}`)
                        }
                      />
                    ))}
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
                    {playerSubTracks.map((sub) => (
                      <TrackRadioRow
                        key={`${sub.source}:${sub.id}`}
                        label={`${sub.name}${sub.lang ? ` (${formatLangLabel(sub.lang)})` : ''}`}
                        selected={draftTextChoice === `${sub.source}:${sub.id}`}
                        onSelect={() =>
                          void applyTrackImmediate('text', `${sub.source}:${sub.id}`)
                        }
                      />
                    ))}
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
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTracksDialogOpen(false);
                            setSubSearchOpen(true);
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>Search Online</span>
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

              <div className="flex items-center justify-end gap-4 border-t border-white/10 px-6 py-3.5 bg-[#1E2126]">
                <button
                  type="button"
                  onClick={() => setTracksDialogOpen(false)}
                  className="rounded-xl bg-white/10 px-4 py-1.5 text-xs font-bold tracking-wider text-white hover:bg-white/20 uppercase"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Online Subtitle Search Modal */}
        {subSearchOpen && (
          <div
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setSubSearchOpen(false);
            }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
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
