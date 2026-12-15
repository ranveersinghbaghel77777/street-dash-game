import {
  CheckCircle2,
  Clock,
  Flame,
  Gift,
  Lock,
  Play,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { drawRunnerCharacter } from '../game/CharacterRenderer';
import { formatResetCountdown, getMsUntilNextDay } from '../game/DailyMissions';
import {
  getLoginStreakView,
  type LoginStreakClaimResult,
  type LoginStreakDayView,
} from '../game/LoginStreak';
import { RunnerAnimator } from '../game/RunnerRig';
import type { LoginStreakState, RunnerSkin, SkinRarity } from '../game/types';
import { CoinSvg } from './GameIcons';

interface LoginStreakModalProps {
  loginStreak: LoginStreakState | undefined;
  ownedSkins: string[];
  selectedSkinId: string;
  totalCoins: number;
  recentClaim: LoginStreakClaimResult | null;
  onClaimToday: () => void;
  onEquipSkin: (skinId: string) => void;
  onStartRun?: () => void;
  onClose: () => void;
}

function getRarityTextClass(rarity?: SkinRarity): string {
  switch (rarity) {
    case 'mythic':
      return 'text-[#34D399]';
    case 'epic':
      return 'text-[#C084FC]';
    case 'rare':
      return 'text-[#FB7185]';
    default:
      return 'text-[#38BDF8]';
  }
}

function getRarityLabel(rarity?: SkinRarity): string {
  switch (rarity) {
    case 'mythic':
      return 'Mythic Skin';
    case 'epic':
      return 'Epic Skin';
    case 'rare':
      return 'Rare Skin';
    default:
      return 'Hero Skin';
  }
}

/**
 * Single-frame high-DPI preview of a milestone hero skin using the exact gameplay renderer.
 */
function StreakHeroPreview({
  skin,
  size = 58,
  className,
}: {
  skin: RunnerSkin;
  size?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.max(2, Math.min(window.devicePixelRatio || 1, 3));
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const animator = new RunnerAnimator();
    const rig = animator.update({
      dt: 0.016,
      speed: 0,
      playerX: 0,
      playerY: 0,
      playerVy: 0,
      supportY: 0,
      isJumping: false,
      isSliding: false,
      slideTimer: 0,
      isSwitchingLanes: false,
      laneStartX: 0,
      laneTargetX: 0,
      laneSwitchElapsed: 1,
      stumbleWobbleTimer: 0,
      isJetpackFlying: false,
      isIdle: true,
      isDying: false,
      isPaused: false,
    });

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    ctx.fillStyle = '#090D1A';
    ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.88, size * 0.34, size * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = skin.hoodieAccent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawRunnerCharacter(ctx, {
      x: size * 0.5,
      y: size * 0.86,
      groundY: size * 0.87,
      scale: size * 0.36,
      skin,
      pose: 'idle',
      animTime: 0.35,
      rig,
      facingFront: true,
    });

    ctx.restore();
  }, [skin, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={className ? undefined : { width: size, height: size }}
      className={className ? `shrink-0 ${className}` : 'shrink-0'}
      aria-hidden="true"
    />
  );
}

function DayCard({ dayView }: { dayView: LoginStreakDayView }) {
  const { reward, skin, skinAlreadyOwned, status, isNextUpcoming } = dayView;
  const isClaimable = status === 'claimable';
  const isClaimed = status === 'claimed';

  return (
    <div
      data-testid={`streak-day-${reward.day}`}
      data-streak-status={status}
      className={`relative flex flex-col justify-between rounded-2xl border-2 p-3 transition-colors ${
        isClaimable
          ? 'border-[#FACC15] bg-[#242318] shadow-[0_3px_0_#0B1020]'
          : isClaimed
            ? 'border-[#22C55E]/70 bg-[#13262E]'
            : isNextUpcoming
              ? 'border-[#38BDF8]/70 bg-[#14203B]'
              : 'border-[#253358] bg-[#10172B]'
      }`}
    >
      {/* Top Row: Day Number + Status */}
      <div className="flex items-center justify-between gap-1">
        <span
          className={`font-display text-xs font-extrabold uppercase tracking-wider ${
            isClaimable
              ? 'text-[#FACC15]'
              : isClaimed
                ? 'text-[#86EFAC]'
                : isNextUpcoming
                  ? 'text-[#38BDF8]'
                  : 'text-slate-400'
          }`}
        >
          Day {reward.day}
        </span>

        {isClaimed ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-label="Claimed" />
        ) : isClaimable ? (
          <span className="font-mono text-[10px] font-extrabold tracking-wider text-[#FACC15] uppercase">
            Today
          </span>
        ) : isNextUpcoming ? (
          <span className="font-mono text-[10px] font-bold tracking-wider text-[#38BDF8] uppercase">
            Next
          </span>
        ) : (
          <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
        )}
      </div>

      {/* Reward Body */}
      {skin ? (
        <div className="mt-1.5 flex items-center gap-1.5 sm:gap-2">
          <StreakHeroPreview skin={skin} size={56} className="h-11 w-11 sm:h-14 sm:w-14" />
          <div className="min-w-0 flex-1">
            <div className={`text-[10px] font-extrabold tracking-wider uppercase ${getRarityTextClass(reward.rarity)}`}>
              {getRarityLabel(reward.rarity)}
            </div>
            <div className="font-display text-xs sm:text-sm font-extrabold leading-tight text-white">
              {skin.name}
            </div>
            <div className="mt-1 flex items-center gap-1 font-mono text-xs font-extrabold text-[#FACC15] tabular-nums">
              <CoinSvg className="h-3.5 w-3.5 shrink-0" />
              <span>
                +{skinAlreadyOwned && !isClaimed
                  ? (reward.coins + (reward.duplicateSkinCoins ?? 0)).toLocaleString()
                  : reward.coins.toLocaleString()}
              </span>
            </div>
            {skinAlreadyOwned && !isClaimed && (
              <div className="text-[10px] font-semibold text-slate-300 leading-tight">
                Owned bonus
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="my-2 flex flex-col items-start gap-1">
          <div className="flex items-center gap-1.5 font-display text-lg font-extrabold text-[#FACC15] tabular-nums leading-none">
            <CoinSvg className="h-5 w-5 shrink-0" />
            <span>+{reward.coins.toLocaleString()}</span>
          </div>
          {reward.hoverboards > 0 ? (
            <div className="flex items-center gap-1 text-xs font-bold text-[#38BDF8] tabular-nums">
              <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                +{reward.hoverboards} {reward.hoverboards === 1 ? 'Hoverboard' : 'Hoverboards'}
              </span>
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-300">{reward.title}</div>
          )}
        </div>
      )}
    </div>
  );
}

export function LoginStreakModal({
  loginStreak,
  ownedSkins,
  selectedSkinId,
  totalCoins,
  recentClaim,
  onClaimToday,
  onEquipSkin,
  onStartRun,
  onClose,
}: LoginStreakModalProps) {
  const [countdownLabel, setCountdownLabel] = useState<string>(() =>
    formatResetCountdown(getMsUntilNextDay())
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownLabel(formatResetCountdown(getMsUntilNextDay()));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const view = getLoginStreakView(loginStreak, ownedSkins);
  const regularDays = view.days.slice(0, 6);
  const jackpotDay = view.days[6];
  const activeReward =
    view.activeClaimDay !== null ? view.days[view.activeClaimDay - 1] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-streak-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/82 p-3 sm:p-5"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_10px_0_#0B1020]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 border-b-2 border-[#0F172A] bg-[#10172B] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#2D1B14] shadow-[0_3px_0_#0B1020]">
              <Flame className="h-5 w-5 sm:h-6 sm:w-6 text-[#FB923C]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="login-streak-title"
                className="font-display text-[15px] sm:text-2xl font-extrabold tracking-tight sm:tracking-wide text-white truncate"
              >
                DAILY LOGIN STREAK
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-semibold text-slate-300 tabular-nums">
                <span data-testid="streak-current-count" className="font-bold text-[#FB923C] whitespace-nowrap">
                  {view.effectiveCurrentStreak} Day Streak
                </span>
                <span className="whitespace-nowrap">Best: {view.longestStreak}d</span>
                <span className="inline-flex items-center gap-1 text-[#38BDF8] whitespace-nowrap">
                  <Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" aria-hidden="true" />
                  <span>Next in {countdownLabel}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              data-testid="streak-coin-balance"
              className="flex items-center gap-1 rounded-xl border-2 border-[#0F172A] bg-[#1D2847] px-2 py-1.5 sm:px-2.5"
            >
              <CoinSvg className="h-4 w-4 shrink-0" />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#FACC15] tabular-nums">
                {totalCoins.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              aria-label="Close daily login streak"
              onClick={onClose}
              className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          {/* Claim Success Banner */}
          {recentClaim && recentClaim.claimed && recentClaim.reward && (
            <div
              data-testid="streak-claim-banner"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-2 border-[#22C55E]/80 bg-[#132B2E] px-4 py-3 text-sm font-bold text-[#ECFDF5]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
                <span>
                  Day {recentClaim.dayNumber} claimed! +{recentClaim.coinsGranted.toLocaleString()} Coins
                  {recentClaim.hoverboardsGranted > 0
                    ? ` · +${recentClaim.hoverboardsGranted} ${recentClaim.hoverboardsGranted === 1 ? 'Hoverboard' : 'Hoverboards'}`
                    : ''}
                  {recentClaim.unlockedSkin
                    ? ` · Unlocked ${recentClaim.unlockedSkin.name}!`
                    : recentClaim.wasDuplicateSkin
                      ? ` (includes +${recentClaim.duplicateSkinBonusCoins.toLocaleString()} owned-skin bonus)`
                      : ''}
                  {recentClaim.milestoneBonusCoins > 0
                    ? ` · +${recentClaim.milestoneBonusCoins.toLocaleString()} milestone bonus`
                    : ''}
                </span>
              </div>

              {recentClaim.unlockedSkin && selectedSkinId !== recentClaim.unlockedSkin.id && (
                <button
                  type="button"
                  onClick={() => onEquipSkin(recentClaim.unlockedSkin!.id)}
                  className="font-display min-h-[36px] shrink-0 cursor-pointer rounded-xl border-2 border-[#0F172A] bg-[#22C55E] px-3 py-1 text-xs font-extrabold text-[#052E16] shadow-[0_3px_0_#0F172A] transition-transform hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
                >
                  Equip {recentClaim.unlockedSkin.name}
                </button>
              )}
            </div>
          )}

          {/* Friendly Missed-Day Reset Notice */}
          {view.streakBroken && view.canClaimToday && !recentClaim?.claimed && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#FB923C]/50 bg-[#251A17] px-3.5 py-2 text-xs font-semibold text-[#FED7AA]">
              <Flame className="h-4 w-4 shrink-0 text-[#FB923C]" aria-hidden="true" />
              <span>
                Your {view.previousBrokenStreak}-day streak reset after a missed day. Claim Day 1 to start a new run!
              </span>
            </div>
          )}

          {/* Subtitle explaining consecutive play bonuses */}
          <p className="text-xs sm:text-sm font-medium text-slate-300">
            Play every day to grow your streak for larger coin drops, hoverboards, and rare hero skins on Days 3, 5, and 7.
          </p>

          {/* Days 1-6 Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {regularDays.map((dayView) => (
              <DayCard key={dayView.reward.day} dayView={dayView} />
            ))}
          </div>

          {/* Day 7 Mythic Grand Jackpot Spotlight Card */}
          {jackpotDay && (
            <div
              data-testid="streak-day-7"
              data-streak-status={jackpotDay.status}
              className={`rounded-2xl border-2 p-3.5 sm:p-4 transition-colors ${
                jackpotDay.status === 'claimable'
                  ? 'border-[#FACC15] bg-[#242318] shadow-[0_4px_0_#0B1020]'
                  : jackpotDay.status === 'claimed'
                    ? 'border-[#22C55E]/75 bg-[#13262E]'
                    : jackpotDay.isNextUpcoming
                      ? 'border-[#34D399]/75 bg-[#11262A]'
                      : 'border-[#1E4A43] bg-[#0F1E26]'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {jackpotDay.skin && <StreakHeroPreview skin={jackpotDay.skin} size={70} />}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-display text-xs font-extrabold tracking-wider text-[#34D399] uppercase">
                        Day 7 · Mythic Grand Prize
                      </span>
                      {jackpotDay.status === 'claimed' && (
                        <span className="inline-flex items-center gap-1 font-display text-xs font-extrabold text-[#4ADE80] uppercase">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Claimed</span>
                        </span>
                      )}
                      {jackpotDay.status === 'claimable' && (
                        <span className="font-mono text-[11px] font-extrabold text-[#FACC15] uppercase">
                          Ready Today
                        </span>
                      )}
                    </div>

                    <div className="font-display mt-0.5 text-lg sm:text-xl font-extrabold text-white">
                      {jackpotDay.skin ? jackpotDay.skin.name : jackpotDay.reward.title}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-extrabold tabular-nums">
                      <span className="inline-flex items-center gap-1 text-[#FACC15]">
                        <CoinSvg className="h-4 w-4 shrink-0" />
                        <span>
                          +{jackpotDay.skinAlreadyOwned && jackpotDay.status !== 'claimed'
                            ? (
                                jackpotDay.reward.coins +
                                (jackpotDay.reward.duplicateSkinCoins ?? 0)
                              ).toLocaleString()
                            : jackpotDay.reward.coins.toLocaleString()}{' '}
                          Coins
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#38BDF8]">
                        <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>+{jackpotDay.reward.hoverboards} Hoverboards</span>
                      </span>
                    </div>

                    {jackpotDay.skinAlreadyOwned && jackpotDay.status !== 'claimed' && (
                      <div className="mt-0.5 text-[11px] font-semibold text-slate-300">
                        Already owned — awards +{jackpotDay.reward.duplicateSkinCoins?.toLocaleString()} extra coins!
                      </div>
                    )}
                  </div>
                </div>

                {jackpotDay.status === 'locked' && (
                  <Lock className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="border-t-2 border-[#0F172A] bg-[#10172B] px-4 py-3.5 sm:px-5">
          {view.canClaimToday && activeReward ? (
            <button
              type="button"
              data-testid="claim-streak-button"
              onClick={onClaimToday}
              className="font-display flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#FACC15] px-5 py-2.5 text-base sm:text-lg font-extrabold text-[#0F172A] shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#FDE047] active:translate-y-0.5 whitespace-nowrap"
            >
              <Gift className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>
                Claim Day {activeReward.reward.day} Bonus
                {activeReward.skin && !activeReward.skinAlreadyOwned
                  ? ` · ${activeReward.skin.name}`
                  : ` · +${(
                      activeReward.reward.coins +
                      (activeReward.skinAlreadyOwned
                        ? (activeReward.reward.duplicateSkinCoins ?? 0)
                        : 0)
                    ).toLocaleString()} Coins`}
              </span>
            </button>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div
                data-testid="streak-claimed-status"
                className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#86EFAC]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
                <span>
                  Today&apos;s bonus claimed · Day {view.nextRewardDay} unlocks in {countdownLabel}
                </span>
              </div>

              {onStartRun && (
                <button
                  type="button"
                  onClick={onStartRun}
                  className="font-display flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-5 py-2 text-sm sm:text-base font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Play Now</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
