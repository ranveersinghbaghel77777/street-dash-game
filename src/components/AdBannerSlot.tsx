import { CheckCircle2, Megaphone, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MAX_REWARD_ADS_PER_DAY, REWARD_AD_COINS } from '../game/CloudSync';
import { CoinSvg } from './GameIcons';

const ADSENSE_CLIENT_ID = (import.meta.env.VITE_ADSENSE_CLIENT_ID as string | undefined)?.trim() || '';
const ADSENSE_SLOT_BANNER =
  (import.meta.env.VITE_ADSENSE_SLOT_BANNER as string | undefined)?.trim() || '';
const ADSENSE_SLOT_REWARD =
  (import.meta.env.VITE_ADSENSE_SLOT_REWARD as string | undefined)?.trim() || '';

let adsenseScriptInjected = false;

function ensureAdSenseScriptLoaded(clientId: string) {
  if (!clientId || !/^ca-pub-\d{10,20}$/.test(clientId)) return;
  if (adsenseScriptInjected || typeof document === 'undefined') return;
  if (document.querySelector('script[data-streetdash-adsense="true"]')) {
    adsenseScriptInjected = true;
    return;
  }
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
  script.crossOrigin = 'anonymous';
  script.dataset.streetdashAdsense = 'true';
  document.head.appendChild(script);
  adsenseScriptInjected = true;
}

export function isAdSenseConfigured(): boolean {
  return /^ca-pub-\d{10,20}$/.test(ADSENSE_CLIENT_ID);
}

interface AdBannerSlotProps {
  placement: 'portal_footer' | 'gameover_banner' | 'shop_banner';
  compact?: boolean;
}

