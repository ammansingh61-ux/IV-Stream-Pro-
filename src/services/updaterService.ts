import { Capacitor, registerPlugin } from '@capacitor/core';

export const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/releases/latest';

interface NativePlayerUpdaterPlugin {
  installUpdate: (options: { url: string }) => Promise<void>;
}

const NativePlayer = registerPlugin<NativePlayerUpdaterPlugin>('NativePlayer');

export interface AppReleaseUpdate {
  version: string;
  tagName: string;
  releaseNotes: string;
  apkDownloadUrl: string;
  htmlUrl: string;
  publishedAt?: string;
}

export type UpdateCheckResult =
  | { status: 'update-available'; update: AppReleaseUpdate }
  | { status: 'up-to-date'; latestVersion: string };

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function stripLeadingV(version: string): string {
  return version.trim().replace(/^v+/i, '');
}

function parseSemverParts(version: string): {
  nums: number[];
  preRelease: string;
} {
  const cleaned = stripLeadingV(version);
  const [core, ...rest] = cleaned.split('-');
  const coreWithoutBuild = core.split('+')[0];
  const nums = coreWithoutBuild
    .split('.')
    .map((segment) => {
      const parsed = Number.parseInt(segment.replace(/[^\d]/g, ''), 10);
      return Number.isFinite(parsed) ? parsed : 0;
    });
  return {
    nums,
    preRelease: rest.join('-').split('+')[0].trim(),
  };
}

/**
 * Returns 1 if latest > current, -1 if latest < current, 0 if equal.
 */
export function compareVersions(latestVersion: string, currentVersion: string): number {
  const a = parseSemverParts(latestVersion);
  const b = parseSemverParts(currentVersion);
  const len = Math.max(a.nums.length, b.nums.length, 3);

  for (let i = 0; i < len; i += 1) {
    const numA = a.nums[i] ?? 0;
    const numB = b.nums[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }

  // Stable release beats pre-release of same numeric version
  if (!a.preRelease && b.preRelease) return 1;
  if (a.preRelease && !b.preRelease) return -1;
  if (a.preRelease && b.preRelease && a.preRelease !== b.preRelease) {
    return a.preRelease.localeCompare(b.preRelease) > 0 ? 1 : -1;
  }

  return 0;
}

export async function checkForAppUpdate(
  currentAppVersion: string
): Promise<UpdateCheckResult> {
  const response = await fetch(GITHUB_LATEST_RELEASE_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!response.ok) {
    throw new Error(`Update check failed (${response.status})`);
  }

  const data = (await response.json()) as GitHubLatestReleaseResponse;
  const rawTag = typeof data.tag_name === 'string' ? data.tag_name : '';
  const normalizedLatest = stripLeadingV(rawTag);

  if (!normalizedLatest) {
    return {
      status: 'up-to-date',
      latestVersion: stripLeadingV(currentAppVersion),
    };
  }

  if (compareVersions(normalizedLatest, currentAppVersion) <= 0) {
    return {
      status: 'up-to-date',
      latestVersion: normalizedLatest,
    };
  }

  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAsset = assets.find(
    (asset) =>
      typeof asset?.name === 'string' &&
      asset.name.toLowerCase().endsWith('.apk') &&
      typeof asset?.browser_download_url === 'string' &&
      asset.browser_download_url.length > 0
  );

  const apkDownloadUrl =
    apkAsset?.browser_download_url ||
    (typeof data.html_url === 'string' ? data.html_url : '');

  if (!apkDownloadUrl) {
    return {
      status: 'up-to-date',
      latestVersion: normalizedLatest,
    };
  }

  return {
    status: 'update-available',
    update: {
      version: normalizedLatest,
      tagName: rawTag,
      releaseNotes:
        typeof data.body === 'string' && data.body.trim().length > 0
          ? data.body.trim()
          : 'New release available with playback improvements and bug fixes.',
      apkDownloadUrl,
      htmlUrl: typeof data.html_url === 'string' ? data.html_url : apkDownloadUrl,
      publishedAt: data.published_at,
    },
  };
}

export async function triggerAppUpdateInstall(apkDownloadUrl: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativePlayer.installUpdate({ url: apkDownloadUrl });
      return;
    } catch {
      // Fallback to browser download handoff if native bridge method is unavailable
      window.open(apkDownloadUrl, '_blank', 'noopener,noreferrer');
      return;
    }
  }

  window.open(apkDownloadUrl, '_blank', 'noopener,noreferrer');
}
