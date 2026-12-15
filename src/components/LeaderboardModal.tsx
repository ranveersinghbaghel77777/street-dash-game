import {
  Award,
  CheckCircle2,
  Crown,
  Globe,
  Lock,
  Medal,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  deleteLeaderboardEntry,
  fetchGlobalLeaderboard,
  type GlobalLeaderboardRecord,
} from '../game/CloudSync';
import { getSkinById } from '../game/GameConfig';
import {
  evaluateAchievements,
  getAchievementSummary,
  getClosestMilestone,
} from '../game/Leaderboard';
import type { AchievementTier, SaveData } from '../game/types';
import { CoinSvg, TrophySvg } from './GameIcons';

export type LeaderboardTab = 'global' | 'runs' | 'milestones';

interface LeaderboardModalProps {
  saveData: SaveData;
  initialTab?: LeaderboardTab;
  highlightRunId?: string | null;
  currentUserUid?: string | null;
  isOwner?: boolean;
  onStartRun?: () => void;
  onClose: () => void;
}

const TIER_STYLES: Record<
  AchievementTier,
  { label: string; iconColor: string; ringBg: string; ringBorder: string }
> = {
  bronze: {
    label: 'Bronze',
    iconColor: 'text-[#FB923C]',
    ringBg: 'bg-[#431407]',
    ringBorder: 'border-[#FB923C]/50',
  },
  silver: {
    label: 'Silver',
    iconColor: 'text-[#E2E8F0]',
    ringBg: 'bg-[#1E293B]',
    ringBorder: 'border-[#94A3B8]/50',
  },
  gold: {
    label: 'Gold',
    iconColor: 'text-[#FACC15]',
    ringBg: 'bg-[#422006]',
    ringBorder: 'border-[#FACC15]/50',
  },
  platinum: {
    label: 'Platinum',
    iconColor: 'text-[#38BDF8]',
    ringBg: 'bg-[#082F49]',
    ringBorder: 'border-[#38BDF8]/50',
  },
};

function TierIcon({ tier, unlocked }: { tier: AchievementTier; unlocked: boolean }) {
  if (!unlocked) {
    return <Lock className="h-4 w-4 text-slate-500" aria-hidden="true" />;
  }
  if (tier === 'platinum') return <Crown className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />;
  if (tier === 'gold') return <Trophy className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />;
  if (tier === 'silver') return <Medal className="h-4 w-4 text-[#E2E8F0]" aria-hidden="true" />;
  return <Award className="h-4 w-4 text-[#FB923C]" aria-hidden="true" />;
}

function formatRank(rank: number): string {
  return rank < 10 ? `0${rank}` : String(rank);
}

