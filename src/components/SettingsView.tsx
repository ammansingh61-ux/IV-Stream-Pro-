import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Captions,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Film,
  Folder,
  LayoutGrid,
  ListChecks,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Trophy,
  Tv,
  Upload,
} from 'lucide-react';
import {
  buildDiagnosticReport,
  clearDiagnosticLogs,
  getDiagnosticLogs,
  getLastActiveEngineLabel,
  subscribeDiagnosticLogs,
  type DiagnosticLogEntry,
} from '../services/diagnosticService';
import { getMediaCacheStats, syncPlaylistBackgroundEpg } from '../services/iptvService';
import type { LicenseStatus } from '../services/licenseService';
import type {
  AppInterfaceLayout,
  AppSettings,
  CustomGroup,
  MediaItem,
  NavTab,
  PlaylistModification,
  PlaylistProfile,
} from '../types/iptv';

export type SettingsSection =
  | 'overview'
  | 'general'
  | 'playback'
  | 'vod'
  | 'subtitles_epg'
  | 'behavior'
  | 'diagnostics'
  | 'custom_groups'
  | 'groups_custom'
  | 'unhide_channels'
  | 'unhide_sports';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  activePlaylist: PlaylistProfile;
  items: MediaItem[];
  modification: PlaylistModification;
  onUpdateModification: (next: PlaylistModification) => void;
  onClearWatchHistory: () => void;
  onRefreshPlaylist: () => void;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => void;
  onOpenSourcesModal: () => void;
  onClose: () => void;
  initialSection?: SettingsSection;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  currentAppVersion: string;
  checkingForUpdate?: boolean;
  updateStatusBanner?: { message: string; variant: 'success' | 'error' } | null;
  onCheckForUpdates: () => void;
  licenseStatus: LicenseStatus;
  onOpenUpgradeGate: () => void;
  activeEffectiveLayout?: AppInterfaceLayout;
  onExplicitLayoutSelect?: (layout: AppInterfaceLayout) => void;
  isTvMode?: boolean;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 px-5 py-4 cursor-pointer hover:bg-white/[0.02] transition-colors">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">{label}</p>
        <p className="mt-0.5 text-xs text-slate-400">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          checked ? 'bg-blue-600' : 'bg-white/15'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  );
}

