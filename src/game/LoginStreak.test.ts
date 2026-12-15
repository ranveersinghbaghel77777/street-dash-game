import assert from 'node:assert/strict';
import test from 'node:test';
import {
  claimDailyLoginStreak,
  getCalendarDayDiff,
  getLoginStreakView,
  LOGIN_STREAK_REWARDS,
  parseDateKeyToUtcDay,
  sanitizeLoginStreakState,
} from './LoginStreak';
import { createDefaultSaveData, type KeyValueStore, StorageManager } from './Storage';

class MemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

test('calendar date diff handles leap years, month rollovers, and rejects invalid dates', () => {
  assert.equal(getCalendarDayDiff('2026-06-01', '2026-06-01'), 0);
  assert.equal(getCalendarDayDiff('2026-06-01', '2026-06-02'), 1);
  assert.equal(getCalendarDayDiff('2026-01-31', '2026-02-01'), 1);
  assert.equal(getCalendarDayDiff('2024-02-28', '2024-03-01'), 2); // leap year 2024
  assert.equal(getCalendarDayDiff('2026-02-28', '2026-03-01'), 1); // non-leap year 2026
  assert.equal(getCalendarDayDiff('2026-12-31', '2027-01-01'), 1);
  assert.equal(parseDateKeyToUtcDay('2026-02-30'), null);
  assert.equal(parseDateKeyToUtcDay('not-a-date'), null);
});

test('first visit starts at Day 1 claimable and prevents double-claiming on the same day', () => {
  const save = createDefaultSaveData('2026-06-01');
  const initialView = getLoginStreakView(save.loginStreak, save.ownedSkins, '2026-06-01');

  assert.equal(initialView.canClaimToday, true);
  assert.equal(initialView.activeClaimDay, 1);
  assert.equal(initialView.effectiveCurrentStreak, 0);
  assert.equal(initialView.days[0].status, 'claimable');
  assert.equal(initialView.days[1].status, 'locked');

  const claim1 = claimDailyLoginStreak(save, '2026-06-01');
  assert.equal(claim1.claimed, true);
  assert.equal(claim1.dayNumber, 1);
  assert.equal(claim1.newStreakCount, 1);
  assert.equal(claim1.coinsGranted, LOGIN_STREAK_REWARDS[0].coins);
  assert.equal(claim1.next.totalCoins, save.totalCoins + LOGIN_STREAK_REWARDS[0].coins + claim1.milestoneBonusCoins);
  assert.equal(claim1.next.loginStreak?.currentStreak, 1);
  assert.equal(claim1.next.loginStreak?.longestStreak, 1);
  assert.equal(claim1.next.loginStreak?.lastClaimDateKey, '2026-06-01');

  // Same-day repeat claim must be ignored
  const afterView = getLoginStreakView(claim1.next.loginStreak, claim1.next.ownedSkins, '2026-06-01');
  assert.equal(afterView.canClaimToday, false);
  assert.equal(afterView.claimedToday, true);
  assert.equal(afterView.days[0].status, 'claimed');
  assert.equal(afterView.days[1].isNextUpcoming, true);

  const duplicateClaim = claimDailyLoginStreak(claim1.next, '2026-06-01');
  assert.equal(duplicateClaim.claimed, false);
  assert.equal(duplicateClaim.coinsGranted, 0);
  assert.equal(duplicateClaim.next.totalCoins, claim1.next.totalCoins);
});

test('full 7-day consecutive login streak grants coins, hoverboards, and rare/epic/mythic skins on Days 3, 5, and 7', () => {
  let save = createDefaultSaveData('2026-06-01');
  const dates = [
    '2026-06-01',
    '2026-06-02',
    '2026-06-03',
    '2026-06-04',
    '2026-06-05',
    '2026-06-06',
    '2026-06-07',
  ];

  const unlockedSkins: string[] = [];
  let totalStreakHoverboards = 0;

  for (let i = 0; i < dates.length; i++) {
    const result = claimDailyLoginStreak(save, dates[i]);
    assert.equal(result.claimed, true, `Day ${i + 1} should claim`);
    assert.equal(result.dayNumber, i + 1);
    assert.equal(result.newStreakCount, i + 1);
    totalStreakHoverboards += result.hoverboardsGranted;
    if (result.unlockedSkin) {
      unlockedSkins.push(result.unlockedSkin.id);
    }
    save = result.next;
  }

  assert.deepEqual(unlockedSkins, ['scarlet_witch', 'black_panther', 'doomsday']);
  assert.equal(save.ownedSkins.includes('scarlet_witch'), true);
  assert.equal(save.ownedSkins.includes('black_panther'), true);
  assert.equal(save.ownedSkins.includes('doomsday'), true);
  assert.equal(totalStreakHoverboards, 6);
  assert.equal(save.hoverboardCount, 3 + 6);
  assert.equal(save.loginStreak?.currentStreak, 7);
  assert.equal(save.loginStreak?.longestStreak, 7);
  assert.equal(save.loginStreak?.cyclesCompleted, 1);

  // On Day 7 after claiming, all 7 cards show claimed
  const day7View = getLoginStreakView(save.loginStreak, save.ownedSkins, '2026-06-07');
  assert.equal(day7View.canClaimToday, false);
  assert.equal(day7View.days.every((d) => d.status === 'claimed'), true);

  // Day 8 (consecutive) wraps cleanly back to Day 1 of cycle 2 while keeping currentStreak growing to 8
  const day8View = getLoginStreakView(save.loginStreak, save.ownedSkins, '2026-06-08');
  assert.equal(day8View.canClaimToday, true);
  assert.equal(day8View.activeClaimDay, 1);
  assert.equal(day8View.effectiveCurrentStreak, 7);

  const day8Claim = claimDailyLoginStreak(save, '2026-06-08');
  assert.equal(day8Claim.claimed, true);
  assert.equal(day8Claim.dayNumber, 1);
  assert.equal(day8Claim.newStreakCount, 8);
  assert.equal(day8Claim.next.loginStreak?.longestStreak, 8);
});

