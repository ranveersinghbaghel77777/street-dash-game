import { Globe, Lock, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { AdBannerSlot } from './AdBannerSlot';
import { PWAInstallButton } from './PWAInstallButton';

interface GoogleLoginGateProps {
  isLoadingAuth: boolean;
  isSigningIn: boolean;
  authError: string | null;
  onSignInWithGoogle: () => void;
}

export function GoogleLoginGate({
  isLoadingAuth,
  isSigningIn,
  authError,
  onSignInWithGoogle,
}: GoogleLoginGateProps) {
  return (
    <div
      data-testid="google-login-gate"
      className="fixed inset-0 z-30 flex flex-col items-center justify-between overflow-y-auto bg-[#090D1A]/78 px-4 py-5 backdrop-blur-[3px]"
    >
      {/* Top Bar: Brand Identity + Install App PWA Button */}
      <div className="flex w-full max-w-4xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 rounded-2xl border-2 border-[#0F172A] bg-[#161D33]/95 px-3.5 py-2 shadow-[0_4px_0_#0F172A]">
          <ShieldCheck className="h-5 w-5 text-[#22C55E] shrink-0" aria-hidden="true" />
          <div className="leading-tight">
            <div className="font-display text-sm font-extrabold tracking-wide text-white">
              STREET DASH
            </div>
            <div className="text-[10px] font-bold tracking-wider text-slate-300 uppercase">
              Official Web Arcade
            </div>
          </div>
        </div>

        <PWAInstallButton compact />
      </div>

      {/* Center Sign-In Card */}
      <div className="my-auto w-full max-w-md py-4">
        <div className="animate-pop-in rounded-3xl border-[3px] border-[#0F172A] bg-[#172038]/98 p-6 shadow-[0_12px_0_#0B1020]">
          <div className="text-center">
            <div className="mx-auto inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#FACC15] uppercase">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Free to Play · No App Store Needed</span>
            </div>

            <h1 className="font-display mt-1.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Sign in to Race
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Sign in with your Google (Gmail) account to play Street Dash, protect your coins &amp; rare skins in the cloud, and climb the Global Leaderboard.
            </p>
          </div>

          {/* Key Safeguards & Features */}
          <div className="mt-5 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-[#253358] bg-[#10172B] px-2 py-2.5">
              <Lock className="mx-auto h-4 w-4 text-[#22C55E]" aria-hidden="true" />
              <div className="mt-1 text-[11px] font-bold text-white">Cloud Save</div>
            </div>
            <div className="rounded-2xl border border-[#253358] bg-[#10172B] px-2 py-2.5">
              <Trophy className="mx-auto h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <div className="mt-1 text-[11px] font-bold text-white">Global Rank</div>
            </div>
            <div className="rounded-2xl border border-[#253358] bg-[#10172B] px-2 py-2.5">
              <Globe className="mx-auto h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              <div className="mt-1 text-[11px] font-bold text-white">World Tour</div>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              data-testid="auth-error-banner"
              className="mt-4 rounded-xl border border-rose-500/50 bg-rose-950/60 px-3.5 py-2.5 text-xs font-semibold text-rose-200"
            >
              {authError}
            </div>
          )}

          {/* Primary Google Sign-In CTA */}
          <button
            type="button"
            data-testid="google-signin-btn"
            disabled={isSigningIn}
            onClick={onSignInWithGoogle}
            className="font-display mt-5 flex min-h-[54px] w-full cursor-pointer items-center justify-center gap-3 rounded-2xl border-[3px] border-[#0F172A] bg-white px-5 py-3 text-base sm:text-lg font-extrabold text-[#0F172A] shadow-[0_5px_0_#0F172A] transition-transform duration-150 hover:bg-slate-100 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-65 whitespace-nowrap"
          >
            {/* Official 4-color Google G SVG */}
            <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3.02c-1.08.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.27v3.12A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.27A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.61H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4.01-3.12z"
              />
              <path
                fill="#EA4335"
                d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.12c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            <span>
              {isSigningIn
                ? 'Signing in with Google...'
                : isLoadingAuth
                  ? 'Continue with Google'
                  : 'Continue with Google'}
            </span>
          </button>

          <p className="mt-3 text-center text-[11px] text-slate-400">
            Protected by Google Authentication &amp; strict anti-tamper security rules.
          </p>
        </div>
      </div>

      {/* Bottom Non-Intrusive Web Monetization Banner Slot */}
      <div className="w-full max-w-xl">
        <AdBannerSlot placement="portal_footer" />
      </div>
    </div>
  );
}