export function SettingsView({
  settings,
  onUpdateSettings,
  activePlaylist,
  items,
  modification,
  onUpdateModification,
  onClearWatchHistory,
  onRefreshPlaylist,
  onExportBackup,
  onImportBackup,
  onOpenSourcesModal,
  onClose,
  initialSection = 'overview',
  onRegisterBackHandler,
  currentAppVersion,
  checkingForUpdate = false,
  updateStatusBanner = null,
  onCheckForUpdates,
  licenseStatus,
  onOpenUpgradeGate,
  activeEffectiveLayout,
  onExplicitLayoutSelect,
  isTvMode = false,
}: SettingsViewProps) {
  const isNative = Capacitor.isNativePlatform();
  const [section, setSection] = useState<SettingsSection>(initialSection);
    const sectionScrollRef = React.useRef<Record<string, number>>({});
  const prevSectionRef = React.useRef<string>(section);

  useEffect(() => {
    const prev = prevSectionRef.current;
    if (prev !== section) {
      prevSectionRef.current = section;
      const savedY = sectionScrollRef.current[section] ?? 0;
      window.requestAnimationFrame(() => {
        window.scrollTo(0, savedY);
      });
    }
    const onScroll = () => {
      sectionScrollRef.current[section] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [section]);
  useEffect(() => {
  if (!isTvMode) return;
  const prev = sessionStorage.getItem('imstream_settings_prev');
  sessionStorage.setItem('imstream_settings_prev', section);
  if (section === 'overview' && prev && prev !== 'overview') {
    window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-settings-section="${prev}"]`
      );
      el?.focus();
    });
  }
}, [section, isTvMode]);
    useEffect(() => {
    if (!onRegisterBackHandler) return;

    onRegisterBackHandler(() => {
      if (section !== 'overview') {
        if (initialSection !== 'overview') {
          onClose();
          return true;
        }
        setSection('overview');
        return true;
      }

      onClose();
      return true;
    });

    return () => {
      onRegisterBackHandler(null);
    };
  }, [section, initialSection, onClose, onRegisterBackHandler]);
    const [copiedDeviceId, setCopiedDeviceId] = useState(false);
  const deviceId = useMemo(() => {
    try {
      const existing = localStorage.getItem('imstream_device_id');
      if (existing && existing.trim().length > 0) return existing.trim();
      const generated = `IM-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      localStorage.setItem('imstream_device_id', generated);
      return generated;
    } catch {
      return 'IM-DEVICE-UNKNOWN';
    }
  }, []);

  const handleCopyDeviceId = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deviceId);
      } else {
        const el = document.createElement('textarea');
        el.value = deviceId;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedDeviceId(true);
      window.setTimeout(() => setCopiedDeviceId(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };
  const [groupFilterQuery, setGroupFilterQuery] = useState('');
  const [channelPickerQuery, setChannelPickerQuery] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [epgSyncing, setEpgSyncing] = useState(false);
  const [epgSyncNotice, setEpgSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Diagnostics viewer state
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticLogEntry[]>(() =>
    getDiagnosticLogs()
  );
  const [diagActiveEngine, setDiagActiveEngine] = useState<string>(() =>
    getLastActiveEngineLabel()
  );
  const [diagStats, setDiagStats] = useState({
    live: 0,
    movieCategories: 0,
    movies: 0,
    series: 0,
    epgCached: 0,
  });
  const [diagStatsLoading, setDiagStatsLoading] = useState(false);
  const [diagCopied, setDiagCopied] = useState(false);

  const refreshDiagnosticStats = useCallback(async () => {
    setDiagStatsLoading(true);
    try {
      const stats = await getMediaCacheStats(
        activePlaylist.id,
        items,
        activePlaylist.categories
      );
      setDiagStats(stats);
    } finally {
      setDiagStatsLoading(false);
    }
  }, [activePlaylist.categories, activePlaylist.id, items]);

  useEffect(() => {
    const unsubscribe = subscribeDiagnosticLogs(() => {
      setDiagnosticLogs(getDiagnosticLogs());
      setDiagActiveEngine(getLastActiveEngineLabel());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (section === 'diagnostics') {
      void refreshDiagnosticStats();
    }
  }, [section, refreshDiagnosticStats]);
  const handleCopyDiagnosticReport = async () => {
    const report = buildDiagnosticReport({
      platformLabel: isNative ? 'Native Android / Capacitor' : 'Web Browser',
      capacitorHttpLabel: isNative ? 'CapacitorHttp Direct' : 'Browser Fetch / Proxy',
      activeEngine: diagActiveEngine,
      playlistName: activePlaylist.name,
      playlistType: activePlaylist.sourceType,
      counts: diagStats,
    });
    try {
      await navigator.clipboard.writeText(report);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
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
    setDiagCopied(true);
    window.setTimeout(() => setDiagCopied(false), 2200);
  };

  const orderedCategories = useMemo(() => {
    const orderIdx = new Map<string, number>();
    modification.categoryOrder.forEach((id, i) => orderIdx.set(id, i));
    const pinnedSet = new Set(modification.pinnedCategoryIds);

    return [...activePlaylist.categories].sort((a, b) => {
      const aPinned = pinnedSet.has(a.id) ? 0 : 1;
      const bPinned = pinnedSet.has(b.id) ? 0 : 1;
      if (aPinned !== bPinned) return aPinned - bPinned;
      const aOrder = orderIdx.get(a.id);
      const bOrder = orderIdx.get(b.id);
      if (aOrder !== undefined && bOrder !== undefined) return aOrder - bOrder;
      if (aOrder !== undefined) return -1;
      if (bOrder !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [activePlaylist.categories, modification.categoryOrder, modification.pinnedCategoryIds]);

  const filteredCategories = useMemo(() => {
    const q = groupFilterQuery.trim().toLowerCase();
    if (!q) return orderedCategories;
    return orderedCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [groupFilterQuery, orderedCategories]);

  const hiddenSet = useMemo(
    () => new Set(modification.hiddenChannelIds),
    [modification.hiddenChannelIds]
  );

  const hiddenChannels = useMemo(
    () => items.filter((i) => hiddenSet.has(i.id) && !i.isSports),
    [hiddenSet, items]
  );

  const hiddenSportsItems = useMemo(
    () => items.filter((i) => hiddenSet.has(i.id) && i.isSports),
    [hiddenSet, items]
  );

  const liveChannels = useMemo(
    () => items.filter((i) => i.type === 'live'),
    [items]
  );

  const filteredLiveForGroup = useMemo(() => {
    const q = channelPickerQuery.trim().toLowerCase();
    const list = q
      ? liveChannels.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.categoryName.toLowerCase().includes(q)
        )
      : liveChannels;
    return list.slice(0, 60);
  }, [channelPickerQuery, liveChannels]);

  const toggleHiddenCategory = (catId: string) => {
    const exists = modification.hiddenCategoryIds.includes(catId);
    onUpdateModification({
      ...modification,
      hiddenCategoryIds: exists
        ? modification.hiddenCategoryIds.filter((id) => id !== catId)
        : [...modification.hiddenCategoryIds, catId],
    });
  };

  const togglePinnedCategory = (catId: string) => {
    const exists = modification.pinnedCategoryIds.includes(catId);
    onUpdateModification({
      ...modification,
      pinnedCategoryIds: exists
        ? modification.pinnedCategoryIds.filter((id) => id !== catId)
        : [...modification.pinnedCategoryIds, catId],
    });
  };

  const moveCategory = (catId: string, direction: -1 | 1) => {
    const ids = orderedCategories.map((c) => c.id);
    const idx = ids.indexOf(catId);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onUpdateModification({
      ...modification,
      categoryOrder: next,
    });
  };

  const unhideChannel = (channelId: string) => {
    onUpdateModification({
      ...modification,
      hiddenChannelIds: modification.hiddenChannelIds.filter((id) => id !== channelId),
    });
  };

  const unhideAll = (sportsOnly: boolean) => {
    const toRestore = new Set(
      items.filter((i) => (sportsOnly ? i.isSports : !i.isSports)).map((i) => i.id)
    );
    onUpdateModification({
      ...modification,
      hiddenChannelIds: modification.hiddenChannelIds.filter((id) => !toRestore.has(id)),
    });
  };

  const handleCreateCustomGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const newGroup: CustomGroup = {
      id: `custom-${Date.now()}`,
      name: trimmed,
      itemIds: [],
    };
    onUpdateModification({
      ...modification,
      customGroups: [...modification.customGroups, newGroup],
    });
    setNewGroupName('');
    setEditingGroupId(newGroup.id);
  };

  const toggleChannelInCustomGroup = (groupId: string, channelId: string) => {
    onUpdateModification({
      ...modification,
      customGroups: modification.customGroups.map((g) => {
        if (g.id !== groupId) return g;
        const exists = g.itemIds.includes(channelId);
        return {
          ...g,
          itemIds: exists
            ? g.itemIds.filter((id) => id !== channelId)
            : [...g.itemIds, channelId],
        };
      }),
    });
  };

  const deleteCustomGroup = (groupId: string) => {
    onUpdateModification({
      ...modification,
      customGroups: modification.customGroups.filter((g) => g.id !== groupId),
    });
    if (editingGroupId === groupId) setEditingGroupId(null);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      onImportBackup(text);
      setBackupNotice('Settings and playlists restored successfully.');
    } catch {
      setBackupNotice('Invalid backup file.');
    }
  };

  const sectionTitleMap: Record<SettingsSection, string> = {
    overview: 'Settings',
    general: 'General',
    playback: 'Playback',
    vod: 'V.O.D Preferences',
    subtitles_epg: 'Subtitles & EPG Settings',
    behavior: 'App Behavior',
    diagnostics: 'Diagnostics & Error Logs',
    custom_groups: 'Custom Live TV Groups',
    groups_custom: 'Groups Customizations',
    unhide_channels: 'Un-Hide Channels',
    unhide_sports: 'Un-Hide Sports & Leagues',
  };

  return (
    <div
      className={`w-full px-4 pt-0 sm:px-6 space-y-6 ${
        isTvMode
          ? 'max-w-none md:px-8 md:pt-6 md:pb-12'
          : 'max-w-4xl md:max-w-none mx-auto'
      } ${isNative ? 'pb-36' : 'pb-28 md:pb-14'}`}
    >
      {/* Sticky Breadcrumb & Exit Header */}
      <div className="sticky top-0 z-30 -mx-4 mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/95 px-4 pb-3 pt-[calc(env(safe-area-inset-top,24px)+8px)]
        backdrop-blur-md sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => {
  if (section === 'overview' || initialSection !== 'overview') {
    onClose();
  } else {
    setSection('overview');
  }
}}
            aria-label={section === 'overview' ? 'Exit Settings' : 'Back to Settings Menu'}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{section === 'overview' ? 'Exit' : 'Back'}</span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <span>Settings</span>
              {section !== 'overview' && (
                <>
                  <span>/</span>
                  <span className="truncate font-semibold text-blue-400">{sectionTitleMap[section]}</span>
                </>
              )}
            </div>
            <h1 className="truncate font-display text-base font-bold text-white sm:text-lg">
              {section === 'overview' ? 'All Settings' : sectionTitleMap[section]}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSourcesModal}
            className="min-h-[40px] rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
          >
            Sources
          </button>

          {section !== 'overview' && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              Exit ✕
            </button>
          )}
        </div>
      </div>

      {section === 'overview' && (
          <div className="space-y-8 pt-10 scroll-mt-24">
          {/* Account & License Card */}
          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-medium text-slate-400">
              Account &amp; License
            </h2>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-white/10 bg-[#12141B] px-5 py-4">
              <div className="flex items-center gap-4 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    licenseStatus.isProUnlocked
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-amber-500/15 text-amber-400'
                  }`}
                >
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <span
                    className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${
                      licenseStatus.isProUnlocked
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {licenseStatus.statusLabel}
                  </span>
                  <p className="text-xs text-slate-400">
                    {licenseStatus.isProUnlocked
                      ? 'All layouts, unlimited sources, and updates unlocked for life.'
                      : 'Unlock iMStream Lifetime for $6.99 (valid on up to 3 devices) or enter your key now.'}
                  </p>
                </div>
              </div>
              {!licenseStatus.isProUnlocked && (
                <button
                  type="button"
                  onClick={onOpenUpgradeGate}
className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white scroll-mt-24"
                >
                  <CreditCard className="h-4 w-4" />
                  <span>Activate License Key</span>
                </button>
              )}
            </div>
          </section>

          {/* App Configuration Group (Screenshot 1) */}
          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-medium text-slate-400">
              App Configuration
            </h2>
            <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
              {[
                {
                  id: 'general' as SettingsSection,
                  title: 'General',
                  subtitle: 'Interface layout, playlist updates, channel numbers & backup',
                  icon: Settings,
                },
                {
                  id: 'playback' as SettingsSection,
                  title: 'Playback',
                  subtitle: 'Fast zap buffering, aspect ratio & next episode',
                  icon: Play,
                },
                {
                  id: 'vod' as SettingsSection,
                  title: 'V.O.D',
                  subtitle: 'Resume progress, continue watching & history',
                  icon: Film,
                },
                {
                  id: 'subtitles_epg' as SettingsSection,
                  title: 'Subtitles & EPG Settings',
                  subtitle: 'OpenSubtitles API key & XMLTV guide sync',
                  icon: Captions,
                },
                {
                  id: 'behavior' as SettingsSection,
                  title: 'App Behavior',
                  subtitle: 'Startup section & navigation preferences',
                  icon: Sliders,
                },
                {
                  id: 'diagnostics' as SettingsSection,
                  title: 'Diagnostics & Logs',
                  subtitle: `System status, cache stats & error logs (${diagnosticLogs.length})`,
                  icon: Activity,
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <button
                    key={row.id}
                    data-settings-section={row.id}
                    type="button"
                    onClick={() => setSection(row.id)}
                    className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-base font-semibold text-white">
                          {row.title}
                        </p>
                        <p className="truncate text-xs text-slate-400">{row.subtitle}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-5 w-5 text-slate-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Playlists Modifications Group (Screenshot 2) */}
          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-medium text-slate-400">
              Playlists Modifications
            </h2>
            <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
              {[
                {
                  id: 'custom_groups' as SettingsSection,
                  title: 'Custom Live TV Groups',
                  subtitle: `Create & organize custom channel groups (${modification.customGroups.length})`,
                  icon: ListChecks,
                },
                {
                  id: 'groups_custom' as SettingsSection,
                  title: 'Groups Customizations',
                  subtitle: `Hide, reorder & pin groups (${modification.pinnedCategoryIds.length} pinned · ${modification.hiddenCategoryIds.length} hidden)`,
                  icon: Folder,
                },
                {
                  id: 'unhide_channels' as SettingsSection,
                  title: 'Un-Hide Channels',
                  subtitle: `Restore hidden channels (${hiddenChannels.length} hidden)`,
                  icon: Tv,
                },
                {
                  id: 'unhide_sports' as SettingsSection,
                  title: 'Un-Hide Sports and Leagues',
                  subtitle: `Restore hidden sports channels (${hiddenSportsItems.length} hidden)`,
                  icon: Trophy,
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSection(row.id)}
                    className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-base font-semibold text-white">
                          {row.title}
                        </p>
                        <p className="truncate text-xs text-slate-400">{row.subtitle}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-5 w-5 text-slate-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* App Updates Section */}
          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-medium text-slate-400">
              App Updates
            </h2>
            <div className="rounded-3xl border border-white/8 bg-[#12141B] px-5 py-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                    <Download className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-base font-semibold text-white">
                      iMStream v{currentAppVersion}
                    </p>
                    <p className="text-xs text-slate-400">
                      Check GitHub Releases for newer APK versions and release notes.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={checkingForUpdate}
                  onClick={onCheckForUpdates}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#12141B] disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${checkingForUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingForUpdate ? 'Checking...' : 'Check for Updates'}</span>
          </button>
        </div>
      </div>
    </section>
           {/* Device ID Card */}
          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-medium text-slate-400">
              Device ID
            </h2>
            <div className="flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-slate-900/60 px-4 py-3.5">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-semibold text-white">
                  {deviceId}
                </p>
                <p className="text-xs text-slate-400">
                  Unique identifier for license activation
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyDeviceId}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
              >
                {copiedDeviceId ? 'Copied' : 'Copy'}
              </button>
            </div>
          </section>       
  </div>
)}
{section === 'general' && (
        <div className="space-y-6">
          {/* Account & License Status */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-white/10 bg-[#12141B] p-5">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  licenseStatus.isProUnlocked
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <span
                  className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${
                    licenseStatus.isProUnlocked
                      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {licenseStatus.statusLabel}
                </span>
                <p className="text-xs text-slate-400">
                  {licenseStatus.isProUnlocked
                    ? 'Lifetime Pro active on this device.'
                    : '$6.99 one-time purchase (covers up to 3 devices).'}
                </p>
              </div>
            </div>
            {!licenseStatus.isProUnlocked && (
              <button
                type="button"
                onClick={onOpenUpgradeGate}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white scroll-mt-24"
              >
                <CreditCard className="h-4 w-4" />
                <span>Activate License Key</span>
              </button>
            )}
          </div>

          {/* App Interface Layout Switcher */}
          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3.5">
            <div className="flex items-center gap-2.5">
              <LayoutGrid className="h-4 w-4 text-blue-400 shrink-0" />
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  App Interface Layout
                </h3>
                <p className="text-xs text-slate-400">
                  Switch immediately between mobile touch glass, classic TV EPG grid, or Netflix-style cinema carousels.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'modern_glass' as AppInterfaceLayout,
                    label: 'Modern Mobile & Glass',
                    desc: 'Sleek glass cards, master search strip & bottom mobile bar.',
                  },
                  {
                    id: 'tivimate_grid' as AppInterfaceLayout,
                    label: 'TV & Tivimate Grid',
                    desc: 'Left vertical nav rail, dark EPG channel rows & sky-blue TV focus rings.',
                  },
                  {
                    id: 'cinema_netflix' as AppInterfaceLayout,
                    label: 'Cinema Streaming (Netflix Style)',
                    desc: 'Minimal top bar, full-bleed Hero spotlight & horizontal poster rows.',
                  },
                ] as const
              ).map((opt) => {
                const currentSelected = activeEffectiveLayout || settings.interfaceLayout || 'modern_glass';
                const active = currentSelected === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isTvMode) return;
                      try {
                        localStorage.setItem('imstream_interface_layout', opt.id);
                        localStorage.setItem('imstream_layout_explicit', 'true');
                      } catch {
                        // Ignore quota error
                      }
                      onExplicitLayoutSelect?.(opt.id);
                      onUpdateSettings({ ...settings, interfaceLayout: opt.id });
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition-all focus:outline-none focus:ring-2 focus:ring-blue-400 ${
                      active
                        ? 'border-blue-500 bg-blue-600/20 text-white shadow-sm'
                        : 'border-white/8 bg-[#171A24] text-slate-300 hover:bg-[#1D2230]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{opt.label}</p>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
            <ToggleRow
              label="Auto-Update Playlist on Startup"
              description="Automatically sync your active M3U URL or Xtream portal when opening iMStream."
              checked={settings.autoUpdateOnLaunch}
              onChange={(val) => onUpdateSettings({ ...settings, autoUpdateOnLaunch: val })}
            />
            <ToggleRow
              label="Show Channel Numbers"
              description="Display channel index numbers alongside Live TV channels."
              checked={settings.showChannelNumbers}
              onChange={(val) => onUpdateSettings({ ...settings, showChannelNumbers: val })}
            />
            <ToggleRow
              label="Enable Stream Proxy by Default"
              description="Route new M3U and Xtream streams through the built-in CORS & HTTP proxy."
              checked={settings.defaultProxyEnabled}
              onChange={(val) => onUpdateSettings({ ...settings, defaultProxyEnabled: val })}
            />
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Playlist Sync &amp; Backup
              </h3>
              <p className="text-xs text-slate-400">
                Export or restore your saved playlists, favorites, pinned groups, and preferences.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onRefreshPlaylist}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <span>Update Active Playlist Now</span>
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-[#181C27] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-[#202636]"
              >
                <Download className="h-4 w-4" />
                <span>Export Backup (.json)</span>
              </button>
              <label className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-[#181C27] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-[#202636] cursor-pointer">
                <Upload className="h-4 w-4" />
                <span>Restore Backup</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>
            </div>
            {backupNotice && (
              <p className="text-xs font-medium text-blue-400">{backupNotice}</p>
            )}
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  In-App Updater (v{currentAppVersion})
                </h3>
                <p className="text-xs text-slate-400">
                  Check for the latest iMStream release and download APK updates directly.
                </p>
              </div>
              <button
                type="button"
                disabled={checkingForUpdate}
                onClick={onCheckForUpdates}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#12141B] disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${checkingForUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingForUpdate ? 'Checking...' : 'Check for Updates'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {section === 'playback' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div>
              <p className="text-sm font-semibold text-white">Default Video Player</p>
              <p className="text-xs text-slate-400">
                Choose how movies, TV shows, and live channels open when clicked.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'builtin_auto' as const,
                  label: 'Built-in Auto (Exo + VLC)',
                  desc: 'Starts in ExoPlayer; auto-switches to Built-in VLC if AC3/MKV codec errors occur. 100% built-in.',
                },
                {
                  id: 'builtin_exoplayer' as const,
                  label: 'Built-in ExoPlayer',
                  desc: 'Google Shaka & HLS hardware acceleration for <1s stream startup and rapid channel zapping.',
                },
                {
                  id: 'builtin_vlc' as const,
                  label: 'Built-in VLC Engine',
                  desc: 'Internal VLC/FFmpeg engine for universal codec support (MKV, AC3, EAC3, DTS). No separate app.',
                },
              ].map((pOpt) => {
                const active = (settings.defaultPlayer || 'builtin_auto') === pOpt.id;
                return (
                  <button
                    key={pOpt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, defaultPlayer: pOpt.id })}
                    className={`rounded-2xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-600/15 text-white'
                        : 'border-white/8 bg-[#171A24] text-slate-300 hover:bg-[#1D2230]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{pOpt.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{pOpt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div>
              <p className="text-sm font-semibold text-white">Video Player Engine</p>
              <p className="text-xs text-slate-400">
                Choose the primary fast adaptive streaming engine or secondary compatibility remux engine.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                {
                  id: 'primary' as const,
                  label: 'Primary · Fast HLS & MPEG-TS',
                  desc: 'Low-latency hls.js & mpegts.js with hardware <video> decoding for <1s startup & fast zapping',
                },
                {
                  id: 'secondary' as const,
                  label: 'Secondary · Shaka & Remux (VLC Compat)',
                  desc: 'Shaka adaptive DASH/HLS + FFmpeg remux with VLC headers for MKV, HEVC & AC3',
                },
              ].map((eng) => {
                const active = (settings.playerEngine || 'primary') === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, playerEngine: eng.id })}
                    className={`rounded-2xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-600/15 text-white'
                        : 'border-white/8 bg-[#171A24] text-slate-300 hover:bg-[#1D2230]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{eng.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{eng.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div>
              <p className="text-sm font-semibold text-white">Live Buffering &amp; Zap Speed</p>
              <p className="text-xs text-slate-400">
                Choose between instant channel switching or larger buffer stability on slower connections.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { id: 'fast' as const, label: 'Fast Zap', desc: 'Lowest latency channel switch' },
                { id: 'balanced' as const, label: 'Balanced', desc: 'Recommended default buffer' },
                { id: 'stable' as const, label: 'Stable Buffer', desc: 'Extra buffer for high-bitrate 4K' },
              ].map((opt) => {
                const active = settings.bufferMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, bufferMode: opt.id })}
                    className={`rounded-2xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-600/15 text-white'
                        : 'border-white/8 bg-[#171A24] text-slate-300 hover:bg-[#1D2230]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{opt.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
            <div className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-white">Default Video Aspect</p>
                <p className="text-xs text-slate-400">
                  Fit preserves original framing; Fill expands to screen edges.
                </p>
              </div>
              <div className="flex rounded-xl bg-[#1A1E2A] p-1">
                {(['fit', 'fill'] as const).map((aspect) => (
                  <button
                    key={aspect}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, defaultAspect: aspect })}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                      settings.defaultAspect === aspect
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {aspect}
                  </button>
                ))}
              </div>
            </div>
            <ToggleRow
              label="Auto-Play Next Episode"
              description="Automatically prompt or advance when a TV Show episode finishes."
              checked={settings.autoPlayNextEpisode}
              onChange={(val) => onUpdateSettings({ ...settings, autoPlayNextEpisode: val })}
            />
            <ToggleRow
              label="Quick Zap & Recall Controls"
              description="Show Previous/Next channel & Last Channel Recall inside the live player."
              checked={settings.showQuickZapBar}
              onChange={(val) => onUpdateSettings({ ...settings, showQuickZapBar: val })}
            />
            <ToggleRow
              label="Force HLS (.m3u8) for Live TV"
              description="Replace .ts with .m3u8 in Live TV streams so hls.js decodes them natively with AAC audio."
              checked={Boolean(settings.forceHlsForLive)}
              onChange={(val) => onUpdateSettings({ ...settings, forceHlsForLive: val })}
            />
          </div>
        </div>
      )}

      {section === 'vod' && (
        <div className="space-y-6">
          <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
            <ToggleRow
              label="Resume V.O.D Progress"
              description="Automatically seek Movies and TV Show episodes to your last watched timestamp."
              checked={settings.resumeVodProgress}
              onChange={(val) => onUpdateSettings({ ...settings, resumeVodProgress: val })}
            />
            <ToggleRow
              label="Show Continue Watching on Home"
              description="Display Continue Watching Movies and TV Shows rows on the Home dashboard."
              checked={settings.showContinueWatching}
              onChange={(val) => onUpdateSettings({ ...settings, showContinueWatching: val })}
            />
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div>
              <label
                htmlFor="opensubtitles-api-key"
                className="block text-sm font-semibold text-white"
              >
                OpenSubtitles API Key (Optional)
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Optional personal API key for OpenSubtitles REST API v1 in native app mode. Built-in public subtitle search works automatically even when left blank.
              </p>
            </div>
            <input
              id="opensubtitles-api-key"
              type="password"
              value={settings.openSubtitlesApiKey || ''}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  openSubtitlesApiKey: e.target.value,
                })
              }
              placeholder="Paste OpenSubtitles API key (optional)"
              className="w-full min-h-[42px] rounded-xl border border-white/10 bg-[#171A24] px-3.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-white">Clear Watch History</p>
              <p className="text-xs text-slate-400">
                Reset Top 10 Watched Channels and Continue Watching progress locally.
              </p>
            </div>
            <button
              type="button"
              onClick={onClearWatchHistory}
              className="min-h-[40px] rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 shrink-0"
            >
              Clear History
            </button>
          </div>
                      <div className="rounded-3xl border border-white/10 bg-white/5 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">Backup &amp; Restore Playlists</p>
                <p className="text-xs text-slate-400">
                  Export or restore all playlists, Xtream logins, favorites, and settings
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const data: Record<string, string> = {};
                    for (let i = 0; i < localStorage.length; i++) {
                      const key = localStorage.key(i);
                      if (key) {
                        const val = localStorage.getItem(key);
                        if (val !== null) data[key] = val;
                      }
                    }
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `imstream-backup-${new Date().toISOString().slice(0, 10)}.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export</span>
                </button>

                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/20">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Restore</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        try {
                          const parsed = JSON.parse(String(reader.result || '{}'));
                          if (parsed && typeof parsed === 'object') {
                            Object.entries(parsed).forEach(([k, v]) => {
                              if (typeof v === 'string') localStorage.setItem(k, v);
                            });
                            window.location.reload();
                          }
                        } catch {
                          alert('Invalid backup file.');
                        }
                      };
                      reader.readAsText(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
        </div>
      )}

      {section === 'subtitles_epg' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div>
              <label
                htmlFor="subtitles-epg-api-key"
                className="block text-sm font-semibold text-white"
              >
                OpenSubtitles API Key (Optional)
              </label>
              <p className="mt-0.5 text-xs text-slate-400">
                Optional personal API key for OpenSubtitles REST API v1 in native app mode. Built-in public subtitle search works automatically even when left blank.
              </p>
            </div>
            <input
              id="subtitles-epg-api-key"
              type="password"
              value={settings.openSubtitlesApiKey || ''}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  openSubtitlesApiKey: e.target.value,
                })
              }
              placeholder="Paste OpenSubtitles API key (optional)"
              className="w-full min-h-[42px] rounded-xl border border-white/10 bg-[#171A24] px-3.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Electronic Program Guide (EPG) Sync
              </h3>
              <p className="text-xs text-slate-400">
                iMStream loads live Short EPG instantly on channel switch and caches full XMLTV schedules locally for fast browsing.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={epgSyncing}
                onClick={async () => {
                  setEpgSyncing(true);
                  setEpgSyncNotice(null);
                  try {
                    const res = await syncPlaylistBackgroundEpg(activePlaylist, undefined, true);
                    setEpgSyncNotice(
                      res.channelCount > 0
                        ? `XMLTV cache updated for ${res.channelCount.toLocaleString()} channels.`
                        : 'No XMLTV feed returned by this playlist; Live Short EPG remains active.'
                    );
                  } catch {
                    setEpgSyncNotice('Could not refresh XMLTV EPG feed.');
                  } finally {
                    setEpgSyncing(false);
                  }
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${epgSyncing ? 'animate-spin' : ''}`} />
                <span>{epgSyncing ? 'Syncing XMLTV EPG...' : 'Refresh XMLTV EPG Now'}</span>
              </button>
            </div>
            {epgSyncNotice && (
              <p className="text-xs font-medium text-blue-400">{epgSyncNotice}</p>
            )}
          </div>
        </div>
      )}

      {section === 'behavior' && (
        <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-4">
          <div>
            <p className="text-sm font-semibold text-white">Startup Section</p>
            <p className="text-xs text-slate-400">
              Choose which screen opens automatically when you launch iMStream.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'live', label: 'Live TV' },
                { id: 'movies', label: 'Movies' },
                { id: 'series', label: 'TV Shows' },
                { id: 'sports', label: 'Sports' },
              ] as Array<{ id: NavTab; label: string }>
            ).map((tab) => {
              const active = settings.startupTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, startupTab: tab.id })}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-white/8 bg-[#171A24] text-slate-300 hover:bg-[#1E2332]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {section === 'diagnostics' && (
        <div className="space-y-5">
          {/* System Status Card */}
          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  System Status &amp; IndexedDB Cache
                </h3>
                <p className="text-xs text-slate-400">
                  Live diagnostics for network requests, active engine, and local offline cache.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshDiagnosticStats()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#171B26] px-3 text-xs font-semibold text-slate-200 hover:bg-[#1E2433]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${diagStatsLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyDiagnosticReport()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  {diagCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied Report</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Diagnostic Report</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-white/8 bg-[#0D1017] p-3.5">
                <p className="text-[11px] font-medium text-slate-400">Platform</p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {isNative ? 'Native Android / Capacitor' : 'Web Browser'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-[#0D1017] p-3.5">
                <p className="text-[11px] font-medium text-slate-400">HTTP Transport</p>
                <p className="mt-1 text-sm font-semibold text-emerald-400">
                  {isNative ? 'CapacitorHttp Direct' : 'Browser Fetch / Proxy'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-[#0D1017] p-3.5">
                <p className="text-[11px] font-medium text-slate-400">Active Player Engine</p>
                <p className="mt-1 truncate text-sm font-semibold text-blue-400">
                  {diagActiveEngine}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: 'Live Channels', value: diagStats.live },
                { label: 'Movie Cats', value: diagStats.movieCategories },
                { label: 'Movies Cached', value: diagStats.movies },
                { label: 'TV Series', value: diagStats.series },
                { label: 'EPG Channels', value: diagStats.epgCached },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-white/8 bg-[#0D1017] px-3.5 py-2.5"
                >
                  <p className="text-[11px] text-slate-400">{stat.label}</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                    {stat.value.toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Captured Error & Event Log Ring Buffer */}
          <div className="rounded-3xl border border-white/8 bg-[#12141B] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Error &amp; Event Log ({diagnosticLogs.length} / 50)
                </h3>
                <p className="text-xs text-slate-400">
                  Captures Xtream API, Subtitle HTTP, Video Engine, and uncaught runtime errors.
                </p>
              </div>
              <button
                type="button"
                onClick={clearDiagnosticLogs}
                disabled={diagnosticLogs.length === 0}
                className="min-h-[36px] rounded-xl border border-white/10 bg-[#171B26] px-3 text-xs font-semibold text-slate-300 hover:bg-[#1E2433] disabled:opacity-40"
              >
                Clear Logs
              </button>
            </div>

            {diagnosticLogs.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#0D1017] p-6 text-center text-xs text-slate-400">
                No errors or warnings recorded in this session.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                {diagnosticLogs.map((entry) => {
                  const badgeClass =
                    entry.level === 'error'
                      ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                      : entry.level === 'warn'
                        ? 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                        : 'border-blue-500/35 bg-blue-500/15 text-blue-300';
                  return (
                    <div
                      key={entry.id}
                      className="rounded-2xl border border-white/8 bg-[#0D1017] p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${badgeClass}`}
                          >
                            {entry.level}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-slate-300 truncate">
                            {entry.source}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-slate-100 break-words leading-relaxed">
                        {entry.message}
                      </p>
                      {entry.details && (
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-black/40 p-2 font-mono text-[10px] text-slate-400">
                          {entry.details}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'groups_custom' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={groupFilterQuery}
              onChange={(e) => setGroupFilterQuery(e.target.value)}
              placeholder="Search groups to pin, hide, or reorder..."
              className="w-full min-h-[42px] rounded-xl border border-white/10 bg-[#12141B] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
            {filteredCategories.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-400">
                No matching categories in {activePlaylist.name}.
              </p>
            ) : (
              filteredCategories.map((cat) => {
                const isPinned = modification.pinnedCategoryIds.includes(cat.id);
                const isHidden = modification.hiddenCategoryIds.includes(cat.id);
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-semibold ${
                          isHidden ? 'text-slate-500 line-through' : 'text-white'
                        }`}
                      >
                        {cat.name}
                      </p>
                      <p className="text-xs text-slate-400 font-mono tabular-nums">
                        {cat.type === 'live'
                          ? 'Live TV'
                          : cat.type === 'movie'
                            ? 'Movies'
                            : 'TV Shows'}{' '}
                        · {cat.count}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveCategory(cat.id, -1)}
                        aria-label={`Move ${cat.name} up`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/8 bg-[#181C26] text-slate-300 hover:text-white"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveCategory(cat.id, 1)}
                        aria-label={`Move ${cat.name} down`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/8 bg-[#181C26] text-slate-300 hover:text-white"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePinnedCategory(cat.id)}
                        aria-label={isPinned ? `Unpin ${cat.name}` : `Pin ${cat.name}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                          isPinned
                            ? 'border-blue-500/40 bg-blue-600/20 text-blue-400'
                            : 'border-white/8 bg-[#181C26] text-slate-400 hover:text-white'
                        }`}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleHiddenCategory(cat.id)}
                        aria-label={isHidden ? `Show ${cat.name}` : `Hide ${cat.name}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                          isHidden
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                            : 'border-white/8 bg-[#181C26] text-slate-400 hover:text-white'
                        }`}
                      >
                        {isHidden ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {section === 'custom_groups' && (
        <div className="space-y-5">
          <div className="flex gap-2.5">
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="New group name (e.g. Family Favorites, Sports Mix)..."
              className="flex-1 min-h-[42px] rounded-xl border border-white/10 bg-[#12141B] px-4 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCreateCustomGroup}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Create Group</span>
            </button>
          </div>

          {modification.customGroups.length === 0 ? (
            <div className="rounded-3xl border border-white/8 bg-[#12141B] p-8 text-center text-sm text-slate-400">
              No custom Live TV groups yet. Create one above to bundle your favorite channels together.
            </div>
          ) : (
            <div className="space-y-3">
              {modification.customGroups.map((group) => {
                const isEditing = editingGroupId === group.id;
                return (
                  <div
                    key={group.id}
                    className="rounded-3xl border border-white/8 bg-[#12141B] overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="font-display text-base font-semibold text-white">
                          {group.name}
                        </p>
                        <p className="text-xs text-slate-400 font-mono tabular-nums">
                          {group.itemIds.length} channels selected
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingGroupId(isEditing ? null : group.id)
                          }
                          className="min-h-[36px] rounded-lg border border-white/10 bg-[#181C27] px-3 text-xs font-semibold text-blue-400 hover:bg-[#202636]"
                        >
                          {isEditing ? 'Done' : 'Edit Channels'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCustomGroup(group.id)}
                          aria-label={`Delete ${group.name}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="border-t border-white/8 bg-[#0D0F15] p-4 space-y-3">
                        <input
                          type="search"
                          value={channelPickerQuery}
                          onChange={(e) => setChannelPickerQuery(e.target.value)}
                          placeholder="Search Live TV channels to add or remove..."
                          className="w-full min-h-[38px] rounded-xl border border-white/10 bg-[#141822] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                        />
                        <div className="max-h-60 overflow-y-auto space-y-1">
                          {filteredLiveForGroup.map((ch) => {
                            const selected = group.itemIds.includes(ch.id);
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  toggleChannelInCustomGroup(group.id, ch.id)
                                }
                                className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                  selected
                                    ? 'bg-blue-600/20 text-white border border-blue-500/40'
                                    : 'text-slate-300 hover:bg-white/5'
                                }`}
                              >
                                <span className="truncate font-medium">{ch.name}</span>
                                <span className="text-[11px] text-slate-400 shrink-0">
                                  {selected ? 'Added' : 'Add'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {(section === 'unhide_channels' || section === 'unhide_sports') && (
        <div className="space-y-4">
          {(() => {
            const isSports = section === 'unhide_sports';
            const list = isSports ? hiddenSportsItems : hiddenChannels;
            return list.length === 0 ? (
              <div className="rounded-3xl border border-white/8 bg-[#12141B] p-8 text-center text-sm text-slate-400">
                No hidden {isSports ? 'sports channels' : 'channels'} right now. You can hide any channel directly from the channel list.
              </div>
            ) : (
              <>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => unhideAll(isSports)}
                    className="min-h-[38px] rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    Restore All ({list.length})
                  </button>
                </div>
                <div className="divide-y divide-white/8 overflow-hidden rounded-3xl border border-white/8 bg-[#12141B]">
                  {list.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {ch.name}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {ch.categoryName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => unhideChannel(ch.id)}
                        className="min-h-[36px] rounded-lg border border-white/10 bg-[#181C26] px-3 text-xs font-semibold text-blue-400 hover:bg-[#202636]"
                      >
                        Un-Hide
                      </button>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
