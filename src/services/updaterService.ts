import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const GITHUB_RELEASES_LIST_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/releases';
export const INSTALLED_BUILD_ID_STORAGE_KEY = 'imstream_installed_build_id';
const GITHUB_REQUEST_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'iMStream-App',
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
  remoteBuildId: string;
}

export type UpdateCheckResult =
  | { status: 'update-available'; update: AppReleaseUpdate }
  | { status: 'up-to-date'; latestVersion: string; message: string };

interface GitHubReleaseAsset {
  name?: string;
  updated_at?: string;
  size?: number;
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

function getStoredInstalledBuildId(): string | null {
  try {
    const val = localStorage.getItem(INSTALLED_BUILD_ID_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveInstalledBuildId(buildId: string): void {
  if (!buildId) return;
  try {
    localStorage.setItem(INSTALLED_BUILD_ID_STORAGE_KEY, buildId);
  } catch {
    // Ignore storage write failure
  }
}

export async function checkForAppUpdate(
  currentAppVersion: string
): Promise<UpdateCheckResult> {
  const releases = await fetchGitHubReleases();
  const latestRelease =
    releases.find((r) => r.tag_name === 'latest') || releases[0] || null;

  if (!latestRelease) {
    return {
      status: 'up-to-date',
      latestVersion: stripLeadingV(currentAppVersion),
      message: 'You are up to date!',
    };
  }

  const rawTag =
    typeof latestRelease.tag_name === 'string' ? latestRelease.tag_name.trim() : '';
  const cleanedVersion = stripLeadingV(rawTag) || stripLeadingV(currentAppVersion);
  const assets = Array.isArray(latestRelease.assets) ? latestRelease.assets : [];

  const apkAsset = assets.find(
    (a) =>
      typeof a?.name === 'string' &&
      a.name.endsWith('.apk') &&
      typeof a?.browser_download_url === 'string' &&
      a.browser_download_url.length > 0
  );

  const apkDownloadUrl = apkAsset?.browser_download_url || '';

  if (!apkAsset || !apkDownloadUrl) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date!',
    };
  }

  const remoteBuildId = `${apkAsset.updated_at}_${apkAsset.size}`;
  const installedBuildId = getStoredInstalledBuildId();

  // Never overwrite imstream_installed_build_id during startup/check.
  // Only save it when the user taps "Install Update".
  if (remoteBuildId === installedBuildId) {
    return {
      status: 'up-to-date',
      latestVersion: cleanedVersion,
      message: 'You are up to date!',
    };
  }

  const publishedAt = String(
    apkAsset.updated_at || latestRelease.updated_at || latestRelease.published_at || ''
  ).trim();

  const titleLabel =
    !rawTag || rawTag.toLowerCase() === 'latest'
      ? publishedAt
        ? `Latest (${publishedAt.slice(0, 10)})`
        : 'Latest'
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
      remoteBuildId,
    },
  };
}

export async function triggerAppUpdateInstall(
  apkDownloadUrl: string,
  remoteBuildId?: string
): Promise<void> {
  if (remoteBuildId) {
    saveInstalledBuildId(remoteBuildId);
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