export function LeaderboardModal({
  saveData,
  initialTab = 'global',
  highlightRunId = null,
  currentUserUid = null,
  isOwner = false,
  onStartRun,
  onClose,
}: LeaderboardModalProps) {
  const [activeTab, setActiveTab] = useState<LeaderboardTab>(initialTab);
  const [globalEntries, setGlobalEntries] = useState<GlobalLeaderboardRecord[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);

  const loadGlobalBoard = useCallback(async () => {
    setGlobalLoading(true);
    setGlobalError(null);
    try {
      const rows = await fetchGlobalLeaderboard(25);
      setGlobalEntries(rows);
    } catch {
      setGlobalError('Could not load global rankings right now.');
    } finally {
      setGlobalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'global') {
      void loadGlobalBoard();
    }
  }, [activeTab, loadGlobalBoard]);

  const handleDeleteGlobalEntry = async (uid: string) => {
    setDeletingUid(uid);
    try {
      await deleteLeaderboardEntry(uid);
      setGlobalEntries((prev) => prev.filter((row) => row.uid !== uid));
    } catch {
      setGlobalError('Could not remove leaderboard entry.');
    } finally {
      setDeletingUid(null);
    }
  };

  const achievements = useMemo(() => evaluateAchievements(saveData), [saveData]);
  const summary = useMemo(() => getAchievementSummary(achievements), [achievements]);
  const closestMilestone = useMemo(() => getClosestMilestone(achievements), [achievements]);
  const completionPct =
    summary.total > 0 ? Math.round((summary.unlocked / summary.total) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leaderboard-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/82 p-3 sm:p-5"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_10px_0_#0B1020]">
        {/* Arcade Cabinet Marquee Header */}
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#0F172A] bg-[#10172B] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#1D2847] shadow-[0_3px_0_#0B1020]">
              <TrophySvg className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2
                id="leaderboard-title"
                className="font-display text-2xl font-extrabold tracking-wide text-white truncate"
              >
                HIGH SCORES
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-slate-300 tabular-nums">
                <span className="whitespace-nowrap">
                  {saveData.careerStats.totalRuns}{' '}
                  {saveData.careerStats.totalRuns === 1 ? 'Run' : 'Runs'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Lv {saveData.careerStats.highestLevel} Peak</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  {summary.unlocked}/{summary.total} Milestones
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close leaderboard"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Interactive Arcade Mode Tabs */}
        <div className="border-b border-slate-800 bg-[#131C33] px-4 py-3 sm:px-5">
          <div
            role="tablist"
            aria-label="Leaderboard sections"
            className="grid grid-cols-3 gap-1.5 rounded-2xl border-2 border-[#0F172A] bg-[#0D1324] p-1"
          >
            <button
              type="button"
              role="tab"
              id="tab-global"
              aria-selected={activeTab === 'global'}
              aria-controls="panel-global"
              onClick={() => setActiveTab('global')}
              className={`font-display flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                activeTab === 'global'
                  ? 'bg-[#22C55E] text-[#052E16] shadow-[0_2px_0_#090D1A]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
              <span>Global</span>
            </button>

            <button
              type="button"
              role="tab"
              id="tab-runs"
              aria-selected={activeTab === 'runs'}
              aria-controls="panel-runs"
              onClick={() => setActiveTab('runs')}
              className={`font-display flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                activeTab === 'runs'
                  ? 'bg-[#FACC15] text-[#0F172A] shadow-[0_2px_0_#090D1A]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Trophy className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
              <span>My Runs</span>
            </button>

            <button
              type="button"
              role="tab"
              id="tab-milestones"
              aria-selected={activeTab === 'milestones'}
              aria-controls="panel-milestones"
              onClick={() => setActiveTab('milestones')}
              className={`font-display flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                activeTab === 'milestones'
                  ? 'bg-[#38BDF8] text-[#090D1A] shadow-[0_2px_0_#090D1A]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
              <span>
                Goals ({summary.unlocked}/{summary.total})
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Region */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {activeTab === 'global' ? (
            <div id="panel-global" role="tabpanel" aria-labelledby="tab-global" className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#253358] bg-[#10172B] px-4 py-2.5">
                <div>
                  <div className="font-display text-sm font-extrabold text-white">
                    Global Top 25 Verified Players
                  </div>
                  <div className="text-[11px] font-semibold text-slate-400">
                    Protected by Google Sign-In &amp; anti-tamper rules
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadGlobalBoard()}
                  disabled={globalLoading}
                  aria-label="Refresh global leaderboard"
                  className="flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-[#1B2542] px-3 text-xs font-bold text-white hover:bg-[#243259] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${globalLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              {globalError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
                  {globalError}
                </div>
              )}

              {globalLoading && globalEntries.length === 0 ? (
                <div className="py-10 text-center text-sm font-semibold text-slate-300">
                  Loading global rankings...
                </div>
              ) : globalEntries.length === 0 ? (
                <div className="rounded-2xl border-2 border-[#253358] bg-[#10172B] px-5 py-8 text-center">
                  <Globe className="mx-auto h-8 w-8 text-[#22C55E]" aria-hidden="true" />
                  <h3 className="font-display mt-2 text-base font-extrabold text-white">
                    Be the First on the Global Board!
                  </h3>
                  <p className="mx-auto mt-1 max-w-xs text-xs text-slate-300">
                    Finish a run to lock your verified best score onto the worldwide leaderboard.
                  </p>
                  {onStartRun && (
                    <button
                      type="button"
                      onClick={onStartRun}
                      className="font-display mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-5 py-2 text-sm font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] hover:bg-[#4ADE80]"
                    >
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Start a Run</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border-2 border-[#0F172A] bg-[#10172B]">
                  <table
                    aria-label="Global Top 25 Verified Players"
                    data-testid="global-leaderboard-table"
                    className="w-full border-collapse text-left"
                  >
                    <thead>
                      <tr className="border-b border-slate-800 bg-[#0B1122] text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                        <th scope="col" className="py-2.5 pl-3 pr-1.5 sm:pl-3.5">Rank</th>
                        <th scope="col" className="px-1.5 py-2.5">Player</th>
                        <th scope="col" className="hidden px-2 py-2.5 text-center sm:table-cell">Peak</th>
                        <th scope="col" className="px-1.5 py-2.5 text-right">Best Score</th>
                        <th scope="col" className="py-2.5 pl-1.5 pr-3 text-right">Dist</th>
                        {isOwner && <th scope="col" className="py-2.5 pr-2 text-right">Mod</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-sm">
                      {globalEntries.map((entry, idx) => {
                        const rank = idx + 1;
                        const hero = getSkinById(entry.selectedSkinId);
                        const isMe = currentUserUid === entry.uid;
                        const rankColor =
                          rank === 1
                            ? 'text-[#FACC15]'
                            : rank === 2
                              ? 'text-[#E2E8F0]'
                              : rank === 3
                                ? 'text-[#FB923C]'
                                : 'text-slate-400';

                        return (
                          <tr
                            key={entry.uid}
                            className={
                              isMe
                                ? 'bg-[#14332C]'
                                : rank === 1
                                  ? 'bg-[#1F253D]'
                                  : 'bg-transparent'
                            }
                          >
                            <td className="py-2.5 pl-3 pr-1.5 sm:pl-3.5 font-mono text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 ${rankColor}`}>
                                {rank === 1 && <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                                <span>#{formatRank(rank)}</span>
                              </span>
                            </td>
                            <td className="px-1.5 py-2.5">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/30"
                                  style={{ backgroundColor: hero.hoodieColor }}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-white truncate max-w-[125px] sm:max-w-[190px]">
                                      {entry.displayName}
                                    </span>
                                    {isMe && (
                                      <span className="text-[10px] font-extrabold text-[#4ADE80] uppercase">
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate">
                                    {hero.name}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="hidden px-2 py-2.5 text-center font-mono text-xs font-extrabold text-[#38BDF8] tabular-nums whitespace-nowrap sm:table-cell">
                              LV {entry.highestLevel}
                            </td>
                            <td
                              className={`font-display px-1.5 py-2.5 text-right text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                                rank === 1 ? 'text-[#FACC15]' : 'text-white'
                              }`}
                            >
                              {entry.bestScore.toLocaleString()}
                            </td>
                            <td className="py-2.5 pl-1.5 pr-3 text-right font-mono text-xs font-semibold text-slate-300 tabular-nums whitespace-nowrap">
                              {entry.bestDistance.toLocaleString()}m
                            </td>
                            {isOwner && (
                              <td className="py-2.5 pr-2 text-right">
                                <button
                                  type="button"
                                  disabled={deletingUid === entry.uid}
                                  aria-label={`Remove ${entry.displayName} from leaderboard`}
                                  onClick={() => void handleDeleteGlobalEntry(entry.uid)}
                                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-700 bg-[#141E36] text-slate-400 hover:text-rose-400 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : activeTab === 'runs' ? (
            <div id="panel-runs" role="tabpanel" aria-labelledby="tab-runs" className="space-y-4">
              {/* Career Summary Strip: 4 Key Stats */}
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border-2 border-[#0F172A] bg-slate-800 text-center sm:grid-cols-4">
                <div className="bg-[#10172B] px-2 py-3">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Best Score
                  </div>
                  <div
                    data-testid="leaderboard-best-score"
                    className="font-display mt-0.5 text-lg sm:text-xl font-extrabold text-[#FACC15] tabular-nums"
                  >
                    {saveData.bestScore.toLocaleString()}
                  </div>
                </div>
                <div className="bg-[#10172B] px-2 py-3">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Top Level
                  </div>
                  <div
                    data-testid="leaderboard-top-level"
                    className="font-display mt-0.5 text-lg sm:text-xl font-extrabold text-[#38BDF8] tabular-nums"
                  >
                    LV {saveData.careerStats.highestLevel}
                  </div>
                </div>
                <div className="bg-[#10172B] px-2 py-3">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Best Dist
                  </div>
                  <div className="font-display mt-0.5 text-lg sm:text-xl font-extrabold text-white tabular-nums">
                    {saveData.careerStats.bestRunDistance.toLocaleString()}m
                  </div>
                </div>
                <div className="bg-[#10172B] px-2 py-3">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Total Coins
                  </div>
                  <div className="font-display mt-0.5 flex items-center justify-center gap-1 text-lg sm:text-xl font-extrabold text-[#FACC15] tabular-nums">
                    <CoinSvg className="h-4 w-4 shrink-0" />
                    <span>{saveData.careerStats.lifetimeCoins.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Next Goal Motivator Strip */}
              {closestMilestone && (
                <button
                  type="button"
                  onClick={() => setActiveTab('milestones')}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 border-[#253358] bg-[#10172B] px-4 py-2.5 text-left transition-colors hover:border-[#38BDF8]/70"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Target className="h-4 w-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold tracking-wider text-[#38BDF8] uppercase">
                        Next Goal · {closestMilestone.percent}%
                      </div>
                      <div className="truncate text-xs sm:text-sm font-bold text-white">
                        {closestMilestone.definition.title}: {closestMilestone.definition.description}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 font-mono text-xs font-extrabold text-[#FACC15] tabular-nums">
                    <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                    <span>+{closestMilestone.definition.rewardCoins}</span>
                  </div>
                </button>
              )}

              {/* Local Top 10 Arcade Scoreboard */}
              {saveData.topRuns.length === 0 ? (
                <div
                  data-testid="leaderboard-empty"
                  className="rounded-2xl border-2 border-[#253358] bg-[#10172B] px-5 py-7 text-center"
                >
                  {/* Classic arcade blank score slots */}
                  <div
                    aria-hidden="true"
                    className="mx-auto mb-5 max-w-[260px] space-y-1.5 font-mono text-xs text-slate-500 tabular-nums"
                  >
                    <div className="flex justify-between border-b border-slate-800/80 pb-1">
                      <span className="text-[#FACC15]/70">#01</span>
                      <span>---</span>
                      <span>000,000</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800/80 pb-1">
                      <span>#02</span>
                      <span>---</span>
                      <span>000,000</span>
                    </div>
                    <div className="flex justify-between">
                      <span>#03</span>
                      <span>---</span>
                      <span>000,000</span>
                    </div>
                  </div>

                  <h3 className="font-display text-lg font-extrabold text-white">
                    No Runs Recorded Yet
                  </h3>
                  <p className="mx-auto mt-1 max-w-xs text-sm text-slate-300">
                    Finish a run to lock your score onto the local top 10 arcade board.
                  </p>

                  {onStartRun && (
                    <button
                      type="button"
                      onClick={onStartRun}
                      className="font-display mt-5 inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-6 py-2 text-base font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
                    >
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Start a Run</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border-2 border-[#0F172A] bg-[#10172B]">
                  <table
                    aria-label="Local Top 10 Runs"
                    data-testid="leaderboard-table"
                    className="w-full border-collapse text-left"
                  >
                    <thead>
                      <tr className="border-b border-slate-800 bg-[#0B1122] text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                        <th scope="col" className="py-2.5 pl-3 pr-1.5 sm:pl-3.5 sm:pr-2">
                          Rank
                        </th>
                        <th scope="col" className="px-1.5 py-2.5 sm:px-2">
                          Hero
                        </th>
                        <th scope="col" className="hidden px-2 py-2.5 text-center sm:table-cell">
                          Level
                        </th>
                        <th scope="col" className="px-1.5 py-2.5 text-right sm:px-2">
                          Score
                        </th>
                        <th scope="col" className="hidden px-2 py-2.5 text-right sm:table-cell">
                          Dist
                        </th>
                        <th scope="col" className="py-2.5 pl-1.5 pr-3 text-right sm:pl-2 sm:pr-3.5">
                          Coins
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-sm">
                      {saveData.topRuns.map((entry, idx) => {
                        const rank = idx + 1;
                        const hero = getSkinById(entry.heroId);
                        const isLatest = highlightRunId === entry.id;
                        const rankColor =
                          rank === 1
                            ? 'text-[#FACC15]'
                            : rank === 2
                              ? 'text-[#E2E8F0]'
                              : rank === 3
                                ? 'text-[#FB923C]'
                                : 'text-slate-400';

                        return (
                          <tr
                            key={entry.id}
                            className={
                              isLatest
                                ? 'bg-[#14332C]'
                                : rank === 1
                                  ? 'bg-[#1F253D]'
                                  : 'bg-transparent'
                            }
                          >
                            <td className="py-2.5 pl-3 pr-1.5 sm:pl-3.5 sm:pr-2 font-mono text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 ${rankColor}`}>
                                {rank === 1 && (
                                  <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span>#{formatRank(rank)}</span>
                              </span>
                            </td>

                            <td className="px-1.5 py-2.5 sm:px-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/30"
                                  style={{ backgroundColor: hero.hoodieColor }}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-white truncate max-w-[116px] sm:max-w-[165px]">
                                      {hero.name}
                                    </span>
                                    {isLatest && (
                                      <span className="text-[11px] font-extrabold text-[#4ADE80] uppercase">
                                        New
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-400 tabular-nums sm:hidden">
                                    Lv {entry.level} · {entry.distance.toLocaleString()}m
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="hidden px-2 py-2.5 text-center font-mono text-xs font-extrabold text-[#38BDF8] tabular-nums whitespace-nowrap sm:table-cell">
                              LV {entry.level}
                            </td>

                            <td
                              className={`font-display px-1.5 py-2.5 sm:px-2 text-right text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                                rank === 1 ? 'text-[#FACC15]' : 'text-white'
                              }`}
                            >
                              {entry.score.toLocaleString()}
                            </td>

                            <td className="hidden px-2 py-2.5 text-right font-mono text-xs font-semibold text-slate-300 tabular-nums whitespace-nowrap sm:table-cell">
                              {entry.distance.toLocaleString()}m
                            </td>

                            <td className="py-2.5 pl-1.5 pr-3 sm:pl-2 sm:pr-3.5 text-right whitespace-nowrap">
                              <span className="inline-flex items-center justify-end gap-1 font-mono text-xs font-bold text-[#FACC15] tabular-nums">
                                <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                                <span>{entry.coins}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div
              id="panel-milestones"
              role="tabpanel"
              aria-labelledby="tab-milestones"
              className="space-y-4"
            >
              {/* Overall Milestone Completion & Reward Bank */}
              <div className="rounded-2xl border-2 border-[#0F172A] bg-[#10172B] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-display text-base font-extrabold text-white">
                      Arcade Milestones
                    </span>
                    <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[#FACC15] tabular-nums">
                      <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {summary.earnedRewardCoins.toLocaleString()} /{' '}
                        {summary.totalRewardCoins.toLocaleString()} Reward Coins Earned
                      </span>
                    </div>
                  </div>
                  <span
                    data-testid="milestones-summary"
                    className="font-mono text-sm font-bold text-[#38BDF8] tabular-nums"
                  >
                    {summary.unlocked} / {summary.total} ({completionPct}%)
                  </span>
                </div>
                <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#090D1A]">
                  <div
                    className="h-full rounded-full bg-[#22C55E] transition-all duration-300"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              {/* Closest Milestone Spotlight */}
              {closestMilestone && (
                <div className="rounded-2xl border-2 border-[#38BDF8]/60 bg-[#0F213B] px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wider text-[#38BDF8] uppercase">
                      <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Closest Milestone</span>
                    </div>
                    <div className="flex items-center gap-1 font-mono text-xs font-extrabold text-[#FACC15] tabular-nums">
                      <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                      <span>+{closestMilestone.definition.rewardCoins}</span>
                    </div>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-display text-sm font-extrabold text-white">
                      {closestMilestone.definition.title}
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
                      {Math.min(closestMilestone.current, closestMilestone.target).toLocaleString()}{' '}
                      / {closestMilestone.target.toLocaleString()} {closestMilestone.definition.unit}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {closestMilestone.definition.description}
                  </p>
                </div>
              )}

              {/* 12 Milestone Achievement Cards with Real Coin Rewards */}
              <div
                data-testid="milestones-grid"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {achievements.map((item) => {
                  const tierStyle = TIER_STYLES[item.definition.tier];
                  const displayCurrent = Math.min(item.current, item.target);

                  return (
                    <div
                      key={item.definition.id}
                      data-unlocked={item.unlocked ? 'true' : 'false'}
                      className={`flex flex-col justify-between rounded-2xl border-2 p-3.5 ${
                        item.unlocked
                          ? 'border-[#22C55E]/70 bg-[#13262E]'
                          : 'border-[#253358] bg-[#10172B]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                            item.unlocked
                              ? `${tierStyle.ringBg} ${tierStyle.ringBorder}`
                              : 'border-slate-700 bg-[#0B1020]'
                          }`}
                        >
                          <TierIcon tier={item.definition.tier} unlocked={item.unlocked} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <h3 className="font-display text-sm font-extrabold text-white truncate">
                              {item.definition.title}
                            </h3>
                            <span
                              className={`text-[11px] font-bold uppercase whitespace-nowrap ${
                                item.unlocked ? 'text-[#4ADE80]' : 'text-slate-400'
                              }`}
                            >
                              {item.unlocked ? (
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Claimed
                                </span>
                              ) : (
                                tierStyle.label
                              )}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-300">
                            {item.definition.description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className={item.unlocked ? 'text-[#86EFAC]' : 'text-slate-400'}>
                            {displayCurrent.toLocaleString()} / {item.target.toLocaleString()}{' '}
                            {item.definition.unit}
                          </span>
                          <span className="inline-flex items-center gap-1 font-extrabold text-[#FACC15]">
                            <CoinSvg className="h-3 w-3 shrink-0" />
                            <span>+{item.definition.rewardCoins}</span>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#090D1A]">
                          <div
                            className={`h-full rounded-full ${
                              item.unlocked ? 'bg-[#22C55E]' : 'bg-[#38BDF8]'
                            }`}
                            style={{ width: `${item.percent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
