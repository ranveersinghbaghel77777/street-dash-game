import { getLocalDateKey } from './DailyMissions';
import { GameConfig, getSkinById } from './GameConfig';
import { claimUnlockedMilestones, evaluateAchievements } from './Leaderboard';
import type {
  AchievementDefinition,
  LoginStreakState,
  RunnerSkin,
  SaveData,
  SkinRarity,
} from './types';

export interface LoginStreakReward {
  day: number; // 1..7
  title: string;
  coins: number;
  hoverboards: number;
  skinId?: string;
  duplicateSkinCoins?: number;
  rarity?: SkinRarity;
}

export type LoginStreakDayStatus = 'claimed' | 'claimable' | 'locked';

export interface LoginStreakDayView {
  reward: LoginStreakReward;
  skin: RunnerSkin | null;
  skinAlreadyOwned: boolean;
  status: LoginStreakDayStatus;
  isNextUpcoming: boolean;
}

export interface LoginStreakView {
  todayKey: string;
  canClaimToday: boolean;
  claimedToday: boolean;
  effectiveCurrentStreak: number;
  longestStreak: number;
  totalDaysClaimed: number;
  cyclesCompleted: number;
  activeClaimDay: number | null; // 1..7 when claimable today, else null
  nextRewardDay: number; // 1..7 (today's reward if claimable, else tomorrow's)
  streakBroken: boolean;
  previousBrokenStreak: number;
  days: LoginStreakDayView[];
}

export interface LoginStreakClaimResult {
  next: SaveData;
  claimed: boolean;
  dayNumber: number | null;
  newStreakCount: number;
  reward: LoginStreakReward | null;
  coinsGranted: number;
  hoverboardsGranted: number;
  unlockedSkin: RunnerSkin | null;
  wasDuplicateSkin: boolean;
  duplicateSkinBonusCoins: number;
  newlyUnlockedAchievements: AchievementDefinition[];
  milestoneBonusCoins: number;
}

export const LOGIN_STREAK_CYCLE_LENGTH = 7;

export const LOGIN_STREAK_REWARDS: readonly LoginStreakReward[] = [
  {
    day: 1,
    title: 'Starter Surge',
    coins: 150,
    hoverboards: 0,
  },
  {
    day: 2,
    title: 'Track Boost',
    coins: 250,
    hoverboards: 1,
  },
  {
    day: 3,
    title: 'Rare Hero Unlock',
    coins: 250,
    hoverboards: 0,
    skinId: 'scarlet_witch',
    duplicateSkinCoins: 1000,
    rarity: 'rare',
  },
  {
    day: 4,
    title: 'Coin Rush',
    coins: 450,
    hoverboards: 1,
  },
  {
    day: 5,
    title: 'Epic Hero Unlock',
    coins: 500,
    hoverboards: 0,
    skinId: 'black_panther',
    duplicateSkinCoins: 1500,
    rarity: 'epic',
  },
  {
    day: 6,
    title: 'Board Stockpile',
    coins: 850,
    hoverboards: 2,
  },
  {
    day: 7,
    title: 'Mythic Jackpot',
    coins: 1200,
    hoverboards: 2,
    skinId: 'doomsday',
    duplicateSkinCoins: 2500,
    rarity: 'mythic',
  },
] as const;

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Parses a YYYY-MM-DD calendar date key into an integer UTC day index.
 * Returns null if malformed or representing an invalid calendar date (e.g. 2026-02-30).
 */
export function parseDateKeyToUtcDay(dateKey: string): number | null {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utcMs / MS_PER_DAY);
}

/**
 * Exact DST-safe calendar day difference: positive when toKey is after fromKey.
 */
export function getCalendarDayDiff(fromKey: string, toKey: string): number | null {
  const fromDay = parseDateKeyToUtcDay(fromKey);
  const toDay = parseDateKeyToUtcDay(toKey);
  if (fromDay === null || toDay === null) return null;
  return toDay - fromDay;
}

export function createDefaultLoginStreakState(): LoginStreakState {
  return {
    currentStreak: 0,
    longestStreak: 0,
    totalDaysClaimed: 0,
    cyclesCompleted: 0,
    lastClaimDateKey: null,
    claimedSkinIds: [],
  };
}

