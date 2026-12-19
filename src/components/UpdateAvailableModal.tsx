import { useEffect, useRef } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { AppReleaseUpdate } from '../services/updaterService';

interface UpdateAvailableModalProps {
  update: AppReleaseUpdate;
  isDownloading: boolean;
  errorMessage?: string | null;
  onInstallUpdate: () => void;
  onLater: () => void;
}

export function UpdateAvailableModal({
  update,
  isDownloading,
  errorMessage,
  onInstallUpdate,
  onLater,
}: UpdateAvailableModalProps) {
  const installBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      installBtnRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDownloading) {
        e.preventDefault();
        onLater();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDownloading, onLater]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDownloading) {
          onLater();
        }
      }}
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-available-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-[#10131C] text-slate-100 shadow-2xl">
        <div className="flex items-start gap-3.5 border-b border-white/10 bg-[#151925] px-6 py-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="update-available-title"
              className="font-display text-lg sm:text-xl font-bold text-white"
            >
              Update Available ({update.titleLabel})
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              A new UI update of iMStream is ready to apply instantly inside the app.
            </p>
          </div>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Release Notes
            </p>
            <div className="max-h-56 overflow-y-auto rounded-2xl border border-white/10 bg-[#0B0D14] p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
              {update.releaseNotes}
            </div>
          </div>

          {errorMessage && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
              {errorMessage}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-1">
            <button
              type="button"
              tabIndex={0}
              disabled={isDownloading}
              onClick={onLater}
              className="min-h-[46px] rounded-xl border border-white/15 bg-[#181C28] px-5 py-2.5 text-sm font-semibold text-slate-200 transition-all hover:bg-[#22283A] focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-[#10131C] disabled:opacity-50"
            >
              Later
            </button>
            <button
              ref={installBtnRef}
              type="button"
              tabIndex={0}
              disabled={isDownloading}
              onClick={onInstallUpdate}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#10131C] disabled:opacity-80"
            >
              {isDownloading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Reloading...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Reload &amp; Apply Now</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
