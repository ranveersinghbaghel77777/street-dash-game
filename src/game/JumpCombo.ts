export interface JumpComboTier {
  multiplier: number;
  label: string;
  accentColor: string;
  glowColor: string;
}

export const JUMP_COMBO_WINDOW_SECONDS = 8.5;
export const JUMP_CLEAR_BASE_BONUS = 25;
export const MAX_JUMP_COMBO_MULTIPLIER = 5;

const COMBO_TIERS: readonly JumpComboTier[] = [
  { multiplier: 1, label: '', accentColor: '#FFFFFF', glowColor: 'rgba(255, 255, 255, 0)' },
  { multiplier: 2, label: 'JUMP STREAK', accentColor: '#38BDF8', glowColor: 'rgba(56, 189, 248, 0.45)' },
  { multiplier: 3, label: 'AIR COMBO', accentColor: '#4ADE80', glowColor: 'rgba(74, 222, 128, 0.5)' },
  { multiplier: 4, label: 'SKY STREAK', accentColor: '#FACC15', glowColor: 'rgba(250, 204, 21, 0.55)' },
  { multiplier: 5, label: 'HYPER STREAK', accentColor: '#FB923C', glowColor: 'rgba(251, 146, 60, 0.62)' },
] as const;

/**
 * Maps consecutive clean obstacle jumps to a score multiplier tier:
 * 0 -> 1x, 1 -> 2x, 2 -> 3x, 3 -> 4x, 4+ -> 5x (max).
 */
export function getJumpComboMultiplier(streak: number): number {
  if (!Number.isFinite(streak) || streak <= 0) return 1;
  return Math.min(MAX_JUMP_COMBO_MULTIPLIER, Math.floor(streak) + 1);
}

export function getJumpComboTier(streak: number): JumpComboTier {
  const mult = getJumpComboMultiplier(streak);
  return COMBO_TIERS[Math.min(COMBO_TIERS.length - 1, Math.max(0, mult - 1))];
}

/**
 * Instant score bonus awarded the moment an obstacle is cleanly cleared by jumping.
 */
export function getJumpClearBonusScore(streak: number, scorePowerUpMultiplier = 1): number {
  const comboMult = getJumpComboMultiplier(streak);
  const powerMult = Math.max(1, Math.floor(scorePowerUpMultiplier));
  return JUMP_CLEAR_BASE_BONUS * comboMult * powerMult;
}

/**
 * Computes combined total score multiplier (Jump Streak x Score 2x power-up).
 */
export function getCombinedScoreMultiplier(jumpStreak: number, score2xActive: boolean): number {
  return getJumpComboMultiplier(jumpStreak) * (score2xActive ? 2 : 1);
}
