import {
  applyRunToDailyMissions,
  extractRunMissionMetrics,
  getLocalDateKey,
} from './DailyMissions';
import { GameConfig } from './GameConfig';
import { getLevelProgress } from './Levels';
import type {
  AchievementDefinition,
  AchievementProgress,
  CareerStats,
  DailyMissionItem,
  LeaderboardEntry,
  RunSummary,
  SaveData,
} from './types';

export const MAX_LEADERBOARD_ENTRIES = 10;

export const MILESTONE_ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    id: 'first_dash',
    title: 'First Dash',
    description: 'Complete your first street run',
    target: 1,
    unit: 'run',
    category: 'runs',
    tier: 'bronze',
    rewardCoins: 25,
  },
  {
    id: 'level_2',
    title: 'Midtown Sprinter',
    description: 'Reach Level 2 (Midtown Rush at 350m)',
    target: 2,
    unit: 'lv',
    category: 'levels',
    tier: 'bronze',
    rewardCoins: 50,
  },
  {
    id: 'score_500',
    title: 'Street Sprinter',
    description: 'Score 500 points in a single run',
    target: 500,
    unit: 'pts',
    category: 'score',
    tier: 'bronze',
    rewardCoins: 50,
  },
  {
    id: 'coins_50_run',
    title: 'Coin Magnet',
    description: 'Collect 50 coins in a single run',
    target: 50,
    unit: 'coins',
    category: 'coins',
    tier: 'silver',
    rewardCoins: 75,
  },
  {
    id: 'heroes_3',
    title: 'Squad Starter',
    description: 'Unlock 3 Avengers heroes in the Shop',
    target: 3,
    unit: 'heroes',
    category: 'heroes',
    tier: 'silver',
    rewardCoins: 100,
  },
  {
    id: 'level_3',
    title: 'Viaduct Cruiser',
    description: 'Reach Level 3 (Sunset Viaduct at 750m)',
    target: 3,
    unit: 'lv',
    category: 'levels',
    tier: 'silver',
    rewardCoins: 100,
  },
  {
    id: 'dist_1000',
    title: 'Sunset Runner',
    description: 'Dash 1,000m in a single run',
    target: 1000,
    unit: 'm',
    category: 'distance',
    tier: 'silver',
    rewardCoins: 125,
  },
  {
    id: 'score_2500',
    title: 'Metro Legend',
    description: 'Score 2,500 points in a single run',
    target: 2500,
    unit: 'pts',
    category: 'score',
    tier: 'gold',
    rewardCoins: 150,
  },
  {
    id: 'coins_500_total',
    title: 'Vault Raider',
    description: 'Collect 500 lifetime coins',
    target: 500,
    unit: 'coins',
    category: 'coins',
    tier: 'gold',
    rewardCoins: 150,
  },
  {
    id: 'level_5',
    title: 'Neon Commander',
    description: 'Reach Level 5 (Neon District at 1,800m)',
    target: 5,
    unit: 'lv',
    category: 'levels',
    tier: 'gold',
    rewardCoins: 200,
  },
  {
    id: 'dist_2000',
    title: 'Night Phantom',
    description: 'Dash 2,000m in a single run',
    target: 2000,
    unit: 'm',
    category: 'distance',
    tier: 'platinum',
    rewardCoins: 250,
  },
  {
    id: 'heroes_all',
    title: 'Avengers Assembled',
    description: `Unlock all ${GameConfig.SKINS.length} playable Avengers`,
    target: GameConfig.SKINS.length,
    unit: 'heroes',
    category: 'heroes',
    tier: 'platinum',
    rewardCoins: 500,
  },
] as const;

export function createDefaultCareerStats(): CareerStats {
  return {
    totalRuns: 0,
    totalDistance: 0,
    lifetimeCoins: 0,
    bestRunCoins: 0,
    bestRunDistance: 0,
    highestLevel: 1,
  };
}

export function sortLeaderboardEntries(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.distance !== a.distance) return b.distance - a.distance;
    return b.recordedAt - a.recordedAt;
  });
}

