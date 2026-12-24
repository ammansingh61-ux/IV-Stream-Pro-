import { Capacitor } from '@capacitor/core';
import { ChevronDown, Plus, Search, Settings, SlidersHorizontal } from 'lucide-react';
import type { AppInterfaceLayout, NavTab, PlaylistProfile } from '../types/iptv';
import { getLicenseStatus } from '../services/licenseService';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activePlaylist: PlaylistProfile;
  playlists: PlaylistProfile[];
  onSwitchPlaylist: (playlistId: string) => void;
  onOpenConnectModal: (initialTab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  interfaceLayout?: AppInterfaceLayout;
  hasLeftSidebar?: boolean;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'live', label: 'Live TV' },
  { id: 'movies', label: 'Movies' },
  { id: 'series', label: 'TV Shows' },
  { id: 'sports', label: 'Sports' },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  activePlaylist,
  playlists,
  onSwitchPlaylist,
  onOpenConnectModal,
  onOpenSearch,
  onOpenSettings,
  interfaceLayout = 'modern_glass',
  hasLeftSidebar = false,
}: HeaderBarProps) {
  const isNative = Capacitor.isNativePlatform();
    const isPro = (() => {
    try {
      return Boolean(getLicenseStatus()?.isProUnlocked);
    } catch {
      return false;
    }
  })();
  const proBadge = isPro ? (
    <span className="ml-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-emerald-300 align-middle">
      PRO
    </span>
  ) : null;

  // Compact Top Utility Strip when left vertical TV sidebar is active
  if (hasLeftSidebar || interfaceLayout === 'tivimate_grid') {
    return (
      <header
        className={`sticky top-0 z-20 w-full border-b border-white/10 bg-[#080B11]/95 backdrop-blur-md ${
          isNative ? 'pt-6' : ''
        }`}
      >
        <div className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 md:pt-6 md:pb-3 md:px-8">
          <div className="flex items-center gap-3 min-w-0">
            {playlists.length > 1 ? (
              <div className="relative inline-flex items-center">
                <select
                  tabIndex={0}
                  aria-label="Active Playlist"
                  value={activePlaylist.id}
                  onChange={(e) => onSwitchPlaylist(e.target.value)}
                  className="appearance-none min-h-[40px] max-w-[320px] truncate rounded-xl border border-white/15 bg-[#121723] py-1.5 pl-3 pr-8 text-xs sm:text-sm font-semibold text-white focus:border-sky-400 focus:outline-none cursor-pointer"
                >
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id} className="bg-[#11131A] text-white">
                      {pl.name} ({pl.counts.live + pl.counts.movie + pl.counts.series})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
              </div>
            ) : (
              <span className="text-xs sm:text-sm font-semibold text-slate-200 truncate">
                {activePlaylist.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              tabIndex={0}
              onClick={onOpenSearch}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 bg-[#121723] px-3.5 text-xs sm:text-sm font-semibold text-slate-200 hover:border-sky-400 hover:text-white"
            >
              <Search className="h-4 w-4 text-sky-400" />
              <span>Search</span>
            </button>
            <button
              type="button"
              tabIndex={0}
              onClick={() => onOpenConnectModal('xtream')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs sm:text-sm font-semibold text-white/90 transition hover:bg-white/15 focus:border-white focus:bg-white focus:text-slate-950 focus:outline-none"
            >
              <Plus className="h-4 w-4" />
              <span>Add Source</span>
            </button>
          </div>
        </div>
      </header>
    );
  }

  // Minimal Top Bar for Cinema Streaming (Netflix Style)
  if (interfaceLayout === 'cinema_netflix') {
    return (
      <header
        className={`sticky top-0 z-30 w-full border-b border-white/6 bg-gradient-to-b from-black/95 via-black/80 to-black/60 backdrop-blur-md ${
          isNative ? 'pt-10' : ''
        }`}
      >
        <div className="flex h-14 w-full items-center justify-between gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="inline-flex items-center gap-2.5 font-display text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-md"
          >
            <img
              src="./icon.png"
              alt="iMStream"
              className="w-8 h-8 rounded-xl object-cover border border-orange-500/30 shadow-md"
            />
            <span>
              iM<span className="text-rose-500">Stream</span>
            </span>
            {proBadge}
          </button>

          <nav className="hidden md:flex items-center gap-6" aria-label="Cinema Navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive ? 'text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenConnectModal('xtream')}
              aria-label="Add source"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-semibold text-white/90 whitespace-nowrap transition hover:bg-white/15 focus:border-white focus:bg-white focus:text-slate-950 focus:outline-none"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add Source</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`sticky top-0 z-30 w-full border-b border-white/8 bg-[#06070A]/90 backdrop-blur-md ${
        isNative ? 'pt-10' : ''
      }`}
    >
      {/* Primary Top Bar Contract: Brand — Nav Links — Primary Action */}
      <div className="flex h-14 w-full items-center justify-between gap-8 px-4 sm:px-6 lg:h-16">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="inline-flex items-center gap-2.5 font-display text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md"
        >
          <img
            src="./icon.png"
            alt="iMStream"
            className="w-8 h-8 rounded-xl object-cover border border-orange-500/30 shadow-md"
          />
          <span>
            iM<span className="text-sky-400">Stream</span>
          </span>
          {proBadge}
        </button>

        <nav className="hidden md:flex items-center gap-7" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded ${
                  isActive ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute inset-x-0 -bottom-[1px] h-0.5 bg-blue-500 rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenConnectModal('xtream')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <Plus className="h-4 w-4" />
            <span>Add Source</span>
          </button>
        </div>
      </div>

      {/* Workspace Control Strip: Playlist Switcher + Unclipped Master Search + Sources + App Menu */}
      <div className="w-full border-t border-white/6 bg-[#0B0D13]">
        <div className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2 sm:flex-nowrap sm:gap-3 sm:px-6">
          <div className="order-1 flex min-w-0 flex-1 items-center gap-2 sm:flex-initial">
            {playlists.length > 1 ? (
              <div className="relative inline-flex w-full sm:w-auto items-center">
                <select
                  aria-label="Active Playlist"
                  value={activePlaylist.id}
                  onChange={(e) => onSwitchPlaylist(e.target.value)}
                  className="appearance-none min-h-[40px] w-full sm:w-auto sm:max-w-[260px] truncate rounded-lg border border-white/10 bg-[#131620] py-1.5 pl-3 pr-8 text-sm font-medium text-white transition-colors hover:border-white/20 focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id} className="bg-[#11131A] text-white">
                      {pl.name} ({pl.counts.live + pl.counts.movie + pl.counts.series})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
              </div>
            ) : (
              <span className="text-xs font-medium text-slate-400 truncate">
                {activePlaylist.sourceType === 'starter'
                  ? 'No playlist added yet'
                  : `${activePlaylist.name} · ${
                      activePlaylist.sourceType === 'xtream' ? 'Xtream Codes' : 'M3U Playlist'
                    }`}
              </span>
            )}
          </div>

          {activeTab === 'home' && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Master Search across Live TV, Movies, TV Shows, and Categories"
              className="order-3 w-full sm:order-2 sm:w-auto sm:flex-1 sm:max-w-md md:max-w-xl min-w-0 inline-flex min-h-[40px] items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-[#131620] px-3.5 text-sm font-medium text-slate-300 transition-colors hover:border-blue-500/40 hover:bg-[#191D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <Search className="h-4 w-4 text-blue-400 shrink-0" />
                <span className="truncate text-slate-400">Master Search...</span>
              </span>
              <span className="hidden lg:inline font-mono text-[11px] text-slate-500 shrink-0">
                ⌘K
              </span>
            </button>
          )}

          <div className="order-2 sm:order-3 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenConnectModal('manage')}
              aria-label="Manage playlists and connection settings"
              className="inline-flex md:hidden min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#131620] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-[#191D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-300" />
              <span className="hidden sm:inline">Sources</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open App menu and Settings"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#131620] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/40 hover:bg-[#191D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Settings className="h-4 w-4 text-slate-300" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
