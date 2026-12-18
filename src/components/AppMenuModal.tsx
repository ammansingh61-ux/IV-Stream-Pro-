import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Activity,
  Captions,
  Check,
  ChevronRight,
  Copy,
  HelpCircle,
  ListVideo,
  PlayCircle,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';

export type AppInfoPage = 'about' | 'privacy' | 'terms' | 'guide' | 'support';
export type SettingsJumpSection =
  | 'overview'
  | 'general'
  | 'playback'
  | 'subtitles_epg'
  | 'diagnostics';

interface AppMenuModalProps {
  activePlaylistName: string;
  onClose: () => void;
  onManagePlaylists: () => void;
  onOpenConnectSource: () => void;
  onOpenSettingsSection: (section: SettingsJumpSection) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}

const DEVICE_ID_STORAGE_KEY = 'imstream_device_id_v1';

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
  } catch {
    // Ignore storage read failure
  }

  let rawHex = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      rawHex = crypto.randomUUID().replace(/-/g, '').toUpperCase();
    } else if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      rawHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    }
  } catch {
    // Fallback below
  }

  if (!rawHex) {
    rawHex = `${Date.now().toString(16)}${Math.floor(Math.random() * 0xffffff)
      .toString(16)
      .padStart(6, '0')}`.toUpperCase();
  }

  const formatted = `IMS-${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}`;
  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, formatted);
  } catch {
    // Ignore storage write failure
  }
  return formatted;
}

async function copyTextSafe(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(ta);
    }
  }
}

const GUIDE_TOPICS = [
  {
    id: 'playlists',
    title: '1. Adding Playlists',
    summary: 'Connect Xtream Codes portals or M3U / M3U8 links in seconds.',
    steps: [
      'Tap "+ Add Source" in the top bar or open Manage Playlists from App menu.',
      'Choose Xtream Codes (Server URL, Username, Password), M3U URL, or Upload / Paste M3U.',
      'iMStream closes the dialog immediately and syncs Live TV first so you can start watching right away while Movies, TV Series, and XMLTV EPG finish syncing silently in the background.',
    ],
  },
  {
    id: 'fit',
    title: '2. Screen Fit & Aspect Ratio',
    summary: 'Eliminate black bars or lock exact cinema framing.',
    steps: [
      'While watching a channel or movie, tap the Screen Fit icon in the portrait toolbar or top landscape HUD.',
      'Cycle smoothly through Fit (Original), Fill / Crop, Stretch, 16:9, and 4:3.',
      'Set your preferred default framing anytime under Player & Playback Settings.',
    ],
  },
  {
    id: 'gestures',
    title: '3. Swipe Gestures',
    summary: 'Control brightness and volume directly on the video canvas.',
    steps: [
      'Swipe up or down on the left half of the video screen to adjust display brightness.',
      'Swipe up or down on the right half of the video screen to adjust playback volume.',
      'Tap once anywhere on the video canvas to toggle player controls, or double-tap left/right edges during VOD playback to seek 10 seconds.',
    ],
  },
  {
    id: 'pip',
    title: '4. Picture-in-Picture (PiP)',
    summary: 'Keep watching in a floating mini-window while multitasking.',
    steps: [
      'Tap the PiP button in the player toolbar (portrait) or top HUD (landscape).',
      'On supported Android devices, switching to another app while live or VOD video is playing automatically continues playback in Picture-in-Picture mode.',
      'Tap the floating window to return to full playback controls at any time.',
    ],
  },
  {
    id: 'multiview',
    title: '5. MultiView',
    summary: 'Watch multiple live channels simultaneously side-by-side.',
    steps: [
      'Open any Live TV channel and tap the MultiView button in the player toolbar.',
      'Select additional Live TV channels from the MultiView picker to split the screen.',
      'Tap any active tile in MultiView to switch primary audio focus or return to single-screen playback.',
    ],
  },
] as const;