export function sanitizeLoginStreakState(raw: unknown): LoginStreakState {
  const fallback = createDefaultLoginStreakState();
  if (!raw || typeof raw !== 'object') return fallback;

  const obj = raw as Partial<LoginStreakState>;
  const validSkinIds = new Set(GameConfig.SKINS.map((s) => s.id));

  const lastClaimDateKey =
    typeof obj.lastClaimDateKey === 'string' && parseDateKeyToUtcDay(obj.lastClaimDateKey) !== null
      ? obj.lastClaimDateKey
      : null;

  const currentStreak =
    lastClaimDateKey !== null &&
    typeof obj.currentStreak === 'number' &&
    Number.isFinite(obj.currentStreak) &&
    obj.currentStreak >= 0
      ? Math.floor(obj.currentStreak)
      : 0;

  const totalDaysClaimed =
    typeof obj.totalDaysClaimed === 'number' &&
    Number.isFinite(obj.totalDaysClaimed) &&
    obj.totalDaysClaimed >= 0
      ? Math.max(currentStreak, Math.floor(obj.totalDaysClaimed))
      : currentStreak;

  const longestStreak =
    typeof obj.longestStreak === 'number' &&
    Number.isFinite(obj.longestStreak) &&
    obj.longestStreak >= 0
      ? Math.max(currentStreak, Math.floor(obj.longestStreak))
      : currentStreak;

  const cyclesCompleted =
    typeof obj.cyclesCompleted === 'number' &&
    Number.isFinite(obj.cyclesCompleted) &&
    obj.cyclesCompleted >= 0
      ? Math.floor(obj.cyclesCompleted)
      : Math.floor(currentStreak / LOGIN_STREAK_CYCLE_LENGTH);

  const claimedSkinIds = Array.isArray(obj.claimedSkinIds)
    ? Array.from(
        new Set(
          obj.claimedSkinIds.filter(
            (id): id is string => typeof id === 'string' && validSkinIds.has(id)
          )
        )
      )
    : [];

  return {
    currentStreak,
    longestStreak,
    totalDaysClaimed,
    cyclesCompleted,
    lastClaimDateKey,
    claimedSkinIds,
  };
}

export function getLoginStreakView(
  rawState: LoginStreakState | undefined,
  ownedSkins: readonly string[],
  todayKey: string = getLocalDateKey()
): LoginStreakView {
  const state = sanitizeLoginStreakState(rawState);
  const ownedSet = new Set(ownedSkins);
  const dayDiff = state.lastClaimDateKey
    ? getCalendarDayDiff(state.lastClaimDateKey, todayKey)
    : null;

  let canClaimToday = false;
  let claimedToday = false;
  let effectiveCurrentStreak = 0;
  let completedCycleDays = 0;
  let activeClaimDay: number | null = null;
  let nextRewardDay = 1;
  let streakBroken = false;
  let previousBrokenStreak = 0;

  if (dayDiff === null) {
    // First-ever visit
    canClaimToday = true;
    effectiveCurrentStreak = 0;
    completedCycleDays = 0;
    activeClaimDay = 1;
    nextRewardDay = 1;
  } else if (dayDiff === 0) {
    // Already claimed today
    claimedToday = true;
    canClaimToday = false;
    effectiveCurrentStreak = Math.max(1, state.currentStreak);
    completedCycleDays = ((effectiveCurrentStreak - 1) % LOGIN_STREAK_CYCLE_LENGTH) + 1;
    activeClaimDay = null;
    nextRewardDay = (effectiveCurrentStreak % LOGIN_STREAK_CYCLE_LENGTH) + 1;
  } else if (dayDiff === 1) {
    // Consecutive day ready to claim
    canClaimToday = true;
    effectiveCurrentStreak = state.currentStreak;
    completedCycleDays = state.currentStreak % LOGIN_STREAK_CYCLE_LENGTH;
    activeClaimDay = completedCycleDays + 1;
    nextRewardDay = activeClaimDay;
  } else if (dayDiff > 1) {
    // Missed at least one full calendar day -> reset streak to Day 1
    canClaimToday = true;
    streakBroken = state.currentStreak > 0;
    previousBrokenStreak = state.currentStreak;
    effectiveCurrentStreak = 0;
    completedCycleDays = 0;
    activeClaimDay = 1;
    nextRewardDay = 1;
  } else {
    // System clock rolled backwards before lastClaimDateKey -> safely lock claiming
    claimedToday = true;
    canClaimToday = false;
    effectiveCurrentStreak = state.currentStreak;
    completedCycleDays =
      effectiveCurrentStreak > 0
        ? ((effectiveCurrentStreak - 1) % LOGIN_STREAK_CYCLE_LENGTH) + 1
        : 0;
    activeClaimDay = null;
    nextRewardDay = (effectiveCurrentStreak % LOGIN_STREAK_CYCLE_LENGTH) + 1;
  }

  const days: LoginStreakDayView[] = LOGIN_STREAK_REWARDS.map((reward) => {
    let status: LoginStreakDayStatus;
    if (activeClaimDay !== null) {
      if (reward.day < activeClaimDay) {
        status = 'claimed';
      } else if (reward.day === activeClaimDay) {
        status = 'claimable';
      } else {
        status = 'locked';
      }
    } else {
      status = reward.day <= completedCycleDays ? 'claimed' : 'locked';
    }

    const skin = reward.skinId ? getSkinById(reward.skinId) : null;
    const skinAlreadyOwned = reward.skinId ? ownedSet.has(reward.skinId) : false;
    const isNextUpcoming = !canClaimToday && reward.day === nextRewardDay && completedCycleDays < 7;

    return {
      reward,
      skin,
      skinAlreadyOwned,
      status,
      isNextUpcoming,
    };
  });

  return {
    todayKey,
    canClaimToday,
    claimedToday,
    effectiveCurrentStreak,
    longestStreak: state.longestStreak,
    totalDaysClaimed: state.totalDaysClaimed,
    cyclesCompleted: state.cyclesCompleted,
    activeClaimDay,
    nextRewardDay,
    streakBroken,
    previousBrokenStreak,
    days,
  };
}

