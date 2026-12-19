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
    if (primary && primary.trim()) return primary.trim();
    const legacy = localStorage.getItem(LEGACY_INSTALLED_RELEASE_KEY);
    if (legacy && legacy.trim()) {
      localStorage.setItem(LAST_RELEASE_DATE_STORAGE_KEY, legacy.trim());
      return legacy.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function saveInstalledReleaseTimestamp(publishedAt: string): void {
  if (!publishedAt) return;
  try {
    localStorage.setItem(LAST_RELEASE_DATE_STORAGE_KEY, publishedAt);
    localStorage.setItem(LEGACY_INSTALLED_RELEASE_KEY, publishedAt);
  } catch {
    // Ignore storage write failure
  }
}

function isReleaseStrictlyNewer(publishedAt: string, savedReleaseDate: string): boolean {
  const latestMs = Date.parse(publishedAt);
  const savedMs = Date.parse(savedReleaseDate);
  if (Number.isFinite(latestMs) && Number.isFinite(savedMs)) {
    return latestMs > savedMs;
  }
  return publishedAt.trim() !== savedReleaseDate.trim();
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
  const publishedAt = String(
    latestRelease.published_at || latestRelease.created_at || ''
  ).trim();

  if (!publishedAt) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
    };
  }

  const savedReleaseDate = getStoredLastReleaseDate();

  // First launch: register current installed release date so app reports up to date
  if (!savedReleaseDate) {
    saveInstalledReleaseTimestamp(publishedAt);
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: `You are up to date (v${stripLeadingV(currentAppVersion)})`,
    };
  }

  // Matches or older than saved release date
  if (!isReleaseStrictlyNewer(publishedAt, savedReleaseDate)) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
    };
  }

  const assets = Array.isArray(latestRelease.assets) ? latestRelease.assets : [];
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

  if (!apkDownloadUrl) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date! (Latest build installed)',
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
        typeof latestRelease.body === 'string' && latestRelease.body.trim().length > 0
          ? latestRelease.body.trim()
          : 'New release build available with stability improvements and fixes.',
      apkDownloadUrl,
      htmlUrl:
        typeof latestRelease.html_url === 'string'
          ? latestRelease.html_url
          : apkDownloadUrl,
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
