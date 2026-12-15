import assert from 'node:assert/strict';
import test from 'node:test';
import { GameConfig } from './GameConfig';
import {
  evaluateAchievements,
  getAchievementSummary,
  getClosestMilestone,
  MAX_LEADERBOARD_ENTRIES,
  MILESTONE_ACHIEVEMENTS,
  recordRunToSaveData,
} from './Leaderboard';
import { getLevelProgress } from './Levels';
import { createDefaultSaveData, StorageManager, type KeyValueStore } from './Storage';
import type { RunSummary } from './types';

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

function makeSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  const score = overrides.score ?? 400;
  const distance = overrides.distance ?? score;
  const lv = getLevelProgress(distance);
  return {
    score,
    bestScore: overrides.bestScore ?? score,
    isNewBest: overrides.isNewBest ?? true,
    coinsCollected: overrides.coinsCollected ?? 15,
    distance,
    levelReached: overrides.levelReached ?? lv.level,
    levelName: overrides.levelName ?? lv.name,
    cause: overrides.cause ?? 'crash',
  };
}

test('recordRunToSaveData sorts runs descending, caps at Top 10, tracks levels, and computes exact rank', () => {
  let save = createDefaultSaveData();

  const scores = [300, 1200, 750, 1800, 450, 950, 2200, 600, 1500, 100, 820, 50];
  let lastRank: number | null = null;
  for (let i = 0; i < scores.length; i++) {
    const res = recordRunToSaveData(save, makeSummary({ score: scores[i], distance: scores[i] }), 1000 + i);
    save = res.next;
    lastRank = res.rank;
  }

  assert.equal(save.topRuns.length, MAX_LEADERBOARD_ENTRIES);
  assert.equal(save.topRuns[0].score, 2200);
  assert.equal(save.topRuns[0].level, getLevelProgress(2200).level);
  assert.equal(save.topRuns[1].score, 1800);
  assert.equal(save.topRuns[9].score, 300);
  assert.equal(lastRank, null, 'Score of 50 should not make Top 10');
  assert.equal(save.careerStats.totalRuns, scores.length);
  assert.equal(save.careerStats.highestLevel, getLevelProgress(2200).level);
  assert.equal(save.bestScore, 2200);

  // Tie-breaker: equal score with longer distance ranks higher
  const tieRes = recordRunToSaveData(
    save,
    makeSummary({ score: 2200, distance: 2600, coinsCollected: 40 }),
    5000
  );
  assert.equal(tieRes.rank, 1);
  assert.equal(tieRes.next.topRuns[0].distance, 2600);
  assert.equal(tieRes.next.careerStats.highestLevel, getLevelProgress(2600).level);
});

test('evaluateAchievements unlocks milestones with one-time coin payouts and tracks closest milestone', () => {
  let save = createDefaultSaveData();
  const initialSummary = getAchievementSummary(evaluateAchievements(save));
  assert.equal(initialSummary.unlocked, 0);
  assert.equal(initialSummary.total, MILESTONE_ACHIEVEMENTS.length);
  assert.equal(initialSummary.total, 12);

  // Run 1 (1050m => Lv 3): unlocks first_dash(+25), level_2(+50), score_500(+50), coins_50_run(+75), level_3(+100), dist_1000(+125) = +425 bonus coins
  const r1 = recordRunToSaveData(
    save,
    makeSummary({ score: 1100, distance: 1050, coinsCollected: 55 }),
    2000
  );
  save = r1.next;
  const r1Ids = r1.newlyUnlocked.map((a) => a.id).sort();
  assert.deepEqual(r1Ids, ['coins_50_run', 'dist_1000', 'first_dash', 'level_2', 'level_3', 'score_500']);
  assert.equal(r1.milestoneBonusCoins, 425);
  assert.equal(save.totalCoins, 55 + 425);

  // Run 2: same tier should NOT re-fire or double-pay already unlocked achievements
  const coinsBeforeR2 = save.totalCoins;
  const r2 = recordRunToSaveData(
    save,
    makeSummary({ score: 600, distance: 600, coinsCollected: 10 }),
    3000
  );
  save = r2.next;
  assert.deepEqual(r2.newlyUnlocked, []);
  assert.equal(r2.milestoneBonusCoins, 0);
  assert.equal(save.totalCoins, coinsBeforeR2 + 10);

  // Closest milestone should be a locked one with highest percent
  const closest = getClosestMilestone(evaluateAchievements(save));
  assert.ok(closest !== null && !closest.unlocked);

  // Run 3 (2150m => Lv 5): unlocks score_2500, coins_500_total, level_5, dist_2000
  const r3 = recordRunToSaveData(
    save,
    makeSummary({ score: 2800, distance: 2150, coinsCollected: 450 }),
    4000
  );
  save = r3.next;
  const r3Ids = r3.newlyUnlocked.map((a) => a.id).sort();
  assert.deepEqual(r3Ids, ['coins_500_total', 'dist_2000', 'level_5', 'score_2500']);
  assert.equal(r3.milestoneBonusCoins, 150 + 150 + 200 + 250);

  // Unlock all 11 Avengers -> Squad Starter & Avengers Assembled unlock
  save = { ...save, ownedSkins: GameConfig.SKINS.map((s) => s.id) };
  const finalProgress = evaluateAchievements(save);
  assert.equal(getAchievementSummary(finalProgress).unlocked, MILESTONE_ACHIEVEMENTS.length);
  assert.equal(getClosestMilestone(finalProgress), null);
});

test('StorageManager persists leaderboard runs, levels, and claimed achievements and migrates legacy saves', () => {
  const mem = createMemoryStore();
  // Simulate a legacy save from before leaderboard/levels existed
  mem.setItem(
    'street_dash_save_v1',
    JSON.stringify({
      bestScore: 980,
      totalCoins: 140,
      ownedSkins: ['iron_man', 'captain_america'],
      selectedSkinId: 'captain_america',
      settings: { sfxEnabled: true, musicEnabled: false, vibrationEnabled: true },
    })
  );

  const storage = new StorageManager(mem);
  const migrated = storage.load();
  assert.equal(migrated.bestScore, 980);
  assert.equal(migrated.totalCoins, 140);
  assert.deepEqual(migrated.topRuns, []);
  assert.deepEqual(migrated.claimedAchievements, []);
  assert.equal(migrated.careerStats.lifetimeCoins, 140);
  assert.equal(migrated.careerStats.highestLevel, 1);

  // Record a run, save, reload, and verify persistence
  const recorded = recordRunToSaveData(
    migrated,
    makeSummary({ score: 1350, distance: 1200, coinsCollected: 42 }),
    9999
  );
  storage.save(recorded.next);

  const reloaded = storage.load();
  assert.equal(reloaded.topRuns.length, 1);
  assert.equal(reloaded.topRuns[0].score, 1350);
  assert.equal(reloaded.topRuns[0].level, 3);
  assert.equal(reloaded.topRuns[0].heroId, 'captain_america');
  assert.equal(reloaded.careerStats.totalRuns, 1);
  assert.equal(reloaded.careerStats.highestLevel, 3);
  assert.equal(reloaded.careerStats.lifetimeCoins, 140 + 42 + recorded.milestoneBonusCoins);
  assert.ok(reloaded.claimedAchievements.includes('level_3'));

  // Reset wipes leaderboard, levels, and milestones cleanly
  const wiped = storage.reset();
  assert.deepEqual(wiped.topRuns, []);
  assert.deepEqual(wiped.claimedAchievements, []);
  assert.equal(wiped.careerStats.totalRuns, 0);
  assert.equal(wiped.careerStats.highestLevel, 1);
});
