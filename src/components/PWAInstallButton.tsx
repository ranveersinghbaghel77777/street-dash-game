import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => void handleClick()}
        aria-label="Install Street Dash Web App"
        className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#27365E] active:translate-y-0.5 whitespace-nowrap ${
          compact ? 'min-h-[40px] px-3 py-1.5 text-xs font-extrabold' : 'min-h-[44px] px-4 py-2 text-sm font-bold'
        }`}
      >
        <Download className="h-4 w-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
        <span>{isIOS ? 'Add to Home' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D1A]/82 p-4"
        >
          <div className="animate-pop-in w-full max-w-sm rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-5 text-white shadow-[0_10px_0_#0B1020]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-[#38BDF8]" aria-hidden="true" />
                <h3 id="pwa-guide-title" className="font-display text-lg font-extrabold">
                  Install Street Dash
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowGuide(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-[#263252] text-white hover:bg-[#334470]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Play fullscreen directly from your phone or computer home screen—no Play Store download required!
            </p>

            {isIOS ? (
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs text-slate-200">
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch Street Dash like a native app.
                </li>
              </ol>
            ) : (
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs text-slate-200">
                <li>
                  Open the browser menu (<strong>⋮</strong>) or address bar install icon.
                </li>
                <li>
                  Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="font-display mt-4 flex min-h-[42px] w-full cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#22C55E] text-sm font-extrabold text-[#052E16] shadow-[0_3px_0_#0F172A] hover:bg-[#4ADE80]"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border-2 border-[#0F172A] bg-[#B45309] px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_4px_0_#0F172A]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Offline Mode — Progress will sync when reconnected</span>
    </div>
  );
}