export function sanitizeLeaderboardEntries(raw: unknown): LeaderboardEntry[] {
  if (!Array.isArray(raw)) return [];
  const validHeroIds = new Set(GameConfig.SKINS.map((s) => s.id));
  const defaultHeroId = GameConfig.SKINS[0].id;
  const cleaned: LeaderboardEntry[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<LeaderboardEntry> | null;
    if (!item || typeof item !== 'object') continue;
    const score =
      typeof item.score === 'number' && Number.isFinite(item.score) && item.score >= 0
        ? Math.floor(item.score)
        : null;
    if (score === null) continue;

    const distance =
      typeof item.distance === 'number' && Number.isFinite(item.distance) && item.distance >= 0
        ? Math.floor(item.distance)
        : 0;
    const coins =
      typeof item.coins === 'number' && Number.isFinite(item.coins) && item.coins >= 0
        ? Math.floor(item.coins)
        : 0;
    const inferredLevel = getLevelProgress(distance).level;
    const level =
      typeof item.level === 'number' && Number.isFinite(item.level) && item.level >= 1
        ? Math.floor(item.level)
        : inferredLevel;
    const heroId =
      typeof item.heroId === 'string' && validHeroIds.has(item.heroId) ? item.heroId : defaultHeroId;
    const cause: 'crash' | 'caught' = item.cause === 'caught' ? 'caught' : 'crash';
    const recordedAt =
      typeof item.recordedAt === 'number' && Number.isFinite(item.recordedAt) && item.recordedAt > 0
        ? Math.floor(item.recordedAt)
        : i + 1;
    const id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id
        : `run_${recordedAt}_${i}`;

    cleaned.push({ id, score, distance, coins, level, heroId, cause, recordedAt });
  }

  return sortLeaderboardEntries(cleaned).slice(0, MAX_LEADERBOARD_ENTRIES);
}

export function sanitizeCareerStats(
  raw: unknown,
  topRuns: readonly LeaderboardEntry[],
  fallbackCoins: number
): CareerStats {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<CareerStats>) : {};
  const nonNegInt = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;

  const maxRunCoins = topRuns.reduce((m, r) => Math.max(m, r.coins), 0);
  const maxRunDistance = topRuns.reduce((m, r) => Math.max(m, r.distance), 0);
  const bestRunDistance = Math.max(nonNegInt(obj.bestRunDistance, maxRunDistance), maxRunDistance);
  const maxRunLevel = topRuns.reduce((m, r) => Math.max(m, r.level), 1);
  const inferredLevel = getLevelProgress(bestRunDistance).level;

  return {
    totalRuns: Math.max(nonNegInt(obj.totalRuns, topRuns.length), topRuns.length),
    totalDistance: Math.max(nonNegInt(obj.totalDistance, maxRunDistance), maxRunDistance),
    lifetimeCoins: Math.max(nonNegInt(obj.lifetimeCoins, fallbackCoins), fallbackCoins, maxRunCoins),
    bestRunCoins: Math.max(nonNegInt(obj.bestRunCoins, maxRunCoins), maxRunCoins),
    bestRunDistance,
    highestLevel: Math.max(1, nonNegInt(obj.highestLevel, 1), maxRunLevel, inferredLevel),
  };
}

export function sanitizeClaimedAchievements(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const validIds = new Set(MILESTONE_ACHIEVEMENTS.map((a) => a.id));
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && validIds.has(item)) {
      out.add(item);
    }
  }
  return Array.from(out);
}

function getMilestoneCurrentValue(def: AchievementDefinition, save: SaveData): number {
  switch (def.id) {
    case 'first_dash':
      return save.careerStats.totalRuns;
    case 'score_500':
    case 'score_2500':
      return save.bestScore;
    case 'coins_50_run':
      return save.careerStats.bestRunCoins;
    case 'coins_500_total':
      return save.careerStats.lifetimeCoins;
    case 'dist_1000':
    case 'dist_2000':
      return save.careerStats.bestRunDistance;
    case 'level_2':
    case 'level_3':
    case 'level_5':
      return save.careerStats.highestLevel;
    case 'heroes_3':
    case 'heroes_all':
      return save.ownedSkins.length;
    default:
      return 0;
  }
}

export function evaluateAchievements(save: SaveData): AchievementProgress[] {
  return MILESTONE_ACHIEVEMENTS.map((definition) => {
    const rawCurrent = Math.max(0, Math.floor(getMilestoneCurrentValue(definition, save)));
    const clamped = Math.min(definition.target, rawCurrent);
    const percent =
      definition.target > 0 ? Math.min(100, Math.round((clamped / definition.target) * 100)) : 100;
    return {
      definition,
      current: rawCurrent,
      target: definition.target,
      percent,
      unlocked: rawCurrent >= definition.target,
    };
  });
}

export function getAchievementSummary(progress: readonly AchievementProgress[]): {
  unlocked: number;
  total: number;
  earnedRewardCoins: number;
  totalRewardCoins: number;
} {
  let unlocked = 0;
  let earnedRewardCoins = 0;
  let totalRewardCoins = 0;
  for (const item of progress) {
    totalRewardCoins += item.definition.rewardCoins;
    if (item.unlocked) {
      unlocked++;
      earnedRewardCoins += item.definition.rewardCoins;
    }
  }
  return { unlocked, total: progress.length, earnedRewardCoins, totalRewardCoins };
}

export function getClosestMilestone(progress: readonly AchievementProgress[]): AchievementProgress | null {
  let best: AchievementProgress | null = null;
  for (const item of progress) {
    if (item.unlocked) continue;
    if (!best || item.percent > best.percent) {
      best = item;
    }
  }
  return best;
}

