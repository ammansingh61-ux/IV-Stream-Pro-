import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { initDiagnostics } from './services/diagnosticService';
import { detectIsTVDevice } from './utils/device';
import { initTvSpatialNavigation } from './utils/tvSpatialNav';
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

import { Component, type ReactNode } from 'react';

class CrashBox extends Component<{ children: ReactNode }, { msg: string | null }> {
  state = { msg: null as string | null };
  static getDerivedStateFromError(err: Error) {
    return { msg: `${err.name}: ${err.message}\n${err.stack ?? ''}` };
  }
  render() {
    if (this.state.msg) {
      return <pre style={{ padding: 20, color: '#f87171', fontSize: 12, whiteSpace: 'pre-wrap' }}>{this.state.msg}</pre>;
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <CrashBox>
    <App />
  </CrashBox>
);