export function AppMenuModal({
  activePlaylistName,
  onClose,
  onManagePlaylists,
  onOpenConnectSource,
  onOpenSettingsSection,
  onRegisterBackHandler,
}: AppMenuModalProps) {
  const isNative = Capacitor.isNativePlatform();
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [copiedId, setCopiedId] = useState(false);
  const [infoPage, setInfoPage] = useState<AppInfoPage | null>(null);
  const [activeGuideId, setActiveGuideId] = useState<string>(GUIDE_TOPICS[0].id);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (infoPage !== null) {
        setInfoPage(null);
        return true;
      }
      return false;
    });
    return () => onRegisterBackHandler(null);
  }, [infoPage, onRegisterBackHandler]);

  const handleCopyDeviceId = async () => {
    await copyTextSafe(deviceId);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 2000);
  };

  const primaryRows = [
    {
      label: 'Manage Playlists',
      subtitle: 'Switch, edit, force-sync, or add sources',
      icon: ListVideo,
      onClick: () => {
        onClose();
        onManagePlaylists();
      },
    },
    {
      label: 'Sync and Data',
      subtitle: 'Auto-update, playlist refresh & backup restore',
      icon: RefreshCw,
      onClick: () => {
        onClose();
        onOpenSettingsSection('general');
      },
    },
    {
      label: 'Player & Playback Settings',
      subtitle: 'Exo/HLS engine, buffer speed, screen fit & quick zap',
      icon: PlayCircle,
      onClick: () => {
        onClose();
        onOpenSettingsSection('playback');
      },
    },
    {
      label: 'Subtitles & EPG Settings',
      subtitle: 'OpenSubtitles API key & XMLTV guide sync',
      icon: Captions,
      onClick: () => {
        onClose();
        onOpenSettingsSection('subtitles_epg');
      },
    },
    {
      label: 'Diagnostics & Logs',
      subtitle: 'Cache counts, player engine status & error logs',
      icon: Activity,
      onClick: () => {
        onClose();
        onOpenSettingsSection('diagnostics');
      },
    },
  ];

  const selectedGuideTopic =
    GUIDE_TOPICS.find((t) => t.id === activeGuideId) || GUIDE_TOPICS[0];

  return (
    <>
      {/* Main iMPlayer-Style Bottom Sheet */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm ${
          isNative ? 'pt-8 sm:p-4' : 'sm:p-4'
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="App menu"
      >
        <div className="w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/12 bg-[#11141D] text-slate-100 shadow-2xl">
          <div className="mx-auto mt-3 mb-1 h-1.5 w-10 rounded-full bg-white/15 sm:hidden shrink-0" />

          <div className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-3.5 shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white">App menu</h2>
              <p className="truncate text-xs text-slate-400">
                iMStream · {activePlaylistName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close App menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div
            className={`flex-1 overflow-y-auto px-4 sm:px-5 pt-4 space-y-5 ${
              isNative ? 'pb-16' : 'pb-6'
            }`}
          >
            {/* Top Primary Section Rows */}
            <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/8 bg-[#161A25]">
              {primaryRows.map((row) => {
                const Icon = row.icon;
                return (
                  <button
                    key={row.label}
                    type="button"
                    onClick={row.onClick}
                    className="w-full min-h-[56px] flex items-center justify-between gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/12 text-blue-400">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{row.label}</p>
                        <p className="truncate text-xs text-slate-400">{row.subtitle}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                  </button>
                );
              })}
            </div>

            {/* Preferences & Help Section */}
            <div className="space-y-2">
              <p className="px-1 text-xs font-medium text-slate-400">
                Preferences &amp; help
              </p>
              <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/8 bg-[#161A25]">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettingsSection('overview');
                  }}
                  className="w-full min-h-[54px] flex items-center justify-between gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-400">
                      <SlidersHorizontal className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">App Configuration</p>
                      <p className="truncate text-xs text-slate-400">
                        Full settings, group customization &amp; hidden channels
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setInfoPage('support')}
                  className="w-full min-h-[54px] flex items-center justify-between gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-400">
                      <HelpCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">Support &amp; Feedback</p>
                      <p className="truncate text-xs text-slate-400">
                        Stream troubleshooting, diagnostic report &amp; user guide
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                </button>
              </div>
            </div>

            {/* Footer Links Row: About · Privacy · Terms · Guide */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 text-xs font-medium text-slate-300">
              <button
                type="button"
                onClick={() => setInfoPage('about')}
                className="min-h-[38px] rounded-lg px-2.5 hover:bg-white/6 hover:text-white transition-colors"
              >
                About
              </button>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <button
                type="button"
                onClick={() => setInfoPage('privacy')}
                className="min-h-[38px] rounded-lg px-2.5 hover:bg-white/6 hover:text-white transition-colors"
              >
                Privacy
              </button>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <button
                type="button"
                onClick={() => setInfoPage('terms')}
                className="min-h-[38px] rounded-lg px-2.5 hover:bg-white/6 hover:text-white transition-colors"
              >
                Terms
              </button>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <button
                type="button"
                onClick={() => setInfoPage('guide')}
                className="min-h-[38px] rounded-lg px-2.5 hover:bg-white/6 hover:text-white transition-colors"
              >
                Guide
              </button>
            </div>

            {/* Bottom Device ID Bar */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#0B0E14] px-4 py-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-400">Device ID</p>
                <p className="truncate font-mono text-xs font-semibold text-slate-100 tabular-nums select-all">
                  {deviceId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyDeviceId()}
                aria-label="Copy Device ID"
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#151A24] px-3 text-xs font-semibold text-slate-200 hover:bg-[#1C2230]"
              >
                {copiedId ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-blue-400" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Modals for About, Privacy, Terms, Guide, and Support */}
      {infoPage && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoPage(null);
          }}
          className={`fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm ${
            isNative ? 'pt-8 sm:p-4' : 'sm:p-4'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={
            infoPage === 'about'
              ? 'About iMStream'
              : infoPage === 'privacy'
                ? 'Privacy Policy'
                : infoPage === 'terms'
                  ? 'Terms of Use'
                  : infoPage === 'guide'
                    ? 'Quick Start Guide'
                    : 'Support and Feedback'
          }
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/12 bg-[#0E1118] text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-4 shrink-0">
              <h3 className="font-display text-lg font-bold text-white">
                {infoPage === 'about'
                  ? 'About iMStream'
                  : infoPage === 'privacy'
                    ? 'Privacy Policy'
                    : infoPage === 'terms'
                      ? 'Terms of Use'
                      : infoPage === 'guide'
                        ? 'Quick Start Guide'
                        : 'Support & Feedback'}
              </h3>
              <button
                type="button"
                onClick={() => setInfoPage(null)}
                aria-label="Close modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              className={`flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-sm leading-relaxed text-slate-300 ${
                isNative ? 'pb-16' : ''
              }`}
            >
              {infoPage === 'about' && (
                <>
                  <div className="flex items-center gap-4 rounded-2xl border border-white/8 bg-[#141822] p-4">
                    <img
                      src="/icon.png"
                      alt="iMStream logo"
                      onError={(e) => {
                        if (!e.currentTarget.dataset.fallback) {
                          e.currentTarget.dataset.fallback = '1';
                          e.currentTarget.src = '/icon.svg';
                        }
                      }}
                      className="h-14 w-14 rounded-lg object-cover shrink-0"
                    />
                    <div>
                      <h4 className="font-display text-xl font-bold text-white">
                        iM<span className="text-sky-400">Stream</span>
                      </h4>
                      <p className="text-xs text-slate-400 font-mono tabular-nums">
                        Version v1.0.0 · IPTV &amp; Adaptive Media Player
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-400">
                      Supported Formats &amp; Protocols
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-medium text-white">
                      {[
                        'M3U',
                        'M3U8',
                        'Xtream Codes API',
                        'XMLTV EPG',
                        'HLS',
                        'MPEG-TS',
                        'MKV',
                        'MP4',
                      ].map((fmt) => (
                        <div
                          key={fmt}
                          className="rounded-xl border border-white/8 bg-[#141822] px-3 py-2 text-center"
                        >
                          {fmt}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/8 bg-[#141822] p-4 space-y-1.5 text-xs text-slate-300">
                    <p className="font-semibold text-white">Media Player Disclaimer</p>
                    <p>
                      iMStream is an independent media player utility engineered for playing user-supplied playlists and local or network video streams. iMStream does not provide, host, distribute, or endorse any television channels, movies, series, or IPTV subscriptions.
                    </p>
                  </div>
                </>
              )}

              {infoPage === 'privacy' && (
                <div className="space-y-4 text-xs sm:text-sm">
                  <p className="text-slate-400">
                    Effective Date: December 2026 · iMStream Privacy Policy
                  </p>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      1. Local-Only Storage on Your Device
                    </h4>
                    <p>
                      iMStream stores your added playlists, Xtream Codes credentials, M3U URLs, cached channel catalogs, XMLTV EPG program guides, favorites, watch history, and player settings strictly on your device using local browser/application storage (IndexedDB and localStorage).
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      2. No Collection or Sale of Personal Streaming Data
                    </h4>
                    <p>
                      iMStream does not operate telemetry servers to track what you watch, and does not collect, sell, rent, or share your personal playlists, credentials, viewing history, or Device ID with advertisers or third-party data brokers.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      3. External Network Connections You Initiate
                    </h4>
                    <p>
                      When you add a playlist, load a stream, or search for subtitles, iMStream communicates directly with the playlist server URL or public subtitle service (such as OpenSubtitles or SubDL) you requested. If you configure an optional OpenSubtitles API key, it stays saved locally on your device and is sent only to OpenSubtitles when searching or downloading subtitles.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      4. Full User Control &amp; Data Deletion
                    </h4>
                    <p>
                      You may delete any playlist, clear your watch history, clear diagnostic logs, or uninstall iMStream at any time to permanently remove all locally stored data from your device.
                    </p>
                  </div>
                </div>
              )}

              {infoPage === 'terms' && (
                <div className="space-y-4 text-xs sm:text-sm">
                  <p className="text-slate-400">
                    Effective Date: December 2026 · iMStream Terms of Use
                  </p>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      1. Standalone Media Player Utility Only
                    </h4>
                    <p>
                      iMStream is provided exclusively as a standalone media player and playlist organizer. The application includes no live channels, on-demand video feeds, or premium media subscriptions.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      2. No Content Affiliation
                    </h4>
                    <p>
                      iMStream does not verify, host, control, or assume responsibility for the availability, legality, quality, or metadata of any third-party M3U playlist, Xtream Codes portal, EPG guide, or subtitle file loaded by the user.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      3. User Responsibility for Content Rights
                    </h4>
                    <p>
                      By using iMStream, you confirm that you own or hold proper legal authorization and licensing rights for every playlist, stream URL, and media file you load or play inside the application in accordance with all applicable local and international laws.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-white">
                      4. Service Availability
                    </h4>
                    <p>
                      iMStream is provided on an &ldquo;as is&rdquo; basis without warranties regarding third-party stream uptime, codec compatibility on specific hardware, or external server availability.
                    </p>
                  </div>
                </div>
              )}

              {infoPage === 'guide' && (
                <div className="space-y-4">
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {GUIDE_TOPICS.map((topic) => {
                      const active = topic.id === selectedGuideTopic.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => setActiveGuideId(topic.id)}
                          className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                            active
                              ? 'bg-blue-600 text-white'
                              : 'border border-white/10 bg-[#151924] text-slate-300 hover:bg-[#1C2130]'
                          }`}
                        >
                          {topic.title}
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded-2xl border border-white/8 bg-[#141822] p-4 space-y-3">
                    <div>
                      <h4 className="font-display text-base font-bold text-white">
                        {selectedGuideTopic.title}
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {selectedGuideTopic.summary}
                      </p>
                    </div>
                    <ol className="space-y-2.5 text-xs sm:text-sm text-slate-200">
                      {selectedGuideTopic.steps.map((stepText, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600/25 font-mono text-[11px] font-bold text-blue-300">
                            {idx + 1}
                          </span>
                          <span>{stepText}</span>
                        </li>
                      ))}
                    </ol>
                    {selectedGuideTopic.id === 'playlists' && (
                      <button
                        type="button"
                        onClick={() => {
                          setInfoPage(null);
                          onClose();
                          onOpenConnectSource();
                        }}
                        className="mt-1 inline-flex min-h-[40px] items-center rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
                      >
                        Add Xtream / M3U Source Now
                      </button>
                    )}
                  </div>
                </div>
              )}

              {infoPage === 'support' && (
                <div className="space-y-4 text-xs sm:text-sm">
                  <p>
                    Experiencing playback buffering, missing movies, or subtitle issues? Use the tools below to diagnose and resolve common stream problems quickly.
                  </p>
                  <div className="rounded-2xl border border-white/8 bg-[#141822] p-4 space-y-2">
                    <p className="font-semibold text-white">Quick Troubleshooting</p>
                    <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                      <li>
                        If a channel stalls on ExoPlayer/HLS, tap the stream mode badge or switch to Built-in VLC Engine in Player &amp; Playback Settings.
                      </li>
                      <li>
                        If Movies show 0 items on a large portal, open the Movies tab and tap Sync Movies or select any Movie category to load it on demand.
                      </li>
                      <li>
                        Copy your Diagnostic Report from Diagnostics &amp; Logs to inspect exact HTTP codes, engine activity, and cached counts.
                      </li>
                    </ul>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setInfoPage(null);
                        onClose();
                        onOpenSettingsSection('diagnostics');
                      }}
                      className="min-h-[42px] rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      Open Diagnostics &amp; Logs
                    </button>
                    <button
                      type="button"
                      onClick={() => setInfoPage('guide')}
                      className="min-h-[42px] rounded-xl border border-white/10 bg-[#151924] px-4 text-xs font-semibold text-slate-200 hover:bg-[#1C2130]"
                    >
                      View Quick Start Guide
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
