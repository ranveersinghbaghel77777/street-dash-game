import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Clock,
  Coins,
  Compass,
  Flame,
  Gift,
  Play,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatResetCountdown,
  getDailyMissionsSummary,
  getMsUntilNextDay,
} from '../game/DailyMissions';
import type { DailyMissionMetric, DailyMissionState } from '../game/types';
import { CoinSvg } from './GameIcons';

interface DailyMissionsModalProps {
  dailyMissions: DailyMissionState;
  totalCoins: number;
  recentClaimNote: string | null;
  onClaimMission: (missionId: string) => void;
  onClaimAllBonus: () => void;
  onStartRun?: () => void;
  onClose: () => void;
}

function MissionMetricIcon({ metric, completed }: { metric: DailyMissionMetric; completed: boolean }) {
  const color = completed ? 'text-[#4ADE80]' : 'text-[#38BDF8]';
  switch (metric) {
    case 'coins':
      return <Coins className={`h-5 w-5 ${completed ? 'text-[#4ADE80]' : 'text-[#FACC15]'}`} aria-hidden="true" />;
    case 'slides':
      return <ArrowDownToLine className={`h-5 w-5 ${color}`} aria-hidden="true" />;
    case 'jumps':
      return <ArrowUp className={`h-5 w-5 ${color}`} aria-hidden="true" />;
    case 'lane_switches':
      return <ArrowLeftRight className={`h-5 w-5 ${color}`} aria-hidden="true" />;
    case 'power_ups':
      return <Zap className={`h-5 w-5 ${completed ? 'text-[#4ADE80]' : 'text-[#FB923C]'}`} aria-hidden="true" />;
    case 'distance':
      return <Compass className={`h-5 w-5 ${color}`} aria-hidden="true" />;
    case 'score':
      return <Trophy className={`h-5 w-5 ${completed ? 'text-[#4ADE80]' : 'text-[#FACC15]'}`} aria-hidden="true" />;
    case 'runs':
      return <Flame className={`h-5 w-5 ${completed ? 'text-[#4ADE80]' : 'text-[#FB923C]'}`} aria-hidden="true" />;
  }
}

