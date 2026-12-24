import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

export const DEFAULT_CHECKOUT_URL = 'https://ammansingh.gumroad.com/l/ktlfno?wanted=true';
export const DEFAULT_GUMROAD_PRODUCT_ID = 'RdYNSQNSLVqd9-2RgvCIwg==';
export const DEFAULT_MASTER_UNLOCK_CODE = '';

export const TRIAL_START_STORAGE_KEY = 'imstream_trial_start';
export const PRO_UNLOCKED_STORAGE_KEY = 'imstream_pro_unlocked';
export const LICENSE_KEY_STORAGE_KEY = 'imstream_license_key';
export const TRIAL_DURATION_MS = 72 * 60 * 60 * 1000; // 3 days (72 hours)
export const AMAZON_PRO_SKU = 'imstream_pro_unlock';
export const AMAZON_PRO_PRICE_LABEL = '$6.99';

interface NativeBillingPlugin {
  restorePurchases?: (options?: { sku?: string }) => Promise<{ unlocked?: boolean }>;
  purchaseEntitlement?: (options: { sku: string }) => Promise<{ unlocked?: boolean }>;
}

const NativePlayer = registerPlugin<NativeBillingPlugin>('NativePlayer');

export interface LicenseConfig {
  checkoutUrl: string;
  productId: string;
  masterUnlockCode: string;
}

export interface LicenseStatus {
  trialStartTimestamp: number;
  isProUnlocked: boolean;
  remainingMs: number;
  isTrialExpired: boolean;
  statusLabel: string;
  savedLicenseKey: string | null;
}