export function claimDailyLoginStreak(
  save: SaveData,
  todayKey: string = getLocalDateKey()
): LoginStreakClaimResult {
  const currentState = sanitizeLoginStreakState(save.loginStreak);
  const view = getLoginStreakView(currentState, save.ownedSkins, todayKey);

  if (!view.canClaimToday || view.activeClaimDay === null) {
    return {
      next: save,
      claimed: false,
      dayNumber: null,
      newStreakCount: view.effectiveCurrentStreak,
      reward: null,
      coinsGranted: 0,
      hoverboardsGranted: 0,
      unlockedSkin: null,
      wasDuplicateSkin: false,
      duplicateSkinBonusCoins: 0,
      newlyUnlockedAchievements: [],
      milestoneBonusCoins: 0,
    };
  }

  const dayNumber = view.activeClaimDay;
  const reward = LOGIN_STREAK_REWARDS[dayNumber - 1];
  const newStreakCount = view.effectiveCurrentStreak + 1;
  const completedCycleNow = dayNumber === LOGIN_STREAK_CYCLE_LENGTH;

  const prevUnlockedIds = new Set(
    evaluateAchievements(save)
      .filter((a) => a.unlocked)
      .map((a) => a.definition.id)
  );

  let unlockedSkin: RunnerSkin | null = null;
  let wasDuplicateSkin = false;
  let duplicateSkinBonusCoins = 0;
  let nextOwnedSkins = save.ownedSkins;
  let nextClaimedSkinIds = currentState.claimedSkinIds;

  if (reward.skinId) {
    const candidateSkin = getSkinById(reward.skinId);
    if (save.ownedSkins.includes(candidateSkin.id)) {
      wasDuplicateSkin = true;
      duplicateSkinBonusCoins = reward.duplicateSkinCoins ?? 500;
    } else {
      unlockedSkin = candidateSkin;
      nextOwnedSkins = [...save.ownedSkins, candidateSkin.id];
      if (!nextClaimedSkinIds.includes(candidateSkin.id)) {
        nextClaimedSkinIds = [...nextClaimedSkinIds, candidateSkin.id];
      }
    }
  }

  const coinsGranted = reward.coins + duplicateSkinBonusCoins;
  const hoverboardsGranted = reward.hoverboards;

  const nextLoginStreak: LoginStreakState = {
    currentStreak: newStreakCount,
    longestStreak: Math.max(currentState.longestStreak, newStreakCount),
    totalDaysClaimed: currentState.totalDaysClaimed + 1,
    cyclesCompleted: currentState.cyclesCompleted + (completedCycleNow ? 1 : 0),
    lastClaimDateKey: todayKey,
    claimedSkinIds: nextClaimedSkinIds,
  };

  const draft: SaveData = {
    ...save,
    totalCoins: save.totalCoins + coinsGranted,
    hoverboardCount: (save.hoverboardCount ?? 3) + hoverboardsGranted,
    ownedSkins: nextOwnedSkins,
    careerStats: {
      ...save.careerStats,
      lifetimeCoins: save.careerStats.lifetimeCoins + coinsGranted,
    },
    loginStreak: nextLoginStreak,
  };

  const milestoneResult = claimUnlockedMilestones(draft, prevUnlockedIds);

  return {
    next: milestoneResult.next,
    claimed: true,
    dayNumber,
    newStreakCount,
    reward,
    coinsGranted,
    hoverboardsGranted,
    unlockedSkin,
    wasDuplicateSkin,
    duplicateSkinBonusCoins,
    newlyUnlockedAchievements: milestoneResult.newlyUnlocked,
    milestoneBonusCoins: milestoneResult.bonusCoins,
  };
}