export function AdBannerSlot({ placement, compact = false }: AdBannerSlotProps) {
  const insRef = useRef<HTMLModElement | null>(null);
  const configured = isAdSenseConfigured() && Boolean(ADSENSE_SLOT_BANNER);

  useEffect(() => {
    if (!configured) return;
    ensureAdSenseScriptLoaded(ADSENSE_CLIENT_ID);
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      w.adsbygoogle = w.adsbygoogle || [];
      w.adsbygoogle.push({});
    } catch {
      // AdSense script still initializing or blocked by ad blocker
    }
  }, [configured, placement]);

  if (configured) {
    return (
      <div
        data-testid={`ad-slot-${placement}`}
        aria-label="Sponsored advertisement"
        className="w-full overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0D1426]/90 px-2 py-1.5 text-center"
      >
        <div className="mb-0.5 text-[9px] font-bold tracking-widest text-slate-400 uppercase">
          Advertisement
        </div>
        <ins
          ref={insRef}
          className="adsbygoogle block"
          style={{ display: 'block', minHeight: compact ? '52px' : '64px' }}
          data-ad-client={ADSENSE_CLIENT_ID}
          data-ad-slot={ADSENSE_SLOT_BANNER}
          data-ad-format="horizontal"
          data-full-width-responsive="true"
        />
      </div>
    );
  }

  return (
    <div
      data-testid={`ad-slot-${placement}`}
      aria-label="Sponsored banner area"
      className={`flex w-full items-center justify-between gap-2.5 rounded-2xl border border-[#253358] bg-[#10172B]/92 text-left ${
        compact ? 'px-3 py-2' : 'px-4 py-2.5'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#1B2542]">
          <Megaphone className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-extrabold tracking-wider text-slate-400 uppercase">
            Sponsored Slot · Google AdSense Ready
          </div>
          <div className="text-xs font-semibold text-slate-200 truncate">
            Connect your AdSense Publisher ID to display live revenue ads here
          </div>
        </div>
      </div>
      <span className="shrink-0 rounded-lg border border-slate-700 bg-[#090D1A] px-2 py-1 font-mono text-[10px] font-bold text-[#FACC15] uppercase">
        Ad
      </span>
    </div>
  );
}

interface RewardedAdModalProps {
  claimsToday: number;
  onClaimReward: () => void;
  onClose: () => void;
}

export function RewardedAdModal({
  claimsToday,
  onClaimReward,
  onClose,
}: RewardedAdModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(5);
  const [claimed, setClaimed] = useState(false);
  const insRef = useRef<HTMLModElement | null>(null);
  const configured = isAdSenseConfigured() && Boolean(ADSENSE_SLOT_REWARD || ADSENSE_SLOT_BANNER);
  const remainingToday = Math.max(0, MAX_REWARD_ADS_PER_DAY - claimsToday);

  useEffect(() => {
    if (configured) {
      ensureAdSenseScriptLoaded(ADSENSE_CLIENT_ID);
      try {
        const w = window as unknown as { adsbygoogle?: unknown[] };
        w.adsbygoogle = w.adsbygoogle || [];
        w.adsbygoogle.push({});
      } catch {
        // Ignore if ad blocker active
      }
    }
  }, [configured]);

  useEffect(() => {
    if (remainingToday <= 0 || claimed || secondsLeft <= 0) return;
    const timer = window.setTimeout(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [secondsLeft, claimed, remainingToday]);

  const handleCollect = () => {
    if (secondsLeft > 0 || claimed || remainingToday <= 0) return;
    setClaimed(true);
    onClaimReward();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reward-ad-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#090D1A]/88 p-4"
    >
      <div className="animate-pop-in w-full max-w-md rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-5 text-white shadow-[0_10px_0_#0B1020]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#FACC15]" aria-hidden="true" />
            <h2 id="reward-ad-title" className="font-display text-lg font-extrabold">
              Sponsor Bonus Coins
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close sponsor bonus"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white hover:bg-[#334470]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1.5 text-xs font-semibold text-slate-300 tabular-nums">
          Watch this short sponsor break to earn +{REWARD_AD_COINS} coins ({remainingToday} left today)
        </p>

        {/* Ad Display Container */}
        <div className="mt-4 flex min-h-[150px] flex-col items-center justify-center rounded-2xl border-2 border-[#253358] bg-[#0E1529] p-4 text-center">
          {configured ? (
            <ins
              ref={insRef}
              className="adsbygoogle block w-full"
              style={{ display: 'block', minHeight: '120px' }}
              data-ad-client={ADSENSE_CLIENT_ID}
              data-ad-slot={ADSENSE_SLOT_REWARD || ADSENSE_SLOT_BANNER}
              data-ad-format="rectangle"
            />
          ) : (
            <>
              <Megaphone className="h-9 w-9 text-[#FACC15]" aria-hidden="true" />
              <div className="font-display mt-2 text-base font-extrabold text-white">
                Support Street Dash Web Arcade
              </div>
              <p className="mt-1 text-xs text-slate-300">
                100% free to play in your browser—sponsored breaks keep the tracks &amp; servers running!
              </p>
            </>
          )}
        </div>

        <div className="mt-4">
          {remainingToday <= 0 ? (
            <div className="rounded-xl border border-slate-700 bg-[#10172B] px-4 py-3 text-center text-xs font-bold text-slate-300">
              Daily bonus limit reached ({MAX_REWARD_ADS_PER_DAY}/{MAX_REWARD_ADS_PER_DAY}). Come back tomorrow!
            </div>
          ) : claimed ? (
            <button
              type="button"
              onClick={onClose}
              className="font-display flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-4 py-2 text-base font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] hover:bg-[#4ADE80]"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>+{REWARD_AD_COINS} Coins Collected! Continue</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={secondsLeft > 0}
              onClick={handleCollect}
              className={`font-display flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] px-4 py-2 text-base font-extrabold tabular-nums transition-transform ${
                secondsLeft > 0
                  ? 'cursor-not-allowed bg-[#1E293B] text-slate-400'
                  : 'cursor-pointer bg-[#FACC15] text-[#0F172A] shadow-[0_4px_0_#0F172A] hover:bg-[#FDE047] active:translate-y-0.5'
              }`}
            >
              <CoinSvg className="h-5 w-5 shrink-0" />
              <span>
                {secondsLeft > 0
                  ? `Reward ready in ${secondsLeft}s...`
                  : `Claim +${REWARD_AD_COINS} Bonus Coins`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