export function getOrInitializeTrialStart(): number {
  try {
    const raw = localStorage.getItem(TRIAL_START_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
    // Migrate legacy timestamp key if present
    const legacy = localStorage.getItem('trialStartTimestamp');
    if (legacy) {
      const parsedLegacy = Number(legacy);
      if (Number.isFinite(parsedLegacy) && parsedLegacy > 0) {
        localStorage.setItem(TRIAL_START_STORAGE_KEY, String(parsedLegacy));
        return parsedLegacy;
      }
    }
    const now = Date.now();
    localStorage.setItem(TRIAL_START_STORAGE_KEY, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

function readCookieValue(name: string): string | null {
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  if (!match) return null;
  return decodeURIComponent(match.slice(name.length + 1));
}

export function isProUnlockedOnDevice(): boolean {
  try {
    return (
      localStorage.getItem(PRO_UNLOCKED_STORAGE_KEY) === 'true' ||
      localStorage.getItem('imstream_lifetime_unlocked') === 'true' ||
      readCookieValue(PRO_UNLOCKED_STORAGE_KEY) === 'true'
    );
  } catch {
    return false;
  }
}

export function getSavedLicenseKey(): string | null {
  try {
    return (
      localStorage.getItem(LICENSE_KEY_STORAGE_KEY) ||
      readCookieValue(LICENSE_KEY_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function setProUnlocked(licenseKey?: string): void {
  try {
    localStorage.setItem(PRO_UNLOCKED_STORAGE_KEY, 'true');
    document.cookie = `${PRO_UNLOCKED_STORAGE_KEY}=true; max-age=315360000; path=/`;
    if (licenseKey) {
      localStorage.setItem(LICENSE_KEY_STORAGE_KEY, licenseKey);
      document.cookie = `${LICENSE_KEY_STORAGE_KEY}=${encodeURIComponent(licenseKey)}; max-age=315360000; path=/`;
    }
  } catch {
    // Ignore storage quota failure
  }
}

export function formatTrialRemaining(remainingMs: number): string {
  if (remainingMs <= 0) {
    return 'Free Trial Expired';
  }
  const totalMinutes = Math.max(1, Math.floor(remainingMs / (60 * 1000)));
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  return `Free Trial Active (${days} ${days === 1 ? 'day' : 'days'}, ${hours} ${
    hours === 1 ? 'hour' : 'hours'
  } remaining)`;
}

export function getLicenseStatus(now = Date.now()): LicenseStatus {
  const trialStartTimestamp = getOrInitializeTrialStart();
  const isProUnlocked = isProUnlockedOnDevice();
  const remainingMs = Math.max(0, trialStartTimestamp + TRIAL_DURATION_MS - now);
  const isTrialExpired = !isProUnlocked && remainingMs <= 0;
  const statusLabel = isProUnlocked
    ? 'Lifetime Pro Unlocked'
    : formatTrialRemaining(remainingMs);

  return {
    trialStartTimestamp,
    isProUnlocked,
    remainingMs,
    isTrialExpired,
    statusLabel,
    savedLicenseKey: getSavedLicenseKey(),
  };
}

interface GumroadVerifyResponse {
  success?: boolean;
  uses?: number;
  message?: string;
}

async function verifyGumroadLicenseRequest(
  productId: string,
  licenseKey: string
): Promise<GumroadVerifyResponse> {
  const endpoint = 'https://api.gumroad.com/v2/licenses/verify';
  const formBody = `product_id=${encodeURIComponent(
    productId
  )}&license_key=${encodeURIComponent(licenseKey.trim())}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formBody,
    });
    const data = (await response.json()) as GumroadVerifyResponse;
    return data;
  } catch (err) {
    if (Capacitor.isNativePlatform()) {
      const nativeRes = await CapacitorHttp.post({
        url: endpoint,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        data: formBody,
      });
      if (nativeRes.data && typeof nativeRes.data === 'object') {
        return nativeRes.data as GumroadVerifyResponse;
      }
      if (typeof nativeRes.data === 'string') {
        return JSON.parse(nativeRes.data) as GumroadVerifyResponse;
      }
    }
    throw err;
  }
}

export async function verifyAndActivateLicenseKey(
  rawKey: string,
  config: LicenseConfig = {
    checkoutUrl: DEFAULT_CHECKOUT_URL,
    productId: DEFAULT_GUMROAD_PRODUCT_ID,
    masterUnlockCode: DEFAULT_MASTER_UNLOCK_CODE,
  }
): Promise<{ ok: boolean; message: string }> {
  const enteredKey = rawKey.trim();
  if (!enteredKey) {
    return { ok: false, message: 'Please enter your license key.' };
  }

  // 1. Check MASTER_UNLOCK_CODE (case-insensitive)
    const masterCode = config.masterUnlockCode.trim().toUpperCase();
    if (masterCode && enteredKey.toUpperCase() === masterCode) {
      setProUnlocked(enteredKey.toUpperCase());
      return { ok: true, message: 'Lifetime Pro Unlocked!' };
    }

  // 2. Verify with Gumroad Licenses API
  try {
    const data = await verifyGumroadLicenseRequest(config.productId, enteredKey);
    const uses = typeof data.uses === 'number' ? data.uses : Number(data.uses ?? 1);
    if (data.success === true && Number.isFinite(uses) && uses <= 3) {
      setProUnlocked(enteredKey);
      return { ok: true, message: 'Lifetime Pro Unlocked!' };
    }
    return {
      ok: false,
      message: 'Invalid license key or device limit reached',
    };
  } catch {
    return {
      ok: false,
      message: 'Unable to verify license key right now. Please check your connection and try again.',
    };
  }
}

export async function restoreProAccess(): Promise<{
  unlocked: boolean;
  message: string;
}> {
  if (isProUnlockedOnDevice()) {
    return { unlocked: true, message: 'Lifetime Pro Unlocked!' };
  }
const isFireDevice = /\bAFT[A-Z0-9]+\b|Amazon/i.test(navigator.userAgent);
if (isFireDevice && Capacitor.isNativePlatform() && typeof NativePlayer.restorePurchases === 'function') {
  try {
    const res = await NativePlayer.restorePurchases({ sku: AMAZON_PRO_SKU });
    if (res?.unlocked) {
      setProUnlocked('AMAZON-PRO-UNLOCK');
      return { unlocked: true, message: 'Lifetime Pro Unlocked!' };
    }
  } catch {
    // Ignore native billing unavailable
  }
}
  return {
    unlocked: false,
    message: 'Enter your Gumroad license key to activate this device.',
  };
}

export async function purchaseAmazonPro(): Promise<{
  ok: boolean;
  message: string;
}> {
const isFireDevice = /\bAFT[A-Z0-9]+\b|Amazon/i.test(navigator.userAgent);
if (
  !isFireDevice ||
  !Capacitor.isNativePlatform() ||
  typeof NativePlayer.purchaseEntitlement !== 'function'
) {
  return {
    ok: false,
    message: 'Use Open Checkout in Browser or enter your Gumroad license key below.',
  };
}
  try {
    const res = await NativePlayer.purchaseEntitlement({
      sku: AMAZON_PRO_SKU,
    });
    if (res?.unlocked) {
      setProUnlocked('AMAZON-PRO-UNLOCK');
      return {
        ok: true,
        message: `iMStream Pro unlocked (${AMAZON_PRO_PRICE_LABEL}).`,
      };
    }
    return {
      ok: false,
      message: 'Purchase was not completed.',
    };
  } catch {
    return {
      ok: false,
      message: 'Could not complete Amazon Appstore purchase.',
    };
  }
}
