import type {
  DailyMissionItem,
  DailyMissionMetric,
  DailyMissionScope,
  DailyMissionState,
  RunMissionMetrics,
  RunSummary,
  SaveData,
} from './types';

export interface DailyMissionTemplate {
  id: string;
  title: string;
  description: string;
  metric: DailyMissionMetric;
  scope: DailyMissionScope;
  target: number;
  unit: string;
  rewardCoins: number;
}

export const DAILY_ALL_COMPLETE_BONUS_COINS = 250;

/**
 * Slot 1: Single-run movement & stunt skill goals (sliding, jumping, lane weaving).
 */
export const SLOT_A_TEMPLATES: readonly DailyMissionTemplate[] = [
  {
    id: 'slide_5_run',
    title: 'Low Profile',
    description: 'Slide 5 times in a single run',
    metric: 'slides',
    scope: 'single_run',
    target: 5,
    unit: 'slides',
    rewardCoins: 120,
  },
  {
    id: 'jump_10_run',
    title: 'Sky Hopper',
    description: 'Jump 10 times in a single run',
    metric: 'jumps',
    scope: 'single_run',
    target: 10,
    unit: 'jumps',
    rewardCoins: 120,
  },
  {
    id: 'lanes_18_run',
    title: 'Lane Weaver',
    description: 'Switch lanes 18 times in a single run',
    metric: 'lane_switches',
    scope: 'single_run',
    target: 18,
    unit: 'switches',
    rewardCoins: 130,
  },
  {
    id: 'slide_8_run',
    title: 'Tunnel Slider',
    description: 'Slide 8 times in a single run',
    metric: 'slides',
    scope: 'single_run',
    target: 8,
    unit: 'slides',
    rewardCoins: 160,
  },
] as const;

/**
 * Slot 2: Single-run coin & power-up pickup goals.
 */
export const SLOT_B_TEMPLATES: readonly DailyMissionTemplate[] = [
  {
    id: 'coins_50_run',
    title: 'Coin Dash',
    description: 'Collect 50 coins in a single run',
    metric: 'coins',
    scope: 'single_run',
    target: 50,
    unit: 'coins',
    rewardCoins: 150,
  },
  {
    id: 'powerups_2_run',
    title: 'Gear Up',
    description: 'Pick up 2 power-ups in a single run',
    metric: 'power_ups',
    scope: 'single_run',
    target: 2,
    unit: 'power-ups',
    rewardCoins: 140,
  },
  {
    id: 'coins_75_run',
    title: 'Gold Rush',
    description: 'Collect 75 coins in a single run',
    metric: 'coins',
    scope: 'single_run',
    target: 75,
    unit: 'coins',
    rewardCoins: 200,
  },
  {
    id: 'powerups_3_run',
    title: 'Power Collector',
    description: 'Pick up 3 power-ups in a single run',
    metric: 'power_ups',
    scope: 'single_run',
    target: 3,
    unit: 'power-ups',
    rewardCoins: 180,
  },
] as const;

/**
 * Slot 3: Distance, score, or daily cumulative endurance goals.
 */
export const SLOT_C_TEMPLATES: readonly DailyMissionTemplate[] = [
  {
    id: 'dist_400_run',
    title: 'Block Sprinter',
    description: 'Run 400m in a single run',
    metric: 'distance',
    scope: 'single_run',
    target: 400,
    unit: 'm',
    rewardCoins: 150,
  },
  {
    id: 'coins_150_day',
    title: 'Daily Vault',
    description: 'Collect 150 coins across runs today',
    metric: 'coins',
    scope: 'daily_total',
    target: 150,
    unit: 'coins',
    rewardCoins: 200,
  },
  {
    id: 'runs_3_day',
    title: 'Triple Shift',
    description: 'Complete 3 runs today',
    metric: 'runs',
    scope: 'daily_total',
    target: 3,
    unit: 'runs',
    rewardCoins: 150,
  },
  {
    id: 'dist_1000_day',
    title: 'Street Marathon',
    description: 'Run 1,000m total today',
    metric: 'distance',
    scope: 'daily_total',
    target: 1000,
    unit: 'm',
    rewardCoins: 220,
  },
  {
    id: 'score_800_run',
    title: 'Score Chaser',
    description: 'Score 800 points in a single run',
    metric: 'score',
    scope: 'single_run',
    target: 800,
    unit: 'pts',
    rewardCoins: 180,
  },
  {
    id: 'slides_12_day',
    title: 'Slide Streak',
    description: 'Slide 12 times total today',
    metric: 'slides',
    scope: 'daily_total',
    target: 12,
    unit: 'slides',
    rewardCoins: 160,
  },
] as const;

