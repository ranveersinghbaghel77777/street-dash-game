import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceWordHunt,
  createWordHuntState,
  ensureWordHuntForDate,
  getNextWordHuntLetter,
  resolveWorldTour,
  rollMysteryBoxReward,
  WORD_HUNT_REWARD_BOARDS,
  WORD_HUNT_REWARD_COINS,
  WORLD_TOUR_SEGMENT_METERS,
} from './WorldTour';

test('World Tour auto-cycles seamlessly from Mumbai Express -> Tokyo Neon -> New York Winter with automatic winter snow', () => {
  const mumbai = resolveWorldTour(0, 'auto', 'auto');
  assert.equal(mumbai.city.id, 'mumbai');
  assert.equal(mumbai.city.stationTitle, 'MUMBAI CENTRAL');
  assert.equal(mumbai.snowIntensity, 0);

  const tokyo = resolveWorldTour(WORLD_TOUR_SEGMENT_METERS + 50, 'auto', 'auto');
  assert.equal(tokyo.city.id, 'tokyo');
  assert.equal(tokyo.city.stationTitle, 'SHIBUYA METRO');
  assert.equal(tokyo.snowIntensity, 0);

  const newYork = resolveWorldTour(WORLD_TOUR_SEGMENT_METERS * 2 + 50, 'auto', 'auto');
  assert.equal(newYork.city.id, 'new_york');
  assert.equal(newYork.city.stationTitle, 'GRAND CENTRAL');
  assert.equal(newYork.snowIntensity, 1);
});

test('World Tour locked cities and Snowfall overrides (on/off) behave deterministically', () => {
  const forcedSnowInMumbai = resolveWorldTour(0, 'mumbai', 'on');
  assert.equal(forcedSnowInMumbai.city.id, 'mumbai');
  assert.equal(forcedSnowInMumbai.snowIntensity, 1);

  const snowOffInNewYork = resolveWorldTour(1200, 'new_york', 'off');
  assert.equal(snowOffInNewYork.city.id, 'new_york');
  assert.equal(snowOffInNewYork.snowIntensity, 0);

  const lockedTokyo = resolveWorldTour(0, 'tokyo', 'auto');
  assert.equal(lockedTokyo.city.id, 'tokyo');
  assert.equal(lockedTokyo.city.stationTitle, 'SHIBUYA METRO');
});

test('Daily Word Hunt progresses letter-by-letter, pays out completion bonus once, and resets on a new date', () => {
  let state = createWordHuntState('2026-12-13');
  assert.ok(state.word.length >= 4);
  assert.equal(state.collectedCount, 0);
  assert.equal(state.completed, false);

  for (let i = 0; i < state.word.length - 1; i++) {
    const expected = state.word[i];
    assert.equal(getNextWordHuntLetter(state), expected);
    const res = advanceWordHunt(state);
    assert.equal(res.letter, expected);
    assert.equal(res.justCompleted, false);
    assert.equal(res.rewardCoins, 0);
    state = res.next;
  }

  const finalRes = advanceWordHunt(state);
  assert.equal(finalRes.justCompleted, true);
  assert.equal(finalRes.rewardCoins, WORD_HUNT_REWARD_COINS);
  assert.equal(finalRes.rewardBoards, WORD_HUNT_REWARD_BOARDS);
  assert.equal(finalRes.next.completed, true);
  assert.equal(getNextWordHuntLetter(finalRes.next), null);

  // Subsequent advance after completion is a no-op
  const extra = advanceWordHunt(finalRes.next);
  assert.equal(extra.justCompleted, false);
  assert.equal(extra.rewardCoins, 0);

  // Next day resets cleanly
  const nextDay = ensureWordHuntForDate(finalRes.next, '2026-12-14');
  assert.equal(nextDay.dateKey, '2026-12-14');
  assert.equal(nextDay.collectedCount, 0);
  assert.equal(nextDay.completed, false);
});

test('Mystery Box awards all surprise prize tiers cleanly across RNG range', () => {
  assert.equal(rollMysteryBoxReward(() => 0.1).kind, 'coins');
  assert.equal(rollMysteryBoxReward(() => 0.5).kind, 'hoverboards');
  assert.equal(rollMysteryBoxReward(() => 0.7).kind, 'jackpot');
  assert.equal(rollMysteryBoxReward(() => 0.85).kind, 'score2x');
  assert.equal(rollMysteryBoxReward(() => 0.96).kind, 'super_shoes');
});
