import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  Tv,
  X,
} from 'lucide-react';
import {
  AMAZON_PRO_PRICE_LABEL,
  purchaseAmazonPro,
  restoreProAccess,
  verifyAndActivateLicenseKey,
  type LicenseConfig,
} from '../services/licenseService';

interface TrialExpiredGateProps {
  allowDismiss?: boolean;
  remainingLabel?: string;
  licenseConfig: LicenseConfig;
  onUnlocked: () => void;
  onDismiss?: () => void;
}

export function TrialExpiredGate({
  allowDismiss = false,
  remainingLabel,
  licenseConfig,
  onUnlocked,
  onDismiss,
}: TrialExpiredGateProps) {
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const checkoutBtnRef = useRef<HTMLButtonElement | null>(null);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
    licenseConfig.checkoutUrl
  )}`;
  const shortDisplayUrl = licenseConfig.checkoutUrl.replace(/^https?:\/\//i, '');
  const isAmazonBuild = import.meta.env.VITE_AMAZON_BUILD === 'true';
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (allowDismiss) {
        keyInputRef.current?.focus();
      } else {
        checkoutBtnRef.current?.focus();
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [allowDismiss]);

  useEffect(() => {
    if (!allowDismiss || !onDismiss) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !verifying) {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allowDismiss, onDismiss, verifying]);

  const handleOpenCheckout = () => {
    window.open(licenseConfig.checkoutUrl, '_blank', 'noopener,noreferrer');
  };

  const handleActivateLicense = async () => {
    if (verifying) return;
    setVerifying(true);
    setFeedback(null);
    try {
      const res = await verifyAndActivateLicenseKey(licenseKeyInput, licenseConfig);
      if (res.ok) {
        setFeedback({ type: 'success', text: res.message });
        onUnlocked();
      } else {
        setFeedback({ type: 'error', text: res.message });
      }
    } finally {
      setVerifying(false);
    }
  };
  const handleAmazonPurchase = async () => {
    if (verifying) return;
    setVerifying(true);
    setFeedback(null);
    try {
      const result = await purchaseAmazonPro();
      setFeedback({
        type: result.ok ? 'success' : 'error',
        text: result.message,
      });
      if (result.ok) {
        onUnlocked();
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleRestorePurchase = async () => {
    if (verifying) return;
    setVerifying(true);
    setFeedback(null);
    try {
      const result = await restoreProAccess();
      setFeedback({
        type: result.unlocked ? 'success' : 'error',
        text: result.message,
      });
      if (result.unlocked) {
        onUnlocked();
      }
    } finally {
      setVerifying(false);
    }
  };
  return (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center overflow-y-auto bg-[#06070A]/96 p-4 backdrop-blur-lg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-gate-title"
    >
      <div className="relative w-full max-w-2xl rounded-3xl border border-white/15 bg-[#0F121B] p-6 sm:p-8 text-slate-100 shadow-2xl space-y-6 my-auto">
        {allowDismiss && onDismiss && (
          <button
            type="button"
            disabled={verifying}
            onClick={onDismiss}
            aria-label="Close license activation dialog"
            className="!absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#171C28] text-slate-300 hover:text-white focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        {/* Header */}
        <div className="flex items-center gap-4 pr-10">
          <img
            src="./icon.png"
            alt="iMStream"
            className="h-14 w-14 rounded-2xl object-cover border border-orange-500/35 shadow-lg shrink-0"
          />
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Lock className="h-3.5 w-3.5" />
              <span>
                {allowDismiss
                  ? remainingLabel || 'Free Trial Active'
                  : '3-Day Free Trial Ended'}
              </span>
            </div>
            <h1
              id="trial-gate-title"
              className="mt-1 font-display text-xl sm:text-2xl font-bold text-white"
            >
              Unlock iMStream Lifetime — $6.99
            </h1>
          </div>
        </div>

        {/* Two-column TV & Mobile Layout: Left QR Scan for TV, Right Checkout Button + Key Activation */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-5 items-stretch">
          {/* QR Code Panel for Fire TV / Android TV */}
          {!isAmazonBuild && (
          <div className="md:col-span-2 flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0A0C12] p-4 text-center space-y-3">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
              <QrCode className="h-3.5 w-3.5" />
              <span>Scan on Phone (TV Users)</span>
            </div>
            <div className="rounded-2xl bg-white p-2.5 shadow-lg">
              <img
                src={qrCodeUrl}
                alt="QR Code to unlock iMStream Lifetime for $6.99"
                width={220}
                height={220}
                className="h-44 w-44 object-contain"
              />
            </div>
            <div className="space-y-0.5 max-w-full">
              <p className="text-[11px] text-slate-400">Or visit on any browser:</p>
              <p className="font-mono text-xs font-semibold text-white break-all px-2">
                {shortDisplayUrl}
              </p>
            </div>
          </div>
          )}

          {/* Purchase & License Activation Column */}
          <div className="md:col-span-3 flex flex-col justify-between gap-4">
            <div className="rounded-2xl border border-white/10 bg-[#0A0C12] p-4 space-y-2 text-xs sm:text-sm text-slate-300">
              <p className="font-semibold text-white">
                One-time $6.99 purchase covers up to 3 devices:
              </p>
              <ul className="space-y-1.5 text-xs text-slate-300">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>Use your single license key on phone + 2 TVs (up to 3 devices)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Tv className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>Native ExoPlayer + Built-in VLC, EPG Guide &amp; MultiView</span>
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-blue-400" />
                  <span>All 3 UI layouts + automatic playlist &amp; app updates</span>
                </li>
              </ul>
            </div>

            {/* Mobile / Tablet Browser Checkout Button */}
            {!isAmazonBuild && (
            <button
              ref={checkoutBtnRef}
              type="button"
              onClick={handleOpenCheckout}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition-all hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0F121B]"
            >
              <ExternalLink className="h-4 w-4" />
              <span>Open Checkout in Browser</span>
            </button>
            )}
            <div className="space-y-2">
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleAmazonPurchase()}
                className="w-full min-h-[44px] rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
              >
                Unlock Pro ({AMAZON_PRO_PRICE_LABEL})
              </button>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleRestorePurchase()}
                className="w-full min-h-[40px] rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
              >
                Restore Purchase
              </button>
            </div>
            {/* D-Pad Friendly License Key Input + Activate Button */}
            <div className="rounded-2xl border border-white/10 bg-[#0A0D14] p-4 space-y-2.5">
              <label
                htmlFor="imstream-license-key-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-200"
              >
                <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                <span>Already purchased? Enter License Key</span>
              </label>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={keyInputRef}
                  id="imstream-license-key-input"
                  type="text"
                  value={licenseKeyInput}
                  onChange={(e) => setLicenseKeyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleActivateLicense();
                    }
                  }}
                  placeholder="Enter your license key..."
                  className="flex-1 min-h-[46px] rounded-xl border border-white/15 bg-[#131722] px-3.5 font-mono text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleActivateLicense()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs sm:text-sm font-bold text-white transition-colors hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0A0D14] disabled:opacity-60 whitespace-nowrap"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <span>Activate License</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium ${
              feedback.type === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>
    </div>
  );
}
