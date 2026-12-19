import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const GITHUB_WEB_COMMIT_URL =
  'https://api.github.com/repos/ammansingh61-ux/IV-Stream-Pro-/commits/gh-pages';
export const WEB_SHA_STORAGE_KEY = 'imstream_web_sha';
const GITHUB_REQUEST_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'iMStream-App',
};

interface NativePlayerUpdaterPlugin {
  installUpdate: (options: { url: string }) => Promise<void>;
}

// Kept intact so existing NativePlayer Capacitor plugin bridge remains registered.
export const NativePlayerUpdater = registerPlugin<NativePlayerUpdaterPlugin>('NativePlayer');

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

interface GitHubCommitResponse {
  sha?: string;
  html_url?: string;
  commit?: {
    message?: string;
    author?: { date?: string };
    committer?: { date?: string };
  };
}

export function stripLeadingV(version: string): string {
  return version.trim().replace(/^v+/i, '');
}

async function fetchLatestWebCommit(): Promise<GitHubCommitResponse | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const nativeRes = await CapacitorHttp.get({
        url: GITHUB_WEB_COMMIT_URL,
        connectTimeout: 12000,
        readTimeout: 12000,
        headers: GITHUB_REQUEST_HEADERS,
      });
      if (nativeRes.status >= 400) {
        throw new Error(`GitHub API HTTP ${nativeRes.status}`);
      }
      const parsed =
        typeof nativeRes.data === 'string'
          ? (JSON.parse(nativeRes.data) as GitHubCommitResponse)
          : (nativeRes.data as GitHubCommitResponse);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // Fall through to browser fetch fallback
    }
  }

  const res = await fetch(GITHUB_WEB_COMMIT_URL, {
    headers: GITHUB_REQUEST_HEADERS,
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  return (await res.json()) as GitHubCommitResponse;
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
  const data = await fetchLatestWebCommit();
  const latestWebSha = typeof data?.sha === 'string' ? data.sha.trim() : '';

  if (!latestWebSha) {
    return {
      status: 'up-to-date',
      latestVersion: stripLeadingV(currentAppVersion),
      message: 'You are up to date! (Latest version active)',
    };
  }

  const savedWebSha = getStoredWebSha();

  // First boot: silently register the active build SHA as up to date.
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

  const shortSha = latestWebSha.slice(0, 7);
  const publishedAt =
    data?.commit?.committer?.date || data?.commit?.author?.date || '';
  const commitMessage =
    typeof data?.commit?.message === 'string' && data.commit.message.trim().length > 0
      ? data.commit.message.trim()
      : 'A newer UI update is ready to apply instantly without downloading an APK.';

  return {
    status: 'update-available',
    update: {
      version: shortSha,
      tagName: 'gh-pages',
      titleLabel: `Build ${shortSha}`,
      releaseNotes: commitMessage,
      webSha: latestWebSha,
      htmlUrl: typeof data?.html_url === 'string' ? data.html_url : '',
      publishedAt,
    },
  };
}

export async function applyInstantWebUpdate(webSha: string): Promise<void> {
  if (webSha) {
    saveInstalledWebSha(webSha);
  }

  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const cacheKeys = await window.caches.keys();
      await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Continue reload even if cache clearing is unavailable
  }

  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
