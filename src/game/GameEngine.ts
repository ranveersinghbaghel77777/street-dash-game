import { getLocalDateKey } from './DailyMissions';
import { GameConfig } from './GameConfig';
import {
  getCombinedScoreMultiplier,
  getJumpClearBonusScore,
  getJumpComboMultiplier,
  getJumpComboTier,
  JUMP_COMBO_WINDOW_SECONDS,
} from './JumpCombo';
import { getLevelProgress } from './Levels';
import { Spawner } from './Spawner';
import type {
  ActivePowerUpState,
  Coin,
  GameState,
  HudSnapshot,
  LaneIndex,
  Obstacle,
  Particle,
  PlayPhase,
  PowerUpItem,
  PowerUpKind,
  RewardToast,
  RunSummary,
  SceneryProp,
  SnowfallMode,
  SoundEvents,
  SwipeAction,
  WordHuntState,
  WorldTourCityId,
} from './types';
import {
  advanceWordHunt,
  ensureWordHuntForDate,
  getNextWordHuntLetter,
  resolveWorldTour,
  rollMysteryBoxReward,
} from './WorldTour';

interface BufferedInput {
  action: SwipeAction;
  ttl: number;
}

export class GameEngine {
  // High-level state
  public gameState: GameState = 'title';
  public playPhase: PlayPhase = 'idle';
  public countdownTimer = 0;
  public countdownLabel = '';
  public dyingTimer = 0;

  // Player kinematic state
  public currentLane: LaneIndex = 0;
  public previousLane: LaneIndex = 0;
  public laneStartX = 0;
  public laneTargetX = 0;
  public laneSwitchElapsed: number = GameConfig.LANE_SWITCH_DURATION;
  public playerX = 0;
  public playerY = 0;
  public playerVy = 0;
  public currentSupportY = 0;
  public isJumping = false;
  public fastFallToSlide = false;
  public slideTimer = 0;
  public runCycleDist = 0;
  public idleTime = 0;

  // Squash & stretch + juice (visual only)
  public squashX = 1;
  public squashY = 1;
  public hitstopTimer = 0;
  public shakeTrauma = 0;
  public shakeOffsetX = 0;
  public shakeOffsetY = 0;
  public hitFlashTimer = 0;
  public jetpackCamLift = 0;
  public visualCamX = 0;
  public visualCamRoll = 0;
  public visualFovBoost = 0;
  private prevPlayerX = 0;
  private footstepStrideDist = 0;
  private footDustTimer = 0;

  // Progression & score
  public baseSpeed: number = GameConfig.START_SPEED;
  public speedMultiplier = 1.0;
  public stumbleRecoveryTimer = 0;
  public distance = 0;
  public trackScroll = 0;
  public rawScore = 0;
  public runCoins = 0;
  public runSlides = 0;
  public runJumps = 0;
  public runLaneSwitches = 0;
  public runPowerUpsCollected = 0;
  public coinStreak = 0;
  public coinStreakTimer = 0;
  public jumpComboStreak = 0;
  public maxJumpStreak = 0;
  public jumpComboTimer = 0;
  private jumpComboPopId = 0;
  private jumpComboPopTimer = 0;
  public jumpComboPop: {
    id: number;
    bonus: number;
    streak: number;
    multiplier: number;
    color: string;
  } | null = null;
  public currentLevel = 1;
  public levelUpBannerTimer = 0;
  public levelUpBanner: { level: number; name: string; bonusCoins: number } | null = null;

  // Stumble, Opening Chase & Guard + Dog system
  public invincibilityTimer = 0;
  public guardTimer = 0;
  public openingChaseTimer = 0;
  public guardVisualZ = -4.6; // Comfortably behind camera bottom edge when hidden
  public stumbleWobbleTimer = 0;

  // Active power-ups
  public magnetTimer = 0;
  public coin2xTimer = 0;
  public surferTimer = 0;
  public superShoesTimer = 0;
  public shieldTimer = 0;
  public score2xTimer = 0;
  public jetpackTimer = 0;
  public jetpackDescending = false;
  public pogoTimer = 0;

  // Hoverboard stock, Daily Word Hunt, World Tour & Snowfall
  public hoverboardCount = 3;
  public wordHunt: WordHuntState;
  public rewardToast: RewardToast | null = null;
  private rewardToastTimer = 0;
  private rewardToastSeq = 0;
  public worldTourCity: WorldTourCityId = 'auto';
  public snowfallMode: SnowfallMode = 'auto';

  // Oncoming train warning lanes [left, center, right]
  public warningLanes: [boolean, boolean, boolean] = [false, false, false];

  // Saved meta
  public bestScore = 0;
  public totalCoins = 0;
  public runSummary: RunSummary | null = null;

  // Pre-allocated zero-GC pools
  public readonly obstacles: Obstacle[];
  public readonly coins: Coin[];
  public readonly powerUps: PowerUpItem[];
  public readonly particles: Particle[];
  public readonly scenery: SceneryProp[];
  public readonly floatingCallouts: Array<{
    active: boolean;
    worldX: number;
    worldY: number;
    z: number;
    text: string;
    subtext: string;
    color: string;
    life: number;
    maxLife: number;
  }>;

  // Input buffer (max 2 swipes for 150 ms)
  private readonly inputBuffer: BufferedInput[] = [];
  private readonly spawner: Spawner;
  private readonly rng: () => number;
  private soundEvents: SoundEvents;
  private onHudChange?: (snapshot: HudSnapshot) => void;
  private onRunFinished?: (summary: RunSummary) => void;
  private onProgressUpdate?: (update: { hoverboardCount: number; wordHunt: WordHuntState }) => void;

  // Last emitted HUD fingerprint to avoid redundant React updates
  private lastHudKey = '';
  private lastCountdownStep = '';
  private deathCause: 'crash' | 'caught' = 'crash';

  constructor(options?: {
    bestScore?: number;
    totalCoins?: number;
    hoverboardCount?: number;
    wordHunt?: WordHuntState;
    worldTourCity?: WorldTourCityId;
    snowfallMode?: SnowfallMode;
    rng?: () => number;
    soundEvents?: SoundEvents;
    onHudChange?: (snapshot: HudSnapshot) => void;
    onRunFinished?: (summary: RunSummary) => void;
    onProgressUpdate?: (update: { hoverboardCount: number; wordHunt: WordHuntState }) => void;
  }) {
    this.bestScore = options?.bestScore ?? 0;
    this.totalCoins = options?.totalCoins ?? 0;
    this.hoverboardCount = Math.max(0, options?.hoverboardCount ?? 3);
    this.wordHunt = ensureWordHuntForDate(options?.wordHunt, getLocalDateKey());
    this.worldTourCity = options?.worldTourCity ?? 'auto';
    this.snowfallMode = options?.snowfallMode ?? 'auto';
    this.rng = options?.rng ?? Math.random;
    this.soundEvents = options?.soundEvents ?? {};
    this.onHudChange = options?.onHudChange;
    this.onRunFinished = options?.onRunFinished;
    this.onProgressUpdate = options?.onProgressUpdate;
    this.spawner = new Spawner(this.rng);

    this.obstacles = Array.from({ length: GameConfig.POOL_OBSTACLES }, () => ({
      active: false,
      kind: 'hurdle',
      lane: 0,
      z: 0,
      length: 1,
      height: 1,
      bottomY: 0,
      colorIndex: 0,
      hasHit: false,
      jumpCleared: false,
      speedMultiplier: 1,
      warningTriggered: false,
      whooshTriggered: false,
    }));

    this.coins = Array.from({ length: GameConfig.POOL_COINS }, () => ({
      active: false,
      lane: 0,
      worldX: 0,
      worldY: 0.85,
      z: 0,
      spinPhase: 0,
      magnetized: false,
    }));

    this.powerUps = Array.from({ length: GameConfig.POOL_POWERUPS }, () => ({
      active: false,
      kind: 'magnet',
      lane: 0,
      worldY: 1.1,
      z: 0,
      bobPhase: 0,
    }));

    this.particles = Array.from({ length: GameConfig.POOL_PARTICLES }, () => ({
      active: false,
      worldX: 0,
      worldY: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.5,
      size: 0.15,
      color: '#FACC15',
      shape: 'circle',
    }));

    this.scenery = Array.from({ length: GameConfig.POOL_SCENERY }, () => ({
      active: false,
      side: -1,
      z: 0,
      kind: 'building',
      width: 2.5,
      height: 6,
      depth: 7,
      colorIndex: 0,
      windowSeed: 0,
      hasBillboard: false,
      billboardColorIndex: 0,
      posterIndex: 0,
      hasRoofSign: false,
      hasTitleGraffiti: false,
    }));

    this.floatingCallouts = Array.from({ length: 8 }, () => ({
      active: false,
      worldX: 0,
      worldY: 2.0,
      z: 0,
      text: '',
      subtext: '',
      color: '#FACC15',
      life: 0,
      maxLife: 0.95,
    }));

    this.resetWorldToTitle();
  }

  public setCallbacks(callbacks: {
    soundEvents?: SoundEvents;
    onHudChange?: (snapshot: HudSnapshot) => void;
    onRunFinished?: (summary: RunSummary) => void;
    onProgressUpdate?: (update: { hoverboardCount: number; wordHunt: WordHuntState }) => void;
  }): void {
    if (callbacks.soundEvents) this.soundEvents = callbacks.soundEvents;
    if (callbacks.onHudChange) this.onHudChange = callbacks.onHudChange;
    if (callbacks.onRunFinished) this.onRunFinished = callbacks.onRunFinished;
    if (callbacks.onProgressUpdate) this.onProgressUpdate = callbacks.onProgressUpdate;
  }

