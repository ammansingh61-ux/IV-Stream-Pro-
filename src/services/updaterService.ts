import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const LIVE_PAGES_BASE_URL = 'https://github.io';
export const LIVE_VERSION_JSON_URL = `${LIVE_PAGES_BASE_URL}/version.json`;
export const LATEST_APK_URL =
  'https://github.com';
export const WEB_SHA_STORAGE_KEY = 'imstream_web_sha';

interface NativePlayerUpdaterPlugin {
  installUpdate: (options: { url: string }) => Promise<void>;
}

export const NativePlayerUpdater =
  registerPlugin<NativePlayerUpdaterPlugin>('NativePlayer');

export interface AppReleaseUpdate {
  version: string;
  tagName: string;
  titleLabel: string;
  releaseNotes: string;
  webSha: string;
  htmlUrl: string;
  publishedAt: string;
}

export type UpdateCheckResult =
  | { status: 'update-available'; update: AppReleaseUpdate }
  | { status: 'up-to-date'; latestVersion: string; message: string };

interface LiveVersionPayload {
  sha?: string;
  build?: string;
  message?: string;
  publishedAt?: string;
  apkUrl?: string;
}

export function stripLeadingV(version: string): string {
  return version.trim().replace(/^v+/i, '');
}

async function fetchLiveVersionInfo(): Promise<LiveVersionPayload | null> {
  const url = `${LIVE_VERSION_JSON_URL}?t=${Date.now()}`;

  if (Capacitor.isNativePlatform()) {
    try {
      const nativeRes = await CapacitorHttp.get({
        url,
        connectTimeout: 12000,
        readTimeout: 12000,
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (nativeRes.status >= 200 && nativeRes.status < 300) {
        const parsed =
          typeof nativeRes.data === 'string'
            ? (JSON.parse(nativeRes.data) as LiveVersionPayload)
            : (nativeRes.data as LiveVersionPayload);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {
      // Fall through to browser fetch fallback
    }
  }

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Update check HTTP ${res.status}`);
  }
  return (await res.json()) as LiveVersionPayload;
}

function getStoredWebSha(): string | null {
  try {
    const val = localStorage.getItem(WEB_SHA_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveInstalledWebSha(sha: string): void {
  if (!sha) return;
  try {
    localStorage.setItem(WEB_SHA_STORAGE_KEY, sha);
  } catch {
    // Ignore storage write failure
  }
}

export async function checkForAppUpdate(
  currentAppVersion: string
): Promise<UpdateCheckResult> {
  const data = await fetchLiveVersionInfo();
  const latestWebSha = typeof data?.sha === 'string' ? data.sha.trim() : '';

  if (!latestWebSha) {
    return {
      status: 'up-to-date',
      latestVersion: stripLeadingV(currentAppVersion),
      message: 'You are up to date! (Latest version active)',
    };
  }

  try {
    const localRes = await fetch('./version.json', { cache: 'no-store' });
    if (localRes.ok) {
      const localData = await localRes.json();
      const localSha =
        typeof localData?.sha === 'string' ? localData.sha.trim() : '';
      if (localSha && localSha === latestWebSha) {
        saveInstalledWebSha(latestWebSha);
        return {
          status: 'up-to-date',
          latestVersion: latestWebSha.slice(0, 7),
          message: 'You are up to date! (Latest version active)',
        };
      }
    }
  } catch {
    // Ignore local version.json read failure
  }

  const savedWebSha = getStoredWebSha();

  if (!savedWebSha) {
    saveInstalledWebSha(latestWebSha);
    return {
      status: 'up-to-date',
      latestVersion: latestWebSha.slice(0, 7),
      message: 'You are up to date! (Latest version active)',
    };
  }

  if (latestWebSha === savedWebSha) {
    return {
      status: 'up-to-date',
      latestVersion: latestWebSha.slice(0, 7),
      message: 'You are up to date! (Latest version active)',
    };
  }

  const shortSha = data?.build || latestWebSha.slice(0, 7);
  const publishedAt = data?.publishedAt || '';
  const apkUrl =
    typeof data?.apkUrl === 'string' && data.apkUrl.trim().length > 0
      ? data.apkUrl.trim()
      : LATEST_APK_URL;
  const commitMessage =
    typeof data?.message === 'string' && data.message.trim().length > 0
      ? data.message.trim()
      : 'A newer APK build is ready to download and install.';

  return {
    status: 'update-available',
    update: {
      version: shortSha,
      tagName: 'latest',
      titleLabel: `Build #${shortSha}`,
      releaseNotes: commitMessage,
      webSha: latestWebSha,
      htmlUrl: apkUrl,
      publishedAt,
    },
  };
}

export async function applyInstantWebUpdate(
  webSha: string,
  apkUrl: string = LATEST_APK_URL
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativePlayerUpdater.installUpdate({ url: apkUrl });
      return;
    } catch {
      if (typeof window !== 'undefined') {
        window.open(apkUrl, '_system');
      }
      return;
    }
  }

  if (webSha) {
    saveInstalledWebSha(webSha);
  }
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
