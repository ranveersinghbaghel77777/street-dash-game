import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRunToDailyMissions,
  claimDailyAllCompleteBonus,
  claimDailyMissionReward,
  createDailyMissionState,
  DAILY_ALL_COMPLETE_BONUS_COINS,
  ensureDailyMissionsForDate,
  evaluateLiveCompletedMissions,
  formatResetCountdown,
  getDailyMissionsSummary,
  getLocalDateKey,
  SLOT_A_TEMPLATES,
  SLOT_B_TEMPLATES,
  SLOT_C_TEMPLATES,
} from './DailyMissions';
import { recordRunToSaveData } from './Leaderboard';
import { createDefaultSaveData, StorageManager, type KeyValueStore } from './Storage';
import type { DailyMissionState, RunSummary } from './types';

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

test('createDailyMissionState generates 3 deterministic unique missions per date and rotates across days', () => {
  const day1A = createDailyMissionState('2026-08-15');
  const day1B = createDailyMissionState('2026-08-15');
  const day2 = createDailyMissionState('2026-08-16');

  assert.equal(day1A.missions.length, 3);
  assert.deepEqual(day1A, day1B);
  assert.equal(new Set(day1A.missions.map((m) => m.id)).size, 3);
  assert.equal(day1A.allCompleteBonusCoins, DAILY_ALL_COMPLETE_BONUS_COINS);
  assert.equal(day1A.allCompleteBonusClaimed, false);

  // Different dates should produce fresh mission mixes over a week
  const weekSignatures = new Set(
    ['2026-08-15', '2026-08-16', '2026-08-17', '2026-08-18', '2026-08-19'].map((d) =>
      createDailyMissionState(d)
        .missions.map((m) => m.id)
        .join(',')
    )
  );
  assert.ok(weekSignatures.size >= 3, 'Daily missions should rotate across calendar days');
  assert.notEqual(day1A.dateKey, day2.dateKey);
});

test('single-run goals (collect 50 coins, slide 5 times) track best single attempt and complete cleanly', () => {
  const slideTpl = SLOT_A_TEMPLATES.find((t) => t.id === 'slide_5_run')!;
  const coinTpl = SLOT_B_TEMPLATES.find((t) => t.id === 'coins_50_run')!;
  const dailyRunTpl = SLOT_C_TEMPLATES.find((t) => t.id === 'runs_3_day')!;

  const customState: DailyMissionState = {
    dateKey: '2026-08-20',
    missions: [
      { ...slideTpl, progress: 0, completed: false, claimed: false },
      { ...coinTpl, progress: 0, completed: false, claimed: false },
      { ...dailyRunTpl, progress: 0, completed: false, claimed: false },
    ],
    allCompleteBonusCoins: DAILY_ALL_COMPLETE_BONUS_COINS,
    allCompleteBonusClaimed: false,
  };

  // Run 1: 3 slides & 30 coins -> single-run progress records best attempt (3/5, 30/50), runs -> 1/3
  const r1 = applyRunToDailyMissions(
    customState,
    { coins: 30, slides: 3, jumps: 2, distance: 180, laneSwitches: 6, powerUpsCollected: 0, score: 210 },
    '2026-08-20'
  );
  assert.equal(r1.newlyCompleted.length, 0);
  assert.equal(r1.next.missions[0].progress, 3);
  assert.equal(r1.next.missions[0].completed, false);
  assert.equal(r1.next.missions[1].progress, 30);
  assert.equal(r1.next.missions[1].completed, false);
  assert.equal(r1.next.missions[2].progress, 1);

  // Run 2: 2 slides & 25 coins -> single-run missions must NOT accumulate (still 3/5 and 30/50), runs -> 2/3
  const r2 = applyRunToDailyMissions(
    r1.next,
    { coins: 25, slides: 2, jumps: 1, distance: 120, laneSwitches: 4, powerUpsCollected: 0, score: 140 },
    '2026-08-20'
  );
  assert.equal(r2.next.missions[0].progress, 3);
  assert.equal(r2.next.missions[1].progress, 30);
  assert.equal(r2.next.missions[2].progress, 2);

  // Live mid-run check when hitting 5 slides and 50 coins
  const liveHits = evaluateLiveCompletedMissions(r2.next, {
    coins: 52,
    slides: 5,
    jumps: 4,
    distance: 420,
    laneSwitches: 12,
    powerUpsCollected: 1,
    score: 520,
  });
  assert.deepEqual(
    liveHits.map((m) => m.id),
    ['slide_5_run', 'coins_50_run']
  );

  // Run 3: 5 slides & 55 coins -> completes all 3 missions!
  const r3 = applyRunToDailyMissions(
    r2.next,
    { coins: 55, slides: 5, jumps: 4, distance: 420, laneSwitches: 12, powerUpsCollected: 1, score: 520 },
    '2026-08-20'
  );
  assert.equal(r3.newlyCompleted.length, 3);
  assert.equal(r3.next.missions.every((m) => m.completed), true);

  const summary = getDailyMissionsSummary(r3.next);
  assert.equal(summary.completedCount, 3);
  assert.equal(summary.unclaimedMissionCount, 3);
  assert.equal(summary.canClaimAllBonus, true);
  assert.equal(summary.totalClaimableCount, 4); // 3 missions + 1 all-complete bonus
});

