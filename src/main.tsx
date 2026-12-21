import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { initDiagnostics } from './services/diagnosticService';
import { detectIsTVDevice } from './utils/device';
import { initTvSpatialNavigation } from './utils/tvSpatialNav';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import App from './App.tsx';
import './index.css';

initDiagnostics();

if (Capacitor.isNativePlatform()) {
    CapacitorUpdater.notifyAppReady().catch(() => {});
  const isTv = detectIsTVDevice();
  if (isTv) {
    StatusBar.hide().catch(() => {});
    ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => {});
    initTvSpatialNavigation();    
  } else {
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    StatusBar.setBackgroundColor({ color: '#09090b' }).catch(() => {});
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