export function DailyMissionsModal({
  dailyMissions,
  totalCoins,
  recentClaimNote,
  onClaimMission,
  onClaimAllBonus,
  onStartRun,
  onClose,
}: DailyMissionsModalProps) {
  const [countdownLabel, setCountdownLabel] = useState<string>(() =>
    formatResetCountdown(getMsUntilNextDay())
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownLabel(formatResetCountdown(getMsUntilNextDay()));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const summary = getDailyMissionsSummary(dailyMissions);
  const allCompleted = summary.totalCount > 0 && summary.completedCount === summary.totalCount;
  const bonusPct =
    summary.totalCount > 0 ? Math.round((summary.completedCount / summary.totalCount) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-missions-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/82 p-3 sm:p-5"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_10px_0_#0B1020]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 border-b-2 border-[#0F172A] bg-[#10172B] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] shadow-[0_3px_0_#0B1020]">
              <ClipboardList className="h-5 w-5 sm:h-6 sm:w-6 text-[#38BDF8]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="daily-missions-title"
                className="font-display text-lg sm:text-2xl font-extrabold tracking-wide text-white whitespace-nowrap"
              >
                DAILY MISSIONS
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs font-semibold text-slate-300 tabular-nums">
                <span data-testid="missions-completed-count" className="whitespace-nowrap">
                  {summary.completedCount}/{summary.totalCount} Done
                </span>
                <span className="inline-flex items-center gap-1 text-[#38BDF8] whitespace-nowrap">
                  <Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" aria-hidden="true" />
                  <span>Resets in {countdownLabel}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              data-testid="missions-coin-balance"
              className="flex items-center gap-1 rounded-xl border-2 border-[#0F172A] bg-[#1D2847] px-2 py-1.5 sm:px-2.5"
            >
              <CoinSvg className="h-4 w-4 shrink-0" />
              <span className="font-display text-xs sm:text-sm font-extrabold text-[#FACC15] tabular-nums">
                {totalCoins.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              aria-label="Close daily missions"
              onClick={onClose}
              className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Reward Claim Confirmation Banner */}
          {recentClaimNote && (
            <div
              data-testid="missions-claim-banner"
              className="flex items-center gap-2 rounded-2xl border-2 border-[#22C55E]/80 bg-[#132B2E] px-4 py-2.5 text-sm font-bold text-[#ECFDF5]"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              <span>{recentClaimNote}</span>
            </div>
          )}

          {/* All-3 Daily Completion Bonus Card */}
          <div
            data-testid="missions-all-bonus"
            className={`rounded-2xl border-2 p-4 ${
              summary.canClaimAllBonus
                ? 'border-[#FACC15] bg-[#262116]'
                : dailyMissions.allCompleteBonusClaimed
                  ? 'border-[#22C55E]/70 bg-[#13262E]'
                  : 'border-[#253358] bg-[#10172B]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    summary.canClaimAllBonus
                      ? 'border-[#FACC15]/60 bg-[#422006] text-[#FACC15]'
                      : dailyMissions.allCompleteBonusClaimed
                        ? 'border-[#22C55E]/50 bg-[#052E16] text-[#4ADE80]'
                        : 'border-slate-700 bg-[#0B1020] text-[#FACC15]'
                  }`}
                >
                  <Gift className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm sm:text-base font-extrabold text-white">
                    Daily Streak Bonus
                  </div>
                  <p className="text-xs text-slate-300">
                    Complete all {summary.totalCount} missions today for a coin jackpot
                  </p>
                </div>
              </div>

              {summary.canClaimAllBonus ? (
                <button
                  type="button"
                  onClick={onClaimAllBonus}
                  className="font-display flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#0F172A] bg-[#FACC15] px-3.5 py-1.5 text-sm font-extrabold text-[#0F172A] shadow-[0_3px_0_#0F172A] transition-transform duration-150 hover:bg-[#FDE047] active:translate-y-0.5 whitespace-nowrap"
                >
                  <CoinSvg className="h-4 w-4 shrink-0" />
                  <span>Claim +{dailyMissions.allCompleteBonusCoins}</span>
                </button>
              ) : dailyMissions.allCompleteBonusClaimed ? (
                <span className="inline-flex items-center gap-1 font-display text-xs font-extrabold text-[#4ADE80] uppercase whitespace-nowrap">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Claimed</span>
                </span>
              ) : (
                <div className="flex items-center gap-1 font-mono text-sm font-extrabold text-[#FACC15] tabular-nums whitespace-nowrap">
                  <CoinSvg className="h-4 w-4 shrink-0" />
                  <span>+{dailyMissions.allCompleteBonusCoins}</span>
                </div>
              )}
            </div>

            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between font-mono text-[11px] font-bold text-slate-300 tabular-nums">
                <span>
                  {summary.completedCount} / {summary.totalCount} Missions Completed
                </span>
                <span>{bonusPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#090D1A]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    allCompleted ? 'bg-[#22C55E]' : 'bg-[#FACC15]'
                  }`}
                  style={{ width: `${bonusPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* 3 Daily Mission Cards */}
          <div data-testid="daily-missions-list" className="space-y-3">
            {dailyMissions.missions.map((mission) => {
              const clamped = Math.min(mission.progress, mission.target);
              const pct =
                mission.target > 0
                  ? Math.min(100, Math.round((clamped / mission.target) * 100))
                  : 100;
              const isClaimable = mission.completed && !mission.claimed;

              return (
                <div
                  key={mission.id}
                  data-mission-id={mission.id}
                  data-mission-status={
                    mission.claimed ? 'claimed' : mission.completed ? 'completed' : 'active'
                  }
                  className={`rounded-2xl border-2 p-4 transition-colors ${
                    isClaimable
                      ? 'border-[#FACC15]/85 bg-[#1B243E]'
                      : mission.claimed
                        ? 'border-[#22C55E]/65 bg-[#13262E]'
                        : 'border-[#253358] bg-[#10172B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          mission.completed
                            ? 'border-[#22C55E]/50 bg-[#052E16]'
                            : 'border-slate-700 bg-[#0B1020]'
                        }`}
                      >
                        <MissionMetricIcon metric={mission.metric} completed={mission.completed} />
                      </div>

                      <div className="min-w-0">
                        <h3 className="font-display text-base font-extrabold leading-tight text-white truncate">
                          {mission.title}
                        </h3>
                        <span className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                          {mission.scope === 'single_run' ? 'Single Run' : 'Daily Total'}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isClaimable ? (
                        <button
                          type="button"
                          aria-label={`Claim +${mission.rewardCoins} coins for ${mission.title}`}
                          onClick={() => onClaimMission(mission.id)}
                          className="font-display flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-[#0F172A] bg-[#FACC15] px-3 py-1.5 text-xs sm:text-sm font-extrabold text-[#0F172A] shadow-[0_3px_0_#0F172A] transition-transform duration-150 hover:bg-[#FDE047] active:translate-y-0.5 whitespace-nowrap"
                        >
                          <CoinSvg className="h-4 w-4 shrink-0" />
                          <span>Claim +{mission.rewardCoins}</span>
                        </button>
                      ) : mission.claimed ? (
                        <span className="inline-flex min-h-[34px] items-center gap-1 font-display text-xs font-extrabold text-[#4ADE80] uppercase whitespace-nowrap">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Claimed</span>
                        </span>
                      ) : (
                        <div className="flex items-center gap-1 rounded-xl border border-[#2A385C] bg-[#0B1020] px-2.5 py-1.5 font-mono text-xs font-extrabold text-[#FACC15] tabular-nums whitespace-nowrap">
                          <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                          <span>+{mission.rewardCoins}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-sm text-slate-200">{mission.description}</p>

                  {/* Progress Bar */}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between font-mono text-xs tabular-nums">
                      <span className={mission.completed ? 'font-bold text-[#86EFAC]' : 'text-slate-300'}>
                        {clamped.toLocaleString()} / {mission.target.toLocaleString()} {mission.unit}
                      </span>
                      <span className={mission.completed ? 'font-bold text-[#4ADE80]' : 'text-slate-400'}>
                        {pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#090D1A]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          mission.completed ? 'bg-[#22C55E]' : 'bg-[#38BDF8]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer CTA */}
        {onStartRun && !allCompleted && (
          <div className="border-t-2 border-[#0F172A] bg-[#10172B] px-5 py-3.5">
            <button
              type="button"
              onClick={onStartRun}
              className="font-display flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-5 py-2 text-base font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Run to Complete Missions</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
