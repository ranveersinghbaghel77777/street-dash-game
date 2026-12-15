import {
  createDailyMissionState,
  ensureDailyMissionsForDate,
  getLocalDateKey,
} from './DailyMissions';
import { GameConfig } from './GameConfig';
import {
  claimUnlockedMilestones,
  createDefaultCareerStats,
  evaluateAchievements,
  sanitizeCareerStats,
  sanitizeClaimedAchievements,
  sanitizeLeaderboardEntries,
} from './Leaderboard';
import { createDefaultLoginStreakState, sanitizeLoginStreakState } from './LoginStreak';
import type {
  AchievementDefinition,
  GameSettings,
  SaveData,
  SnowfallMode,
  WorldTourCityId,
} from './types';
import { createWordHuntState, ensureWordHuntForDate } from './WorldTour';

const STORAGE_KEY = 'street_dash_save_v1';
const DEFAULT_HOVERBOARD_COUNT = 3;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const DEFAULT_SKIN_ID = GameConfig.SKINS[0].id;

export function createDefaultSaveData(dateKey: string = getLocalDateKey()): SaveData {
  return {
    bestScore: 0,
    totalCoins: 0,
    hoverboardCount: DEFAULT_HOVERBOARD_COUNT,
    ownedSkins: [DEFAULT_SKIN_ID],
    selectedSkinId: DEFAULT_SKIN_ID,
    settings: {
      sfxEnabled: true,
      musicEnabled: true,
      vibrationEnabled: true,
      worldTourCity: 'auto',
      snowfallMode: 'auto',
    },
    topRuns: [],
    careerStats: createDefaultCareerStats(),
    claimedAchievements: [],
    dailyMissions: createDailyMissionState(dateKey),
    wordHunt: createWordHuntState(dateKey),
    loginStreak: createDefaultLoginStreakState(),
  };
}

function getBrowserStore(): KeyValueStore | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export class StorageManager {
  private store: KeyValueStore | null;

  constructor(store?: KeyValueStore | null) {
    this.store = store === undefined ? getBrowserStore() : store;
  }

  load(): SaveData {
    const fallback = createDefaultSaveData();
    if (!this.store) return fallback;

    try {
      const raw = this.store.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<SaveData>;

      const validSkinIds = new Set(GameConfig.SKINS.map((s) => s.id));
      const ownedSkins = Array.isArray(parsed.ownedSkins)
        ? Array.from(
            new Set([
              DEFAULT_SKIN_ID,
              ...parsed.ownedSkins.filter((id) => typeof id === 'string' && validSkinIds.has(id)),
            ])
          )
        : [DEFAULT_SKIN_ID];

      const selectedSkinId =
        typeof parsed.selectedSkinId === 'string' && ownedSkins.includes(parsed.selectedSkinId)
          ? parsed.selectedSkinId
          : DEFAULT_SKIN_ID;

      const validCities: readonly WorldTourCityId[] = ['auto', 'mumbai', 'tokyo', 'new_york'];
      const validSnow: readonly SnowfallMode[] = ['auto', 'on', 'off'];
      const rawCity = parsed.settings?.worldTourCity;
      const rawSnow = parsed.settings?.snowfallMode;

      const settings: GameSettings = {
        sfxEnabled: typeof parsed.settings?.sfxEnabled === 'boolean' ? parsed.settings.sfxEnabled : true,
        musicEnabled: typeof parsed.settings?.musicEnabled === 'boolean' ? parsed.settings.musicEnabled : true,
        vibrationEnabled:
          typeof parsed.settings?.vibrationEnabled === 'boolean' ? parsed.settings.vibrationEnabled : true,
        worldTourCity: validCities.includes(rawCity as WorldTourCityId)
          ? (rawCity as WorldTourCityId)
          : 'auto',
        snowfallMode: validSnow.includes(rawSnow as SnowfallMode)
          ? (rawSnow as SnowfallMode)
          : 'auto',
      };

      const totalCoins =
        typeof parsed.totalCoins === 'number' && Number.isFinite(parsed.totalCoins) && parsed.totalCoins >= 0
          ? Math.floor(parsed.totalCoins)
          : 0;

      const hoverboardCount =
        typeof parsed.hoverboardCount === 'number' &&
        Number.isFinite(parsed.hoverboardCount) &&
        parsed.hoverboardCount >= 0
          ? Math.floor(parsed.hoverboardCount)
          : DEFAULT_HOVERBOARD_COUNT;

      const topRuns = sanitizeLeaderboardEntries(parsed.topRuns);
      const topScore = topRuns.length > 0 ? topRuns[0].score : 0;
      const bestScore = Math.max(
        typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0
          ? Math.floor(parsed.bestScore)
          : 0,
        topScore
      );
      const careerStats = sanitizeCareerStats(parsed.careerStats, topRuns, totalCoins);
      const claimedAchievements = sanitizeClaimedAchievements(parsed.claimedAchievements);
      const todayKey = getLocalDateKey();
      const dailyMissions = ensureDailyMissionsForDate(parsed.dailyMissions, todayKey);
      const wordHunt = ensureWordHuntForDate(parsed.wordHunt, todayKey);
      const loginStreak = sanitizeLoginStreakState(parsed.loginStreak);

      return {
        bestScore,
        totalCoins,
        hoverboardCount,
        ownedSkins,
        selectedSkinId,
        settings,
        topRuns,
        careerStats,
        claimedAchievements,
        dailyMissions,
        wordHunt,
        loginStreak,
      };
    } catch {
      return fallback;
    }
  }

  save(data: SaveData): void {
    if (!this.store) return;
    try {
      this.store.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  reset(): SaveData {
    const fresh = createDefaultSaveData();
    if (this.store) {
      try {
        this.store.removeItem(STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    this.save(fresh);
    return fresh;
  }
}

export function buyOrSelectSkin(
  data: SaveData,
  skinId: string
): {
  next: SaveData;
  status: 'selected' | 'purchased' | 'insufficient_coins' | 'invalid';
  newlyUnlocked: AchievementDefinition[];
  milestoneBonusCoins: number;
} {
  const skin = GameConfig.SKINS.find((s) => s.id === skinId);
  if (!skin) {
    return { next: data, status: 'invalid', newlyUnlocked: [], milestoneBonusCoins: 0 };
  }

  if (data.ownedSkins.includes(skin.id)) {
    return {
      next: { ...data, selectedSkinId: skin.id },
      status: 'selected',
      newlyUnlocked: [],
      milestoneBonusCoins: 0,
    };
  }

  if (data.totalCoins < skin.price) {
    return { next: data, status: 'insufficient_coins', newlyUnlocked: [], milestoneBonusCoins: 0 };
  }

  const prevUnlockedIds = new Set(
    evaluateAchievements(data)
      .filter((a) => a.unlocked)
      .map((a) => a.definition.id)
  );

  const purchasedDraft: SaveData = {
    ...data,
    totalCoins: data.totalCoins - skin.price,
    ownedSkins: [...data.ownedSkins, skin.id],
    selectedSkinId: skin.id,
  };

  const claimed = claimUnlockedMilestones(purchasedDraft, prevUnlockedIds);

  return {
    next: claimed.next,
    status: 'purchased',
    newlyUnlocked: claimed.newlyUnlocked,
    milestoneBonusCoins: claimed.bonusCoins,
  };
}
