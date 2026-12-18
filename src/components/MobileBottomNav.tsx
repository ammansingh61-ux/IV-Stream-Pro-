import { Capacitor } from '@capacitor/core';
import { Clapperboard, Home, MonitorPlay, Trophy, Tv } from 'lucide-react';
import type { NavTab } from '../types/iptv';

interface MobileBottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

const MOBILE_TABS: Array<{
  id: NavTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'live', label: 'Live TV', icon: Tv },
  { id: 'movies', label: 'Movies', icon: Clapperboard },
  { id: 'series', label: 'TV Shows', icon: MonitorPlay },
  { id: 'sports', label: 'Sports', icon: Trophy },
];

export function MobileBottomNav({ activeTab, onSelectTab }: MobileBottomNavProps) {
  const isNative = Capacitor.isNativePlatform();
  return (
    <nav
      aria-label="Mobile Navigation"
      className={`mobile-bottom-nav md:hidden fixed z-40 border border-white/10 bg-[#101218]/95 backdrop-blur-lg shadow-2xl shadow-black/70 ${
        isNative ? 'bottom-0 inset-x-0 rounded-t-2xl pb-14' : 'bottom-2 inset-x-3 rounded-2xl'
      }`}
    >
      <div className="grid grid-cols-5 items-center h-14 px-1">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors ${
                isActive ? 'bg-white/8 text-blue-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5 text-[10px] font-medium tracking-tight whitespace-nowrap">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