  public syncSavedMeta(
    bestScore: number,
    totalCoins: number,
    extra?: {
      hoverboardCount?: number;
      wordHunt?: WordHuntState;
      worldTourCity?: WorldTourCityId;
      snowfallMode?: SnowfallMode;
    }
  ): void {
    this.bestScore = bestScore;
    this.totalCoins = totalCoins;
    if (typeof extra?.hoverboardCount === 'number') {
      this.hoverboardCount = Math.max(0, extra.hoverboardCount);
    }
    if (extra?.wordHunt) {
      this.wordHunt = ensureWordHuntForDate(extra.wordHunt, getLocalDateKey());
    }
    if (extra?.worldTourCity) {
      this.worldTourCity = extra.worldTourCity;
    }
    if (extra?.snowfallMode) {
      this.snowfallMode = extra.snowfallMode;
    }
    this.emitHudIfChanged(true);
  }

  public get currentSpeed(): number {
    return this.baseSpeed * this.speedMultiplier;
  }

  public get isSliding(): boolean {
    return this.slideTimer > 0;
  }

  public get isJetpackFlying(): boolean {
    return this.jetpackTimer > 0 || this.jetpackDescending;
  }

  public get isSwitchingLanes(): boolean {
    return this.laneSwitchElapsed < GameConfig.LANE_SWITCH_DURATION;
  }

  public get playerHitboxHeight(): number {
    return this.isSliding ? GameConfig.PLAYER_SLIDE_HEIGHT : GameConfig.PLAYER_STAND_HEIGHT;
  }

