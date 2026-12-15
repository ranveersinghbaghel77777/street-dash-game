import {
  ClipboardList,
  Flame,
  HelpCircle,
  Inbox,
  LogOut,
  Play,
  Settings,
  ShoppingBag,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { CoinSvg, TrophySvg } from './GameIcons';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleOverlayProps {
  bestScore: number;
  totalCoins: number;
  claimableMissionsCount: number;
  canClaimLoginStreak: boolean;
  loginStreakCount: number;
  playerName: string;
  playerEmail: string;
  isOwner: boolean;
  ownerUnreadFeedbackCount: number;
  rewardAdsRemaining: number;
  onPlay: () => void;
  onOpenStreak: () => void;
  onOpenMissions: () => void;
  onOpenShop: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onOpenHowTo: () => void;
  onOpenOwnerAdmin: () => void;
  onOpenRewardAd: () => void;
  onSignOut: () => void;
}

export function TitleOverlay({
  bestScore,
  totalCoins,
  claimableMissionsCount,
  canClaimLoginStreak,
  loginStreakCount,
  playerName,
  playerEmail,
  isOwner,
  ownerUnreadFeedbackCount,
  rewardAdsRemaining,
  onPlay,
  onOpenStreak,
  onOpenMissions,
  onOpenShop,
  onOpenLeaderboard,
  onOpenSettings,
  onOpenHowTo,
  onOpenOwnerAdmin,
  onOpenRewardAd,
  onSignOut,
}: TitleOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between px-4 pt-4 pb-3 sm:px-7 sm:pt-6 sm:pb-5">
      {/* Top Safe Region: Outer-Corner Best Score & Coins + Account / Owner Bar */}
      <div className="flex flex-col gap-2">
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenLeaderboard}
            aria-label={`Open High Scores, best score ${bestScore}`}
            className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#161D33]/92 px-3.5 py-2 text-left shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#212C4D] active:translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <TrophySvg className="h-5 w-5 shrink-0" />
            <div className="leading-none">
              <div className="text-[10px] font-bold tracking-wider text-slate-300 uppercase">Best</div>
              <div className="font-display text-lg font-extrabold text-white tabular-nums">
                {bestScore.toLocaleString()}
              </div>
            </div>
          </button>

          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
            {rewardAdsRemaining > 0 && (
              <button
                type="button"
                onClick={onOpenRewardAd}
                aria-label={`Watch sponsor break for +100 free coins, ${rewardAdsRemaining} left today`}
                className="hidden sm:flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#242318]/95 px-3 py-1.5 text-xs font-extrabold text-[#FACC15] shadow-[0_4px_0_#0F172A] transition-transform hover:bg-[#312E1E] active:translate-y-0.5 whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>+100 Coins</span>
              </button>
            )}

            <div
              data-testid="title-coins"
              className="flex items-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#161D33]/92 px-3.5 py-2 shadow-[0_4px_0_#0F172A]"
            >
              <CoinSvg className="h-5 w-5 shrink-0" />
              <div className="leading-none">
                <div className="text-[10px] font-bold tracking-wider text-slate-300 uppercase">Coins</div>
                <div className="font-display text-lg font-extrabold text-[#FACC15] tabular-nums">
                  {totalCoins.toLocaleString()}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Second slim utility strip: Signed-in Gmail chip + Owner Inbox (owner only) + Install App */}
        <div className="flex w-full items-center justify-between gap-2">
          <div className="pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-xl border-2 border-[#0F172A] bg-[#10172B]/90 px-2.5 py-1 text-xs text-slate-200 shadow-[0_3px_0_#0F172A]">
            <span className="font-bold text-white truncate max-w-[130px] sm:max-w-[200px]" title={playerEmail}>
              {playerName}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out of Google account"
              title="Sign out"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {isOwner && (
              <button
                type="button"
                data-testid="owner-inbox-btn"
                onClick={onOpenOwnerAdmin}
                aria-label="Open Owner Control Center and Player Feedback Inbox"
                className="relative flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#4ADE80]/80 bg-[#122D25]/95 px-3 py-1 text-xs font-extrabold text-[#ECFDF5] shadow-[0_3px_0_#0F172A] transition-transform hover:bg-[#193F33] active:translate-y-0.5 whitespace-nowrap"
              >
                <Inbox className="h-4 w-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                <span>Owner Inbox</span>
                {ownerUnreadFeedbackCount > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#0F172A] bg-[#FACC15] px-1 font-mono text-[10px] font-extrabold text-[#0F172A] tabular-nums">
                    {ownerUnreadFeedbackCount}
                  </span>
                )}
              </button>
            )}
            <PWAInstallButton compact />
          </div>
        </div>
      </div>

      {/* Center Negative Space left open so the idling runner on the live 3-lane track shines! */}

      {/* Bottom Action Dock: Primary PLAY CTA flanked by Guide/Settings + Streak / Missions / Shop / Scores */}
      <div className="pointer-events-auto mx-auto flex w-full max-w-[388px] flex-col items-center gap-2.5">
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            aria-label="How to Play"
            onClick={onOpenHowTo}
            className="flex h-[50px] w-[46px] shrink-0 cursor-pointer items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#27365E] active:translate-y-0.5"
          >
            <HelpCircle className="h-5 w-5 text-[#38BDF8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onPlay();
            }}
            className="font-display flex min-h-[54px] flex-1 cursor-pointer items-center justify-center gap-3 rounded-2xl border-[3px] border-[#0F172A] bg-[#22C55E] px-6 py-2.5 text-2xl font-extrabold tracking-wide text-[#052E16] shadow-[0_5px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-1 active:shadow-[0_2px_0_#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
          >
            <Play className="h-6 w-6 fill-current" aria-hidden="true" />
            <span>PLAY</span>
          </button>

          <button
            type="button"
            aria-label="Settings"
            onClick={onOpenSettings}
            className="flex h-[50px] w-[46px] shrink-0 cursor-pointer items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#27365E] active:translate-y-0.5"
          >
            <Settings className="h-5 w-5 text-[#FB923C]" aria-hidden="true" />
          </button>
        </div>

        <div className="grid w-full grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={onOpenStreak}
            aria-label={
              canClaimLoginStreak
                ? `Daily Login Streak, bonus ready to claim`
                : `Daily Login Streak, ${loginStreakCount} day streak`
            }
            className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-2xl border-2 px-1.5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 active:translate-y-0.5 whitespace-nowrap ${
              canClaimLoginStreak
                ? 'border-[#FB923C] bg-[#2B2230] hover:bg-[#3A2B3D]'
                : 'border-[#0F172A] bg-[#1D2847] hover:bg-[#27365E]'
            }`}
          >
            <Flame className="h-4 w-4 text-[#FB923C] shrink-0" aria-hidden="true" />
            <span>Streak</span>
            {canClaimLoginStreak && (
              <span
                data-testid="streak-badge"
                className="absolute -top-2 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-[#0F172A] bg-[#FACC15] px-1 font-mono text-[11px] font-extrabold leading-none text-[#0F172A]"
              >
                !
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenMissions}
            aria-label={
              claimableMissionsCount > 0
                ? `Daily Missions, ${claimableMissionsCount} rewards ready to claim`
                : 'Daily Missions'
            }
            className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-2xl border-2 px-1.5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 active:translate-y-0.5 whitespace-nowrap ${
              claimableMissionsCount > 0
                ? 'border-[#FACC15] bg-[#233259] hover:bg-[#2C3F70]'
                : 'border-[#0F172A] bg-[#1D2847] hover:bg-[#27365E]'
            }`}
          >
            <ClipboardList className="h-4 w-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span>Missions</span>
            {claimableMissionsCount > 0 && (
              <span
                data-testid="missions-badge"
                className="absolute -top-2 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-[#0F172A] bg-[#FACC15] px-1 font-mono text-[11px] font-extrabold leading-none text-[#0F172A] tabular-nums"
              >
                {claimableMissionsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenShop}
            className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] px-1.5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#27365E] active:translate-y-0.5 whitespace-nowrap"
          >
            <ShoppingBag className="h-4 w-4 text-[#FACC15] shrink-0" aria-hidden="true" />
            <span>Shop</span>
          </button>

          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] px-1.5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#27365E] active:translate-y-0.5 whitespace-nowrap"
          >
            <Trophy className="h-4 w-4 text-[#FACC15] shrink-0" aria-hidden="true" />
            <span>Scores</span>
          </button>
        </div>

        <p className="text-center text-xs font-semibold tracking-wide text-white/90 hud-text-stroke-sm">
          Swipe or Arrow Keys / WASD · Space Jump · P / Esc Pause
        </p>
      </div>
    </div>
  );
}