test('claiming mission rewards and all-complete bonus awards coins once and blocks double-claim', () => {
  const dateKey = '2026-08-21';
  const base = createDefaultSaveData(dateKey);
  const slideTpl = SLOT_A_TEMPLATES.find((t) => t.id === 'slide_5_run')!;
  const coinTpl = SLOT_B_TEMPLATES.find((t) => t.id === 'coins_50_run')!;
  const distTpl = SLOT_C_TEMPLATES.find((t) => t.id === 'dist_400_run')!;

  base.dailyMissions = {
    dateKey,
    missions: [
      { ...slideTpl, progress: 5, completed: true, claimed: false },
      { ...coinTpl, progress: 50, completed: true, claimed: false },
      { ...distTpl, progress: 400, completed: true, claimed: false },
    ],
    allCompleteBonusCoins: DAILY_ALL_COMPLETE_BONUS_COINS,
    allCompleteBonusClaimed: false,
  };

  // Claim first mission
  const c1 = claimDailyMissionReward(base, 'slide_5_run', dateKey);
  assert.equal(c1.rewardCoins, slideTpl.rewardCoins);
  assert.equal(c1.next.totalCoins, slideTpl.rewardCoins);
  assert.equal(c1.next.careerStats.lifetimeCoins, slideTpl.rewardCoins);
  assert.equal(c1.next.dailyMissions.missions[0].claimed, true);

  // Double-claim must yield 0 coins
  const c1Dup = claimDailyMissionReward(c1.next, 'slide_5_run', dateKey);
  assert.equal(c1Dup.rewardCoins, 0);
  assert.equal(c1Dup.claimedMission, null);
  assert.equal(c1Dup.next.totalCoins, slideTpl.rewardCoins);

  // Claim all-complete bonus
  const bonus1 = claimDailyAllCompleteBonus(c1.next, dateKey);
  assert.equal(bonus1.claimed, true);
  assert.equal(bonus1.rewardCoins, DAILY_ALL_COMPLETE_BONUS_COINS);
  assert.equal(bonus1.next.totalCoins, slideTpl.rewardCoins + DAILY_ALL_COMPLETE_BONUS_COINS);
  assert.equal(bonus1.next.dailyMissions.allCompleteBonusClaimed, true);

  // Double-claim all-complete bonus blocked
  const bonus2 = claimDailyAllCompleteBonus(bonus1.next, dateKey);
  assert.equal(bonus2.claimed, false);
  assert.equal(bonus2.rewardCoins, 0);
});

test('calendar date rollover resets expired daily missions and StorageManager preserves active day progress', () => {
  const mem = createMemoryStore();
  const storage = new StorageManager(mem);
  const today = getLocalDateKey();

  // Save a legacy payload with no dailyMissions field -> migrates cleanly without crashing
  mem.setItem(
    'street_dash_save_v1',
    JSON.stringify({
      bestScore: 900,
      totalCoins: 420,
      ownedSkins: ['iron_man'],
      selectedSkinId: 'iron_man',
    })
  );
  const migrated = storage.load();
  assert.equal(migrated.bestScore, 900);
  assert.equal(migrated.totalCoins, 420);
  assert.equal(migrated.dailyMissions.dateKey, today);
  assert.equal(migrated.dailyMissions.missions.length, 3);

  // Record a run and verify daily missions persist across reload on the same day
  const runSummary: RunSummary = {
    score: 1200,
    bestScore: 1200,
    isNewBest: true,
    coinsCollected: 80,
    distance: 650,
    levelReached: 2,
    levelName: 'Midtown Rush',
    cause: 'crash',
    slides: 9,
    jumps: 12,
    laneSwitches: 22,
    powerUpsCollected: 3,
  };
  const recorded = recordRunToSaveData(migrated, runSummary, Date.now(), today);
  assert.ok(recorded.newlyCompletedMissions.length >= 2, 'Strong run should complete multiple daily missions');
  storage.save(recorded.next);

  const reloaded = storage.load();
  assert.equal(
    reloaded.dailyMissions.missions.filter((m) => m.completed).length,
    recorded.next.dailyMissions.missions.filter((m) => m.completed).length
  );

  // Next day rollover generates fresh unclaimed 0-progress missions
  const rolledOver = ensureDailyMissionsForDate(reloaded.dailyMissions, '2099-01-01');
  assert.equal(rolledOver.dateKey, '2099-01-01');
  assert.equal(rolledOver.missions.every((m) => m.progress === 0 && !m.completed && !m.claimed), true);
  assert.equal(rolledOver.allCompleteBonusClaimed, false);

  // Countdown formatting helper
  assert.equal(formatResetCountdown((5 * 3600 + 7 * 60) * 1000), '5h 07m');
  assert.equal(formatResetCountdown(95 * 1000), '1m 35s');
});