export interface ClaimMilestonesResult {
  next: SaveData;
  newlyUnlocked: AchievementDefinition[];
  bonusCoins: number;
}

export function claimUnlockedMilestones(
  save: SaveData,
  excludeIds?: ReadonlySet<string>
): ClaimMilestonesResult {
  const claimedSet = new Set(save.claimedAchievements ?? []);
  const progress = evaluateAchievements(save);
  const newlyUnlocked: AchievementDefinition[] = [];
  let bonusCoins = 0;

  for (const item of progress) {
    if (!item.unlocked) continue;
    if (claimedSet.has(item.definition.id)) continue;
    if (excludeIds && excludeIds.has(item.definition.id)) {
      claimedSet.add(item.definition.id);
      continue;
    }
    claimedSet.add(item.definition.id);
    newlyUnlocked.push(item.definition);
    bonusCoins += item.definition.rewardCoins;
  }

  if (newlyUnlocked.length === 0 && claimedSet.size === (save.claimedAchievements?.length ?? 0)) {
    return { next: save, newlyUnlocked: [], bonusCoins: 0 };
  }

  const next: SaveData = {
    ...save,
    totalCoins: save.totalCoins + bonusCoins,
    careerStats: {
      ...save.careerStats,
      lifetimeCoins: save.careerStats.lifetimeCoins + bonusCoins,
    },
    claimedAchievements: Array.from(claimedSet),
  };

  return { next, newlyUnlocked, bonusCoins };
}

export interface RecordRunResult {
  next: SaveData;
  entry: LeaderboardEntry;
  rank: number | null; // 1-based rank in Top 10, or null if outside Top 10
  newlyUnlocked: AchievementDefinition[];
  milestoneBonusCoins: number;
  newlyCompletedMissions: DailyMissionItem[];
  progressedMissionIds: string[];
}

export function recordRunToSaveData(
  prev: SaveData,
  summary: RunSummary,
  nowMs: number = Date.now(),
  dateKey: string = getLocalDateKey(new Date(nowMs))
): RecordRunResult {
  const prevUnlockedIds = new Set(
    evaluateAchievements(prev)
      .filter((a) => a.unlocked)
      .map((a) => a.definition.id)
  );

  const cleanScore = Math.max(0, Math.floor(summary.score));
  const cleanDistance = Math.max(0, Math.floor(summary.distance));
  const cleanCoins = Math.max(0, Math.floor(summary.coinsCollected));
  const cleanLevel = Math.max(
    1,
    Math.floor(summary.levelReached || getLevelProgress(cleanDistance).level)
  );

  const entry: LeaderboardEntry = {
    id: `run_${nowMs}_${prev.careerStats.totalRuns + 1}`,
    score: cleanScore,
    distance: cleanDistance,
    coins: cleanCoins,
    level: cleanLevel,
    heroId: prev.selectedSkinId,
    cause: summary.cause,
    recordedAt: nowMs,
  };

  const mergedRuns = sortLeaderboardEntries([...prev.topRuns, entry]).slice(
    0,
    MAX_LEADERBOARD_ENTRIES
  );
  const rankIdx = mergedRuns.findIndex((r) => r.id === entry.id);
  const rank = rankIdx >= 0 ? rankIdx + 1 : null;

  const nextCareerStats: CareerStats = {
    totalRuns: prev.careerStats.totalRuns + 1,
    totalDistance: prev.careerStats.totalDistance + cleanDistance,
    lifetimeCoins: prev.careerStats.lifetimeCoins + cleanCoins,
    bestRunCoins: Math.max(prev.careerStats.bestRunCoins, cleanCoins),
    bestRunDistance: Math.max(prev.careerStats.bestRunDistance, cleanDistance),
    highestLevel: Math.max(prev.careerStats.highestLevel || 1, cleanLevel),
  };

  const missionMetrics = extractRunMissionMetrics(summary);
  const missionUpdate = applyRunToDailyMissions(prev.dailyMissions, missionMetrics, dateKey);

  const draft: SaveData = {
    ...prev,
    bestScore: Math.max(prev.bestScore, summary.bestScore, cleanScore),
    totalCoins: prev.totalCoins + cleanCoins,
    topRuns: mergedRuns,
    careerStats: nextCareerStats,
    dailyMissions: missionUpdate.next,
  };

  const claimed = claimUnlockedMilestones(draft, prevUnlockedIds);

  return {
    next: claimed.next,
    entry,
    rank,
    newlyUnlocked: claimed.newlyUnlocked,
    milestoneBonusCoins: claimed.bonusCoins,
    newlyCompletedMissions: missionUpdate.newlyCompleted,
    progressedMissionIds: missionUpdate.progressedIds,
  };
}