test('already-owned rare skin milestone awards generous duplicate bonus coins instead of empty reward', () => {
  let save = createDefaultSaveData('2026-06-01');
  // Pre-own Scarlet Witch (Day 3 skin)
  save = {
    ...save,
    ownedSkins: [...save.ownedSkins, 'scarlet_witch'],
  };

  save = claimDailyLoginStreak(save, '2026-06-01').next;
  save = claimDailyLoginStreak(save, '2026-06-02').next;

  const day3 = claimDailyLoginStreak(save, '2026-06-03');
  const day3Reward = LOGIN_STREAK_REWARDS[2];
  assert.equal(day3.claimed, true);
  assert.equal(day3.unlockedSkin, null);
  assert.equal(day3.wasDuplicateSkin, true);
  assert.equal(day3.duplicateSkinBonusCoins, day3Reward.duplicateSkinCoins);
  assert.equal(day3.coinsGranted, day3Reward.coins + (day3Reward.duplicateSkinCoins ?? 0));
});

test('missing a calendar day resets current streak to Day 1 while preserving longestStreak and unlocked skins', () => {
  let save = createDefaultSaveData('2026-06-01');
  save = claimDailyLoginStreak(save, '2026-06-01').next;
  save = claimDailyLoginStreak(save, '2026-06-02').next;
  save = claimDailyLoginStreak(save, '2026-06-03').next; // unlocks scarlet_witch

  // Skip 2026-06-04 and return on 2026-06-05 (2-day gap)
  const brokenView = getLoginStreakView(save.loginStreak, save.ownedSkins, '2026-06-05');
  assert.equal(brokenView.streakBroken, true);
  assert.equal(brokenView.previousBrokenStreak, 3);
  assert.equal(brokenView.effectiveCurrentStreak, 0);
  assert.equal(brokenView.canClaimToday, true);
  assert.equal(brokenView.activeClaimDay, 1);

  const resetClaim = claimDailyLoginStreak(save, '2026-06-05');
  assert.equal(resetClaim.claimed, true);
  assert.equal(resetClaim.dayNumber, 1);
  assert.equal(resetClaim.newStreakCount, 1);
  assert.equal(resetClaim.next.loginStreak?.currentStreak, 1);
  assert.equal(resetClaim.next.loginStreak?.longestStreak, 3);
  assert.equal(resetClaim.next.loginStreak?.totalDaysClaimed, 4);
  assert.equal(resetClaim.next.ownedSkins.includes('scarlet_witch'), true);
});

test('StorageManager persists loginStreak cleanly and sanitizes malformed saved streak payloads', () => {
  const mem = new MemoryStore();
  const storage = new StorageManager(mem);

  const initial = storage.load();
  const claimed = claimDailyLoginStreak(initial, '2026-06-10');
  storage.save(claimed.next);

  const reloaded = storage.load();
  assert.equal(reloaded.loginStreak?.currentStreak, 1);
  assert.equal(reloaded.loginStreak?.lastClaimDateKey, '2026-06-10');
  assert.equal(reloaded.totalCoins, claimed.next.totalCoins);

  // Sanitization rejects invalid date keys, negative numbers, and unknown skin IDs
  const sanitized = sanitizeLoginStreakState({
    currentStreak: -5,
    longestStreak: NaN,
    totalDaysClaimed: -1,
    cyclesCompleted: -2,
    lastClaimDateKey: '2026-99-99',
    claimedSkinIds: ['scarlet_witch', 'fake_skin_id'],
  });
  assert.equal(sanitized.currentStreak, 0);
  assert.equal(sanitized.longestStreak, 0);
  assert.equal(sanitized.lastClaimDateKey, null);
  assert.deepEqual(sanitized.claimedSkinIds, ['scarlet_witch']);
});
