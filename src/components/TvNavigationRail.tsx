import {
  Clapperboard,
  Home,
  MonitorPlay,
  Settings,
  SlidersHorizontal,
  Trophy,
  Tv,
} from 'lucide-react';
import type { NavTab, PlaylistProfile } from '../types/iptv';
import { getLicenseStatus } from '../services/licenseService';

interface TvNavigationRailProps {
  activeTab: NavTab;
  settingsOpen: boolean;
  activePlaylist: PlaylistProfile | null;
  onSelectTab: (tab: NavTab) => void;
  onOpenSearch: () => void;
  onOpenConnectModal: (tab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  onOpenSettings: () => void;
  onOpenMyList?: () => void;
}

const RAIL_TABS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'live', label: 'Live TV', icon: Tv },
  { id: 'movies', label: 'Movies', icon: Clapperboard },
  { id: 'series', label: 'TV Shows', icon: MonitorPlay },
  { id: 'sports', label: 'Sports', icon: Trophy },
];

export function TvNavigationRail({
  activeTab,
  settingsOpen,
  activePlaylist,
  onSelectTab,
  onOpenConnectModal,
  onOpenSettings,
  onOpenMyList,
}: TvNavigationRailProps) { 
  return (
    <aside
      data-tv-zone="sidebar"
      aria-label="TV Vertical Navigation Rail"
      className="fixed left-0 top-0 bottom-0 h-screen w-[clamp(136px,19vw,220px)] md:w-[220px] shrink-0 border-r border-white/10 bg-[#080A10] flex flex-col justify-between z-30 select-none overflow-y-auto pb-16"
    >
      <div className="p-2.5 md:pt-3 md:pl-5 md:pr-3.5 space-y-2 overflow-y-visible">
        {/* Brand */}
        <div
          data-tv-ignore
          onClick={() => onSelectTab('home')}
          className="w-full flex items-center justify-start gap-2.5 rounded-xl p-2 text-left transition-all hover:bg-white/5 focus:outline-none"
        >
          <img
            src="./icon.png"
            alt="iMStream Pro"
            className="h-9 w-9 shrink-0 rounded-xl object-cover border border-orange-500/35 shadow-md"
          />
          <div className="min-w-0">
            <p className="font-display text-lg font-bold tracking-tight text-white leading-none">
          iM<span className="text-sky-400">Stream</span>{getLicenseStatus()?.isProUnlocked ? <span className="ml-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-emerald-300 align-middle">PRO</span> : null}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-400">
              {activePlaylist?.name || 'No Playlist'}
            </p>
          </div>
        </div>

        {/* Primary TV Tabs */}
        <nav className="space-y-1.5" aria-label="TV Sections">
          {RAIL_TABS.map((item) => {
            const Icon = item.icon;
            const active = !settingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                tabIndex={0}
                onClick={(e) => {
                  const btn = e.currentTarget;
                  onSelectTab(item.id);
                  window.requestAnimationFrame(() => btn.focus());
                }}
                title={item.label}
                className={`w-full min-h-[48px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all focus:outline-none ${
                  active
                    ? 'bg-white/10 text-white border border-white/25'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                } focus:bg-white focus:text-slate-950`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Rail Actions */}
      <div className="border-t border-white/10 p-3 md:pb-6 md:pl-5 md:pr-3.5 space-y-1.5">
        <button
          type="button"
          tabIndex={0}
          onClick={() => onOpenMyList?.()}
          title="My List"
                    data-rail-action="my-list"
          className="w-full min-h-[44px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-300 transition-all hover:bg-white/8 hover:text-white focus:outline-none focus:bg-white focus:text-slate-950"
        >
          <span className="text-base leading-none shrink-0">★</span>
          <span className="truncate">My List</span>
        </button>

        <button
          type="button"
          tabIndex={0}
          onClick={onOpenSettings}
          title="Settings"
          data-rail-action="settings"
          className={`w-full min-h-[44px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2 text-sm font-medium transition-all focus:outline-none ${
            settingsOpen
              ? 'bg-white/10 text-white border border-white/25'
              : 'text-slate-300 hover:bg-white/8 hover:text-white'
          } focus:bg-white focus:text-slate-950`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span className="truncate">Settings</span>
        </button>
      </div>
    </aside>
  );
}
