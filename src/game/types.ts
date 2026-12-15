export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type PlayPhase = 'idle' | 'countdown' | 'running' | 'dying';

export type LaneIndex = -1 | 0 | 1;

export type SwipeAction = 'left' | 'right' | 'up' | 'down';

export type ObstacleKind = 'hurdle' | 'beam' | 'wagon' | 'ramp_wagon' | 'oncoming_train';

export type PowerUpKind =
  | 'magnet'
  | 'coin2x'
  | 'surfer'
  | 'super_shoes'
  | 'shield'
  | 'score2x'
  | 'jetpack'
  | 'pogo_stick'
  | 'mystery_box'
  | 'word_letter';

export type WorldTourCityId = 'auto' | 'mumbai' | 'tokyo' | 'new_york';

export type SnowfallMode = 'auto' | 'on' | 'off';

export interface WordHuntState {
  dateKey: string;
  word: string;
  collectedCount: number;
  completed: boolean;
  rewardCoins: number;
}

export interface MysteryBoxReward {
  kind: 'coins' | 'hoverboards' | 'jackpot' | 'score2x' | 'super_shoes';
  title: string;
  subtitle: string;
  coins: number;
  hoverboards: number;
  grantPowerUp?: 'score2x' | 'super_shoes';
  accentColor: string;
}

export interface RewardToast {
  id: number;
  title: string;
  subtitle: string;
  accentColor: string;
}

export type ModalView =
  | 'none'
  | 'shop'
  | 'settings'
  | 'howto'
  | 'leaderboard'
  | 'missions'
  | 'streak'
  | 'owner_admin'
  | 'reward_ad';

export type SkinRarity = 'standard' | 'rare' | 'epic' | 'mythic';

export interface RunnerSkin {
  id: string;
  name: string;
  subtitle?: string;
  rarity?: SkinRarity;
  price: number;
  capColor: string;
  capBrimColor: string;
  hoodieColor: string;
  hoodieAccent: string;
  pantsColor: string;
  shoeColor: string;
  shoeSoleColor: string;
  skinTone: string;
  glowColor?: string;
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ThemePalette {
  name: string;
  skyTop: RGB;
  skyMid: RGB;
  skyHorizon: RGB;
  sunColor: RGB;
  skylineFar: RGB;
  skylineNear: RGB;
  fogColor: RGB;
  ballast: RGB;
  ballastEdge: RGB;
  sleeper: RGB;
  rail: RGB;
  railHighlight: RGB;
  wall: RGB;
  buildingPalette: RGB[];
  windowLit: RGB;
  windowAlpha: number;
  lampGlowAlpha: number;
  starAlpha: number;
}

export interface Obstacle {
  active: boolean;
  kind: ObstacleKind;
  lane: LaneIndex;
  z: number; // Front edge (closest to player)
  length: number;
  height: number;
  bottomY: number; // > 0 for overhead beam
  colorIndex: number;
  hasHit: boolean;
  jumpCleared: boolean;
  speedMultiplier: number; // 1.0 for static, 1.6 for oncoming train
  warningTriggered: boolean;
  whooshTriggered?: boolean;
}

export interface Coin {
  active: boolean;
  lane: LaneIndex;
  worldX: number;
  worldY: number;
  z: number;
  spinPhase: number;
  magnetized: boolean;
}

export interface PowerUpItem {
  active: boolean;
  kind: PowerUpKind;
  lane: LaneIndex;
  worldY: number;
  z: number;
  bobPhase: number;
  letterChar?: string;
}

export interface Particle {
  active: boolean;
  worldX: number;
  worldY: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'circle' | 'spark' | 'ring' | 'puff';
}

export interface SceneryProp {
  active: boolean;
  side: -1 | 1;
  z: number;
  kind: 'building' | 'wall' | 'lamp' | 'station_arch' | 'catenary' | 'metro_tunnel' | 'overpass_bridge';
  width: number;
  height: number;
  depth: number;
  colorIndex: number;
  windowSeed: number;
  hasBillboard: boolean;
  billboardColorIndex: number;
  posterIndex: number;
  hasRoofSign: boolean;
  hasTitleGraffiti?: boolean;
  hasHit?: boolean;
}

export interface ActivePowerUpState {
  kind: PowerUpKind;
  remaining: number;
  duration: number;
}

export interface HudSnapshot {
  gameState: GameState;
  playPhase: PlayPhase;
  countdownLabel: string; // '3' | '2' | '1' | 'GO!' | ''
  score: number;
  runCoins: number;
  distance: number;
  speed: number;
  scoreMultiplier: number;
  jumpComboStreak: number;
  jumpComboMultiplier: number;
  jumpComboTimer: number;
  jumpComboDuration: number;
  jumpComboLabel: string;
  jumpComboColor: string;
  jumpComboPop: {
    id: number;
    bonus: number;
    streak: number;
    multiplier: number;
    color: string;
  } | null;
  coinMultiplier: number;
  activePowerUps: ActivePowerUpState[];
  guardActive: boolean;
  warningLanes: [boolean, boolean, boolean];
  bestScore: number;
  totalCoins: number;
  level: number;
  levelName: string;
  levelProgress: number; // 0..1
  metersToNextLevel: number;
  levelAccentColor: string;
  levelUpBanner: {
    level: number;
    name: string;
    bonusCoins: number;
  } | null;
  hoverboardCount: number;
  surferActive: boolean;
  wordHunt: WordHuntState;
  rewardToast: RewardToast | null;
  worldTourCityName: string;
  worldTourAccent: string;
  snowActive: boolean;
  liveRunMetrics: RunMissionMetrics;
  runSummary: RunSummary | null;
}

export interface RunMissionMetrics {
  coins: number;
  slides: number;
  jumps: number;
  distance: number;
  laneSwitches: number;
  powerUpsCollected: number;
  score: number;
}

export interface RunSummary {
  score: number;
  bestScore: number;
  isNewBest: boolean;
  coinsCollected: number;
  distance: number;
  levelReached: number;
  levelName: string;
  cause: 'crash' | 'caught';
  slides?: number;
  jumps?: number;
  laneSwitches?: number;
  powerUpsCollected?: number;
  maxJumpStreak?: number;
}

export interface GameSettings {
  sfxEnabled: boolean;
  musicEnabled: boolean;
  vibrationEnabled: boolean;
  worldTourCity?: WorldTourCityId;
  snowfallMode?: SnowfallMode;
}

export interface LeaderboardEntry {
  id: string;
  score: number;
  distance: number;
  coins: number;
  level: number;
  heroId: string;
  cause: 'crash' | 'caught';
  recordedAt: number;
}

export interface CareerStats {
  totalRuns: number;
  totalDistance: number;
  lifetimeCoins: number;
  bestRunCoins: number;
  bestRunDistance: number;
  highestLevel: number;
}

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export type AchievementCategory = 'score' | 'distance' | 'coins' | 'runs' | 'heroes' | 'levels';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  target: number;
  unit: string;
  category: AchievementCategory;
  tier: AchievementTier;
  rewardCoins: number;
}

