import { GameConfig } from './GameConfig';
import type {
  Coin,
  LaneIndex,
  Obstacle,
  ObstacleKind,
  PowerUpItem,
  PowerUpKind,
  SceneryProp,
} from './types';

export interface SpawnPools {
  obstacles: Obstacle[];
  coins: Coin[];
  powerUps: PowerUpItem[];
  scenery: SceneryProp[];
}

export interface RowSpawnPlan {
  blocked: Partial<Record<LaneIndex, ObstacleKind>>;
  safeLanes: LaneIndex[];
  anchorSafeLane: LaneIndex;
}

const POWERUP_TYPES: readonly PowerUpKind[] = [
  'magnet',
  'magnet',
  'coin2x',
  'surfer',
  'super_shoes',
  'pogo_stick',
  'jetpack',
  'coin2x',
  'surfer',
  'pogo_stick',
  'super_shoes',
  'jetpack',
  'shield',
  'score2x',
];

export class Spawner {
  private prevSafeLanes: LaneIndex[] = [-1, 0, 1];
  private distanceUntilNextRow: number = GameConfig.INITIAL_SAFE_DISTANCE;
  private distanceUntilNextPowerUp = 36;
  private distanceUntilNextWordLetter = 58;
  private distanceUntilNextMysteryBox = 105;
  private distanceUntilNextStructure = 132;
  private nextStructureIsTunnel = false;
  private powerUpSpawnCount = 0;
  private wagonColorCursor = 0;
  private sceneryColorCursor = 0;
  private posterCursor = 0;
  private lampCounter = 0;
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    this.reset();
  }

  reset(): void {
    this.prevSafeLanes = [-1, 0, 1];
    this.distanceUntilNextRow = GameConfig.INITIAL_SAFE_DISTANCE;
    this.distanceUntilNextPowerUp = this.randRange(
      GameConfig.POWERUP_FIRST_SPAWN_MIN,
      GameConfig.POWERUP_FIRST_SPAWN_MAX
    );
    this.distanceUntilNextWordLetter = this.randRange(52, 74);
    this.distanceUntilNextMysteryBox = this.randRange(96, 132);
    this.distanceUntilNextStructure = this.randRange(120, 148);
    this.nextStructureIsTunnel = false;
    this.powerUpSpawnCount = 0;
    this.wagonColorCursor = 0;
    this.sceneryColorCursor = 0;
    this.posterCursor = 0;
    this.lampCounter = 0;
  }

  private randRange(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  private pickOne<T>(arr: readonly T[]): T {
    return arr[Math.min(arr.length - 1, Math.floor(this.rng() * arr.length))];
  }

  /**
   * Populate roadside buildings, walls, and lamp posts ahead of the player so the
   * world looks full from frame 0.
   */
  seedInitialScenery(pools: SpawnPools): void {
    // Pre-build a completely flush, towering city corridor from behind the camera
    // all the way past the far fog horizon so buildings hug the trains like Subway Surfers.
    const buildingStep = 9.0;
    const farCoverZ = GameConfig.SPAWN_Z + 18;
    for (let z = -16; z <= farCoverZ; z += buildingStep) {
      this.spawnSceneryPair(pools.scenery, z);
    }

    // Paint the one-and-only "STREET DASH" graffiti + spray paint can on the blank right side wall next to the front train!
    const titleWall = pools.scenery.find(
      (s) => s.active && s.kind === 'building' && s.side === 1 && s.z >= 1.5 && s.z <= 2.5
    );
    if (titleWall) {
      titleWall.hasTitleGraffiti = true;
      titleWall.hasBillboard = false;
    }

    // Immediate Metro Train Station Canopy ("Train Stand") right over the opening tracks!
    this.spawnOverheadArch(pools.scenery, 10.5, 'station_arch');
    this.spawnOverheadArch(pools.scenery, 42.0, 'catenary');
    // Signature Overpass Bridge & Vaulted Metro Tunnel visible right down the corridor
    this.spawnOverheadArch(pools.scenery, 66.0, 'overpass_bridge');
    this.spawnOverheadArch(pools.scenery, 106.0, 'metro_tunnel');

    // Immediate close-in parked subway trains flanking BOTH left & right lanes from Frame 0!
    // Center lane (0) stays open for the opening ~2.4s while trains immediately tower on both sides.
    this.activateObstacle(pools.obstacles, -1, 'wagon', 5.0);
    this.activateObstacle(pools.obstacles, -1, 'wagon', 15.4);
    this.activateObstacle(pools.obstacles, -1, 'wagon', 25.8);

    this.activateObstacle(pools.obstacles, 1, 'wagon', 6.5);
    this.activateObstacle(pools.obstacles, 1, 'wagon', 16.9);
    this.activateObstacle(pools.obstacles, 1, 'wagon', 27.3);

    // First jumpable barrier close ahead in center lane (visible immediately at game start!)
    this.activateObstacle(pools.obstacles, 0, 'hurdle', 42.0);

    // Follow right behind with dense train yard sets so the track never looks empty
    this.activateObstacle(pools.obstacles, -1, 'wagon', 56.0);
    this.activateObstacle(pools.obstacles, -1, 'wagon', 66.4);
    this.activateObstacle(pools.obstacles, 1, 'ramp_wagon', 54.0);
    this.activateObstacle(pools.obstacles, 1, 'wagon', 65.85);
    this.spawnRampRooftopCoins(pools.coins, 1, 54.0, 22.0);

    this.activateObstacle(pools.obstacles, 1, 'wagon', 86.0);
    this.activateObstacle(pools.obstacles, -1, 'hurdle', 86.0);

    // Welcoming gold coin line right in front of the runner through the train station
    this.spawnCoinLine(pools.coins, 0, 8.0, 6, false);
    this.prevSafeLanes = [0];
  }

  /**
   * Pure fair row generator — independently unit-testable.
   * Guarantees:
   * 1. Never blocks all 3 lanes in a single row.
   * 2. At least one completely clear safe lane is reachable within <= 1 lane step
   *    from the previous row's safe lanes.
   * 3. Oncoming trains only appear after 500 m.
   */
  planNextRow(distance: number, activeObstacles: readonly Obstacle[] = []): RowSpawnPlan {
    const allLanes: LaneIndex[] = [-1, 0, 1];

    // Reachable lanes within 1 lane change from ANY previous safe lane
    const reachable = allLanes.filter((lane) =>
      this.prevSafeLanes.some((prev) => Math.abs(lane - prev) <= 1)
    );
    const anchorSafeLane = this.pickOne(reachable.length > 0 ? reachable : allLanes);
    const otherLanes = allLanes.filter((l) => l !== anchorSafeLane);

    // Difficulty tier ramps smoothly with distance (0..1)
    const difficulty = Math.min(1, distance / 1800);
    const allowOncoming = distance >= GameConfig.ONCOMING_TRAIN_UNLOCK_DIST;

    // Check if an oncoming train is already active; avoid double oncoming trains simultaneously
    const hasActiveOncoming = activeObstacles.some(
      (o) => o.active && o.kind === 'oncoming_train' && o.z > 10
    );

    const blocked: Partial<Record<LaneIndex, ObstacleKind>> = {};
    const roll = this.rng();

    if (distance < 120) {
      // Early welcoming patterns: mix jumpable hurdles and climbable ramp trains right away!
      const targetLane = this.pickOne(otherLanes);
      const kind = this.pickOne<ObstacleKind>(['hurdle', 'ramp_wagon', 'hurdle', 'beam', 'wagon']);
      blocked[targetLane] = kind;
    } else if (roll < 0.24 - difficulty * 0.08) {
      // Single obstacle (often a climbable ramp train!)
      const targetLane = this.pickOne(otherLanes);
      blocked[targetLane] = this.pickOne<ObstacleKind>(['ramp_wagon', 'hurdle', 'beam', 'wagon']);
    } else if (roll < 0.46) {
      // Climbable half-open ramp train + companion obstacle in another lane, leaving anchorSafeLane open
      blocked[otherLanes[0]] = 'ramp_wagon';
      blocked[otherLanes[1]] = this.rng() < 0.55 ? 'wagon' : this.pickOne<ObstacleKind>(['hurdle', 'beam']);
    } else if (roll < 0.62) {
      // Hurdle + Beam combo across two lanes, leaving anchorSafeLane open
      blocked[otherLanes[0]] = 'hurdle';
      blocked[otherLanes[1]] = 'beam';
    } else if (roll < 0.8) {
      // Train yard wall with at least one climbable ramp train or reachable safe lane
      blocked[otherLanes[0]] = this.rng() < 0.5 ? 'ramp_wagon' : 'wagon';
      blocked[otherLanes[1]] = this.rng() < 0.72 ? 'wagon' : this.pickOne<ObstacleKind>(['hurdle', 'beam']);
    } else if (allowOncoming && !hasActiveOncoming && roll < 0.93) {
      // Oncoming express train in one non-safe lane + optional ramp train / hurdle / beam in the third lane
      blocked[otherLanes[0]] = 'oncoming_train';
      if (this.rng() < 0.5 + difficulty * 0.25) {
        blocked[otherLanes[1]] = this.pickOne<ObstacleKind>(['ramp_wagon', 'hurdle', 'beam']);
      }
    } else {
      // Twin hurdles or twin beams, leaving anchorSafeLane open
      const kind = this.rng() < 0.5 ? 'hurdle' : 'beam';
      blocked[otherLanes[0]] = kind;
      blocked[otherLanes[1]] = kind;
    }

    // Double-check strict fairness invariant: never block all 3 lanes
    const blockedCount = Object.keys(blocked).length;
    if (blockedCount >= 3) {
      delete blocked[anchorSafeLane];
    }

    const safeLanes = allLanes.filter((l) => !(l in blocked));
    this.prevSafeLanes = safeLanes.length > 0 ? safeLanes : [anchorSafeLane];

    return {
      blocked,
      safeLanes: this.prevSafeLanes,
      anchorSafeLane,
    };
  }

  update(
    dz: number,
    distance: number,
    currentSpeed: number,
    jetpackActive: boolean,
    pools: SpawnPools,
    nextWordLetter: string | null = null
  ): void {
    // 1. Roadside scenery: keep buildings seamlessly flush all the way past horizon fog
    let farthestBuildingRearZ = -16;
    for (const s of pools.scenery) {
      if (s.active && s.kind === 'building') {
        const rear = s.z + s.depth;
        if (rear > farthestBuildingRearZ) farthestBuildingRearZ = rear;
      }
    }
    const targetHorizonZ = GameConfig.SPAWN_Z + 18;
    while (farthestBuildingRearZ < targetHorizonZ) {
      const nextZ = farthestBuildingRearZ - 0.05;
      this.spawnSceneryPair(pools.scenery, nextZ);
      farthestBuildingRearZ = nextZ + 9.05;
    }

    // Periodic alternating Overpass Bridges & Vaulted Metro Tunnels
    this.distanceUntilNextStructure -= dz;
    if (this.distanceUntilNextStructure <= 0) {
      const structKind = this.nextStructureIsTunnel ? 'metro_tunnel' : 'overpass_bridge';
      this.nextStructureIsTunnel = !this.nextStructureIsTunnel;
      this.spawnOverheadArch(pools.scenery, GameConfig.SPAWN_Z + 4, structKind);
      this.distanceUntilNextStructure = this.randRange(112, 148);
    }

    // 2. Power-up, Word Hunt Letter & Mystery Box pacing
    if (!jetpackActive && this.distanceUntilNextPowerUp > 0) {
      this.distanceUntilNextPowerUp -= dz;
    }
    // Wait until after the guaranteed early Magnet (powerUpSpawnCount >= 1) before scheduling letters/mystery boxes
    if (!jetpackActive && this.powerUpSpawnCount >= 1) {
      if (nextWordLetter && this.distanceUntilNextWordLetter > 0) {
        this.distanceUntilNextWordLetter -= dz;
      }
      if (this.distanceUntilNextMysteryBox > 0) {
        this.distanceUntilNextMysteryBox -= dz;
      }
    }

    // 3. Obstacle & coin rows
    this.distanceUntilNextRow -= dz;
    if (this.distanceUntilNextRow <= 0) {
      const plan = this.planNextRow(distance, pools.obstacles);
      const spawnZ = GameConfig.SPAWN_Z;

      let hurdleLane: LaneIndex | null = null;
      let rampLane: LaneIndex | null = null;
      let rampTrainTotalLen = 0;
      let maxRowLength = 1.0;

      for (const lane of GameConfig.LANES) {
        const kind = plan.blocked[lane];
        if (!kind) continue;
        this.activateObstacle(pools.obstacles, lane, kind, spawnZ);
        if (kind === 'hurdle') hurdleLane = lane;
        if (kind === 'wagon') maxRowLength = Math.max(maxRowLength, GameConfig.WAGON_LENGTH);
        if (kind === 'ramp_wagon') {
          rampLane = lane;
          // Attach 1 or 2 consecutive rooftop train wagons right behind the open ramp car!
          const extraWagons = this.rng() < 0.62 ? 2 : 1;
          let nextZ = spawnZ + GameConfig.RAMP_WAGON_LENGTH + 0.35;
          for (let w = 0; w < extraWagons; w++) {
            this.activateObstacle(pools.obstacles, lane, 'wagon', nextZ);
            nextZ += GameConfig.WAGON_LENGTH + 0.35;
          }
          const totalLen = nextZ - spawnZ;
          rampTrainTotalLen = Math.max(rampTrainTotalLen, totalLen);
          maxRowLength = Math.max(maxRowLength, totalLen);
        }
        if (kind === 'oncoming_train') {
          maxRowLength = Math.max(maxRowLength, GameConfig.ONCOMING_TRAIN_LENGTH * 0.55);
        }
      }

      // Spawn coins: ramp-to-rooftop coin trail, hurdle jump arc, or safe lane line
      if (!jetpackActive) {
        if (rampLane !== null) {
          this.spawnRampRooftopCoins(pools.coins, rampLane, spawnZ, rampTrainTotalLen);
        } else if (hurdleLane !== null && this.rng() < 0.52) {
          this.spawnCoinArc(pools.coins, hurdleLane, spawnZ);
        } else if (this.rng() < 0.85) {
          const count =
            GameConfig.COIN_LINE_MIN +
            Math.floor(this.rng() * (GameConfig.COIN_LINE_MAX - GameConfig.COIN_LINE_MIN + 1));
          this.spawnCoinLine(pools.coins, plan.anchorSafeLane, spawnZ - 3.5, count, false);
        }
      }

      let spawnedPickupThisRow = false;
      if (!jetpackActive && this.distanceUntilNextPowerUp <= 0) {
        // First power-up of every run is ALWAYS a reachable ground-level Magnet in the safe lane!
        const isFirstPowerUp = this.powerUpSpawnCount === 0;
        this.powerUpSpawnCount++;
        const powerKind = isFirstPowerUp ? 'magnet' : this.pickOne(POWERUP_TYPES);
        const onRamp = !isFirstPowerUp && rampLane !== null && this.rng() < 0.4;
        const powerLane = onRamp && rampLane !== null ? rampLane : plan.anchorSafeLane;
        const powerY = onRamp ? GameConfig.WAGON_HEIGHT + 1.05 : 1.1;
        const powerZ = onRamp ? spawnZ + GameConfig.RAMP_WAGON_LENGTH + 4.0 : spawnZ + 2.5;
        this.activatePowerUp(pools.powerUps, powerLane, powerKind, powerZ, powerY);
        this.distanceUntilNextPowerUp = this.randRange(
          GameConfig.POWERUP_SPAWN_MIN_DIST,
          GameConfig.POWERUP_SPAWN_MAX_DIST
        );
        spawnedPickupThisRow = true;
      }

      // Spawn glowing Daily Word Hunt Letter pickup
      if (
        !jetpackActive &&
        !spawnedPickupThisRow &&
        this.powerUpSpawnCount >= 1 &&
        nextWordLetter &&
        this.distanceUntilNextWordLetter <= 0 &&
        !pools.powerUps.some((p) => p.active && p.kind === 'word_letter')
      ) {
        this.activatePowerUp(
          pools.powerUps,
          plan.anchorSafeLane,
          'word_letter',
          spawnZ + 2.0,
          1.2,
          nextWordLetter
        );
        this.distanceUntilNextWordLetter = this.randRange(88, 126);
        spawnedPickupThisRow = true;
      }

      // Spawn glowing Mystery Box surprise crate pickup
      if (
        !jetpackActive &&
        !spawnedPickupThisRow &&
        this.powerUpSpawnCount >= 1 &&
        this.distanceUntilNextMysteryBox <= 0 &&
        !pools.powerUps.some((p) => p.active && p.kind === 'mystery_box')
      ) {
        const onRamp = rampLane !== null && this.rng() < 0.45;
        const boxLane = onRamp && rampLane !== null ? rampLane : plan.anchorSafeLane;
        const boxY = onRamp ? GameConfig.WAGON_HEIGHT + 1.1 : 1.15;
        const boxZ = onRamp ? spawnZ + GameConfig.RAMP_WAGON_LENGTH + 3.8 : spawnZ + 2.2;
        this.activatePowerUp(pools.powerUps, boxLane, 'mystery_box', boxZ, boxY);
        this.distanceUntilNextMysteryBox = this.randRange(132, 188);
      }

      // Next gap = current speed * random(0.9 to 1.6) seconds + length allowance for wagons/ramp trains
      const gapSeconds = this.randRange(
        GameConfig.ROW_GAP_MIN_SECONDS,
        GameConfig.ROW_GAP_MAX_SECONDS
      );
      this.distanceUntilNextRow = currentSpeed * gapSeconds + maxRowLength * 0.72;
    }
  }

  /**
   * Spawns a soaring high-altitude coin rainbow arc when the Pogo Stick launches the runner sky-high!
   */
  spawnPogoCoinArc(coins: Coin[], lane: LaneIndex, startZ: number, speed: number): void {
    const count = 10;
    const totalSpan = Math.max(24, speed * 1.48);
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const z = startZ + u * totalSpan;
      // High parabolic arc peaking cleanly at ~6.9m to match the Pogo Stick launch trajectory
      const arc = 4 * u * (1 - u);
      const y = 1.6 + arc * 5.3;
      this.activateCoin(coins, lane, y, z, i * 0.4);
    }
  }

  /**
   * Spawns a soaring high-altitude ribbon of coins when Jetpack activates!
   */
  spawnJetpackCoinRibbon(coins: Coin[], startZ: number, speed: number): void {
    const totalLength = speed * (GameConfig.POWERUP_JETPACK_DURATION - 0.5);
    const step = 2.6;
    const count = Math.min(44, Math.floor(totalLength / step));
    let lane: LaneIndex = 0;

    for (let i = 0; i < count; i++) {
      // Gently weave across lanes every 7 coins
      if (i > 0 && i % 7 === 0) {
        const candidates: LaneIndex[] =
          lane === -1 ? [0] : lane === 1 ? [0] : this.rng() < 0.5 ? [-1] : [1];
        lane = candidates[0];
      }
      const z = startZ + i * step;
      const t = i / Math.max(1, count - 1);
      // Graceful arc up and back down near landing
      const edgeDrop = Math.sin(Math.min(1, t * 5) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - t) * 5) * Math.PI * 0.5);
      const y = 1.4 + (GameConfig.JETPACK_ALTITUDE - 1.2) * edgeDrop;
      this.activateCoin(coins, lane, y, z, i * 0.35);
    }
  }

  private activateObstacle(
    pool: Obstacle[],
    lane: LaneIndex,
    kind: ObstacleKind,
    z: number
  ): void {
    const slot = pool.find((o) => !o.active);
    if (!slot) return;

    slot.active = true;
    slot.kind = kind;
    slot.lane = lane;
    slot.z = z;
    slot.hasHit = false;
    slot.jumpCleared = false;
    slot.warningTriggered = false;
    slot.whooshTriggered = false;
    slot.colorIndex = this.wagonColorCursor++ % GameConfig.WAGON_COLORS.length;

    switch (kind) {
      case 'hurdle':
        slot.length = GameConfig.HURDLE_LENGTH;
        slot.height = GameConfig.HURDLE_HEIGHT;
        slot.bottomY = 0;
        slot.speedMultiplier = 1.0;
        break;
      case 'beam':
        slot.length = GameConfig.BEAM_LENGTH;
        slot.height = GameConfig.BEAM_HEIGHT;
        slot.bottomY = GameConfig.BEAM_BOTTOM_Y;
        slot.speedMultiplier = 1.0;
        break;
      case 'wagon':
        slot.length = GameConfig.WAGON_LENGTH;
        slot.height = GameConfig.WAGON_HEIGHT;
        slot.bottomY = 0;
        slot.speedMultiplier = 1.0;
        break;
      case 'ramp_wagon':
        slot.length = GameConfig.RAMP_WAGON_LENGTH;
        slot.height = GameConfig.WAGON_HEIGHT;
        slot.bottomY = 0;
        slot.speedMultiplier = 1.0;
        break;
      case 'oncoming_train':
        slot.length = GameConfig.ONCOMING_TRAIN_LENGTH;
        slot.height = GameConfig.ONCOMING_TRAIN_HEIGHT;
        slot.bottomY = 0;
        slot.speedMultiplier = GameConfig.ONCOMING_TRAIN_SPEED_MULT;
        break;
    }
  }

  private activateCoin(
    pool: Coin[],
    lane: LaneIndex,
    worldY: number,
    z: number,
    phase: number
  ): void {
    const slot = pool.find((c) => !c.active);
    if (!slot) return;
    slot.active = true;
    slot.lane = lane;
    slot.worldX = GameConfig.LANE_WORLD_X[lane];
    slot.worldY = worldY;
    slot.z = z;
    slot.spinPhase = phase;
    slot.magnetized = false;
  }

  private spawnCoinLine(
    pool: Coin[],
    lane: LaneIndex,
    startZ: number,
    count: number,
    elevated: boolean
  ): void {
    const baseY = elevated ? GameConfig.JETPACK_ALTITUDE : 0.85;
    for (let i = 0; i < count; i++) {
      this.activateCoin(pool, lane, baseY, startZ + i * GameConfig.COIN_SPACING_Z, i * 0.4);
    }
  }

  private spawnCoinArc(pool: Coin[], lane: LaneIndex, centerZ: number): void {
    const count = 5;
    const span = 8.4;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1); // 0..1
      const z = centerZ - span * 0.5 + u * span;
      // Parabolic arc peaking cleanly at ~2.55 above the hurdle
      const arc = 4 * u * (1 - u);
      const y = 0.85 + arc * 1.7;
      this.activateCoin(pool, lane, y, z, i * 0.45);
    }
  }

  /**
   * Spawns a guiding trail of coins climbing smoothly up the half-open ramp train
   * and continuing right along the rooftops of the trailing train cars!
   */
  private spawnRampRooftopCoins(pool: Coin[], lane: LaneIndex, rampStartZ: number, totalLength: number): void {
    const step = 2.4;
    const count = Math.min(11, Math.max(5, Math.floor((totalLength - 1.5) / step)));
    for (let i = 0; i < count; i++) {
      const localZ = 1.2 + i * step;
      const slopeT = Math.min(1, localZ / GameConfig.RAMP_SLOPE_LENGTH);
      const y = slopeT * GameConfig.WAGON_HEIGHT + 0.85;
      this.activateCoin(pool, lane, y, rampStartZ + localZ, i * 0.35);
    }
  }

  private activatePowerUp(
    pool: PowerUpItem[],
    lane: LaneIndex,
    kind: PowerUpKind,
    z: number,
    worldY: number,
    letterChar?: string
  ): void {
    const slot = pool.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.kind = kind;
    slot.lane = lane;
    slot.worldY = worldY;
    slot.z = z;
    slot.bobPhase = this.rng() * Math.PI * 2;
    slot.letterChar = letterChar;
  }

  private spawnOverheadArch(
    pool: SceneryProp[],
    z: number,
    kind: 'station_arch' | 'catenary' | 'metro_tunnel' | 'overpass_bridge'
  ): void {
    const slot = pool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.side = 1;
    slot.z = z;
    slot.kind = kind;
    slot.width = GameConfig.TRACK_HALF_WIDTH * 2 + 2.8;
    slot.height =
      kind === 'metro_tunnel'
        ? 7.2
        : kind === 'overpass_bridge'
          ? GameConfig.OVERPASS_BRIDGE_TOP_Y
          : kind === 'station_arch'
            ? 5.05
            : 5.15;
    slot.depth =
      kind === 'metro_tunnel'
        ? 22.0
        : kind === 'overpass_bridge'
          ? GameConfig.OVERPASS_BRIDGE_DEPTH
          : kind === 'station_arch'
            ? 2.2
            : 0.6;
    slot.colorIndex = 0;
    slot.windowSeed = 0;
    slot.hasBillboard = false;
    slot.billboardColorIndex = 0;
    slot.posterIndex = 0;
    slot.hasRoofSign = false;
    slot.hasTitleGraffiti = false;
    slot.hasHit = false;
  }

  private spawnSceneryPair(pool: SceneryProp[], z: number): void {
    this.lampCounter++;
    const isLampRow = this.lampCounter % 2 === 0;
    const isCatenaryRow = this.lampCounter % 4 === 0 && z > 20;
    // Sparse, tasteful posters: only 1 building every 4 rows (~36m apart), alternating right/left
    const isPosterRow = this.lampCounter % 4 === 2;
    const posterSide: -1 | 1 = Math.floor(this.lampCounter / 4) % 2 === 0 ? 1 : -1;

    for (const side of [-1, 1] as const) {
      const slot = pool.find((s) => !s.active);
      if (slot) {
        const getsPoster = isPosterRow && side === posterSide;
        slot.active = true;
        slot.side = side;
        slot.z = z;
        slot.kind = 'building';
        slot.width = this.randRange(11.5, 14.5);
        // Subway Surfers flanking city buildings framing a wide open center sky corridor for Sun/Moon & clouds
        slot.height = getsPoster ? this.randRange(9.8, 12.6) : this.randRange(9.2, 13.4);
        slot.depth = 9.05;
        slot.colorIndex = this.sceneryColorCursor++ % 5;
        slot.windowSeed = Math.floor(this.rng() * 1000);
        slot.hasBillboard = getsPoster;
        slot.billboardColorIndex = (this.sceneryColorCursor + (side > 0 ? 2 : 0)) % 4;
        slot.posterIndex = getsPoster ? this.posterCursor++ % 5 : 0;
        slot.hasRoofSign = false;
        slot.hasTitleGraffiti = false;
      }

      if (isLampRow) {
        const lampSlot = pool.find((s) => !s.active);
        if (lampSlot) {
          lampSlot.active = true;
          lampSlot.side = side;
          lampSlot.z = z + 2.0;
          lampSlot.kind = 'lamp';
          lampSlot.width = 0.3;
          lampSlot.height = 4.9;
          lampSlot.depth = 0.3;
          lampSlot.colorIndex = 0;
          lampSlot.windowSeed = 0;
          lampSlot.hasBillboard = false;
          lampSlot.billboardColorIndex = 0;
          lampSlot.posterIndex = 0;
          lampSlot.hasRoofSign = false;
          lampSlot.hasTitleGraffiti = false;
        }
      }
    }

    if (isCatenaryRow) {
      this.spawnOverheadArch(pool, z + 4.5, 'catenary');
    }
  }
}
