import {
  Clapperboard,
  Home,
  MonitorPlay,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Trophy,
  Tv,
} from 'lucide-react';
import type { NavTab, PlaylistProfile } from '../types/iptv';

interface TvNavigationRailProps {
  activeTab: NavTab;
  settingsOpen: boolean;
  activePlaylist: PlaylistProfile;
  onSelectTab: (tab: NavTab) => void;
  onOpenSearch: () => void;
  onOpenConnectModal: (tab?: 'xtream' | 'm3u_url' | 'm3u_file' | 'manage') => void;
  onOpenSettings: () => void;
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
  onOpenSearch,
  onOpenConnectModal,
  onOpenSettings,
}: TvNavigationRailProps) {
  return (
    <aside
      aria-label="TV Vertical Navigation Rail"
      className="fixed left-0 top-0 bottom-0 h-screen w-[clamp(136px,19vw,220px)] min-[850px]:w-[220px] shrink-0 border-r border-white/10 bg-[#080A10] flex flex-col justify-between z-30 select-none"
    >
      <div className="p-2.5 min-[850px]:pt-6 min-[850px]:pl-5 min-[850px]:pr-3.5 space-y-3.5 overflow-y-auto">
        {/* Brand */}
        <button
          type="button"
          tabIndex={0}
          onClick={() => onSelectTab('home')}
          className="w-full flex items-center justify-start gap-2.5 rounded-xl p-2 text-left transition-all hover:bg-white/5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:shadow-[0_0_18px_rgba(59,130,246,0.6)]"
        >
          <img
            src="./icon.png"
            alt="iMStream"
            className="h-9 w-9 shrink-0 rounded-xl object-cover border border-orange-500/35 shadow-md"
          />
          <div className="min-w-0">
            <p className="font-display text-lg font-bold tracking-tight text-white leading-none">
              iM<span className="text-sky-400">Stream</span>
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-400">
              {activePlaylist.name}
            </p>
          </div>
        </button>

        {/* Primary Add Source action at top */}
        <button
          type="button"
          tabIndex={0}
          onClick={() => onOpenConnectModal('xtream')}
          title="Add Source"
          className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white focus:shadow-[0_0_18px_rgba(59,130,246,0.75)]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span className="truncate">Add Source</span>
        </button>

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
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                className={`w-full min-h-[48px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:shadow-[0_0_18px_rgba(59,130,246,0.6)] ${
                  active
                    ? 'bg-sky-500 text-slate-950 shadow-lg shadow-sky-500/25'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Rail Actions */}
      <div className="border-t border-white/10 p-3 min-[850px]:pb-6 min-[850px]:pl-5 min-[850px]:pr-3.5 space-y-1.5">
        <button
          type="button"
          tabIndex={0}
          onClick={onOpenSearch}
          title="Search"
          className="w-full min-h-[44px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-300 transition-all hover:bg-white/8 hover:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:shadow-[0_0_18px_rgba(59,130,246,0.6)]"
        >
          <Search className="h-4 w-4 shrink-0 text-sky-400" />
          <span className="truncate">Search</span>
        </button>

        <button
          type="button"
          tabIndex={0}
          onClick={() => onOpenConnectModal('manage')}
          title="Manage Sources"
          className="w-full min-h-[44px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-300 transition-all hover:bg-white/8 hover:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:shadow-[0_0_18px_rgba(59,130,246,0.6)]"
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-300" />
          <span className="truncate">Sources</span>
        </button>

        <button
          type="button"
          tabIndex={0}
          onClick={onOpenSettings}
          title="Settings"
          className={`w-full min-h-[44px] flex items-center justify-start gap-3 rounded-xl px-3.5 py-2 text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:shadow-[0_0_18px_rgba(59,130,246,0.6)] ${
            settingsOpen
              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
              : 'text-slate-300 hover:bg-white/8 hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span className="truncate">Settings</span>
        </button>
      </div>
    </aside>
  );
}