export interface AchievementProgress {
  definition: AchievementDefinition;
  current: number;
  target: number;
  percent: number;
  unlocked: boolean;
}

export type DailyMissionMetric =
  | 'coins'
  | 'slides'
  | 'jumps'
  | 'distance'
  | 'lane_switches'
  | 'power_ups'
  | 'score'
  | 'runs';

export type DailyMissionScope = 'single_run' | 'daily_total';

export interface DailyMissionItem {
  id: string;
  title: string;
  description: string;
  metric: DailyMissionMetric;
  scope: DailyMissionScope;
  target: number;
  unit: string;
  progress: number;
  rewardCoins: number;
  completed: boolean;
  claimed: boolean;
}

export interface DailyMissionState {
  dateKey: string;
  missions: DailyMissionItem[];
  allCompleteBonusCoins: number;
  allCompleteBonusClaimed: boolean;
}

export interface LoginStreakState {
  currentStreak: number;
  longestStreak: number;
  totalDaysClaimed: number;
  cyclesCompleted: number;
  lastClaimDateKey: string | null;
  claimedSkinIds: string[];
}

export interface SaveData {
  bestScore: number;
  totalCoins: number;
  hoverboardCount?: number;
  ownedSkins: string[];
  selectedSkinId: string;
  settings: GameSettings;
  topRuns: LeaderboardEntry[];
  careerStats: CareerStats;
  claimedAchievements: string[];
  dailyMissions: DailyMissionState;
  wordHunt?: WordHuntState;
  loginStreak?: LoginStreakState;
}

export interface CameraParams {
  width: number;
  height: number;
  centerX: number;
  horizonY: number;
  camBack: number;
  camHeight: number;
  focal: number;
  camOffsetX: number;
  shakeX: number;
  shakeY: number;
  worldCurveX: number;
}

export interface SoundEvents {
  onCoin?: (streak: number) => void;
  onJump?: (superShoes?: boolean) => void;
  onLand?: (onTrainRoof: boolean) => void;
  onFootstep?: (onTrainRoof: boolean) => void;
  onSlide?: () => void;
  onLane?: () => void;
  onStumble?: () => void;
  onCrash?: () => void;
  onShieldBreak?: () => void;
  onPowerUp?: (kind: PowerUpKind) => void;
  onPowerUpEnd?: () => void;
  onGameOver?: () => void;
  onCountdown?: (step: '3' | '2' | '1' | 'GO!') => void;
  onTrainWarning?: () => void;
  onTrainWhoosh?: (oncoming: boolean) => void;
  onLevelUp?: (level: number) => void;
  onJumpCombo?: (streak: number, multiplier: number) => void;
  onGuardWhistle?: () => void;
  onPogoLaunch?: () => void;
  onMysteryBox?: () => void;
  onWordLetter?: (completed: boolean) => void;
  onHoverboardActivate?: () => void;
  onVibrate?: (pattern: number | number[]) => void;
}
