import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { initDiagnostics } from './services/diagnosticService';
import App from './App.tsx';
import './index.css';

initDiagnostics();

if (Capacitor.isNativePlatform()) {
  StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  StatusBar.setBackgroundColor({ color: '#09090b' }).catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);