  private clearPools(): void {
    for (const o of this.obstacles) o.active = false;
    for (const c of this.coins) c.active = false;
    for (const p of this.powerUps) p.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const s of this.scenery) s.active = false;
    for (const fc of this.floatingCallouts) fc.active = false;
  }

  private resetPlayerAndRunState(): void {
    this.currentLane = 0;
    this.previousLane = 0;
    this.laneStartX = 0;
    this.laneTargetX = 0;
    this.laneSwitchElapsed = GameConfig.LANE_SWITCH_DURATION;
    this.playerX = 0;
    this.playerY = 0;
    this.playerVy = 0;
    this.currentSupportY = 0;
    this.isJumping = false;
    this.fastFallToSlide = false;
    this.slideTimer = 0;
    this.runCycleDist = 0;

    this.squashX = 1;
    this.squashY = 1;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.hitFlashTimer = 0;
    this.jetpackCamLift = 0;
    this.visualCamX = 0;
    this.visualCamRoll = 0;
    this.visualFovBoost = 0;
    this.prevPlayerX = 0;
    this.footstepStrideDist = 0;
    this.footDustTimer = 0;

    this.baseSpeed = GameConfig.START_SPEED;
    this.speedMultiplier = 1.0;
    this.stumbleRecoveryTimer = 0;
    this.distance = 0;
    this.trackScroll = 0;
    this.rawScore = 0;
    this.runCoins = 0;
    this.runSlides = 0;
    this.runJumps = 0;
    this.runLaneSwitches = 0;
    this.runPowerUpsCollected = 0;
    this.coinStreak = 0;
    this.coinStreakTimer = 0;
    this.jumpComboStreak = 0;
    this.maxJumpStreak = 0;
    this.jumpComboTimer = 0;
    this.jumpComboPopTimer = 0;
    this.jumpComboPop = null;
    this.currentLevel = 1;
    this.levelUpBannerTimer = 0;
    this.levelUpBanner = null;

    this.invincibilityTimer = 0;
    this.guardTimer = 0;
    this.openingChaseTimer = 0;
    this.guardVisualZ = -4.6;
    this.stumbleWobbleTimer = 0;

    this.magnetTimer = 0;
    this.coin2xTimer = 0;
    this.surferTimer = 0;
    this.superShoesTimer = 0;
    this.shieldTimer = 0;
    this.score2xTimer = 0;
    this.jetpackTimer = 0;
    this.jetpackDescending = false;
    this.pogoTimer = 0;
    this.rewardToast = null;
    this.rewardToastTimer = 0;

    this.warningLanes = [false, false, false];
    this.inputBuffer.length = 0;
    this.runSummary = null;
    this.lastCountdownStep = '';
  }

  public resetWorldToTitle(): void {
    this.clearPools();
    this.resetPlayerAndRunState();
    this.spawner.reset();
    this.spawner.seedInitialScenery({
      obstacles: this.obstacles,
      coins: this.coins,
      powerUps: this.powerUps,
      scenery: this.scenery,
    });
    this.gameState = 'title';
    this.playPhase = 'idle';
    this.countdownTimer = 0;
    this.countdownLabel = '';
    this.emitHudIfChanged(true);
  }

  public startNewRun(skipCountdown = false): void {
    this.clearPools();
    this.resetPlayerAndRunState();
    this.spawner.reset();
    this.spawner.seedInitialScenery({
      obstacles: this.obstacles,
      coins: this.coins,
      powerUps: this.powerUps,
      scenery: this.scenery,
    });

    // Opening Chase: Inspector + Police Dog surge right into frame behind the runner as the dash begins!
    // guardVisualZ starts behind camera (-4.6) and charges rapidly in on update; guardTimer stays 0 so first stumble isn't instant caught.
    this.openingChaseTimer = 5.4;

    this.gameState = 'playing';
    if (skipCountdown) {
      this.playPhase = 'running';
      this.countdownTimer = 0;
      this.countdownLabel = '';
      this.soundEvents.onGuardWhistle?.();
    } else {
      this.beginCountdown();
    }
    this.emitHudIfChanged(true);
  }

  /**
   * Activates a protective Hoverboard from player inventory on canvas double-tap,
   * double-Space, H/B key, or HUD Hoverboard button.
   */
  public triggerHoverboard(): boolean {
    if (
      this.gameState !== 'playing' ||
      this.playPhase !== 'running' ||
      this.surferTimer > 0 ||
      this.isJetpackFlying ||
      this.hoverboardCount <= 0
    ) {
      return false;
    }

    this.hoverboardCount--;
    this.surferTimer = GameConfig.POWERUP_SURFER_DURATION;
    this.squashX = 1.18;
    this.squashY = 0.84;
    this.spawnBurst(this.playerX, this.playerY + 0.35, 0, 16, '#06B6D4', 'spark', 5.4);
    this.spawnParticle(this.playerX, Math.max(0.15, this.playerY + 0.12), 0, 0, 0.25, 0, 0.32, 1.35, '#EC4899', 'ring');
    this.spawnFloatingCallout(this.playerX, this.playerY + 1.9, 0.25, 'HOVERBOARD!', 'CRASH SHIELD ON', '#06B6D4');
    this.soundEvents.onHoverboardActivate?.();
    this.soundEvents.onVibrate?.([20, 20, 35]);
    this.onProgressUpdate?.({ hoverboardCount: this.hoverboardCount, wordHunt: this.wordHunt });
    this.emitHudIfChanged(true);
    return true;
  }

  public pause(): void {
    if (this.gameState !== 'playing' || this.playPhase === 'dying') return;
    this.gameState = 'paused';
    this.inputBuffer.length = 0;
    this.emitHudIfChanged(true);
  }

  public resume(skipCountdown = false): void {
    if (this.gameState !== 'paused') return;
    this.gameState = 'playing';
    this.inputBuffer.length = 0;
    if (skipCountdown) {
      this.playPhase = 'running';
      this.countdownTimer = 0;
      this.countdownLabel = '';
    } else {
      this.beginCountdown();
    }
    this.emitHudIfChanged(true);
  }

  public goHome(): void {
    this.resetWorldToTitle();
  }

  private beginCountdown(): void {
    this.playPhase = 'countdown';
    this.countdownTimer =
      GameConfig.COUNTDOWN_STEP_SECONDS * 3 + GameConfig.COUNTDOWN_GO_SECONDS;
    this.countdownLabel = '3';
    this.lastCountdownStep = '3';
    this.soundEvents.onCountdown?.('3');
  }

  /**
   * Buffers up to 2 swipe/key actions for 150 ms so inputs feel instantaneous.
   */
  public queueAction(action: SwipeAction): void {
    if (this.gameState !== 'playing' || this.playPhase !== 'running') return;
    if (this.inputBuffer.length >= GameConfig.INPUT_BUFFER_MAX) {
      this.inputBuffer.shift();
    }
    this.inputBuffer.push({ action, ttl: GameConfig.INPUT_BUFFER_TTL });
    this.processInputBuffer();
  }

  private processInputBuffer(): void {
    while (this.inputBuffer.length > 0) {
      const next = this.inputBuffer[0];
      const consumed = this.tryExecuteAction(next.action);
      if (consumed) {
        this.inputBuffer.shift();
      } else {
        // Keep buffered until legal or TTL expires
        break;
      }
    }
  }

  private tryExecuteAction(action: SwipeAction): boolean {
    if (action === 'left' || action === 'right') {
      const delta = action === 'left' ? -1 : 1;
      const desired = Math.max(-1, Math.min(1, this.currentLane + delta)) as LaneIndex;
      if (desired === this.currentLane) {
        // Already at edge lane — consume cleanly with subtle feedback
        return true;
      }
      this.previousLane = this.currentLane;
      this.currentLane = desired;
      this.laneStartX = this.playerX;
      this.laneTargetX = GameConfig.LANE_WORLD_X[desired];
      this.laneSwitchElapsed = 0;
      this.runLaneSwitches++;
      this.squashX = 0.9;
      this.squashY = 1.08;
      this.soundEvents.onLane?.();
      return true;
    }

    if (action === 'up') {
      if (this.isJetpackFlying) return true;
      if (this.isJumping && this.playerY > this.currentSupportY + 0.12) {
        // Buffer jump slightly before landing on ground or train roof!
        return false;
      }
      this.slideTimer = 0;
      this.fastFallToSlide = false;
      this.isJumping = true;
      this.runJumps++;
      this.playerY = Math.max(this.currentSupportY, this.playerY);
      const hasSuperShoes = this.superShoesTimer > 0;
      this.playerVy = hasSuperShoes
        ? GameConfig.SUPER_SHOES_JUMP_VELOCITY
        : GameConfig.JUMP_VELOCITY;
      this.squashX = hasSuperShoes ? 0.78 : 0.84;
      this.squashY = hasSuperShoes ? 1.28 : 1.2;
      if (hasSuperShoes) {
        this.spawnBurst(this.playerX, this.currentSupportY + 0.14, 0, 10, '#4ADE80', 'spark', 4.2);
        this.spawnParticle(
          this.playerX,
          this.currentSupportY + 0.08,
          0,
          0,
          0.3,
          0,
          0.28,
          0.85,
          '#FACC15',
          'ring'
        );
      } else {
        this.spawnBurst(this.playerX, this.currentSupportY + 0.1, 0, 5, '#E2E8F0', 'puff', 2.4);
      }
      this.soundEvents.onJump?.(hasSuperShoes);
      return true;
    }

    if (action === 'down') {
      if (this.isJetpackFlying) return true;
      if (this.isJumping && this.playerY > this.currentSupportY + 0.08) {
        // Fast-fall first and roll immediately on landing (track or train roof)
        this.playerVy = Math.min(this.playerVy, GameConfig.FAST_FALL_VELOCITY);
        this.fastFallToSlide = true;
        this.soundEvents.onSlide?.();
        return true;
      }
      this.startSlide();
      return true;
    }

    return false;
  }

  private startSlide(): void {
    this.slideTimer = GameConfig.SLIDE_DURATION;
    this.fastFallToSlide = false;
    this.runSlides++;
    this.squashX = 1.24;
    this.squashY = 0.72;
    this.spawnBurst(this.playerX, this.currentSupportY + 0.15, 0, 5, '#CBD5E1', 'puff', 2.2);
    this.soundEvents.onSlide?.();
  }

  /**
   * Computes the walkable ground/ramp/rooftop surface elevation directly under the player.
   * Allows running smoothly up half-open ramp trains (`ramp_wagon`) onto train rooftops (`wagon` / `oncoming_train`),
   * jumping between train roofs, and smoothly dropping back to the track when leaving a roof.
   */
  public getSupportSurfaceY(x: number, currentY: number, prevY: number): number {
    let supportY = 0;
    const pReachX = 0.86 + GameConfig.PLAYER_WIDTH * 0.32;

    for (const obs of this.obstacles) {
      if (!obs.active) continue;
      if (obs.kind !== 'ramp_wagon' && obs.kind !== 'wagon' && obs.kind !== 'oncoming_train') continue;

      const obsCenterX = GameConfig.LANE_WORLD_X[obs.lane];
      if (Math.abs(x - obsCenterX) > pReachX) continue;

      const localZ = -obs.z; // Distance from train front nose toward its rear
      if (localZ < -0.55 || localZ > obs.length + 0.35) continue;

      if (obs.kind === 'ramp_wagon') {
        const slopeT = Math.max(0, Math.min(1, localZ / GameConfig.RAMP_SLOPE_LENGTH));
        const rampY = slopeT * obs.height;
        // Player smoothly climbs from the front ground entry or lands anywhere on the ramp/deck
        if (prevY >= rampY - 1.15 || currentY >= rampY - 0.95) {
          if (rampY > supportY) supportY = rampY;
        }
      } else {
        // Regular parked wagon or oncoming train roof: walkable whenever player is at or descending onto roof height
        if (prevY >= obs.height - 0.65 || currentY >= obs.height - 0.5) {
          if (obs.height > supportY) supportY = obs.height;
        }
      }
    }

    return supportY;
  }

  /**
   * Main simulation tick. Clamps dt to 50 ms so backgrounding or lag spikes never tunnel.
   */
  public update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), GameConfig.MAX_DT);

    // Always animate idle bob on Title screen
    if (this.gameState === 'title') {
      this.idleTime += dt;
      this.emitHudIfChanged(false);
      return;
    }

    if (this.gameState === 'paused' || this.gameState === 'gameover') {
      // Decay screen shake gracefully even if frozen
      this.updateShakeAndParticles(dt * 0.4);
      return;
    }

    // Countdown phase before running / resuming
    if (this.playPhase === 'countdown') {
      this.idleTime += dt;
      this.countdownTimer -= dt;
      const stepDur = GameConfig.COUNTDOWN_STEP_SECONDS;
      const goDur = GameConfig.COUNTDOWN_GO_SECONDS;
      let label: '3' | '2' | '1' | 'GO!' | '' = '';
      if (this.countdownTimer > stepDur * 2 + goDur) {
        label = '3';
      } else if (this.countdownTimer > stepDur + goDur) {
        label = '2';
      } else if (this.countdownTimer > goDur) {
        label = '1';
      } else if (this.countdownTimer > 0) {
        label = 'GO!';
      }

      if (label && label !== this.lastCountdownStep) {
        this.lastCountdownStep = label;
        this.countdownLabel = label;
        this.soundEvents.onCountdown?.(label);
      }

      if (this.countdownTimer <= 0) {
        this.playPhase = 'running';
        this.countdownLabel = '';
        if (this.openingChaseTimer > 0) {
          this.soundEvents.onGuardWhistle?.();
        }
      }
      this.emitHudIfChanged(false);
      return;
    }

    // Brief dramatic crash/caught beat before showing Game Over modal
    if (this.playPhase === 'dying') {
      this.dyingTimer -= dt;
      this.updateShakeAndParticles(dt);
      if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      if (this.dyingTimer <= 0) {
        this.finalizeGameOver();
      }
      this.emitHudIfChanged(false);
      return;
    }

    // Visual effects always tick in real dt even during hitstop
    this.updateShakeAndParticles(dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    // Sim-level hitstop pause for weighty impacts
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Tick input buffer TTLs
    for (let i = this.inputBuffer.length - 1; i >= 0; i--) {
      this.inputBuffer[i].ttl -= dt;
      if (this.inputBuffer[i].ttl <= 0) {
        this.inputBuffer.splice(i, 1);
      }
    }

    // Speed progression & stumble speed recovery
    this.baseSpeed = Math.min(
      GameConfig.MAX_SPEED,
      this.baseSpeed + GameConfig.ACCELERATION * dt
    );
    if (this.stumbleRecoveryTimer > 0) {
      this.stumbleRecoveryTimer = Math.max(0, this.stumbleRecoveryTimer - dt);
      const t = 1 - this.stumbleRecoveryTimer / GameConfig.STUMBLE_RECOVERY_DURATION;
      this.speedMultiplier =
        GameConfig.STUMBLE_SPEED_FACTOR + (1 - GameConfig.STUMBLE_SPEED_FACTOR) * t;
    } else {
      this.speedMultiplier = 1.0;
    }

    const speed = this.currentSpeed;
    const dz = speed * dt;
    this.distance += dz;
    this.trackScroll += dz;
    this.runCycleDist += dz;

    // Decay jump-streak combo timer & floating HUD pop timer
    if (this.jumpComboTimer > 0) {
      this.jumpComboTimer = Math.max(0, this.jumpComboTimer - dt);
      if (this.jumpComboTimer <= 0) {
        this.jumpComboStreak = 0;
      }
    }
    if (this.jumpComboPopTimer > 0) {
      this.jumpComboPopTimer = Math.max(0, this.jumpComboPopTimer - dt);
      if (this.jumpComboPopTimer <= 0) {
        this.jumpComboPop = null;
      }
    }

    // Score: +1 per meter scaled by Jump Streak Combo Multiplier x Score 2x power-up
    const mult = getCombinedScoreMultiplier(this.jumpComboStreak, this.score2xTimer > 0);
    this.rawScore += dz * mult;

    // 3D World Level progression & level-clear bonus celebration
    if (this.levelUpBannerTimer > 0) {
      this.levelUpBannerTimer = Math.max(0, this.levelUpBannerTimer - dt);
      if (this.levelUpBannerTimer <= 0) {
        this.levelUpBanner = null;
      }
    }
    const levelInfo = getLevelProgress(this.distance);
    if (levelInfo.level > this.currentLevel) {
      this.currentLevel = levelInfo.level;
      this.runCoins += levelInfo.bonusCoins;
      this.rawScore += levelInfo.level * 100;
      this.levelUpBanner = {
        level: levelInfo.level,
        name: levelInfo.name,
        bonusCoins: levelInfo.bonusCoins,
      };
      this.levelUpBannerTimer = 2.6;
      this.spawnBurst(this.playerX, this.playerY + 1.15, 0.2, 18, '#FACC15', 'spark', 6.5);
      this.spawnBurst(this.playerX, this.playerY + 0.9, 0.2, 10, levelInfo.accentColor, 'circle', 5.0);
      this.soundEvents.onLevelUp?.(levelInfo.level);
      this.soundEvents.onVibrate?.([35, 25, 45]);
    }

    // Coin streak reset
    if (this.coinStreakTimer > 0) {
      this.coinStreakTimer -= dt;
      if (this.coinStreakTimer <= 0) this.coinStreak = 0;
    }

    // Invincibility, stumble wobble, Opening Chase & guard timers
    if (this.invincibilityTimer > 0) {
      this.invincibilityTimer = Math.max(0, this.invincibilityTimer - dt);
    }
    if (this.stumbleWobbleTimer > 0) {
      this.stumbleWobbleTimer = Math.max(0, this.stumbleWobbleTimer - dt);
    }
    if (this.openingChaseTimer > 0) {
      this.openingChaseTimer = Math.max(0, this.openingChaseTimer - dt);
    }
    if (this.guardTimer > 0) {
      this.guardTimer = Math.max(0, this.guardTimer - dt);
    }
    const chaseActive = this.guardTimer > 1.2 || this.openingChaseTimer > 1.0;
    const targetGuardZ =
      this.guardTimer > 1.2 ? -1.78 : this.openingChaseTimer > 1.0 ? -2.08 : -4.6;
    const guardRate =
      this.openingChaseTimer > 1.0 && this.guardVisualZ < -2.35
        ? 7.2
        : chaseActive
          ? 3.1
          : 2.4;
    this.guardVisualZ += (targetGuardZ - this.guardVisualZ) * Math.min(1, dt * guardRate);

    if (this.pogoTimer > 0) {
      this.pogoTimer = Math.max(0, this.pogoTimer - dt);
      if (Math.random() < dt * 22) {
        this.spawnParticle(
          this.playerX + (Math.random() - 0.5) * 0.35,
          Math.max(0.1, this.playerY - 0.1),
          -0.15,
          (Math.random() - 0.5) * 1.2,
          -2.4,
          -4.0,
          0.26,
          0.18,
          Math.random() < 0.55 ? '#84CC16' : '#FACC15',
          'spark'
        );
      }
    }

    if (this.rewardToastTimer > 0) {
      this.rewardToastTimer = Math.max(0, this.rewardToastTimer - dt);
      if (this.rewardToastTimer <= 0) {
        this.rewardToast = null;
      }
    }

    // Power-up timers (fire subtle chime when any timed power-up expires naturally)
    let powerUpExpired = false;
    if (this.magnetTimer > 0) {
      this.magnetTimer = Math.max(0, this.magnetTimer - dt);
      if (this.magnetTimer === 0) powerUpExpired = true;
    }
    if (this.coin2xTimer > 0) {
      this.coin2xTimer = Math.max(0, this.coin2xTimer - dt);
      if (this.coin2xTimer === 0) powerUpExpired = true;
    }
    if (this.surferTimer > 0) {
      this.surferTimer = Math.max(0, this.surferTimer - dt);
      if (this.surferTimer === 0) powerUpExpired = true;
    }
    if (this.superShoesTimer > 0) {
      this.superShoesTimer = Math.max(0, this.superShoesTimer - dt);
      if (this.superShoesTimer === 0) powerUpExpired = true;
    }
    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      if (this.shieldTimer === 0) powerUpExpired = true;
    }
    if (this.score2xTimer > 0) {
      this.score2xTimer = Math.max(0, this.score2xTimer - dt);
      if (this.score2xTimer === 0) powerUpExpired = true;
    }
    if (powerUpExpired) {
      this.soundEvents.onPowerUpEnd?.();
    }

    // Player horizontal lane interpolation (smooth 0.12s cubic ease-out)
    if (this.laneSwitchElapsed < GameConfig.LANE_SWITCH_DURATION) {
      this.laneSwitchElapsed = Math.min(
        GameConfig.LANE_SWITCH_DURATION,
        this.laneSwitchElapsed + dt
      );
      const p = this.laneSwitchElapsed / GameConfig.LANE_SWITCH_DURATION;
      const eased = 1 - (1 - p) * (1 - p) * (1 - p);
      this.playerX = this.laneStartX + (this.laneTargetX - this.laneStartX) * eased;
    } else {
      this.playerX = this.laneTargetX;
    }

    // Spawn upcoming rows, coins, power-ups, Word Hunt letters, Mystery Boxes & scenery
    this.spawner.update(
      dz,
      this.distance,
      speed,
      this.isJetpackFlying,
      {
        obstacles: this.obstacles,
        coins: this.coins,
        powerUps: this.powerUps,
        scenery: this.scenery,
      },
      getNextWordHuntLetter(this.wordHunt)
    );

    // Advance scenery
    for (const s of this.scenery) {
      if (!s.active) continue;
      s.z -= dz;
      if (s.z + s.depth < GameConfig.DESPAWN_Z) {
        s.active = false;
      }
    }

    // Advance obstacles & oncoming train warnings FIRST so ramp/rooftop elevation matches exact frame geometry
    this.warningLanes[0] = false;
    this.warningLanes[1] = false;
    this.warningLanes[2] = false;

    for (const obs of this.obstacles) {
      if (!obs.active) continue;
      const obsSpeed = speed * obs.speedMultiplier;
      obs.z -= obsSpeed * dt;

      if (obs.kind === 'oncoming_train' && obs.z > 0) {
        const eta = obs.z / Math.max(1, obsSpeed);
        if (eta <= GameConfig.ONCOMING_WARNING_LEAD_SECONDS) {
          this.warningLanes[obs.lane + 1] = true;
          if (!obs.warningTriggered) {
            obs.warningTriggered = true;
            this.soundEvents.onTrainWarning?.();
          }
        }
      }

      if (
        !obs.whooshTriggered &&
        (obs.kind === 'oncoming_train' || obs.kind === 'wagon') &&
        obs.z <= 2.4 &&
        obs.z >= -2.5 &&
        Math.abs(obs.lane - this.currentLane) === 1
      ) {
        obs.whooshTriggered = true;
        this.soundEvents.onTrainWhoosh?.(obs.kind === 'oncoming_train');
      }

      if (obs.z + obs.length < GameConfig.DESPAWN_Z) {
        obs.active = false;
      }
    }

    // Player vertical physics (Jetpack vs Ramp Climbing / Rooftop Running / Jump / Gravity)
    const prevY = this.playerY;
    let supportY = this.getSupportSurfaceY(this.playerX, this.playerY, prevY);

    if (this.jetpackTimer > 0) {
      this.jetpackTimer = Math.max(0, this.jetpackTimer - dt);
      this.isJumping = false;
      this.slideTimer = 0;
      this.fastFallToSlide = false;
      this.playerY += (GameConfig.JETPACK_ALTITUDE - this.playerY) * Math.min(1, dt * 7.5);
      // Spawn dual flame puffs behind the flying runner
      if (Math.random() < dt * 45) {
        this.spawnParticle(
          this.playerX - 0.22,
          this.playerY + 0.55,
          -0.25,
          (Math.random() - 0.5) * 0.6,
          -3.5,
          -6.0,
          0.24,
          0.22,
          Math.random() < 0.5 ? '#FB923C' : '#FDE047',
          'circle'
        );
        this.spawnParticle(
          this.playerX + 0.22,
          this.playerY + 0.55,
          -0.25,
          (Math.random() - 0.5) * 0.6,
          -3.5,
          -6.0,
          0.24,
          0.22,
          Math.random() < 0.5 ? '#F97316' : '#FEF08A',
          'circle'
        );
      }
      if (this.jetpackTimer <= 0) {
        this.jetpackDescending = true;
      }
    } else if (this.jetpackDescending) {
      this.playerY = Math.max(supportY, this.playerY - 7.5 * dt);
      if (this.playerY <= supportY + 0.01) {
        this.playerY = supportY;
        this.jetpackDescending = false;
        this.invincibilityTimer = Math.max(
          this.invincibilityTimer,
          GameConfig.JETPACK_LANDING_INVINCIBILITY
        );
        this.squashX = 1.2;
        this.squashY = 0.8;
        this.spawnBurst(this.playerX, supportY + 0.1, 0, 8, '#93C5FD', 'puff', 3.0);
        this.soundEvents.onLand?.(supportY > 0.5);
      }
    } else if (this.isJumping) {
      this.playerY += this.playerVy * dt;
      this.playerVy -= GameConfig.JUMP_GRAVITY * dt;
      supportY = this.getSupportSurfaceY(this.playerX, this.playerY, prevY);
      if (this.playerVy <= 0 && this.playerY <= supportY) {
        this.playerY = supportY;
        this.playerVy = 0;
        this.isJumping = false;
        if (this.fastFallToSlide) {
          this.startSlide();
        } else {
          this.squashX = 1.22;
          this.squashY = 0.78;
          this.spawnBurst(this.playerX, supportY + 0.08, 0, 4, '#E2E8F0', 'puff', 1.8);
          this.soundEvents.onLand?.(supportY > 0.5);
        }
      }
    } else {
      // Grounded on track, climbing a ramp train, or running along a train roof
      if (supportY > this.playerY) {
        this.playerY = supportY;
      } else if (supportY < this.playerY - 0.08) {
        // Ran off the back of a train roof or switched lanes into open air -> drop smoothly under gravity!
        this.isJumping = true;
        this.playerVy = 0;
      } else {
        this.playerY = supportY;
      }
    }

    this.currentSupportY = supportY;

    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
    }

    // Active behind-the-runner Subway Surfers camera follow: tracks player tightly left/right across lanes,
    // dips slightly during low slides, lifts cleanly on jumps/train roofs & jetpack, and banks into turns
    const slideDip = this.isSliding && !this.isJetpackFlying ? -0.28 : 0;
    const targetLift = this.isJetpackFlying
      ? this.playerY * GameConfig.JETPACK_CAM_LIFT_FACTOR
      : Math.max(this.currentSupportY, this.playerY * 0.48) * GameConfig.ROOF_CAM_LIFT_FACTOR + slideDip;
    this.jetpackCamLift += (targetLift - this.jetpackCamLift) * Math.min(1, dt * 8.0);

    const targetCamX = this.playerX * 0.84;
    this.visualCamX += (targetCamX - this.visualCamX) * Math.min(1, dt * 12.0);

    // Responsive behind-the-shoulder camera banking roll during lane changes
    const lateralVel = dt > 0.0001 ? (this.playerX - this.prevPlayerX) / dt : 0;
    this.prevPlayerX = this.playerX;
    const rawRoll = Math.max(-0.029, Math.min(0.029, -lateralVel * 0.002));
    this.visualCamRoll += (rawRoll - this.visualCamRoll) * Math.min(1, dt * 12.5);

    // Rhythmic stride-synced footsteps on ballast track or metallic train roofs
    if (
      !this.isJumping &&
      !this.isSliding &&
      !this.isJetpackFlying &&
      this.surferTimer <= 0 &&
      this.playerY <= this.currentSupportY + 0.08
    ) {
      this.footstepStrideDist += dz;
      const strideLen = 3.45;
      if (this.footstepStrideDist >= strideLen) {
        this.footstepStrideDist %= strideLen;
        this.soundEvents.onFootstep?.(this.currentSupportY > 0.5);
      }
    }

    const speedRatio = Math.max(
      0,
      Math.min(1, (speed - GameConfig.START_SPEED) / (GameConfig.MAX_SPEED - GameConfig.START_SPEED))
    );
    const targetFov = Math.max(speedRatio, this.isJetpackFlying ? 0.75 : 0);
    this.visualFovBoost += (targetFov - this.visualFovBoost) * Math.min(1, dt * 3.5);

    // Surfer hoverboard neon thruster trail OR subtle running dust puffs
    if (this.surferTimer > 0 && !this.isJetpackFlying) {
      this.footDustTimer -= dt;
      if (this.footDustTimer <= 0) {
        this.footDustTimer = 0.04;
        this.spawnParticle(
          this.playerX + (Math.random() - 0.5) * 0.42,
          this.playerY + 0.08,
          -0.24,
          (Math.random() - 0.5) * 0.7,
          0.18 + Math.random() * 0.3,
          -speed * 0.36,
          0.22,
          0.16,
          Math.random() < 0.55 ? '#22D3EE' : '#F472B6',
          'circle'
        );
      }
    } else if (!this.isJumping && !this.isJetpackFlying && this.playerY <= this.currentSupportY + 0.08) {
      this.footDustTimer -= dt;
      if (this.footDustTimer <= 0) {
        // Sync footstep dust rate directly with sprint speed so fast runs kick up rapid energetic puffs
        const stepDustInterval = Math.max(
          0.048,
          0.125 * (GameConfig.START_SPEED / Math.max(8, speed))
        );
        this.footDustTimer = this.isSliding ? 0.04 : stepDustInterval;
        this.spawnParticle(
          this.playerX + (Math.random() - 0.5) * 0.36,
          this.currentSupportY + 0.08,
          -0.18,
          (Math.random() - 0.5) * (0.9 + speedRatio * 0.5),
          0.6 + Math.random() * (0.7 + speedRatio * 0.5),
          -speed * (0.3 + speedRatio * 0.14),
          0.25,
          this.isSliding ? 0.2 : 0.14 + speedRatio * 0.06,
          this.superShoesTimer > 0
            ? 'rgba(74, 222, 128, 0.75)'
            : this.isSliding
              ? 'rgba(226, 232, 240, 0.75)'
              : 'rgba(203, 213, 225, 0.65)',
          'puff'
        );
      }
    }

    // Exponentially damp squash-and-stretch back to (1, 1)
    const squashDecay = Math.min(1, dt * 14);
    this.squashX += (1 - this.squashX) * squashDecay;
    this.squashY += (1 - this.squashY) * squashDecay;

    // Drain any buffered input that just became legal (e.g. jump buffered before landing)
    if (this.inputBuffer.length > 0) {
      this.processInputBuffer();
    }

    // Advance coins + Magnet attraction + pickups
    this.updateCoins(dt, dz);

    // Advance power-ups + pickups
    this.updatePowerUps(dt, dz, speed);

    // Check obstacle collisions & clean obstacle-jump streak clears (skipped while flying high with Jetpack)
    if (!this.isJetpackFlying) {
      this.checkObstacleCollisions();
      if (this.playPhase === 'running') {
        this.checkObstacleJumpClears();
      }
    }

    this.emitHudIfChanged(false);
  }

  private updateCoins(dt: number, dz: number): void {
    const magnetOn = this.magnetTimer > 0;
    const targetY = this.playerY + this.playerHitboxHeight * 0.5;

    for (const coin of this.coins) {
      if (!coin.active) continue;
      coin.spinPhase += dt * 6.5;

      if (magnetOn && coin.z > -1.5 && coin.z < GameConfig.MAGNET_PULL_RANGE_Z) {
        coin.magnetized = true;
      }

      if (coin.magnetized) {
        const dx = this.playerX - coin.worldX;
        const dy = targetY - coin.worldY;
        const dzz = 0 - coin.z;
        const dist = Math.hypot(dx, dy, dzz);
        if (dist < 0.75) {
          this.collectCoin(coin);
          continue;
        }
        const pull = Math.min(dist, GameConfig.MAGNET_PULL_SPEED * dt);
        coin.worldX += (dx / dist) * pull;
        coin.worldY += (dy / dist) * pull;
        coin.z += (dzz / dist) * pull;
      } else {
        coin.z -= dz;
      }

      if (coin.z < GameConfig.DESPAWN_Z) {
        coin.active = false;
        continue;
      }

      // Standard AABB pickup check
      if (
        Math.abs(coin.z) <= GameConfig.COIN_PICKUP_RADIUS_Z &&
        Math.abs(coin.worldX - this.playerX) <= GameConfig.COIN_PICKUP_RADIUS_X &&
        Math.abs(coin.worldY - targetY) <= GameConfig.COIN_PICKUP_RADIUS_Y
      ) {
        this.collectCoin(coin);
      }
    }
  }

  private collectCoin(coin: Coin): void {
    coin.active = false;
    const coinGain = this.coin2xTimer > 0 ? 2 : 1;
    this.runCoins += coinGain;
    this.coinStreak = Math.min(16, this.coinStreak + 1);
    this.coinStreakTimer = GameConfig.COIN_STREAK_RESET_SECONDS;
    this.spawnBurst(
      coin.worldX,
      coin.worldY,
      Math.max(0, coin.z),
      coinGain > 1 ? 8 : 5,
      coinGain > 1 ? '#FDE047' : '#FACC15',
      'spark',
      coinGain > 1 ? 4.2 : 3.4
    );
    this.spawnParticle(
      coin.worldX,
      coin.worldY,
      Math.max(0, coin.z),
      0,
      0.5,
      0,
      0.24,
      coinGain > 1 ? 0.56 : 0.42,
      '#FEF08A',
      'ring'
    );
    this.soundEvents.onCoin?.(this.coinStreak);
  }

  private updatePowerUps(dt: number, dz: number, speed: number): void {
    const targetY = this.playerY + this.playerHitboxHeight * 0.5;
    for (const item of this.powerUps) {
      if (!item.active) continue;
      item.z -= dz;
      item.bobPhase += dt * 4.2;

      if (item.z < GameConfig.DESPAWN_Z) {
        item.active = false;
        continue;
      }

      const itemX = GameConfig.LANE_WORLD_X[item.lane];
      if (
        Math.abs(item.z) <= 1.15 &&
        Math.abs(itemX - this.playerX) <= 1.0 &&
        Math.abs(item.worldY - targetY) <= 1.35
      ) {
        item.active = false;
        this.activatePowerUp(item.kind, itemX, item.worldY, speed, item.letterChar);
      }
    }
  }

  private showRewardToast(title: string, subtitle: string, accentColor: string): void {
    this.rewardToastSeq++;
    this.rewardToast = {
      id: this.rewardToastSeq,
      title,
      subtitle,
      accentColor,
    };
    this.rewardToastTimer = 2.8;
  }

  public activatePowerUp(
    kind: PowerUpKind,
    worldX = this.playerX,
    worldY = this.playerY + 1,
    speed = this.currentSpeed,
    letterChar?: string
  ): void {
    this.runPowerUpsCollected++;
    switch (kind) {
      case 'magnet':
        this.magnetTimer = GameConfig.POWERUP_MAGNET_DURATION;
        this.spawnBurst(worldX, worldY, 0, 12, '#F43F5E', 'spark', 4.5);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'coin2x':
        this.coin2xTimer = GameConfig.POWERUP_COIN2X_DURATION;
        this.spawnBurst(worldX, worldY, 0, 14, '#F59E0B', 'spark', 4.8);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'surfer':
        this.surferTimer = GameConfig.POWERUP_SURFER_DURATION;
        this.spawnBurst(worldX, worldY, 0, 14, '#06B6D4', 'spark', 5.0);
        this.spawnParticle(worldX, Math.max(0.2, worldY - 0.6), 0, 0, 0, 0, 0.3, 1.1, '#EC4899', 'ring');
        this.soundEvents.onHoverboardActivate?.();
        break;
      case 'super_shoes':
        this.superShoesTimer = GameConfig.POWERUP_SUPER_SHOES_DURATION;
        this.spawnBurst(worldX, worldY, 0, 14, '#22C55E', 'spark', 4.8);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'shield':
        this.shieldTimer = GameConfig.POWERUP_SHIELD_DURATION;
        this.spawnBurst(worldX, worldY, 0, 12, '#38BDF8', 'spark', 4.5);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'score2x':
        this.score2xTimer = GameConfig.POWERUP_SCORE2X_DURATION;
        this.spawnBurst(worldX, worldY, 0, 12, '#FACC15', 'spark', 4.5);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'jetpack':
        this.jetpackTimer = GameConfig.POWERUP_JETPACK_DURATION;
        this.jetpackDescending = false;
        this.isJumping = false;
        this.slideTimer = 0;
        this.fastFallToSlide = false;
        this.spawner.spawnJetpackCoinRibbon(this.coins, 14, speed);
        this.spawnBurst(worldX, worldY, 0, 16, '#FB923C', 'spark', 5.2);
        this.soundEvents.onPowerUp?.(kind);
        break;
      case 'pogo_stick':
        this.pogoTimer = 1.65;
        this.isJumping = true;
        this.slideTimer = 0;
        this.fastFallToSlide = false;
        this.playerY = Math.max(this.currentSupportY, this.playerY);
        this.playerVy = 21.2;
        this.invincibilityTimer = Math.max(this.invincibilityTimer, 2.2);
        this.squashX = 0.74;
        this.squashY = 1.32;
        this.spawner.spawnPogoCoinArc(this.coins, this.currentLane, 6.0, speed);
        this.spawnBurst(worldX, worldY, 0, 18, '#84CC16', 'spark', 6.2);
        this.spawnParticle(worldX, Math.max(0.15, this.playerY + 0.1), 0, 0, 0.3, 0, 0.34, 1.35, '#FACC15', 'ring');
        this.spawnFloatingCallout(worldX, this.playerY + 2.0, 0.25, 'POGO BOOST!', 'SKY LAUNCH', '#84CC16');
        this.soundEvents.onPogoLaunch?.();
        this.soundEvents.onVibrate?.([25, 20, 40]);
        break;
      case 'mystery_box': {
        const reward = rollMysteryBoxReward(this.rng);
        this.runCoins += reward.coins;
        if (reward.hoverboards > 0) {
          this.hoverboardCount += reward.hoverboards;
        }
        if (reward.grantPowerUp === 'score2x') {
          this.score2xTimer = Math.max(this.score2xTimer, GameConfig.POWERUP_SCORE2X_DURATION);
        } else if (reward.grantPowerUp === 'super_shoes') {
          this.superShoesTimer = Math.max(this.superShoesTimer, GameConfig.POWERUP_SUPER_SHOES_DURATION);
        }
        this.showRewardToast(reward.title, reward.subtitle, reward.accentColor);
        this.spawnBurst(worldX, worldY, 0, 22, reward.accentColor, 'spark', 6.6);
        this.spawnParticle(worldX, worldY, 0, 0, 0.2, 0, 0.36, 1.4, '#FACC15', 'ring');
        this.spawnFloatingCallout(worldX, this.playerY + 2.1, 0.25, reward.title, reward.subtitle, reward.accentColor);
        this.soundEvents.onMysteryBox?.();
        this.soundEvents.onVibrate?.([30, 25, 45]);
        this.onProgressUpdate?.({ hoverboardCount: this.hoverboardCount, wordHunt: this.wordHunt });
        break;
      }
      case 'word_letter': {
        const result = advanceWordHunt(this.wordHunt);
        this.wordHunt = result.next;
        const labelChar = result.letter ?? letterChar ?? '?';
        if (result.justCompleted) {
          this.runCoins += result.rewardCoins;
          this.hoverboardCount += result.rewardBoards;
          this.showRewardToast(
            `WORD COMPLETE: ${this.wordHunt.word}!`,
            `+${result.rewardCoins} Coins · +${result.rewardBoards} Boards`,
            '#FACC15'
          );
          this.spawnBurst(worldX, worldY, 0, 26, '#FACC15', 'spark', 7.2);
          this.spawnFloatingCallout(
            worldX,
            this.playerY + 2.1,
            0.25,
            this.wordHunt.word,
            `+${result.rewardCoins} COINS`,
            '#FACC15'
          );
        } else {
          this.showRewardToast(
            `Word Hunt: "${labelChar}"`,
            `${this.wordHunt.collectedCount}/${this.wordHunt.word.length} · ${this.wordHunt.word}`,
            '#38BDF8'
          );
          this.spawnBurst(worldX, worldY, 0, 14, '#FACC15', 'spark', 5.2);
          this.spawnFloatingCallout(
            worldX,
            this.playerY + 2.0,
            0.25,
            `LETTER ${labelChar}`,
            `${this.wordHunt.collectedCount}/${this.wordHunt.word.length}`,
            '#FACC15'
          );
        }
        this.soundEvents.onWordLetter?.(result.justCompleted);
        this.soundEvents.onVibrate?.(result.justCompleted ? [35, 25, 55] : 25);
        this.onProgressUpdate?.({ hoverboardCount: this.hoverboardCount, wordHunt: this.wordHunt });
        break;
      }
    }
    this.emitHudIfChanged(true);
  }

  private checkObstacleCollisions(): void {
    const pHalfW = GameConfig.PLAYER_WIDTH * 0.5;
    const pMinX = this.playerX - pHalfW;
    const pMaxX = this.playerX + pHalfW;
    const pMinY = this.playerY;
    const pMaxY = this.playerY + this.playerHitboxHeight;
    const pMinZ = -GameConfig.PLAYER_Z_HALF_DEPTH;
    const pMaxZ = GameConfig.PLAYER_Z_HALF_DEPTH;

    for (const obs of this.obstacles) {
      if (!obs.active || obs.hasHit) continue;

      const obsMinZ = obs.z;
      const obsMaxZ = obs.z + obs.length;
      if (obsMaxZ < pMinZ || obsMinZ > pMaxZ) continue;

      const obsCenterX = GameConfig.LANE_WORLD_X[obs.lane];
      const obsHalfW =
        obs.kind === 'wagon' || obs.kind === 'ramp_wagon' || obs.kind === 'oncoming_train' ? 0.82 : 0.78;
      const obsMinX = obsCenterX - obsHalfW;
      const obsMaxX = obsCenterX + obsHalfW;
      if (obsMaxX < pMinX || obsMinX > pMaxX) continue;

      const obsMinY = obs.bottomY;
      const obsMaxY = obs.height;

      // Climbable half-open ramp train: never crashes when climbing up the open sloped ramp or running on its deck!
      if (obs.kind === 'ramp_wagon') {
        const localZ = Math.max(0, -obs.z);
        const rampY = Math.min(1, localZ / GameConfig.RAMP_SLOPE_LENGTH) * obs.height;
        if (pMinY >= rampY - 0.75) {
          continue;
        }
      }

      // Running or landing cleanly on top of a train roof skips front/body crash!
      if (
        (obs.kind === 'wagon' || obs.kind === 'oncoming_train') &&
        pMinY >= obsMaxY - 0.35
      ) {
        continue;
      }

      if (obsMaxY <= pMinY + 0.04 || obsMinY >= pMaxY - 0.04) continue;

      // Collision detected! Mark obstacle so it can never hit again
      obs.hasHit = true;

      // Surfer Hoverboard absorbs ANY hit (shatters board cleanly, clears obstacle, saves run!)
      if (this.surferTimer > 0) {
        this.surferTimer = 0;
        obs.active = false;
        this.invincibilityTimer = Math.max(this.invincibilityTimer, 0.65);
        this.hitstopTimer = GameConfig.HITSTOP_SHIELD;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.5);
        this.spawnBurst(obsCenterX, Math.min(2.0, obsMaxY * 0.6), Math.max(0.2, obs.z), 18, '#06B6D4', 'spark', 6.8);
        this.spawnBurst(this.playerX, this.playerY + 0.35, 0, 10, '#EC4899', 'puff', 5.2);
        this.spawnParticle(this.playerX, this.playerY + 0.6, 0, 0, 0, 0, 0.34, 1.5, '#67E8F9', 'ring');
        this.soundEvents.onShieldBreak?.();
        this.soundEvents.onVibrate?.([35, 25, 35]);
        continue;
      }

      // Shield absorbs ANY hit (even a wagon or oncoming train!)
      if (this.shieldTimer > 0) {
        this.shieldTimer = 0;
        obs.active = false;
        this.invincibilityTimer = Math.max(this.invincibilityTimer, 0.45);
        this.hitstopTimer = GameConfig.HITSTOP_SHIELD;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
        this.spawnBurst(obsCenterX, Math.min(2.0, obsMaxY * 0.6), Math.max(0.2, obs.z), 18, '#38BDF8', 'puff', 6.5);
        this.spawnParticle(this.playerX, this.playerY + 0.9, 0, 0, 0, 0, 0.32, 1.4, '#7DD3FC', 'ring');
        this.soundEvents.onShieldBreak?.();
        this.soundEvents.onVibrate?.(35);
        continue;
      }

      // Invincible frames protect against hurdles/beams/side-bumps (and brief shield/jetpack landing grace)
      if (this.invincibilityTimer > 0) {
        continue;
      }

      // Side-bump check on parked wagon or ramp side wall while switching lanes
      const isSideBump =
        (obs.kind === 'wagon' || obs.kind === 'ramp_wagon') &&
        this.isSwitchingLanes &&
        obs.z < 0.25 &&
        this.previousLane !== obs.lane;

      if (isSideBump) {
        // Bounce back to previous lane + trigger stumble
        const bounceTarget = this.previousLane;
        this.previousLane = this.currentLane;
        this.currentLane = bounceTarget;
        this.laneStartX = this.playerX;
        this.laneTargetX = GameConfig.LANE_WORLD_X[bounceTarget];
        this.laneSwitchElapsed = 0;
        this.triggerStumble();
        return;
      }

      if (obs.kind === 'wagon' || obs.kind === 'ramp_wagon' || obs.kind === 'oncoming_train') {
        this.triggerFatalCrash('crash');
        return;
      }

      // Hurdle or Overhead Beam => STUMBLE
      this.triggerStumble();
      return;
    }

    // Solid Overpass Bridge overhead deck collision:
    // Normal running & normal ground jumps (head <= 4.0m) pass cleanly beneath OVERPASS_BRIDGE_BOTTOM_Y (4.55m),
    // while jumping too high (Super Shoes / train-roof jump) straight into the solid concrete girder crashes like a train!
    const bridgeBotY = GameConfig.OVERPASS_BRIDGE_BOTTOM_Y;
    const bridgeTopY = GameConfig.OVERPASS_BRIDGE_TOP_Y;
    for (const prop of this.scenery) {
      if (!prop.active || prop.kind !== 'overpass_bridge' || prop.hasHit) continue;
      const bMinZ = prop.z;
      const bMaxZ = prop.z + prop.depth;
      if (bMaxZ < pMinZ || bMinZ > pMaxZ) continue;
      if (pMaxY <= bridgeBotY + 0.04 || pMinY >= bridgeTopY - 0.04) continue;

      prop.hasHit = true;

      if (this.surferTimer > 0) {
        this.surferTimer = 0;
        this.invincibilityTimer = Math.max(this.invincibilityTimer, 0.65);
        this.hitstopTimer = GameConfig.HITSTOP_SHIELD;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.5);
        this.spawnBurst(this.playerX, bridgeBotY, Math.max(0.2, prop.z), 18, '#06B6D4', 'spark', 6.8);
        this.spawnParticle(this.playerX, this.playerY + 0.8, 0, 0, 0, 0, 0.34, 1.5, '#67E8F9', 'ring');
        this.soundEvents.onShieldBreak?.();
        this.soundEvents.onVibrate?.([35, 25, 35]);
        continue;
      }

      if (this.shieldTimer > 0) {
        this.shieldTimer = 0;
        this.invincibilityTimer = Math.max(this.invincibilityTimer, 0.45);
        this.hitstopTimer = GameConfig.HITSTOP_SHIELD;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
        this.spawnBurst(this.playerX, bridgeBotY, Math.max(0.2, prop.z), 18, '#38BDF8', 'puff', 6.5);
        this.spawnParticle(this.playerX, this.playerY + 0.9, 0, 0, 0, 0, 0.32, 1.4, '#7DD3FC', 'ring');
        this.soundEvents.onShieldBreak?.();
        this.soundEvents.onVibrate?.(35);
        continue;
      }

      if (this.invincibilityTimer > 0) {
        continue;
      }

      this.triggerFatalCrash('crash');
      return;
    }
  }

  private checkObstacleJumpClears(): void {
    const isAirborne = this.isJumping || this.playerY > this.currentSupportY + 0.14;
    if (!isAirborne) return;

    for (const obs of this.obstacles) {
      if (!obs.active || obs.hasHit || obs.jumpCleared) continue;

      const obsMinZ = obs.z;
      const obsMaxZ = obs.z + obs.length;
      if (obsMinZ > 0.35 || obsMaxZ < -0.55) continue;

      const obsCenterX = GameConfig.LANE_WORLD_X[obs.lane];
      if (Math.abs(obsCenterX - this.playerX) > 0.95) continue;

      // Require clearing cleanly above the obstacle's top edge (never false-trigger from normal ramp walking)
      if (obs.kind === 'ramp_wagon' && !this.isJumping) continue;
      if (this.playerY < obs.height - 0.14) continue;

      this.registerObstacleJumpClear(obs);
    }
  }

  private registerObstacleJumpClear(obs: Obstacle): void {
    obs.jumpCleared = true;
    this.jumpComboStreak++;
    if (this.jumpComboStreak > this.maxJumpStreak) {
      this.maxJumpStreak = this.jumpComboStreak;
    }
    this.jumpComboTimer = JUMP_COMBO_WINDOW_SECONDS;

    const tier = getJumpComboTier(this.jumpComboStreak);
    const scorePowerMult = this.score2xTimer > 0 ? 2 : 1;
    const bonus = getJumpClearBonusScore(this.jumpComboStreak, scorePowerMult);
    this.rawScore += bonus;

    this.jumpComboPopId++;
    this.jumpComboPopTimer = 1.4;
    this.jumpComboPop = {
      id: this.jumpComboPopId,
      bonus,
      streak: this.jumpComboStreak,
      multiplier: tier.multiplier * scorePowerMult,
      color: tier.accentColor,
    };

    // Visual world-space spark ring + rising floating score-boost callout right above runner
    this.spawnBurst(this.playerX, this.playerY + 0.2, 0.1, 10, tier.accentColor, 'spark', 4.4);
    this.spawnParticle(this.playerX, this.playerY + 0.12, 0.1, 0, 0.3, 0, 0.3, 0.95, tier.accentColor, 'ring');
    this.spawnFloatingCallout(
      this.playerX,
      this.playerY + 1.95,
      0.25,
      `+${bonus}`,
      `${tier.multiplier}x STREAK`,
      tier.accentColor
    );

    this.soundEvents.onJumpCombo?.(this.jumpComboStreak, tier.multiplier);
    this.emitHudIfChanged(true);
  }

  private spawnFloatingCallout(
    worldX: number,
    worldY: number,
    z: number,
    text: string,
    subtext: string,
    color: string
  ): void {
    const slot = this.floatingCallouts.find((c) => !c.active) ?? this.floatingCallouts[0];
    slot.active = true;
    slot.worldX = worldX;
    slot.worldY = worldY;
    slot.z = z;
    slot.text = text;
    slot.subtext = subtext;
    slot.color = color;
    slot.life = 0.95;
    slot.maxLife = 0.95;
  }

  private triggerStumble(): void {
    // Second stumble while guard is visible => GAME OVER (caught)
    if (this.guardTimer > 0) {
      this.triggerFatalCrash('caught');
      return;
    }

    // Stumbling breaks the continuous obstacle-jump combo streak
    this.jumpComboStreak = 0;
    this.jumpComboTimer = 0;
    this.jumpComboPop = null;
    this.jumpComboPopTimer = 0;

    this.guardTimer = GameConfig.GUARD_DURATION;
    this.invincibilityTimer = GameConfig.STUMBLE_INVINCIBILITY_DURATION;
    this.stumbleRecoveryTimer = GameConfig.STUMBLE_RECOVERY_DURATION;
    this.speedMultiplier = GameConfig.STUMBLE_SPEED_FACTOR;
    this.stumbleWobbleTimer = 0.55;
    this.hitstopTimer = GameConfig.HITSTOP_STUMBLE;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
    this.hitFlashTimer = 0.14;
    this.squashX = 1.28;
    this.squashY = 0.72;

    this.spawnBurst(this.playerX, this.playerY + 0.8, 0.2, 14, '#FB923C', 'spark', 5.2);
    this.soundEvents.onStumble?.();
    this.soundEvents.onVibrate?.([40, 30, 50]);
    this.emitHudIfChanged(true);
  }

  private triggerFatalCrash(cause: 'crash' | 'caught'): void {
    this.jumpComboStreak = 0;
    this.jumpComboTimer = 0;
    this.jumpComboPop = null;
    this.jumpComboPopTimer = 0;
    this.deathCause = cause;
    this.playPhase = 'dying';
    this.dyingTimer = GameConfig.DYING_BEAT_SECONDS;
    this.hitstopTimer = 0;
    this.shakeTrauma = 1.0;
    this.hitFlashTimer = 0.22;
    this.squashX = 1.35;
    this.squashY = 0.62;
    if (cause === 'caught') {
      this.guardVisualZ = -0.85;
    }

    this.spawnBurst(this.playerX, this.playerY + 1.0, 0.3, 26, '#EF4444', 'spark', 7.5);
    this.spawnBurst(this.playerX, this.playerY + 0.8, 0.3, 12, '#FDE047', 'puff', 5.0);
    this.soundEvents.onCrash?.();
    this.soundEvents.onVibrate?.([90, 40, 120]);
    this.emitHudIfChanged(true);
  }

  private finalizeGameOver(): void {
    const finalScore = Math.floor(this.rawScore);
    const isNewBest = finalScore > this.bestScore;
    if (isNewBest) {
      this.bestScore = finalScore;
    }
    this.totalCoins += this.runCoins;

    const levelInfo = getLevelProgress(this.distance);
    const summary: RunSummary = {
      score: finalScore,
      bestScore: this.bestScore,
      isNewBest,
      coinsCollected: this.runCoins,
      distance: Math.floor(this.distance),
      levelReached: levelInfo.level,
      levelName: levelInfo.name,
      cause: this.deathCause,
      slides: this.runSlides,
      jumps: this.runJumps,
      laneSwitches: this.runLaneSwitches,
      powerUpsCollected: this.runPowerUpsCollected,
      maxJumpStreak: this.maxJumpStreak,
    };
    this.runSummary = summary;
    this.gameState = 'gameover';
    this.soundEvents.onGameOver?.();
    this.onRunFinished?.(summary);
    this.emitHudIfChanged(true);
  }

  private updateShakeAndParticles(dt: number): void {
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
      const amp = this.shakeTrauma * this.shakeTrauma * 18;
      this.shakeOffsetX = (Math.random() * 2 - 1) * amp;
      this.shakeOffsetY = (Math.random() * 2 - 1) * amp;
    } else {
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.worldX += p.vx * dt;
      p.worldY += p.vy * dt;
      p.z += p.vz * dt;
      if (p.shape === 'spark' || p.shape === 'circle') {
        p.vy -= 11 * dt;
      }
    }

    for (const fc of this.floatingCallouts) {
      if (!fc.active) continue;
      fc.life -= dt;
      if (fc.life <= 0) {
        fc.active = false;
        continue;
      }
      fc.worldY += 1.45 * dt;
    }
  }

  public spawnBurst(
    worldX: number,
    worldY: number,
    z: number,
    count: number,
    color: string,
    shape: Particle['shape'],
    spreadSpeed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = spreadSpeed * (0.55 + Math.random() * 0.65);
      this.spawnParticle(
        worldX,
        worldY,
        z,
        Math.cos(angle) * spd * 0.65,
        Math.abs(Math.sin(angle)) * spd + 1.5,
        (Math.random() - 0.5) * 2.5,
        0.28 + Math.random() * 0.22,
        shape === 'puff' ? 0.24 : 0.14,
        color,
        shape
      );
    }
  }

  private spawnParticle(
    worldX: number,
    worldY: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    size: number,
    color: string,
    shape: Particle['shape']
  ): void {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.worldX = worldX;
    slot.worldY = worldY;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.size = size;
    slot.color = color;
    slot.shape = shape;
  }

  public getHudSnapshot(): HudSnapshot {
    const activePowerUps: ActivePowerUpState[] = [];
    if (this.jetpackTimer > 0) {
      activePowerUps.push({
        kind: 'jetpack',
        remaining: this.jetpackTimer,
        duration: GameConfig.POWERUP_JETPACK_DURATION,
      });
    }
    if (this.surferTimer > 0) {
      activePowerUps.push({
        kind: 'surfer',
        remaining: this.surferTimer,
        duration: GameConfig.POWERUP_SURFER_DURATION,
      });
    }
    if (this.superShoesTimer > 0) {
      activePowerUps.push({
        kind: 'super_shoes',
        remaining: this.superShoesTimer,
        duration: GameConfig.POWERUP_SUPER_SHOES_DURATION,
      });
    }
    if (this.coin2xTimer > 0) {
      activePowerUps.push({
        kind: 'coin2x',
        remaining: this.coin2xTimer,
        duration: GameConfig.POWERUP_COIN2X_DURATION,
      });
    }
    if (this.shieldTimer > 0) {
      activePowerUps.push({
        kind: 'shield',
        remaining: this.shieldTimer,
        duration: GameConfig.POWERUP_SHIELD_DURATION,
      });
    }
    if (this.magnetTimer > 0) {
      activePowerUps.push({
        kind: 'magnet',
        remaining: this.magnetTimer,
        duration: GameConfig.POWERUP_MAGNET_DURATION,
      });
    }
    if (this.score2xTimer > 0) {
      activePowerUps.push({
        kind: 'score2x',
        remaining: this.score2xTimer,
        duration: GameConfig.POWERUP_SCORE2X_DURATION,
      });
    }

    const levelInfo = getLevelProgress(this.distance);
    const comboTier = getJumpComboTier(this.jumpComboStreak);
    const totalScoreMultiplier = getCombinedScoreMultiplier(
      this.jumpComboStreak,
      this.score2xTimer > 0
    );
    const worldTour = resolveWorldTour(this.distance, this.worldTourCity, this.snowfallMode);

    return {
      gameState: this.gameState,
      playPhase: this.playPhase,
      countdownLabel: this.countdownLabel,
      score: Math.floor(this.rawScore),
      runCoins: this.runCoins,
      distance: Math.floor(this.distance),
      speed: Math.round(this.currentSpeed),
      scoreMultiplier: totalScoreMultiplier,
      jumpComboStreak: this.jumpComboStreak,
      jumpComboMultiplier: getJumpComboMultiplier(this.jumpComboStreak),
      jumpComboTimer: this.jumpComboTimer,
      jumpComboDuration: JUMP_COMBO_WINDOW_SECONDS,
      jumpComboLabel: comboTier.label,
      jumpComboColor: comboTier.accentColor,
      jumpComboPop: this.jumpComboPop,
      coinMultiplier: this.coin2xTimer > 0 ? 2 : 1,
      activePowerUps,
      guardActive: this.guardTimer > 0,
      warningLanes: [this.warningLanes[0], this.warningLanes[1], this.warningLanes[2]],
      bestScore: this.bestScore,
      totalCoins: this.totalCoins,
      level: levelInfo.level,
      levelName: levelInfo.name,
      levelProgress: levelInfo.progress01,
      metersToNextLevel: levelInfo.metersToNext,
      levelAccentColor: levelInfo.accentColor,
      levelUpBanner: this.levelUpBanner,
      hoverboardCount: this.hoverboardCount,
      surferActive: this.surferTimer > 0,
      wordHunt: { ...this.wordHunt },
      rewardToast: this.rewardToast,
      worldTourCityName: worldTour.city.name,
      worldTourAccent: worldTour.city.accentColor,
      snowActive: worldTour.snowIntensity > 0.15,
      liveRunMetrics: {
        coins: this.runCoins,
        slides: this.runSlides,
        jumps: this.runJumps,
        distance: Math.floor(this.distance),
        laneSwitches: this.runLaneSwitches,
        powerUpsCollected: this.runPowerUpsCollected,
        score: Math.floor(this.rawScore),
      },
      runSummary: this.runSummary,
    };
  }

  private emitHudIfChanged(force: boolean): void {
    if (!this.onHudChange) return;
    const scoreInt = Math.floor(this.rawScore);
    const levelInfo = getLevelProgress(this.distance);
    const levelBucket = Math.floor(levelInfo.progress01 * 40);
    const worldTour = resolveWorldTour(this.distance, this.worldTourCity, this.snowfallMode);
    const pKey = `${Math.ceil(this.jetpackTimer * 10)}:${Math.ceil(this.surferTimer * 10)}:${Math.ceil(
      this.superShoesTimer * 10
    )}:${Math.ceil(this.coin2xTimer * 10)}:${Math.ceil(this.shieldTimer * 10)}:${Math.ceil(
      this.magnetTimer * 10
    )}:${Math.ceil(this.score2xTimer * 10)}:${Math.ceil(this.pogoTimer * 10)}`;
    const wKey = `${this.warningLanes[0] ? 1 : 0}${this.warningLanes[1] ? 1 : 0}${
      this.warningLanes[2] ? 1 : 0
    }`;
    const bKey = this.levelUpBanner ? `L${this.levelUpBanner.level}` : '';
    const mKey = `${this.runSlides}:${this.runJumps}:${this.runLaneSwitches}:${this.runPowerUpsCollected}`;
    const cKey = `${this.jumpComboStreak}:${Math.ceil(this.jumpComboTimer * 10)}:${this.jumpComboPop?.id ?? 0}`;
    const tKey = `${this.hoverboardCount}:${this.wordHunt.collectedCount}:${this.wordHunt.completed ? 1 : 0}:${
      this.rewardToast?.id ?? 0
    }:${worldTour.city.id}:${worldTour.snowIntensity > 0.15 ? 1 : 0}`;
    const key = `${this.gameState}|${this.playPhase}|${this.countdownLabel}|${scoreInt}|${
      this.runCoins
    }|${mKey}|${cKey}|${tKey}|${levelInfo.level}:${levelBucket}:${bKey}|${this.guardTimer > 0 ? 1 : 0}|${pKey}|${wKey}|${
      this.bestScore
    }|${this.totalCoins}`;

    if (force || key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.onHudChange(this.getHudSnapshot());
    }
  }
}
