import { Capacitor } from '@capacitor/core';
import { ChevronDown, Plus, Search, Settings, SlidersHorizontal } from 'lucide-react';
import type { NavTab, PlaylistProfile } from '../types/iptv';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activePlaylist: PlaylistProfile;
  playlists: PlaylistProfile[];
  onSwitchPlaylist: (playlistId: string) => void;
  onOpenConnectModal: (initialTab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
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
}: HeaderBarProps) {
  const isNative = Capacitor.isNativePlatform();
  return (
    <header
      className={`sticky top-0 z-30 border-b border-white/8 bg-[#06070A]/90 backdrop-blur-md ${
        isNative ? 'pt-10' : ''
      }`}
    >
      {/* Primary Top Bar Contract: Brand — Nav Links — Primary Action */}
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-16">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="inline-flex items-center gap-2.5 font-display text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md"
        >
          <img
            src="/icon.svg"
            alt="NexaPlay logo"
            className="h-9 w-9 rounded-xl shrink-0"
          />
          <span>
            Nexa<span className="text-sky-400">Play</span>
          </span>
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

      {/* Workspace Control Strip: Playlist Switcher (when >1) + Master Search + Sources + Settings */}
      <div className="border-t border-white/6 bg-[#0B0D13]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            {playlists.length > 1 ? (
              <div className="relative inline-flex items-center">
                <select
                  aria-label="Active Playlist"
                  value={activePlaylist.id}
                  onChange={(e) => onSwitchPlaylist(e.target.value)}
                  className="appearance-none min-h-[40px] max-w-[175px] sm:max-w-[280px] truncate rounded-lg border border-white/10 bg-[#131620] py-1.5 pl-3 pr-8 text-sm font-medium text-white transition-colors hover:border-white/20 focus:border-blue-500 focus:outline-none cursor-pointer"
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
                  ? 'Ready to stream · Add your M3U or Xtream source'
                  : `${activePlaylist.name} · ${
                      activePlaylist.sourceType === 'xtream' ? 'Xtream Codes' : 'M3U Playlist'
                    }`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab === 'home' && (
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Master Search across Live TV, Movies, TV Shows, and Categories"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#131620] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/40 hover:bg-[#191D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap"
              >
                <Search className="h-4 w-4 text-blue-400 shrink-0" />
                <span>Master Search</span>
                <span className="hidden lg:inline font-mono text-[11px] text-slate-500">
                  ⌘K
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenConnectModal('manage')}
              aria-label="Manage playlists and connection settings"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#131620] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-[#191D2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-300" />
              <span className="hidden sm:inline">Sources</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open App Configuration and Playlist Modifications"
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
