import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const GITHUB_RELEASES_LIST_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/releases';
export const LAST_RELEASE_DATE_STORAGE_KEY = 'imstream_last_release_date';
const LEGACY_INSTALLED_RELEASE_KEY = 'imstream_installed_release';
const GITHUB_REQUEST_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'iMStream-Android-App',
};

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
  | { status: 'up-to-date'; latestVersion: string; message: string };

interface GitHubReleaseAsset {
  name?: string;
  updated_at?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  updated_at?: string;
  published_at?: string;
  created_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function stripLeadingV(version: string): string {
  return version.trim().replace(/^v+/i, '');
}

async function fetchGitHubReleases(): Promise<GitHubReleaseResponse[]> {
  if (Capacitor.isNativePlatform()) {
    try {
      const nativeRes = await CapacitorHttp.get({
        url: GITHUB_RELEASES_LIST_URL,
        connectTimeout: 12000,
        readTimeout: 12000,
        headers: GITHUB_REQUEST_HEADERS,
      });
      if (nativeRes.status >= 400) {
        throw new Error(`GitHub API HTTP ${nativeRes.status}`);
      }
      const parsed =
        typeof nativeRes.data === 'string'
          ? (JSON.parse(nativeRes.data) as GitHubReleaseResponse[])
          : (nativeRes.data as GitHubReleaseResponse[]);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to browser fetch fallback
    }
  }

  const res = await fetch(GITHUB_RELEASES_LIST_URL, {
    headers: GITHUB_REQUEST_HEADERS,
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const data = (await res.json()) as GitHubReleaseResponse[];
  return Array.isArray(data) ? data : [];
}

function getStoredLastReleaseDate(): string | null {
  try {
    const primary = localStorage.getItem(LAST_RELEASE_DATE_STORAGE_KEY);
    return primary && primary.trim() ? primary.trim() : null;
  } catch {
    return null;
  }
}

export function saveInstalledReleaseTimestamp(versionStamp: string): void {
  if (!versionStamp) return;
  try {
    localStorage.setItem(LAST_RELEASE_DATE_STORAGE_KEY, versionStamp);
    localStorage.setItem(LEGACY_INSTALLED_RELEASE_KEY, versionStamp);
  } catch {
    // Ignore storage write failure
  }
}

export async function checkForAppUpdate(
  currentAppVersion: string
): Promise<UpdateCheckResult> {
  const releases = await fetchGitHubReleases();
  const latestRelease = releases.length > 0 ? releases[0] : null;

  if (!latestRelease) {
    return {
      status: 'up-to-date',
      latestVersion: stripLeadingV(currentAppVersion),
      message: 'You are up to date! (Latest build installed)',
    };
  }

  const rawTag =
    typeof latestRelease.tag_name === 'string' ? latestRelease.tag_name.trim() : '';
  const cleanedVersion = stripLeadingV(rawTag) || stripLeadingV(currentAppVersion);
  const assets = Array.isArray(latestRelease.assets) ? latestRelease.assets : [];

  const latestVersionStamp = String(
    assets[0]?.updated_at ||
      latestRelease.updated_at ||
      latestRelease.published_at ||
      ''
  ).trim();

  if (!latestVersionStamp) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
    };
  }

  const savedReleaseDate = getStoredLastReleaseDate();

  // Only show up-to-date when the stored stamp matches latestVersionStamp exactly.
  // Never save latestVersionStamp during the check itself — only after clicking Install Update.
  if (latestVersionStamp === savedReleaseDate) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
    };
  }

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
  const apkAsset = exactApk || anyApk || assets[0];
  const apkDownloadUrl = apkAsset?.browser_download_url || '';

  if (!apkDownloadUrl) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
    };
  }

  const titleLabel =
    !rawTag || rawTag.toLowerCase() === 'latest'
      ? `Latest (${latestVersionStamp.slice(0, 10)})`
      : `v${cleanedVersion}`;

  return {
    status: 'update-available',
    update: {
      version: cleanedVersion,
      tagName: rawTag || 'latest',
      titleLabel,
      releaseNotes:
        typeof latestRelease.body === 'string' && latestRelease.body.trim().length > 0
          ? latestRelease.body.trim()
          : 'New release build available with stability improvements and fixes.',
      apkDownloadUrl,
      htmlUrl:
        typeof latestRelease.html_url === 'string'
          ? latestRelease.html_url
          : apkDownloadUrl,
      publishedAt: latestVersionStamp,
    },
  };
}

export async function triggerAppUpdateInstall(
  apkDownloadUrl: string,
  versionStamp?: string
): Promise<void> {
  if (versionStamp) {
    saveInstalledReleaseTimestamp(versionStamp);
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
