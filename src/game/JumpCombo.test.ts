import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCombinedScoreMultiplier,
  getJumpClearBonusScore,
  getJumpComboMultiplier,
  getJumpComboTier,
  JUMP_CLEAR_BASE_BONUS,
  MAX_JUMP_COMBO_MULTIPLIER,
} from './JumpCombo';

test('getJumpComboMultiplier maps consecutive obstacle jumps to 1x..5x tiers with cap', () => {
  assert.equal(getJumpComboMultiplier(-2), 1);
  assert.equal(getJumpComboMultiplier(0), 1);
  assert.equal(getJumpComboMultiplier(1), 2);
  assert.equal(getJumpComboMultiplier(2), 3);
  assert.equal(getJumpComboMultiplier(3), 4);
  assert.equal(getJumpComboMultiplier(4), 5);
  assert.equal(getJumpComboMultiplier(12), MAX_JUMP_COMBO_MULTIPLIER);
  assert.equal(getJumpComboMultiplier(Number.NaN), 1);
});

test('getJumpComboTier returns progressive labels and accent colors for each combo tier', () => {
  assert.equal(getJumpComboTier(0).label, '');
  assert.equal(getJumpComboTier(1).label, 'JUMP STREAK');
  assert.equal(getJumpComboTier(2).label, 'AIR COMBO');
  assert.equal(getJumpComboTier(3).label, 'SKY STREAK');
  assert.equal(getJumpComboTier(4).label, 'HYPER STREAK');
  assert.equal(getJumpComboTier(8).label, 'HYPER STREAK');

  const colors = [1, 2, 3, 4].map((s) => getJumpComboTier(s).accentColor);
  assert.equal(new Set(colors).size, 4, 'Each active jump combo tier should have a distinct accent color');
});

test('getJumpClearBonusScore and getCombinedScoreMultiplier stack jump streak with Score x2 power-up', () => {
  assert.equal(getJumpClearBonusScore(1, 1), JUMP_CLEAR_BASE_BONUS * 2);
  assert.equal(getJumpClearBonusScore(2, 1), JUMP_CLEAR_BASE_BONUS * 3);
  assert.equal(getJumpClearBonusScore(3, 1), JUMP_CLEAR_BASE_BONUS * 4);
  assert.equal(getJumpClearBonusScore(4, 1), JUMP_CLEAR_BASE_BONUS * 5);
  assert.equal(getJumpClearBonusScore(4, 2), JUMP_CLEAR_BASE_BONUS * 10);

  assert.equal(getCombinedScoreMultiplier(0, false), 1);
  assert.equal(getCombinedScoreMultiplier(0, true), 2);
  assert.equal(getCombinedScoreMultiplier(2, false), 3);
  assert.equal(getCombinedScoreMultiplier(2, true), 6);
  assert.equal(getCombinedScoreMultiplier(6, true), 10);
});
