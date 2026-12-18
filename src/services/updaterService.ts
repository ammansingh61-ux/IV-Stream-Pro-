import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const GITHUB_LATEST_TAG_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/releases/tags/latest';
export const GITHUB_RELEASES_LIST_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/releases';
export const INSTALLED_RELEASE_STORAGE_KEY = 'imstream_installed_release';

interface NativePlayerUpdaterPlugin {
  installUpdate: (options: { url: string }) => Promise<void>;
}

const NativePlayer = registerPlugin<NativePlayerUpdaterPlugin>('NativePlayer');

export interface AppReleaseUpdate {
  version: string;
  tagName: string;
  titleLabel: string;
  releaseNotes: string;
  apkDownloadUrl: string;
  htmlUrl: string;
  publishedAt: string;
}

export type UpdateCheckResult =
  | { status: 'update-available'; update: AppReleaseUpdate }
  | { status: 'up-to-date'; latestVersion: string };

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  created_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function stripLeadingV(version: string): string {
  return version.trim().replace(/^v+/i, '');
}

async function fetchGitHubJson<T>(url: string): Promise<T> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } catch (fetchErr) {
    if (Capacitor.isNativePlatform()) {
      const nativeRes = await CapacitorHttp.get({
        url,
        connectTimeout: 12000,
        readTimeout: 12000,
        headers: {
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
      });
      if (nativeRes.status >= 400) {
        throw new Error(`GitHub API HTTP ${nativeRes.status}`);
      }
      if (typeof nativeRes.data === 'string') {
        return JSON.parse(nativeRes.data) as T;
      }
      return nativeRes.data as T;
    }
    throw fetchErr;
  }
}

function getStoredInstalledRelease(): string | null {
  try {
    return localStorage.getItem(INSTALLED_RELEASE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveInstalledReleaseTimestamp(publishedAt: string): void {
  if (!publishedAt) return;
  try {
    localStorage.setItem(INSTALLED_RELEASE_STORAGE_KEY, publishedAt);
  } catch {
    // Ignore storage write failure
  }
}

function isReleaseNewer(publishedAt: string, installedRelease: string | null): boolean {
  if (!installedRelease || !installedRelease.trim()) {
    return true;
  }
  const latestMs = Date.parse(publishedAt);
  const installedMs = Date.parse(installedRelease);
  if (Number.isFinite(latestMs) && Number.isFinite(installedMs)) {
    return latestMs > installedMs;
  }
  return publishedAt.trim() !== installedRelease.trim();
}

export async function checkForAppUpdate(
  currentAppVersion: string
): Promise<UpdateCheckResult> {
  let releaseData: GitHubReleaseResponse | null = null;

  try {
    releaseData = await fetchGitHubJson<GitHubReleaseResponse>(GITHUB_LATEST_TAG_URL);
  } catch {
    releaseData = null;
  }

  if (!releaseData || (!releaseData.published_at && !Array.isArray(releaseData.assets))) {
    const releasesList = await fetchGitHubJson<GitHubReleaseResponse[]>(GITHUB_RELEASES_LIST_URL);
    if (Array.isArray(releasesList) && releasesList.length > 0) {
      releaseData = releasesList[0];
    }
  }

  if (!releaseData) {
    throw new Error('Unable to fetch GitHub release metadata.');
  }

  const assets = Array.isArray(releaseData.assets) ? releaseData.assets : [];
  const exactApk = assets.find(
    (asset) =>
      typeof asset?.name === 'string' &&
      asset.name.toLowerCase() === 'imstream.apk' &&
      typeof asset?.browser_download_url === 'string' &&
      asset.browser_download_url.length > 0
  );
  const anyApk = assets.find(
    (asset) =>
      typeof asset?.name === 'string' &&
      asset.name.toLowerCase().endsWith('.apk') &&
      typeof asset?.browser_download_url === 'string' &&
      asset.browser_download_url.length > 0
  );
  const apkAsset = exactApk || anyApk;
  const apkDownloadUrl = apkAsset?.browser_download_url || '';

  const rawTag = typeof releaseData.tag_name === 'string' ? releaseData.tag_name.trim() : '';
  const cleanedVersion = stripLeadingV(rawTag) || stripLeadingV(currentAppVersion);
  const publishedAt = String(
    releaseData.published_at || releaseData.created_at || new Date().toISOString()
  );

  if (!apkDownloadUrl) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
    };
  }

  const installedRelease = getStoredInstalledRelease();
  if (!isReleaseNewer(publishedAt, installedRelease)) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
    };
  }

  const titleLabel =
    !rawTag || rawTag.toLowerCase() === 'latest'
      ? `Latest (${publishedAt.slice(0, 10)})`
      : `v${cleanedVersion}`;

  return {
    status: 'update-available',
    update: {
      version: cleanedVersion,
      tagName: rawTag || 'latest',
      titleLabel,
      releaseNotes:
        typeof releaseData.body === 'string' && releaseData.body.trim().length > 0
          ? releaseData.body.trim()
          : 'New release build available with stability improvements and fixes.',
      apkDownloadUrl,
      htmlUrl:
        typeof releaseData.html_url === 'string' ? releaseData.html_url : apkDownloadUrl,
      publishedAt,
    },
  };
}

export async function triggerAppUpdateInstall(
  apkDownloadUrl: string,
  publishedAt?: string
): Promise<void> {
  if (publishedAt) {
    saveInstalledReleaseTimestamp(publishedAt);
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await NativePlayer.installUpdate({ url: apkDownloadUrl });
      return;
    } catch {
      window.open(apkDownloadUrl, '_blank', 'noopener,noreferrer');
      return;
    }
  }

  window.open(apkDownloadUrl, '_blank', 'noopener,noreferrer');
}