export const ALL_DAILY_MISSION_TEMPLATES: readonly DailyMissionTemplate[] = [
  ...SLOT_A_TEMPLATES,
  ...SLOT_B_TEMPLATES,
  ...SLOT_C_TEMPLATES,
];

const TEMPLATE_BY_ID = new Map<string, DailyMissionTemplate>(
  ALL_DAILY_MISSION_TEMPLATES.map((t) => [t.id, t])
);

export function getLocalDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMsUntilNextDay(now: Date = new Date()): number {
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, nextMidnight.getTime() - now.getTime());
}

export function formatResetCountdown(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  const seconds = clamped % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function hashDateKey(dateKey: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function toMissionItem(template: DailyMissionTemplate): DailyMissionItem {
  return {
    id: template.id,
    title: template.title,
    description: template.description,
    metric: template.metric,
    scope: template.scope,
    target: template.target,
    unit: template.unit,
    progress: 0,
    rewardCoins: template.rewardCoins,
    completed: false,
    claimed: false,
  };
}

/**
 * Generates a deterministic set of 3 distinct daily missions for the given calendar date.
 * Ensures a varied mix of single-run action/coin goals and daily endurance goals.
 */
export function createDailyMissionState(dateKey: string = getLocalDateKey()): DailyMissionState {
  const seed = hashDateKey(dateKey);
  const aIdx = seed % SLOT_A_TEMPLATES.length;
  const bIdx = Math.floor(seed / 7) % SLOT_B_TEMPLATES.length;

  const slotA = SLOT_A_TEMPLATES[aIdx];
  const slotB = SLOT_B_TEMPLATES[bIdx];

  // Pick a Slot C mission that avoids duplicating Slot A/B's exact metric when possible
  const startC = Math.floor(seed / 29) % SLOT_C_TEMPLATES.length;
  let slotC = SLOT_C_TEMPLATES[startC];
  for (let offset = 0; offset < SLOT_C_TEMPLATES.length; offset++) {
    const candidate = SLOT_C_TEMPLATES[(startC + offset) % SLOT_C_TEMPLATES.length];
    if (candidate.metric !== slotA.metric && candidate.metric !== slotB.metric) {
      slotC = candidate;
      break;
    }
  }

  return {
    dateKey,
    missions: [toMissionItem(slotA), toMissionItem(slotB), toMissionItem(slotC)],
    allCompleteBonusCoins: DAILY_ALL_COMPLETE_BONUS_COINS,
    allCompleteBonusClaimed: false,
  };
}

/**
 * Sanitizes persisted daily mission state and automatically rolls over to fresh missions
 * whenever the local calendar date changes.
 */
export function ensureDailyMissionsForDate(
  raw: unknown,
  dateKey: string = getLocalDateKey()
): DailyMissionState {
  const fresh = createDailyMissionState(dateKey);
  if (!raw || typeof raw !== 'object') return fresh;

  const obj = raw as Partial<DailyMissionState>;
  if (typeof obj.dateKey !== 'string' || obj.dateKey !== dateKey) {
    return fresh;
  }

  if (!Array.isArray(obj.missions) || obj.missions.length === 0) {
    return fresh;
  }

  const sanitizedMissions: DailyMissionItem[] = [];
  const seenIds = new Set<string>();

  for (const item of obj.missions) {
    if (!item || typeof item !== 'object') continue;
    const rawItem = item as Partial<DailyMissionItem>;
    if (typeof rawItem.id !== 'string' || seenIds.has(rawItem.id)) continue;
    const tpl = TEMPLATE_BY_ID.get(rawItem.id);
    if (!tpl) continue;

    seenIds.add(tpl.id);
    const rawProgress =
      typeof rawItem.progress === 'number' && Number.isFinite(rawItem.progress) && rawItem.progress >= 0
        ? Math.floor(rawItem.progress)
        : 0;
    const completed = Boolean(rawItem.completed) || rawProgress >= tpl.target;
    const progress = completed ? tpl.target : Math.min(tpl.target, rawProgress);
    const claimed = completed && Boolean(rawItem.claimed);

    sanitizedMissions.push({
      id: tpl.id,
      title: tpl.title,
      description: tpl.description,
      metric: tpl.metric,
      scope: tpl.scope,
      target: tpl.target,
      unit: tpl.unit,
      progress,
      rewardCoins: tpl.rewardCoins,
      completed,
      claimed,
    });
  }

  if (sanitizedMissions.length !== 3) {
    return fresh;
  }

  const allCompleted = sanitizedMissions.every((m) => m.completed);
  return {
    dateKey,
    missions: sanitizedMissions,
    allCompleteBonusCoins: DAILY_ALL_COMPLETE_BONUS_COINS,
    allCompleteBonusClaimed: allCompleted && Boolean(obj.allCompleteBonusClaimed),
  };
}

export function extractRunMissionMetrics(summary: RunSummary): RunMissionMetrics {
  return {
    coins: Math.max(0, Math.floor(summary.coinsCollected)),
    slides: Math.max(0, Math.floor(summary.slides ?? 0)),
    jumps: Math.max(0, Math.floor(summary.jumps ?? 0)),
    distance: Math.max(0, Math.floor(summary.distance)),
    laneSwitches: Math.max(0, Math.floor(summary.laneSwitches ?? 0)),
    powerUpsCollected: Math.max(0, Math.floor(summary.powerUpsCollected ?? 0)),
    score: Math.max(0, Math.floor(summary.score)),
  };
}

function getMetricValue(metric: DailyMissionMetric, metrics: RunMissionMetrics, isFinishedRun: boolean): number {
  switch (metric) {
    case 'coins':
      return metrics.coins;
    case 'slides':
      return metrics.slides;
    case 'jumps':
      return metrics.jumps;
    case 'distance':
      return metrics.distance;
    case 'lane_switches':
      return metrics.laneSwitches;
    case 'power_ups':
      return metrics.powerUpsCollected;
    case 'score':
      return metrics.score;
    case 'runs':
      return isFinishedRun ? 1 : 0;
  }
}

export interface ApplyRunMissionsResult {
  next: DailyMissionState;
  newlyCompleted: DailyMissionItem[];
  progressedIds: string[];
}

/**
 * Applies a finished run's metrics to today's daily missions.
 * - Single-run missions keep the best single-run progress achieved today and complete when a run hits target.
 * - Daily-total missions accumulate across all runs played today.
 */
export function applyRunToDailyMissions(
  state: DailyMissionState,
  metrics: RunMissionMetrics,
  dateKey: string = getLocalDateKey()
): ApplyRunMissionsResult {
  const active = ensureDailyMissionsForDate(state, dateKey);
  const newlyCompleted: DailyMissionItem[] = [];
  const progressedIds: string[] = [];

  const nextMissions = active.missions.map((mission) => {
    if (mission.completed) return mission;

    const runVal = Math.max(0, Math.floor(getMetricValue(mission.metric, metrics, true)));
    const nextProgress =
      mission.scope === 'single_run'
        ? Math.min(mission.target, Math.max(mission.progress, runVal))
        : Math.min(mission.target, mission.progress + runVal);

    const completed = nextProgress >= mission.target;
    if (nextProgress > mission.progress || completed) {
      progressedIds.push(mission.id);
    }

    const updated: DailyMissionItem = {
      ...mission,
      progress: completed ? mission.target : nextProgress,
      completed,
    };

    if (completed) {
      newlyCompleted.push(updated);
    }

    return updated;
  });

  return {
    next: {
      ...active,
      missions: nextMissions,
    },
    newlyCompleted,
    progressedIds,
  };
}

/**
 * Returns incomplete missions that have just met their target during an active run
 * (used for live celebratory HUD banners without mutating saved state mid-run).
 */
export function evaluateLiveCompletedMissions(
  state: DailyMissionState,
  liveMetrics: RunMissionMetrics
): DailyMissionItem[] {
  const hit: DailyMissionItem[] = [];
  for (const mission of state.missions) {
    if (mission.completed) continue;
    if (mission.metric === 'runs') continue;
    const liveVal = Math.max(0, Math.floor(getMetricValue(mission.metric, liveMetrics, false)));
    const effective =
      mission.scope === 'single_run' ? liveVal : mission.progress + liveVal;
    if (effective >= mission.target) {
      hit.push(mission);
    }
  }
  return hit;
}

export function getDailyMissionsSummary(state: DailyMissionState): {
  completedCount: number;
  claimedCount: number;
  totalCount: number;
  unclaimedMissionCount: number;
  canClaimAllBonus: boolean;
  totalClaimableCount: number;
  totalClaimableCoins: number;
} {
  let completedCount = 0;
  let claimedCount = 0;
  let unclaimedMissionCount = 0;
  let totalClaimableCoins = 0;

  for (const m of state.missions) {
    if (m.completed) {
      completedCount++;
      if (m.claimed) {
        claimedCount++;
      } else {
        unclaimedMissionCount++;
        totalClaimableCoins += m.rewardCoins;
      }
    }
  }

  const allCompleted = state.missions.length > 0 && completedCount === state.missions.length;
  const canClaimAllBonus = allCompleted && !state.allCompleteBonusClaimed;
  if (canClaimAllBonus) {
    totalClaimableCoins += state.allCompleteBonusCoins;
  }

  return {
    completedCount,
    claimedCount,
    totalCount: state.missions.length,
    unclaimedMissionCount,
    canClaimAllBonus,
    totalClaimableCount: unclaimedMissionCount + (canClaimAllBonus ? 1 : 0),
    totalClaimableCoins,
  };
}

export function claimDailyMissionReward(
  save: SaveData,
  missionId: string,
  dateKey: string = getLocalDateKey()
): {
  next: SaveData;
  claimedMission: DailyMissionItem | null;
  rewardCoins: number;
} {
  const active = ensureDailyMissionsForDate(save.dailyMissions, dateKey);
  const targetMission = active.missions.find((m) => m.id === missionId);

  if (!targetMission || !targetMission.completed || targetMission.claimed) {
    return {
      next: active === save.dailyMissions ? save : { ...save, dailyMissions: active },
      claimedMission: null,
      rewardCoins: 0,
    };
  }

  const rewardCoins = targetMission.rewardCoins;
  const updatedMission: DailyMissionItem = { ...targetMission, claimed: true };
  const nextMissions = active.missions.map((m) => (m.id === missionId ? updatedMission : m));

  const nextSave: SaveData = {
    ...save,
    totalCoins: save.totalCoins + rewardCoins,
    careerStats: {
      ...save.careerStats,
      lifetimeCoins: save.careerStats.lifetimeCoins + rewardCoins,
    },
    dailyMissions: {
      ...active,
      missions: nextMissions,
    },
  };

  return {
    next: nextSave,
    claimedMission: updatedMission,
    rewardCoins,
  };
}

export function claimDailyAllCompleteBonus(
  save: SaveData,
  dateKey: string = getLocalDateKey()
): {
  next: SaveData;
  claimed: boolean;
  rewardCoins: number;
} {
  const active = ensureDailyMissionsForDate(save.dailyMissions, dateKey);
  const allCompleted = active.missions.length > 0 && active.missions.every((m) => m.completed);

  if (!allCompleted || active.allCompleteBonusClaimed) {
    return {
      next: active === save.dailyMissions ? save : { ...save, dailyMissions: active },
      claimed: false,
      rewardCoins: 0,
    };
  }

  const rewardCoins = active.allCompleteBonusCoins;
  const nextSave: SaveData = {
    ...save,
    totalCoins: save.totalCoins + rewardCoins,
    careerStats: {
      ...save.careerStats,
      lifetimeCoins: save.careerStats.lifetimeCoins + rewardCoins,
    },
    dailyMissions: {
      ...active,
      allCompleteBonusClaimed: true,
    },
  };

  return {
    next: nextSave,
    claimed: true,
    rewardCoins,
  };
}
