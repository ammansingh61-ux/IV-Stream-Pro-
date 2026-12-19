import { Capacitor } from '@capacitor/core';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { detectIsTVDevice } from '../utils/device';

type UnknownNativePlugin = Record<string, (...args: unknown[]) => Promise<unknown> | unknown>;

function getNativePlugins(): Record<string, UnknownNativePlugin> | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as unknown as {
    Capacitor?: {
      Plugins?: Record<string, UnknownNativePlugin>;
    };
  };
  return win.Capacitor?.Plugins;
}

/**
 * Adjusts hardware device media volume via Capacitor AudioManager/VolumeControl plugin
 * when running natively on Android, and always syncs fallback HTMLVideoElement volume.
 */
export async function setNativeMediaVolume(
  level: number,
  fallbackVideo?: HTMLVideoElement | null
): Promise<void> {
  const clamped = Math.max(0, Math.min(1, level));

  if (fallbackVideo) {
    fallbackVideo.volume = clamped;
    if (clamped > 0 && fallbackVideo.muted) {
      fallbackVideo.muted = false;
    } else if (clamped === 0) {
      fallbackVideo.muted = true;
    }
  }

  if (!Capacitor.isNativePlatform()) return;

  const plugins = getNativePlugins();
  if (!plugins) return;

  const candidates = [
    plugins.AudioManager,
    plugins.VolumeControl,
    plugins.SystemVolume,
    plugins.MediaVolume,
    plugins.DeviceVolume,
  ];

  for (const plugin of candidates) {
    if (!plugin) continue;
    try {
      if (typeof plugin.setMediaVolume === 'function') {
        await plugin.setMediaVolume({ volume: clamped, level: Math.round(clamped * 100) });
        return;
      }
      if (typeof plugin.setVolume === 'function') {
        await plugin.setVolume({
          volume: clamped,
          level: Math.round(clamped * 100),
          stream: 'music',
          type: 'music',
          showUI: false,
        });
        return;
      }
    } catch {
      // Try next plugin candidate
    }
  }
}

export async function getNativeMediaVolume(
  fallbackVideo?: HTMLVideoElement | null
): Promise<number> {
  if (Capacitor.isNativePlatform()) {
    const plugins = getNativePlugins();
    if (plugins) {
      const candidates = [
        plugins.AudioManager,
        plugins.VolumeControl,
        plugins.SystemVolume,
        plugins.MediaVolume,
      ];
      for (const plugin of candidates) {
        if (!plugin) continue;
        try {
          const fn = plugin.getMediaVolume || plugin.getVolume;
          if (typeof fn === 'function') {
            const res = (await fn({ stream: 'music', type: 'music' })) as
              | { volume?: number; level?: number }
              | undefined;
            if (res && typeof res.volume === 'number') {
              return Math.max(0, Math.min(1, res.volume));
            }
            if (res && typeof res.level === 'number') {
              return Math.max(0, Math.min(1, res.level > 1 ? res.level / 100 : res.level));
            }
          }
        } catch {
          // Ignore and try fallback
        }
      }
    }
  }
  return fallbackVideo?.volume ?? 1;
}

export function setNativeScreenBrightness(level: number | 'auto'): void {
  if (!Capacitor.isNativePlatform()) return;
  const plugins = getNativePlugins();
  const plugin = plugins?.ScreenBrightness;
  if (plugin && typeof plugin.setBrightness === 'function') {
    try {
      void plugin.setBrightness({ brightness: level === 'auto' ? -1 : level });
    } catch {
      // Ignore native plugin errors
    }
  }
}

export async function enterNativeOrWebPip(video?: HTMLVideoElement | null): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    const plugins = getNativePlugins();
    if (plugins) {
      const pipCandidates = [
        plugins.PictureInPicture,
        plugins.AndroidPip,
        plugins.Pip,
        plugins.PipPlugin,
      ];
      for (const plugin of pipCandidates) {
        if (!plugin) continue;
        try {
          const fn =
            plugin.enterPictureInPictureMode ||
            plugin.enterPipMode ||
            plugin.enter ||
            plugin.start;
          if (typeof fn === 'function') {
            await fn({ width: 16, height: 9 });
            return true;
          }
        } catch {
          // Continue to Web PiP fallback
        }
      }
    }
  }

  if (video) {
    try {
      if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
        if (!document.pictureInPictureElement) {
          await video.requestPictureInPicture();
        }
        return true;
      }
      const webkitVideo = video as HTMLVideoElement & {
        webkitSupportsPresentationMode?: (mode: string) => boolean;
        webkitSetPresentationMode?: (mode: string) => void;
      };
      if (
        typeof webkitVideo.webkitSupportsPresentationMode === 'function' &&
        webkitVideo.webkitSupportsPresentationMode('picture-in-picture') &&
        typeof webkitVideo.webkitSetPresentationMode === 'function'
      ) {
        webkitVideo.webkitSetPresentationMode('picture-in-picture');
        return true;
      }
    } catch {
      // Browser blocked automatic PiP without user gesture
    }
  }

  return false;
}

export async function exitNativeOrWebPip(): Promise<void> {
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    }
  } catch {
    // Ignore
  }
}

export async function lockNativeOrientation(
  mode: 'landscape' | 'portrait' | 'unlock'
): Promise<void> {
  const effectiveMode = mode === 'portrait' && detectIsTVDevice() ? 'landscape' : mode;
  if (Capacitor.isNativePlatform()) {
    try {
      if (effectiveMode === 'unlock') {
        await ScreenOrientation.unlock();
      } else {
        await ScreenOrientation.lock({ orientation: effectiveMode });
      }
      return;
    } catch {
      // Fallback to browser Screen Orientation API below
    }
  }

  try {
    const scrOrientation = screen.orientation as globalThis.ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };
    if (effectiveMode === 'unlock') {
      scrOrientation?.unlock?.();
    } else if (typeof scrOrientation?.lock === 'function') {
      await scrOrientation.lock(effectiveMode);
    }
  } catch {
    // Web browsers often ignore orientation.lock outside native fullscreen
  }
}
