import { ClipboardList, Flag, Flame, Home, Megaphone, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { REWARD_AD_COINS } from '../game/CloudSync';
import type { AchievementDefinition, DailyMissionItem, RunSummary } from '../game/types';
import { AdBannerSlot } from './AdBannerSlot';
import { CoinSvg, TrophySvg } from './GameIcons';

interface GameOverModalProps {
  summary: RunSummary;
  runRank: number | null;
  newlyUnlocked: AchievementDefinition[];
  milestoneBonusCoins: number;
  newlyCompletedMissions: DailyMissionItem[];
  claimableMissionCount: number;
  claimableMissionCoins: number;
  rewardAdsRemaining?: number;
  onPlayAgain: () => void;
  onOpenMissions: () => void;
  onOpenLeaderboard: (tab?: 'runs' | 'milestones') => void;
  onOpenRewardAd?: () => void;
  onHome: () => void;
}

export function GameOverModal({
  summary,
  runRank,
  newlyUnlocked,
  milestoneBonusCoins,
  newlyCompletedMissions,
  claimableMissionCount,
  claimableMissionCoins,
  rewardAdsRemaining = 0,
  onPlayAgain,
  onOpenMissions,
  onOpenLeaderboard,
  onOpenRewardAd,
  onHome,
}: GameOverModalProps) {
  const showMissionCallout = newlyCompletedMissions.length > 0 || claimableMissionCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
      className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#090D1A]/76 p-4"
    >
      <div className="animate-pop-in my-auto w-full max-w-sm rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-5 shadow-[0_10px_0_#0B1020]">
        <div className="text-center">
          <div className="text-xs font-extrabold tracking-widest text-[#FB7185] uppercase">
            {summary.cause === 'caught' ? 'Caught by Guard' : 'Run Ended'}
          </div>
          <h2
            id="gameover-title"
            className="font-display mt-1 text-3xl font-extrabold tracking-wide text-white"
          >
            GAME OVER
          </h2>
        </div>

        {/* Score, Level Reached & Best Score */}
        <div className="mt-5 rounded-2xl border-2 border-[#2A385C] bg-[#10172B] p-4 text-center">
          <div className="text-xs font-bold tracking-wider text-slate-400 uppercase">Final Score</div>
          <div
            data-testid="gameover-score"
            className="font-display mt-0.5 text-4xl font-extrabold text-white tabular-nums"
          >
            {summary.score.toLocaleString()}
          </div>

          <div className="mt-2 flex items-center justify-center gap-1.5 text-xs font-bold text-[#38BDF8]">
            <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              LV {summary.levelReached} · {summary.levelName} ({summary.distance.toLocaleString()}m)
            </span>
          </div>

          {(summary.maxJumpStreak ?? 0) >= 2 && (
            <div className="mt-1.5 flex items-center justify-center gap-1.5 text-xs font-extrabold text-[#FACC15]">
              <Flame className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
              <span>Best Jump Streak: {summary.maxJumpStreak}x</span>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 border-t border-slate-800 pt-3">
            <div className="flex items-center gap-1.5">
              <TrophySvg className="h-5 w-5 shrink-0" />
              <span className="text-sm font-semibold text-slate-300">
                Best:{' '}
                <strong className="font-display text-base text-white tabular-nums">
                  {summary.bestScore.toLocaleString()}
                </strong>
              </span>
            </div>
            {runRank !== null && (
              <span className="font-mono text-xs font-extrabold text-[#FACC15] uppercase">
                · Rank #{runRank}
              </span>
            )}
            {summary.isNewBest && (
              <span className="font-display text-xs font-extrabold text-[#4ADE80] uppercase">
                · New Best
              </span>
            )}
          </div>
        </div>

        {/* Coins collected in this run */}
        <div className="mt-3 flex items-center justify-between rounded-2xl border-2 border-[#2A385C] bg-[#10172B] px-4 py-3">
          <span className="text-sm font-semibold text-slate-300">Coins Collected</span>
          <div className="flex items-center gap-1.5">
            <CoinSvg className="h-5 w-5" />
            <span className="font-display text-xl font-extrabold text-[#FACC15] tabular-nums">
              +{summary.coinsCollected}
            </span>
          </div>
        </div>

        {/* Daily Missions Reward Callout */}
        {showMissionCallout && (
          <button
            type="button"
            data-testid="gameover-missions-callout"
            onClick={onOpenMissions}
            className="mt-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border-2 border-[#FACC15]/80 bg-[#252219] px-4 py-2.5 text-left transition-colors hover:bg-[#312C1F]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <ClipboardList className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
              <span className="text-xs font-bold text-[#FEF9C3] truncate">
                {newlyCompletedMissions.length === 1
                  ? `Mission Done: ${newlyCompletedMissions[0].title}`
                  : newlyCompletedMissions.length > 1
                    ? `${newlyCompletedMissions.length} Daily Missions Done!`
                    : `${claimableMissionCount} Daily ${claimableMissionCount === 1 ? 'Reward' : 'Rewards'} Ready`}
              </span>
            </div>
            <span className="font-mono text-xs font-extrabold text-[#FACC15] tabular-nums whitespace-nowrap">
              {claimableMissionCoins > 0 ? `Claim +${claimableMissionCoins}` : 'View'}
            </span>
          </button>
        )}

        {/* Newly unlocked milestone callout */}
        {newlyUnlocked.length > 0 && (
          <button
            type="button"
            onClick={() => onOpenLeaderboard('milestones')}
            className="mt-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border-2 border-[#22C55E]/70 bg-[#13262E] px-4 py-2.5 text-left transition-colors hover:bg-[#19353F]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              <span className="text-xs font-bold text-[#ECFDF5] truncate">
                {newlyUnlocked.length === 1
                  ? `Milestone: ${newlyUnlocked[0].title}`
                  : `${newlyUnlocked.length} Milestones Unlocked!`}
              </span>
            </div>
            <span className="font-mono text-xs font-extrabold text-[#FACC15] tabular-nums whitespace-nowrap">
              {milestoneBonusCoins > 0 ? `+${milestoneBonusCoins} Coins` : 'View'}
            </span>
          </button>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onPlayAgain();
            }}
            className="font-display flex min-h-[54px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-5 py-3 text-xl font-extrabold text-[#052E16] shadow-[0_5px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
          >
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
            <span>Play Again</span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onOpenMissions}
              className="font-display relative flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#263252] px-2 py-2.5 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#324169] active:translate-y-0.5 whitespace-nowrap"
            >
              <ClipboardList className="h-4 w-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
              <span>Missions</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenLeaderboard('runs')}
              className="font-display flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#263252] px-2 py-2.5 text-xs sm:text-sm font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#324169] active:translate-y-0.5 whitespace-nowrap"
            >
              <Trophy className="h-4 w-4 text-[#FACC15] shrink-0" aria-hidden="true" />
              <span>Scores</span>
            </button>

            <button
              type="button"
              onClick={onHome}
              className="font-display flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#263252] px-2 py-2.5 text-xs sm:text-sm font-bold text-slate-100 shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#324169] active:translate-y-0.5 whitespace-nowrap"
            >
              <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Home</span>
            </button>
          </div>

          {onOpenRewardAd && rewardAdsRemaining > 0 && (
            <button
              type="button"
              onClick={onOpenRewardAd}
              className="font-display flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#FACC15] px-4 py-2 text-xs sm:text-sm font-extrabold text-[#0F172A] shadow-[0_4px_0_#0F172A] transition-transform hover:bg-[#FDE047] active:translate-y-0.5 whitespace-nowrap"
            >
              <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Watch Sponsor Break · +{REWARD_AD_COINS} Coins</span>
            </button>
          )}
        </div>

        <div className="mt-3">
          <AdBannerSlot placement="gameover_banner" compact />
        </div>
      </div>
    </div>
  );
}
