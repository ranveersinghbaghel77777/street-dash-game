import { createAvengersPosterAtlas, type AvengersPosterAtlas } from './AvengersPosters';
import { drawGuardCharacter, drawGuardDog, drawRunnerCharacter, type RunnerPose } from './CharacterRenderer';
import { GameConfig, getSkinById } from './GameConfig';
import type { GameEngine } from './GameEngine';
import { RunnerAnimator, type RunnerMotionInput } from './RunnerRig';
import {
  blendHexOrRgbWithFog,
  clipAndProjectPolygon3D,
  clipProjectedPolygonToViewport,
  computeCamera,
  computeFogFactor,
  getNearPlaneZ,
  getVisibleBoxFaces,
  hexToRGB,
  lerpRGB,
  NEAR_PLANE_DEPTH,
  projectPoint,
  rgbCss,
  shadeFaceRGB,
  type ProjectedPoint,
  type Vec3,
} from './Projection';
import type {
  CameraParams,
  Coin,
  Obstacle,
  Particle,
  PowerUpItem,
  RGB,
  SceneryProp,
  ThemePalette,
} from './types';
import { resolveWorldTour } from './WorldTour';

type DrawItemKind =
  | 'scenery'
  | 'overhead_roof'
  | 'obstacle'
  | 'coin'
  | 'powerup'
  | 'particle'
  | 'player'
  | 'guard';
type QualityTier = 'high' | 'medium' | 'low';

interface DrawItem {
  kind: DrawItemKind;
  layer: number; // 0 = roadside buildings/piers, 1..3 = track lanes, 4 = overhead roofs & high airborne
  z: number; // Primary sort depth (far-to-near)
  rearZ: number; // Secondary tie-breaker (farther rear drawn first)
  radialDist: number; // Tertiary tie-breaker (outer lanes drawn before inner lanes at equal z)
  ref: SceneryProp | Obstacle | Coin | PowerUpItem | Particle | null;
}

const STARS = Array.from({ length: 38 }, (_, i) => ({
  x: ((i * 73 + 19) % 100) / 100,
  y: ((i * 41 + 7) % 100) / 100,
  r: 0.9 + (i % 3) * 0.65,
  phase: i * 1.7,
}));

const SNOWFLAKES = Array.from({ length: 84 }, (_, i) => ({
  x: ((i * 37 + 13) % 100) / 100,
  y: ((i * 61 + 29) % 100) / 100,
  r: 1.4 + (i % 4) * 1.05,
  speedY: 0.14 + (i % 5) * 0.055,
  driftAmp: 12 + (i % 4) * 9,
  driftFreq: 0.8 + (i % 3) * 0.45,
  phase: i * 1.37,
  alpha: 0.52 + (i % 4) * 0.12,
}));

const GRAFFITI_PALETTES: readonly [RGB, RGB, RGB][] = [
  [
    { r: 236, g: 72, b: 153 }, // Hot pink
    { r: 34, g: 211, b: 238 }, // Cyan
    { r: 250, g: 204, b: 21 }, // Gold
  ],
  [
    { r: 163, g: 230, b: 53 }, // Electric lime
    { r: 168, g: 85, b: 247 }, // Vivid violet
    { r: 251, g: 146, b: 60 }, // Tangerine
  ],
  [
    { r: 56, g: 189, b: 248 }, // Sky cyan
    { r: 244, g: 63, b: 94 }, // Coral red
    { r: 254, g: 240, b: 138 }, // Bright yellow
  ],
];

const WAGON_BASE_RGB: readonly RGB[] = GameConfig.WAGON_COLORS.map((c) => hexToRGB(c.body));
const ONCOMING_BASE_RGB: RGB = hexToRGB('#1E293B');
const HURDLE_ORANGE_RGB: RGB = hexToRGB('#F97316');
const STEEL_DARK_RGB: RGB = hexToRGB('#475569');
const CONCRETE_BRIDGE_RGB: RGB = hexToRGB('#64748B');
const TUNNEL_WALL_RGB: RGB = hexToRGB('#1E293B');
const BEAM_YELLOW_RGB: RGB = hexToRGB('#FACC15');
const BUMPER_RGB: RGB = hexToRGB('#334155');
const AC_UNIT_RGB: RGB = hexToRGB('#CBD5E1');
const RAMP_DECK_RGB: RGB = hexToRGB('#334155');
const RAMP_TRIM_RGB: RGB = hexToRGB('#FACC15');

export class Renderer {
  // Pre-allocated reusable draw queue & 8-corner 3D box buffer (zero GC allocations per frame)
  private readonly drawQueue: DrawItem[] = [];
  private drawCount = 0;

  // 8 projected corners for any near-clipped 3D box:
  // [0]=nBL, [1]=nBR, [2]=nTR, [3]=nTL, [4]=fBL, [5]=fBR, [6]=fTR, [7]=fTL
  private readonly box: ProjectedPoint[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, scale: 1 }));
  private readonly subBox: ProjectedPoint[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, scale: 1 }));

  // Reusable zero-GC buffers for 3D near-plane polygon clipping (4 input verts -> up to 6 clipped verts)
  private readonly quadVerts: Vec3[] = Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0 }));
  private readonly clippedPts: ProjectedPoint[] = Array.from({ length: 12 }, () => ({ x: 0, y: 0, scale: 1 }));

  private readonly pA: ProjectedPoint = { x: 0, y: 0, scale: 1 };
  private readonly pB: ProjectedPoint = { x: 0, y: 0, scale: 1 };
  private readonly pC: ProjectedPoint = { x: 0, y: 0, scale: 1 };
  private readonly pD: ProjectedPoint = { x: 0, y: 0, scale: 1 };

  // Adaptive quality tracking (drops optional glows/dots before ever dropping true 3D geometry)
  private emaRenderMs = 4;
  private quality: QualityTier = 'high';

  // Pre-baked offscreen radial glow & vignette canvases (zero per-frame radial gradient rasterization!)
  private readonly glowWarm: HTMLCanvasElement | null;
  private readonly glowNeon: HTMLCanvasElement | null;
  private readonly glowRed: HTMLCanvasElement | null;
  private readonly vignetteDark: HTMLCanvasElement | null;
  private readonly posterAtlas: AvengersPosterAtlas | null;
  private readonly titleGraffitiCanvas: HTMLCanvasElement | null;

  // Active World Tour metadata resolved per frame
  private activeStationTitle = 'MUMBAI CENTRAL';
  private activeSnowIntensity = 0;
  private activeTunnelShade = 0;

  // Stateful zero-GC skeletal runner animator (visual only; never alters game logic)
  private readonly runnerAnimator = new RunnerAnimator();
  private readonly guardAnimator = new RunnerAnimator();
  private lastRenderSec = -1;
  private lastFrameDt = 0.016;
  private wasIdle = true;
  private guardFollowX = 0;
  private readonly runnerMotionInput: RunnerMotionInput = {
    dt: 0,
    speed: GameConfig.START_SPEED,
    playerX: 0,
    playerY: 0,
    playerVy: 0,
    supportY: 0,
    isJumping: false,
    isSliding: false,
    slideTimer: 0,
    isSwitchingLanes: false,
    laneStartX: 0,
    laneTargetX: 0,
    laneSwitchElapsed: GameConfig.LANE_SWITCH_DURATION,
    stumbleWobbleTimer: 0,
    isJetpackFlying: false,
    isSurfing: false,
    isIdle: true,
    isDying: false,
    isPaused: false,
  };
  private readonly guardMotionInput: RunnerMotionInput = {
    dt: 0,
    speed: GameConfig.START_SPEED,
    playerX: 0,
    playerY: 0,
    playerVy: 0,
    supportY: 0,
    isJumping: false,
    isSliding: false,
    slideTimer: 0,
    isSwitchingLanes: false,
    laneStartX: 0,
    laneTargetX: 0,
    laneSwitchElapsed: GameConfig.LANE_SWITCH_DURATION,
    stumbleWobbleTimer: 0,
    isJetpackFlying: false,
    isIdle: false,
    isDying: false,
    isPaused: false,
  };

  constructor() {
    const cap =
      GameConfig.POOL_OBSTACLES +
      GameConfig.POOL_COINS +
      GameConfig.POOL_POWERUPS +
      GameConfig.POOL_PARTICLES +
      GameConfig.POOL_SCENERY +
      28;
    for (let i = 0; i < cap; i++) {
      this.drawQueue.push({ kind: 'coin', layer: 1, z: 0, rearZ: 0, radialDist: 0, ref: null });
    }

    this.glowWarm = this.makeRadialSprite(64, 'rgba(254, 240, 138, 0.92)', 'rgba(251, 191, 36, 0.36)', 'rgba(251, 191, 36, 0)');
    this.glowNeon = this.makeRadialSprite(64, 'rgba(96, 165, 250, 0.85)', 'rgba(168, 85, 247, 0.32)', 'rgba(30, 27, 75, 0)');
    this.glowRed = this.makeRadialSprite(64, 'rgba(244, 63, 94, 0.9)', 'rgba(239, 68, 68, 0.34)', 'rgba(239, 68, 68, 0)');
    this.vignetteDark = this.makeVignetteSprite(192, 'rgba(7, 10, 22, 0.85)');
    this.posterAtlas = typeof document !== 'undefined' ? createAvengersPosterAtlas() : null;
    this.titleGraffitiCanvas = this.makeTitleGraffitiSprite();
  }

  private makeTitleGraffitiSprite(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const w = 560;
    const h = 280;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return null;

    // Urban spray-paint halo backdrop behind letters (no boxy border — painted straight on wall!)
    const haloA = g.createRadialGradient(w * 0.48, h * 0.46, 16, w * 0.48, h * 0.46, 225);
    haloA.addColorStop(0, 'rgba(14, 165, 233, 0.42)');
    haloA.addColorStop(0.55, 'rgba(236, 72, 153, 0.24)');
    haloA.addColorStop(1, 'rgba(15, 23, 42, 0)');
    g.fillStyle = haloA;
    g.fillRect(0, 0, w, h);

    // Spray splatter dots & energetic streaks around mural edges
    const splatters: [number, number, number, string][] = [
      [56, 70, 8, '#FACC15'],
      [78, 48, 5, '#38BDF8'],
      [496, 62, 9, '#F472B6'],
      [518, 92, 6, '#FACC15'],
      [482, 224, 10, '#22D3EE'],
      [512, 206, 6, '#FB923C'],
      [72, 214, 8, '#F472B6'],
      [110, 238, 5, '#FACC15'],
      [430, 246, 6, '#38BDF8'],
      [255, 248, 5, '#FB923C'],
    ];
    for (const [sx, sy, sr, col] of splatters) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(sx, sy, sr, 0, Math.PI * 2);
      g.fill();
    }

    // Paint drips hanging beneath graffiti lettering
    const drips: [number, number, number, string][] = [
      [124, 212, 28, '#22D3EE'],
      [212, 218, 36, '#38BDF8'],
      [338, 214, 30, '#22D3EE'],
      [412, 208, 22, '#F472B6'],
      [458, 118, 24, '#F97316'],
    ];
    for (const [dx, dy, len, col] of drips) {
      g.fillStyle = col;
      g.beginPath();
      g.roundRect(dx - 3.5, dy, 7, len, 3.5);
      g.fill();
    }

    g.save();
    g.translate(w * 0.5, h * 0.5);
    g.rotate(-0.055);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    // Top word: "STREET" in bold golden-orange street-art style
    g.font = 'italic 900 102px Impact, "Arial Black", system-ui, sans-serif';
    // Deep 3D block extrusion shadow
    for (let s = 10; s >= 1; s -= 2) {
      g.lineWidth = 18;
      g.strokeStyle = '#090D1A';
      g.strokeText('STREET', s * 0.9, -48 + s * 1.15);
      g.fillStyle = '#090D1A';
      g.fillText('STREET', s * 0.9, -48 + s * 1.15);
    }
    g.lineWidth = 14;
    g.strokeStyle = '#0F172A';
    g.strokeText('STREET', 0, -48);
    const streetGrad = g.createLinearGradient(0, -96, 0, 0);
    streetGrad.addColorStop(0, '#FEF08A');
    streetGrad.addColorStop(0.5, '#FACC15');
    streetGrad.addColorStop(1, '#EA580C');
    g.fillStyle = streetGrad;
    g.fillText('STREET', 0, -48);
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    g.strokeText('STREET', 0, -50);

    // Bottom word: "DASH" in punchy electric cyan-magenta graffiti
    g.font = 'italic 900 112px Impact, "Arial Black", system-ui, sans-serif';
    for (let s = 11; s >= 1; s -= 2) {
      g.lineWidth = 19;
      g.strokeStyle = '#090D1A';
      g.strokeText('DASH', 10 + s * 0.9, 54 + s * 1.15);
      g.fillStyle = '#090D1A';
      g.fillText('DASH', 10 + s * 0.9, 54 + s * 1.15);
    }
    g.lineWidth = 15;
    g.strokeStyle = '#0F172A';
    g.strokeText('DASH', 10, 54);
    const dashGrad = g.createLinearGradient(0, 6, 0, 108);
    dashGrad.addColorStop(0, '#E0F2FE');
    dashGrad.addColorStop(0.45, '#38BDF8');
    dashGrad.addColorStop(1, '#0284C7');
    g.fillStyle = dashGrad;
    g.fillText('DASH', 10, 54);
    g.lineWidth = 3.2;
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    g.strokeText('DASH', 10, 52);

    // Electric underline swoosh
    g.strokeStyle = '#F43F5E';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-162, 104);
    g.quadraticCurveTo(8, 92, 174, 100);
    g.stroke();
    g.restore();

    return c;
  }

  private makeRadialSprite(size: number, inner: string, mid: string, outer: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return null;
    const half = size * 0.5;
    const rad = g.createRadialGradient(half, half, size * 0.05, half, half, half);
    rad.addColorStop(0, inner);
    rad.addColorStop(0.45, mid);
    rad.addColorStop(1, outer);
    g.fillStyle = rad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  private makeVignetteSprite(size: number, edgeColor: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return null;
    const half = size * 0.5;
    const rad = g.createRadialGradient(half, half * 0.96, size * 0.32, half, half, size * 0.72);
    rad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rad.addColorStop(0.68, 'rgba(0, 0, 0, 0)');
    rad.addColorStop(1, edgeColor);
    g.fillStyle = rad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  private drawGlowSprite(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement | null,
    x: number,
    y: number,
    radius: number,
    alpha: number
  ): void {
    if (!sprite || alpha <= 0.01 || radius <= 0.5) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * Math.min(1, alpha);
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = prev;
  }

  public reportFrameTime(renderMs: number): void {
    this.emaRenderMs = this.emaRenderMs * 0.88 + renderMs * 0.12;
    if (this.emaRenderMs > 24) {
      this.quality = 'low';
    } else if (this.emaRenderMs > 16) {
      this.quality = 'medium';
    } else if (this.emaRenderMs < 11) {
      this.quality = 'high';
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    engine: GameEngine,
    selectedSkinId: string,
    nowSec: number
  ): void {
    const worldCurveX =
      engine.gameState === 'title'
        ? 0.00038
        : Math.sin(engine.distance * 0.011 + 0.55) * 0.00058;

    const cam = computeCamera(
      width,
      height,
      engine.jetpackCamLift,
      engine.shakeOffsetX,
      engine.shakeOffsetY,
      engine.visualCamX,
      engine.visualFovBoost,
      worldCurveX
    );
    const worldTour = resolveWorldTour(engine.distance, engine.worldTourCity, engine.snowfallMode);
    const theme = worldTour.palette;
    this.activeStationTitle = worldTour.city.stationTitle;
    this.activeSnowIntensity = worldTour.snowIntensity;
    let inTunnel = false;
    for (const s of engine.scenery) {
      if (s.active && s.kind === 'metro_tunnel' && s.z <= 1.2 && s.z + s.depth >= -1.8) {
        inTunnel = true;
        break;
      }
    }
    const targetTunnelShade = inTunnel ? 0.34 : 0;
    this.activeTunnelShade += (targetTunnelShade - this.activeTunnelShade) * 0.14;

    const applyCamRoll =
      engine.gameState !== 'title' && Math.abs(engine.visualCamRoll) > 0.0003;

    if (applyCamRoll) {
      ctx.save();
      ctx.translate(width * 0.5, height * 0.54);
      ctx.rotate(engine.visualCamRoll);
      ctx.translate(-width * 0.5, -height * 0.54);
    }

    // 1. Sky gradient, centered glowing sun/moon, stars, drifting clouds
    this.drawSkyAndBackdrop(ctx, cam, theme, engine.trackScroll, nowSec);

    // 2. Curved ground plane & 3-lane railway track (sidewalks, gravel, 3D sleepers, metallic rails)
    this.drawTrack(ctx, cam, theme, engine.trackScroll, nowSec);

    // 3. Collect all 3D world entities using rear-end visibility (+ small margin) against the camera near plane
    this.drawCount = 0;
    const minVisibleRearZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH) - 0.05;

    // Render pre-built flanking city buildings, warm streetlamps, station canopy, overpass bridges & metro tunnels
    for (const s of engine.scenery) {
      if (!s.active) continue;
      const rearZ = s.z + s.depth;
      if (s.z > GameConfig.FOG_END_Z + 2 || rearZ <= minVisibleRearZ) continue;
      if (
        s.kind === 'station_arch' ||
        s.kind === 'overpass_bridge' ||
        s.kind === 'metro_tunnel'
      ) {
        const radial = GameConfig.TRACK_HALF_WIDTH + 1.32;
        // Layer 0 draws grounded concrete side piers/walls + cast track shadow
        this.pushDrawItem('scenery', 0, s.z, rearZ, radial, s);
        // Layer 4 draws the 100% solid overhead bridge deck / tunnel roof / canopy sorted far-to-near with high coins & airborne runner!
        this.pushDrawItem('overhead_roof', 4, s.z, rearZ, 0, s);
      } else if (s.kind === 'catenary') {
        const radial = GameConfig.TRACK_HALF_WIDTH + 1.32;
        this.pushDrawItem('scenery', 0, s.z, rearZ, radial, s);
      } else if (s.kind === 'lamp') {
        const radial = GameConfig.TRACK_HALF_WIDTH + 0.58;
        this.pushDrawItem('scenery', 0, s.z, rearZ, radial, s);
      } else if (s.kind === 'building') {
        const radial = GameConfig.TRACK_HALF_WIDTH + 1.35 + s.width * 0.5;
        this.pushDrawItem('scenery', 0, s.z, rearZ, radial, s);
      }
    }
    // Camera-relative lane depth layer for CLOSE-RANGE side-by-side occlusion (z < 18):
    // Distant entities (z >= 18) always stay in layer 1 sorted strictly far-to-near so a far
    // curved train in the center lane can NEVER paint over a closer train in an adjacent lane.
    const CLOSE_LANE_LAYER_Z = 18;
    const getCurvedRadial = (worldX: number, z: number): number => {
      const curveShift = z > 0 && cam.worldCurveX !== 0 ? cam.worldCurveX * z * z : 0;
      return Math.abs(worldX + curveShift - cam.camOffsetX);
    };
    const getTrackLayer = (worldX: number, z: number): number => {
      if (z >= CLOSE_LANE_LAYER_Z) return 1;
      const dist = Math.abs(worldX - cam.camOffsetX);
      if (dist < 1.05) return 3;
      return 2;
    };

    for (const o of engine.obstacles) {
      const rearZ = o.z + o.length;
      if (!o.active || o.z > GameConfig.SPAWN_Z + 4 || rearZ <= minVisibleRearZ) continue;
      const laneX = GameConfig.LANE_WORLD_X[o.lane];
      const layer = getTrackLayer(laneX, o.z);
      const radial = getCurvedRadial(laneX, o.z);
      this.pushDrawItem('obstacle', layer, o.z, rearZ, radial, o);
    }
    for (const c of engine.coins) {
      if (!c.active || c.z > GameConfig.SPAWN_Z + 2 || c.z + 0.45 <= minVisibleRearZ) continue;
      const layer = c.worldY >= 2.8 ? 4 : getTrackLayer(c.worldX, c.z);
      const radial = getCurvedRadial(c.worldX, c.z);
      this.pushDrawItem('coin', layer, c.z, c.z, radial, c);
    }
    for (const p of engine.powerUps) {
      if (!p.active || p.z > GameConfig.SPAWN_Z + 2 || p.z + 0.6 <= minVisibleRearZ) continue;
      const laneX = GameConfig.LANE_WORLD_X[p.lane];
      const layer = getTrackLayer(laneX, p.z);
      const radial = getCurvedRadial(laneX, p.z);
      this.pushDrawItem('powerup', layer, p.z, p.z, radial, p);
    }
    for (const pt of engine.particles) {
      if (!pt.active || pt.z > GameConfig.SPAWN_Z || pt.z + 0.4 <= minVisibleRearZ) continue;
      const layer = pt.worldY >= 2.8 ? 4 : getTrackLayer(pt.worldX, pt.z);
      const radial = getCurvedRadial(pt.worldX, pt.z);
      this.pushDrawItem('particle', layer, pt.z, pt.z, radial, pt);
    }

    // Player at z = 0 (slight z offset on title screen for crisp framing above PLAY CTA)
    const playerZ = engine.gameState === 'title' ? 1.15 : 0;
    const playerLayer =
      engine.playerY >= 2.2 || engine.currentSupportY > 0.05 ? 4 : getTrackLayer(engine.playerX, playerZ);
    this.pushDrawItem('player', playerLayer, playerZ, playerZ, getCurvedRadial(engine.playerX, playerZ), null);

    // Guard runs seamlessly behind player from off-screen bottom edge (never pops in/out or floats above)
    if (
      (engine.gameState === 'playing' || engine.gameState === 'paused' || engine.gameState === 'gameover') &&
      engine.guardVisualZ > -4.35 &&
      engine.guardVisualZ > minVisibleRearZ
    ) {
      const guardLayer = getTrackLayer(this.guardFollowX, engine.guardVisualZ);
      this.pushDrawItem(
        'guard',
        guardLayer,
        engine.guardVisualZ,
        engine.guardVisualZ,
        getCurvedRadial(this.guardFollowX, engine.guardVisualZ),
        null
      );
    }

    // In-place insertion sort: layer 0 (buildings/walls) -> layer 1 (lamps) -> layer 2 (outer lanes)
    // -> layer 3 (middle lane) -> layer 4 (high airborne), and within each layer strictly far-to-near
    for (let i = 1; i < this.drawCount; i++) {
      const item = this.drawQueue[i];
      let j = i - 1;
      while (j >= 0 && this.shouldDrawAfter(this.drawQueue[j], item)) {
        this.drawQueue[j + 1] = this.drawQueue[j];
        j--;
      }
      this.drawQueue[j + 1] = item;
    }

    // 4. Draw everything strictly far-to-near
    for (let i = 0; i < this.drawCount; i++) {
      const item = this.drawQueue[i];
      switch (item.kind) {
        case 'scenery':
          this.drawSceneryProp(ctx, cam, theme, item.ref as SceneryProp, nowSec);
          break;
        case 'overhead_roof':
          this.drawOverheadRoof(ctx, cam, theme, item.ref as SceneryProp, nowSec);
          break;
        case 'obstacle':
          this.drawObstacle(ctx, cam, theme, item.ref as Obstacle, nowSec);
          break;
        case 'coin':
          this.drawCoin(ctx, cam, theme, item.ref as Coin);
          break;
        case 'powerup':
          this.drawPowerUp(ctx, cam, theme, item.ref as PowerUpItem, nowSec);
          break;
        case 'particle':
          this.drawParticle(ctx, cam, item.ref as Particle);
          break;
        case 'player':
          this.drawPlayer(ctx, cam, engine, selectedSkinId, nowSec);
          break;
        case 'guard':
          this.drawGuard(ctx, cam, engine);
          break;
      }
    }

    // 5. Flashing warning arrows for oncoming trains in their lanes
    this.drawOncomingWarnings(ctx, cam, engine, nowSec);

    if (applyCamRoll) {
      ctx.restore();
    }

    // 6. High-speed speed lines, impact flash, night neon bloom, & cinematic edge vignette
    this.drawScreenEffects(ctx, cam, theme, engine, nowSec);
  }

  /**
   * Returns true if `a` should be drawn AFTER `b` (so `b` must move ahead of `a` in draw order).
   */
  private shouldDrawAfter(a: DrawItem, b: DrawItem): boolean {
    if (a.layer !== b.layer) return a.layer > b.layer;
    if (Math.abs(a.z - b.z) > 0.001) return a.z < b.z;
    if (Math.abs(a.rearZ - b.rearZ) > 0.001) return a.rearZ < b.rearZ;
    return a.radialDist < b.radialDist;
  }

  private pushDrawItem(
    kind: DrawItemKind,
    layer: number,
    z: number,
    rearZ: number,
    radialDist: number,
    ref: SceneryProp | Obstacle | Coin | PowerUpItem | Particle | null
  ): void {
    if (this.drawCount >= this.drawQueue.length) return;
    const slot = this.drawQueue[this.drawCount++];
    slot.kind = kind;
    slot.layer = layer;
    slot.z = z;
    slot.rearZ = rearZ;
    slot.radialDist = radialDist;
    slot.ref = ref;
  }

  /**
   * Projects all 8 corners of a near-plane-clipped 3D axis-aligned world box into `out[0..7]`
   * and tests ALL 8 corners against the viewport bounds so objects are never culled early.
   */
  private projectBox(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    zNear: number,
    zFar: number,
    cam: CameraParams,
    out: ProjectedPoint[] = this.box
  ): boolean {
    const nearZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    if (zFar <= nearZ) return false;

    const zn = Math.max(nearZ, zNear);
    const zf = zFar;

    projectPoint(minX, minY, zn, cam, out[0]); // nBL
    projectPoint(maxX, minY, zn, cam, out[1]); // nBR
    projectPoint(maxX, maxY, zn, cam, out[2]); // nTR
    projectPoint(minX, maxY, zn, cam, out[3]); // nTL

    projectPoint(minX, minY, zf, cam, out[4]); // fBL
    projectPoint(maxX, minY, zf, cam, out[5]); // fBR
    projectPoint(maxX, maxY, zf, cam, out[6]); // fTR
    projectPoint(minX, maxY, zf, cam, out[7]); // fTL

    // Test ALL 8 corners plus curved midpoint against viewport bounds with generous banking margin
    let minSX = out[0].x;
    let maxSX = out[0].x;
    let minSY = out[0].y;
    let maxSY = out[0].y;
    for (let i = 1; i < 8; i++) {
      const px = out[i].x;
      const py = out[i].y;
      if (px < minSX) minSX = px;
      if (px > maxSX) maxSX = px;
      if (py < minSY) minSY = py;
      if (py > maxSY) maxSY = py;
    }
    projectPoint((minX + maxX) * 0.5, (minY + maxY) * 0.5, (zn + zf) * 0.5, cam, this.pD);
    if (this.pD.x < minSX) minSX = this.pD.x;
    if (this.pD.x > maxSX) maxSX = this.pD.x;
    if (this.pD.y < minSY) minSY = this.pD.y;
    if (this.pD.y > maxSY) maxSY = this.pD.y;

    const margin = 180;
    return maxSX >= -margin && minSX <= cam.width + margin && maxSY >= -margin && minSY <= cam.height + margin;
  }

  private fillQuad(
    ctx: CanvasRenderingContext2D,
    a: ProjectedPoint,
    b: ProjectedPoint,
    c: ProjectedPoint,
    d: ProjectedPoint,
    fillStyle: string | CanvasGradient
  ): void {
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Clips a 3D world-space quad against the camera near plane (`depth >= 0.1`),
   * skips ONLY if the clipped polygon is behind the near plane or outside the viewport,
   * and fills (+ optionally strokes) the exact clipped polygon. Zero heap allocations.
   */
  private fillClippedQuad3D(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    cam: CameraParams,
    fillStyle: string | CanvasGradient,
    strokeStyle?: string,
    lineWidth = 1
  ): boolean {
    const v = this.quadVerts;
    v[0].x = x0; v[0].y = y0; v[0].z = z0;
    v[1].x = x1; v[1].y = y1; v[1].z = z1;
    v[2].x = x2; v[2].y = y2; v[2].z = z2;
    v[3].x = x3; v[3].y = y3; v[3].z = z3;

    const nearCount = clipAndProjectPolygon3D(v, 4, cam, this.clippedPts, NEAR_PLANE_DEPTH);
    const count = clipProjectedPolygonToViewport(this.clippedPts, nearCount, cam, 160);
    if (count < 3) {
      return false;
    }

    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(this.clippedPts[0].x, this.clippedPts[0].y);
    for (let i = 1; i < count; i++) {
      ctx.lineTo(this.clippedPts[i].x, this.clippedPts[i].y);
    }
    ctx.closePath();
    ctx.fill();

    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
    return true;
  }

  /**
   * Draws a solid shaded true 3D box using camera-relative face selection and true 3D
   * near-plane polygon clipping (`depth >= 0.1`) on every visible face.
   * Skips only faces completely behind the near plane, never the whole box prematurely.
   */
  private drawShadedBox(
    ctx: CanvasRenderingContext2D,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    zNear: number,
    zFar: number,
    baseRGB: RGB,
    cam: CameraParams,
    theme: ThemePalette,
    fog: number,
    out: ProjectedPoint[] = this.box,
    outlineAlpha = 0.42
  ): boolean {
    const faces = getVisibleBoxFaces(minX, maxX, minY, maxY, zNear, zFar, cam, NEAR_PLANE_DEPTH);
    if (!faces.anyVisible) return false;
    if (!this.projectBox(minX, maxX, minY, maxY, zNear, zFar, cam, out)) return false;

    const [nBL, nBR, nTR, nTL] = out;
    const strokeCol = outlineAlpha > 0 ? `rgba(10, 15, 30, ${(outlineAlpha * (1 - fog)).toFixed(2)})` : undefined;
    // Clamp stroke width smoothly when box gets very close to camera near plane
    const strokeW = Math.min(3.2, Math.max(1, nBL.scale * 0.024));

    // 1. Visible side face facing camera X (clipped against near plane)
    if (faces.rightSide) {
      this.fillClippedQuad3D(
        ctx,
        maxX, minY, zNear,
        maxX, maxY, zNear,
        maxX, maxY, zFar,
        maxX, minY, zFar,
        cam,
        shadeFaceRGB(baseRGB, 'side', theme, fog),
        strokeCol,
        strokeW
      );
    } else if (faces.leftSide) {
      this.fillClippedQuad3D(
        ctx,
        minX, minY, zNear,
        minX, maxY, zNear,
        minX, maxY, zFar,
        minX, minY, zFar,
        cam,
        shadeFaceRGB(baseRGB, 'side', theme, fog),
        strokeCol,
        strokeW
      );
    }

    // 2. Visible top or bottom face relative to camera Y (clipped against near plane)
    if (faces.top) {
      this.fillClippedQuad3D(
        ctx,
        minX, maxY, zFar,
        maxX, maxY, zFar,
        maxX, maxY, zNear,
        minX, maxY, zNear,
        cam,
        shadeFaceRGB(baseRGB, 'top', theme, fog),
        strokeCol,
        strokeW
      );
    } else if (faces.bottom) {
      this.fillClippedQuad3D(
        ctx,
        minX, minY, zNear,
        maxX, minY, zNear,
        maxX, minY, zFar,
        minX, minY, zFar,
        cam,
        shadeFaceRGB(baseRGB, 'side', theme, fog),
        strokeCol,
        strokeW
      );
    }

    // 3. Visible front face (strictly in front of near plane: zNear >= -cam.camBack + 0.1)
    if (faces.front) {
      const frontBase = shadeFaceRGB(baseRGB, 'front', theme, fog);
      let frontFill: string | CanvasGradient = frontBase;
      const fh = nBL.y - nTL.y;
      if (this.quality === 'high' && fh > 48 && fog < 0.45) {
        const grad = ctx.createLinearGradient(0, nTL.y, 0, nBL.y);
        grad.addColorStop(0, frontBase);
        grad.addColorStop(1, shadeFaceRGB(baseRGB, 'side', theme, fog));
        frontFill = grad;
      }
      const frontDrawn = this.fillClippedQuad3D(
        ctx,
        minX, minY, zNear,
        maxX, minY, zNear,
        maxX, maxY, zNear,
        minX, maxY, zNear,
        cam,
        frontFill,
        strokeCol,
        strokeW
      );

      // Crisp specular highlight along top-front edge
      if (frontDrawn && fog < 0.75) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 * (1 - fog)).toFixed(2)})`;
        ctx.lineWidth = Math.min(3, Math.max(1, nBL.scale * 0.025));
        ctx.beginPath();
        ctx.moveTo(nTL.x, nTL.y);
        ctx.lineTo(nTR.x, nTR.y);
        ctx.stroke();
      }
    }

    return true;
  }

  private drawSkyAndBackdrop(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    trackScroll: number,
    nowSec: number
  ): void {
    const { width: W, height: H, horizonY } = cam;
    const pad = 64;
    const skyH = horizonY + 26;

    // Smoother 5-stop sky gradient (padded for subtle dynamic camera banking)
    const skyGrad = ctx.createLinearGradient(0, -pad, 0, skyH);
    const upperMid = lerpRGB(theme.skyTop, theme.skyMid, 0.45);
    const lowerMid = lerpRGB(theme.skyMid, theme.skyHorizon, 0.55);
    skyGrad.addColorStop(0, rgbCss(theme.skyTop));
    skyGrad.addColorStop(0.28, rgbCss(upperMid));
    skyGrad.addColorStop(0.56, rgbCss(theme.skyMid));
    skyGrad.addColorStop(0.82, rgbCss(lowerMid));
    skyGrad.addColorStop(1, rgbCss(theme.skyHorizon));
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-pad, -pad, W + pad * 2, skyH + pad);

    // Night subtle neon horizon bloom (pre-baked radial glow sprite)
    if (theme.starAlpha > 0.12 && this.quality !== 'low') {
      const bloomR = Math.min(W, H) * 0.48;
      this.drawGlowSprite(ctx, this.glowNeon, cam.centerX, horizonY, bloomR, 0.45 * theme.starAlpha);
    }

    // Twinkling night stars
    if (theme.starAlpha > 0.02) {
      ctx.save();
      for (const st of STARS) {
        const twinkle = 0.55 + 0.45 * Math.sin(nowSec * 3.2 + st.phase);
        ctx.fillStyle = `rgba(255, 255, 255, ${(theme.starAlpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(st.x * W, st.y * horizonY * 0.8, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Sun (Day/Sunset) or Moon (Night) centered dead-ahead in the open curved sky gap between the buildings!
    projectPoint(0, 9.5, 58, cam, this.pA);
    const skyGapCenterX = Math.max(W * 0.32, Math.min(W * 0.68, this.pA.x));
    const sunX = skyGapCenterX;
    const sunY = Math.max(46, Math.min(horizonY * 0.34, 86));
    const sunR = Math.max(24, Math.min(W, H) * 0.041);
    const isNight = theme.starAlpha > 0.45;

    // Drifting clouds gliding right across the open middle sky gap around the Sun/Moon
    const cloudVis = Math.max(0.28, 1 - theme.starAlpha * 0.72);
    if (cloudVis > 0.04) {
      ctx.save();
      const cloudRgb = isNight
        ? lerpRGB({ r: 148, g: 163, b: 184 }, theme.skyHorizon, 0.35)
        : lerpRGB({ r: 255, g: 255, b: 255 }, theme.skyHorizon, 0.14);
      ctx.fillStyle = rgbCss(cloudRgb, (isNight ? 0.42 : 0.84) * cloudVis);
      for (let i = 0; i < 6; i++) {
        const span = Math.max(220, W * 0.34);
        const rawOffset = ((i * 0.19 + nowSec * (0.012 + (i % 2) * 0.005)) % 1.0) - 0.5;
        const cx = skyGapCenterX + rawOffset * span;
        const cy = Math.max(26, Math.min(horizonY - 22, sunY + ((i % 3) - 1) * 34 + 18));
        const cw = Math.max(46, W * (0.044 + (i % 2) * 0.014));
        const ch = cw * 0.28;
        ctx.beginPath();
        ctx.arc(cx - cw * 0.3, cy + ch * 0.08, ch * 0.72, 0, Math.PI * 2);
        ctx.arc(cx - cw * 0.06, cy - ch * 0.32, ch * 1.05, 0, Math.PI * 2);
        ctx.arc(cx + cw * 0.22, cy - ch * 0.15, ch * 0.88, 0, Math.PI * 2);
        ctx.arc(cx + cw * 0.38, cy + ch * 0.1, ch * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Soft radiant corona behind centered Sun / Moon
    if (this.quality !== 'low') {
      const sunSprite = isNight ? this.glowNeon : this.glowWarm;
      this.drawGlowSprite(ctx, sunSprite, sunX, sunY, sunR * 3.8, isNight ? 0.76 : 0.88);
    } else {
      ctx.fillStyle = rgbCss(theme.sunColor, 0.26);
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle golden solar rays during Day & Sunset
    if (!isNight && this.quality !== 'low') {
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(nowSec * 0.08);
      ctx.fillStyle = rgbCss(theme.sunColor, 0.14);
      for (let r = 0; r < 10; r++) {
        ctx.rotate((Math.PI * 2) / 10);
        ctx.beginPath();
        ctx.moveTo(-sunR * 0.14, sunR * 1.08);
        ctx.lineTo(sunR * 0.14, sunR * 1.08);
        ctx.lineTo(0, sunR * 2.25);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Crisp luminous centered Sun / Full Moon disc
    const discGrad = ctx.createRadialGradient(
      sunX - sunR * 0.24,
      sunY - sunR * 0.24,
      sunR * 0.1,
      sunX,
      sunY,
      sunR
    );
    if (isNight) {
      discGrad.addColorStop(0, '#FFFFFF');
      discGrad.addColorStop(0.55, '#E2E8F0');
      discGrad.addColorStop(1, '#94A3B8');
    } else {
      discGrad.addColorStop(0, '#FFFBEB');
      discGrad.addColorStop(0.55, rgbCss(theme.sunColor));
      discGrad.addColorStop(1, '#F59E0B');
    }
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted Moon craters & bright lunar rim in Night Neon
    if (isNight) {
      ctx.save();
      ctx.fillStyle = `rgba(100, 116, 139, ${(0.36 * theme.starAlpha).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sunX - sunR * 0.28, sunY - sunR * 0.14, sunR * 0.22, 0, Math.PI * 2);
      ctx.arc(sunX + sunR * 0.26, sunY + sunR * 0.2, sunR * 0.17, 0, Math.PI * 2);
      ctx.arc(sunX + sunR * 0.12, sunY - sunR * 0.34, sunR * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Clean open ground below horizon (no distant city skyline clutter behind the track!)
    void trackScroll;
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H + pad);
    groundGrad.addColorStop(0, rgbCss(theme.fogColor));
    groundGrad.addColorStop(0.18, rgbCss(theme.ballastEdge));
    groundGrad.addColorStop(1, rgbCss(theme.ballast));
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-pad, horizonY, W + pad * 2, H - horizonY + pad);
  }

  private drawTrack(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    trackScroll: number,
    nowSec: number
  ): void {
    const nearZ = Math.min(-3.6, -cam.camBack + 1.1);
    const farZ = GameConfig.FOG_END_Z;
    const halfTrack = GameConfig.TRACK_HALF_WIDTH;

    // Smooth perspective Z-slices so sidewalks, curbs, ballast, and steel rails curve seamlessly with cam.worldCurveX!
    const zSlices = [nearZ, 2, 7, 13, 21, 31, 43, 58, 76, farZ];

    const sidewalkCol = shadeFaceRGB(theme.wall, 'top', theme, 0.12);
    const curbLipCol = shadeFaceRGB(theme.wall, 'side', theme, 0.08);
    const curbEdgeCol = rgbCss(theme.ballastEdge);
    const ballastCol = rgbCss(theme.ballast);

    for (let s = zSlices.length - 2; s >= 0; s--) {
      const z0 = zSlices[s];
      const z1 = zSlices[s + 1];

      // Raised city sidewalk walkway platforms flanking both sides of the track (generous clean gap before shops!)
      const safetyStripCol = blendHexOrRgbWithFog(
        { r: 234, g: 179, b: 8 },
        theme.fogColor,
        computeFogFactor(z0) * 0.65
      );
      for (const side of [-1, 1] as const) {
        const curbInner = side * (halfTrack + 0.24);
        const curbOuter = side * (halfTrack + 140.0);
        projectPoint(curbInner, 0.08, z1, cam, this.pA);
        projectPoint(curbOuter, 0.08, z1, cam, this.pB);
        projectPoint(curbOuter, 0.08, z0, cam, this.pC);
        projectPoint(curbInner, 0.08, z0, cam, this.pD);
        this.fillQuad(ctx, this.pA, this.pB, this.pC, this.pD, sidewalkCol);

        // Crisp yellow platform edge safety strip marking the gap between tracks and sidewalk shops
        const stripeOuter = side * (halfTrack + 0.42);
        projectPoint(curbInner, 0.085, z1, cam, this.pA);
        projectPoint(stripeOuter, 0.085, z1, cam, this.pB);
        projectPoint(stripeOuter, 0.085, z0, cam, this.pC);
        projectPoint(curbInner, 0.085, z0, cam, this.pD);
        this.fillQuad(ctx, this.pA, this.pB, this.pC, this.pD, safetyStripCol);

        // Raised concrete curb inner bevel wall dropping down to track ballast
        projectPoint(curbInner, 0.08, z1, cam, this.pA);
        projectPoint(curbInner, 0, z1, cam, this.pB);
        projectPoint(curbInner, 0, z0, cam, this.pC);
        projectPoint(curbInner, 0.08, z0, cam, this.pD);
        this.fillQuad(ctx, this.pA, this.pB, this.pC, this.pD, curbLipCol);
      }

      // Outer concrete curbs bordering ballast
      projectPoint(-halfTrack - 0.28, 0, z1, cam, this.pA);
      projectPoint(halfTrack + 0.28, 0, z1, cam, this.pB);
      projectPoint(halfTrack + 0.28, 0, z0, cam, this.pC);
      projectPoint(-halfTrack - 0.28, 0, z0, cam, this.pD);
      this.fillQuad(ctx, this.pA, this.pB, this.pC, this.pD, curbEdgeCol);

      // Main dark gravel ballast bed
      projectPoint(-halfTrack, 0, z1, cam, this.pA);
      projectPoint(halfTrack, 0, z1, cam, this.pB);
      projectPoint(halfTrack, 0, z0, cam, this.pC);
      projectPoint(-halfTrack, 0, z0, cam, this.pD);
      this.fillQuad(ctx, this.pA, this.pB, this.pC, this.pD, ballastCol);
    }

    // Gravel texture dots scrolling in perspective across the ballast bed
    if (this.quality !== 'low') {
      const gravelSpacing = 2.6;
      const gMod = ((trackScroll % gravelSpacing) + gravelSpacing) % gravelSpacing;
      const gLight = rgbCss(lerpRGB(theme.ballast, { r: 235, g: 240, b: 250 }, 0.36), 0.72);
      const gDark = rgbCss(lerpRGB(theme.ballast, { r: 5, g: 8, b: 16 }, 0.6), 0.76);

      ctx.fillStyle = gLight;
      ctx.beginPath();
      for (let row = 0; row < 16; row++) {
        const gz = row * gravelSpacing + (gravelSpacing - gMod) - 2.2;
        if (gz < nearZ + 0.5 || gz > 42) continue;
        const rowSeed = Math.floor((trackScroll + gz) / gravelSpacing);
        for (let k = 0; k < 6; k++) {
          const hash = ((rowSeed * 37 + k * 91) % 100) / 100;
          const gx = (hash * 2 - 1) * (halfTrack - 0.18);
          projectPoint(gx, 0, gz, cam, this.pA);
          const sz = Math.max(1.6, this.pA.scale * 0.085);
          ctx.rect(this.pA.x, this.pA.y, sz, sz * 0.65);
        }
      }
      ctx.fill();

      ctx.fillStyle = gDark;
      ctx.beginPath();
      for (let row = 0; row < 14; row++) {
        const gz = row * gravelSpacing + (gravelSpacing - gMod) - 0.8;
        if (gz < nearZ + 0.5 || gz > 36) continue;
        const rowSeed = Math.floor((trackScroll + gz) / gravelSpacing) + 17;
        for (let k = 0; k < 5; k++) {
          const hash = ((rowSeed * 53 + k * 79) % 100) / 100;
          const gx = (hash * 2 - 1) * (halfTrack - 0.16);
          projectPoint(gx, 0, gz, cam, this.pA);
          const sz = Math.max(1.6, this.pA.scale * 0.09);
          ctx.rect(this.pA.x, this.pA.y, sz, sz * 0.7);
        }
      }
      ctx.fill();
    }

    // Subtle curved lane divider lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    for (const divX of [-1.0, 1.0]) {
      ctx.beginPath();
      for (let s = 0; s < zSlices.length; s++) {
        projectPoint(divX, 0, zSlices[s], cam, this.pA);
        if (s === 0) ctx.moveTo(this.pA.x, this.pA.y);
        else ctx.lineTo(this.pA.x, this.pA.y);
      }
      ctx.stroke();
    }

    // Shaded 3D wooden sleepers (top sunlit face + darker front bevel edge)
    const sleeperSpacing = 2.4;
    const scrollMod = ((trackScroll % sleeperSpacing) + sleeperSpacing) % sleeperSpacing;
    const sleeperTop = shadeFaceRGB(theme.sleeper, 'top', theme, 0);
    const sleeperFront = shadeFaceRGB(theme.sleeper, 'side', theme, 0);

    // Front darker bevels (batched)
    ctx.fillStyle = sleeperFront;
    ctx.beginPath();
    for (let z = 58; z >= nearZ; z -= sleeperSpacing) {
      const sz = z - scrollMod;
      if (sz < nearZ || sz > 58) continue;
      for (const lane of GameConfig.LANES) {
        const lx = GameConfig.LANE_WORLD_X[lane];
        projectPoint(lx - 0.66, 0, sz, cam, this.pA);
        projectPoint(lx + 0.66, 0, sz, cam, this.pB);
        const h = Math.max(1.3, this.pA.scale * 0.22);
        ctx.rect(this.pA.x, this.pA.y, this.pB.x - this.pA.x, h * 0.55);
      }
    }
    ctx.fill();

    // Sunlit sleeper tops (batched)
    ctx.fillStyle = sleeperTop;
    ctx.beginPath();
    for (let z = 58; z >= nearZ; z -= sleeperSpacing) {
      const sz = z - scrollMod;
      if (sz < nearZ || sz > 58) continue;
      for (const lane of GameConfig.LANES) {
        const lx = GameConfig.LANE_WORLD_X[lane];
        projectPoint(lx - 0.66, 0.03, sz, cam, this.pA);
        projectPoint(lx + 0.66, 0.03, sz, cam, this.pB);
        const h = Math.max(1.1, this.pA.scale * 0.16);
        ctx.rect(this.pA.x, this.pA.y - h * 0.6, this.pB.x - this.pA.x, h);
      }
    }
    ctx.fill();

    // Two sleek metallic steel rails per lane + specular crown + Night light reflections
    const railDark = shadeFaceRGB(theme.rail, 'side', theme, 0);
    const railBase = rgbCss(theme.rail);
    const railCrown = rgbCss(theme.railHighlight, 0.85);

    for (const lane of GameConfig.LANES) {
      const lx = GameConfig.LANE_WORLD_X[lane];
      for (const railOff of [-0.52, 0.52]) {
        const rx = lx + railOff;
        for (let s = zSlices.length - 2; s >= 0; s--) {
          const z0 = zSlices[s];
          const z1 = zSlices[s + 1];
          projectPoint(rx, 0.04, z1, cam, this.pA);
          projectPoint(rx, 0.04, z0, cam, this.pB);

          const nearWidth = Math.max(1.2, this.pB.scale * 0.072);
          const farWidth = Math.max(0.5, this.pA.scale * 0.072);

          // Dark rail shadow base
          ctx.fillStyle = railDark;
          ctx.beginPath();
          ctx.moveTo(this.pA.x - farWidth * 0.64, this.pA.y);
          ctx.lineTo(this.pA.x + farWidth * 0.64, this.pA.y);
          ctx.lineTo(this.pB.x + nearWidth * 0.66, this.pB.y);
          ctx.lineTo(this.pB.x - nearWidth * 0.66, this.pB.y);
          ctx.closePath();
          ctx.fill();

          // Metallic rail body
          ctx.fillStyle = railBase;
          ctx.beginPath();
          ctx.moveTo(this.pA.x - farWidth * 0.42, this.pA.y);
          ctx.lineTo(this.pA.x + farWidth * 0.42, this.pA.y);
          ctx.lineTo(this.pB.x + nearWidth * 0.44, this.pB.y);
          ctx.lineTo(this.pB.x - nearWidth * 0.44, this.pB.y);
          ctx.closePath();
          ctx.fill();

          // Bright metallic specular highlight crown
          ctx.strokeStyle = railCrown;
          ctx.lineWidth = Math.max(0.9, nearWidth * 0.24);
          ctx.beginPath();
          ctx.moveTo(this.pA.x, this.pA.y);
          ctx.lineTo(this.pB.x, this.pB.y);
          ctx.stroke();
        }

        // Shimmering lamp & neon light reflections gliding along steel rails at Sunset / Night
        if (theme.lampGlowAlpha > 0.2 && this.quality !== 'low') {
          const reflAlpha = theme.lampGlowAlpha * (0.45 + 0.15 * Math.sin(nowSec * 6 + lane));
          ctx.strokeStyle = rgbCss(theme.windowLit, reflAlpha);
          ctx.lineWidth = 2.4;
          for (let rIdx = 0; rIdx < 3; rIdx++) {
            const rz = ((rIdx * 18 + (18 - (trackScroll % 18))) % 54) + 2;
            projectPoint(rx, 0.05, rz + 3.2, cam, this.pC);
            projectPoint(rx, 0.05, rz, cam, this.pD);
            ctx.beginPath();
            ctx.moveTo(this.pC.x, this.pC.y);
            ctx.lineTo(this.pD.x, this.pD.y);
            ctx.stroke();
          }
        }
      }
    }

    // Distance horizon haze softly blending vanishing point
    const fogBand = ctx.createLinearGradient(0, cam.horizonY - 6, 0, cam.horizonY + 34);
    fogBand.addColorStop(0, rgbCss(theme.fogColor, 0.62));
    fogBand.addColorStop(1, rgbCss(theme.fogColor, 0));
    ctx.fillStyle = fogBand;
    ctx.fillRect(0, cam.horizonY - 6, cam.width, 40);
  }

  private drawSceneryProp(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    prop: SceneryProp,
    nowSec: number
  ): void {
    const fog = computeFogFactor(prop.z);
    if (fog >= 0.985) return;

    const side = prop.side;

    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);

    // 1. Iconic 3D Metro Train Station Canopy ("Train Stand") — Layer 0 grounded steel pillars (overhead canopy draws in Layer 4!)
    if (prop.kind === 'station_arch') {
      const zFar = prop.z + prop.depth;
      if (zFar <= nearPlaneZ) return;
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.32;
      const beamTopY = 5.05;

      // Left & right steel station pillars grounded squarely on the outer sidewalks
      for (const s of [-1, 1] as const) {
        const px = s * halfSpan;
        this.drawShadedBox(
          ctx,
          px - 0.28,
          px + 0.28,
          0,
          beamTopY,
          prop.z,
          prop.z + 0.62,
          STEEL_DARK_RGB,
          cam,
          theme,
          fog,
          this.box,
          0.35
        );
      }
      return;
    }

    // 1b. Slim Solid Concrete Overpass Bridge — Layer 0 reinforced abutment piers, support brackets & track shadow (solid deck draws in Layer 4!)
    if (prop.kind === 'overpass_bridge') {
      const zFar = prop.z + prop.depth;
      if (zFar <= nearPlaneZ) return;
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.32;
      const deckBotY = GameConfig.OVERPASS_BRIDGE_BOTTOM_Y;
      const deckTopY = GameConfig.OVERPASS_BRIDGE_TOP_Y;

      // Crisp solid shadow band cast across the tracks & sidewalks underneath the overpass
      this.fillClippedQuad3D(
        ctx,
        -halfSpan, 0.03, zFar,
        halfSpan, 0.03, zFar,
        halfSpan, 0.03, prop.z,
        -halfSpan, 0.03, prop.z,
        cam,
        `rgba(6, 10, 22, ${(0.44 * (1 - fog)).toFixed(2)})`
      );

      // Sleek reinforced concrete abutment piers anchored solidly into the outer sidewalk/building line
      for (const s of [-1, 1] as const) {
        const px = s * halfSpan;
        this.drawShadedBox(
          ctx,
          px - 0.56,
          px + 0.56,
          0,
          0.85,
          prop.z - 0.08,
          zFar + 0.08,
          STEEL_DARK_RGB,
          cam,
          theme,
          fog,
          this.subBox,
          0.44
        );
        this.drawShadedBox(
          ctx,
          px - 0.48,
          px + 0.48,
          0.82,
          deckTopY,
          prop.z,
          zFar,
          CONCRETE_BRIDGE_RGB,
          cam,
          theme,
          fog,
          this.subBox,
          0.46
        );
        const capInner = s > 0 ? px - 0.78 : px + 0.22;
        const capOuter = s > 0 ? px - 0.22 : px + 0.78;
        this.drawShadedBox(
          ctx,
          Math.min(capInner, capOuter),
          Math.max(capInner, capOuter),
          deckBotY - 0.36,
          deckBotY + 0.04,
          prop.z + 0.1,
          zFar - 0.1,
          STEEL_DARK_RGB,
          cam,
          theme,
          fog,
          this.subBox,
          0.4
        );
      }
      return;
    }

    // 1c. 3D Vaulted Underground Metro Tunnel — Layer 0 outer concrete walls & dark interior floor shade (solid vaulted ceiling & headwall draw in Layer 4!)
    if (prop.kind === 'metro_tunnel') {
      const zFar = prop.z + prop.depth;
      if (zFar <= nearPlaneZ) return;
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.32;
      const roofTopY = 8.4;

      // Dark underground tunnel floor cast shadow
      this.fillClippedQuad3D(
        ctx,
        -halfSpan, 0.03, zFar,
        halfSpan, 0.03, zFar,
        halfSpan, 0.03, prop.z,
        -halfSpan, 0.03, prop.z,
        cam,
        `rgba(4, 7, 16, ${(0.56 * (1 - fog)).toFixed(2)})`
      );

      // Thick reinforced concrete outer tunnel walls flanking both sides
      for (const s of [-1, 1] as const) {
        const wallInner = s * halfSpan;
        const wallOuter = s * (halfSpan + 1.45);
        this.drawShadedBox(
          ctx,
          Math.min(wallInner, wallOuter),
          Math.max(wallInner, wallOuter),
          0,
          roofTopY,
          prop.z,
          zFar,
          TUNNEL_WALL_RGB,
          cam,
          theme,
          fog,
          this.subBox,
          0.48
        );
      }
      return;
    }

    // 2. Subway Surfers Overhead Transit Catenary Steel Gantry Arch spanning across all 3 tracks
    if (prop.kind === 'catenary') {
      if (prop.z < nearPlaneZ) return;
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.28;
      const yTop = prop.height;
      projectPoint(-halfSpan, 0, prop.z, cam, this.pA);
      projectPoint(-halfSpan, yTop, prop.z, cam, this.pB);
      projectPoint(halfSpan, yTop, prop.z, cam, this.pC);
      projectPoint(halfSpan, 0, prop.z, cam, this.pD);

      const trussW = Math.min(12, Math.max(1.6, this.pA.scale * 0.085));
      ctx.save();
      ctx.strokeStyle = shadeFaceRGB(STEEL_DARK_RGB, 'front', theme, fog);
      ctx.lineWidth = trussW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.pA.x, this.pA.y);
      ctx.lineTo(this.pB.x, this.pB.y);
      ctx.lineTo(this.pC.x, this.pC.y);
      ctx.lineTo(this.pD.x, this.pD.y);
      ctx.stroke();

      projectPoint(-halfSpan, yTop - 0.42, prop.z, cam, this.pA);
      projectPoint(halfSpan, yTop - 0.42, prop.z, cam, this.pD);
      ctx.lineWidth = Math.max(1, trussW * 0.55);
      ctx.beginPath();
      ctx.moveTo(this.pA.x, this.pA.y);
      ctx.lineTo(this.pD.x, this.pD.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (prop.kind === 'lamp') {
      if (prop.z < nearPlaneZ) return;
      const poleX = side * (GameConfig.TRACK_HALF_WIDTH + 0.58);
      projectPoint(poleX, 0, prop.z, cam, this.pA);
      projectPoint(poleX, prop.height, prop.z, cam, this.pB);
      projectPoint(poleX - side * 0.85, prop.height - 0.14, prop.z, cam, this.pC);

      // Test all 3 lamp points before culling so overhanging lamp arms never pop out early
      const minX = Math.min(this.pA.x, this.pB.x, this.pC.x);
      const maxX = Math.max(this.pA.x, this.pB.x, this.pC.x);
      if (maxX < -90 || minX > cam.width + 90) return;

      // Soft contact shadow at lamp base
      ctx.fillStyle = `rgba(10, 14, 28, ${(0.35 * (1 - fog)).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(this.pA.x, this.pA.y, Math.max(2, this.pA.scale * 0.24), Math.max(1.5, this.pA.scale * 0.07), 0, 0, Math.PI * 2);
      ctx.fill();

      // Volumetric glowing light cone shining down to track edge at Sunset & Night!
      if (theme.lampGlowAlpha > 0.15 && fog < 0.78) {
        projectPoint(poleX - side * 1.15, 0, prop.z, cam, this.pD);
        const coneW = Math.max(8, this.pD.scale * 1.45);
        const coneAlpha = theme.lampGlowAlpha * 0.22 * (1 - fog);
        const coneGrad = ctx.createLinearGradient(this.pC.x, this.pC.y, this.pD.x, this.pD.y);
        coneGrad.addColorStop(0, rgbCss(theme.windowLit, coneAlpha * 1.55));
        coneGrad.addColorStop(0.7, rgbCss(theme.windowLit, coneAlpha * 0.55));
        coneGrad.addColorStop(1, rgbCss(theme.windowLit, 0));
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(this.pC.x - coneW * 0.08, this.pC.y);
        ctx.lineTo(this.pC.x + coneW * 0.08, this.pC.y);
        ctx.lineTo(this.pD.x + coneW, this.pD.y);
        ctx.lineTo(this.pD.x - coneW, this.pD.y);
        ctx.closePath();
        ctx.fill();

        // Ground light pool on curb/edge
        if (this.quality !== 'low') {
          ctx.fillStyle = rgbCss(theme.windowLit, coneAlpha * 0.75);
          ctx.beginPath();
          ctx.ellipse(this.pD.x, this.pD.y, coneW * 0.9, Math.max(2, this.pD.scale * 0.24), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Metallic pole & overhang arm
      const poleW = Math.min(18, Math.max(1.6, this.pA.scale * 0.11));
      ctx.strokeStyle = shadeFaceRGB(STEEL_DARK_RGB, 'front', theme, fog);
      ctx.lineWidth = poleW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.pA.x, this.pA.y);
      ctx.lineTo(this.pB.x, this.pB.y);
      ctx.lineTo(this.pC.x, this.pC.y);
      ctx.stroke();

      // Lamp bulb + soft radial neon glow at Sunset / Night (pre-baked sprite)
      const bulbR = Math.min(28, Math.max(2.2, this.pC.scale * 0.16));
      if (theme.lampGlowAlpha > 0.08) {
        const lampSprite = theme.starAlpha > 0.45 ? this.glowNeon : this.glowWarm;
        this.drawGlowSprite(
          ctx,
          lampSprite,
          this.pC.x,
          this.pC.y,
          bulbR * (this.quality === 'low' ? 3.0 : 5.0),
          theme.lampGlowAlpha * 0.85 * (1 - fog)
        );
      }
      ctx.fillStyle = blendHexOrRgbWithFog(theme.windowLit, theme.fogColor, fog);
      ctx.beginPath();
      ctx.arc(this.pC.x, this.pC.y, bulbR, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // True 3D Continuous Flanking Building set cleanly back behind a wide concrete sidewalk walkway!
    const zFar = prop.z + prop.depth;
    if (zFar <= nearPlaneZ) return;

    const innerX = side * (GameConfig.TRACK_HALF_WIDTH + 1.35);
    const outerX = innerX + side * prop.width;
    const minX = Math.min(innerX, outerX);
    const maxX = Math.max(innerX, outerX);

    const baseCol = theme.buildingPalette[prop.colorIndex % theme.buildingPalette.length];

    ctx.save();

    // Contact shadow along the track-facing base of the building/wall (near-plane clipped!)
    this.fillClippedQuad3D(
      ctx,
      innerX, 0.09, zFar,
      innerX - side * 0.36, 0.09, zFar,
      innerX - side * 0.36, 0.09, prop.z,
      innerX, 0.09, prop.z,
      cam,
      `rgba(8, 12, 24, ${(0.28 * (1 - fog)).toFixed(2)})`
    );

    // Draw true 8-corner 3D box (clips every visible face against depth >= 0.1)
    const visible = this.drawShadedBox(
      ctx,
      minX,
      maxX,
      0,
      prop.height,
      prop.z,
      zFar,
      baseCol,
      cam,
      theme,
      fog,
      this.box,
      0.34
    );
    if (!visible) {
      ctx.restore();
      return;
    }

    const [nBL, nBR, nTR, nTL] = this.box;

    // Track-facing wall details: bold transit stripe on walls, or lit windows + storefronts / starting graffiti mural
    if (prop.kind === 'wall') {
      const stripeY1 = prop.height * 0.56;
      const stripeY2 = prop.height * 0.72;
      this.fillClippedQuad3D(
        ctx,
        innerX, stripeY1, zFar,
        innerX, stripeY2, zFar,
        innerX, stripeY2, prop.z,
        innerX, stripeY1, prop.z,
        cam,
        blendHexOrRgbWithFog(theme.windowLit, theme.fogColor, fog)
      );
      ctx.restore();
      return;
    }

    if (fog < 0.74) {
      // Architectural dark ground-floor foundation plinth along track-facing side
      const plinthH = Math.min(0.95, prop.height * 0.12);
      const plinthCol = shadeFaceRGB(STEEL_DARK_RGB, 'side', theme, fog);
      this.fillClippedQuad3D(
        ctx,
        innerX, 0.08, zFar,
        innerX, plinthH, zFar,
        innerX, plinthH, prop.z,
        innerX, 0.08, prop.z,
        cam,
        plinthCol
      );

      // Single starting wall "STREET DASH" graffiti mural + animated Spray Paint Can right beside the front train!
      if (prop.hasTitleGraffiti) {
        this.drawTitleWallGraffiti(ctx, cam, theme, prop, innerX, fog, nowSec);
      } else {
        // Horizontal architectural cornice band cleanly separating ground-floor shops from upper-story windows
        this.fillClippedQuad3D(
          ctx,
          innerX, 2.74, zFar,
          innerX, 2.98, zFar,
          innerX, 2.98, prop.z,
          innerX, 2.74, prop.z,
          cam,
          shadeFaceRGB(baseCol, 'top', theme, fog)
        );

        // Upper-story lit windows strictly above the cornice band (y >= 3.85m, zero overlap with storefronts!)
        const winColor = rgbCss(theme.windowLit, theme.windowAlpha * (1 - fog));
        const sideRows = this.quality === 'low' ? 2 : Math.min(4, Math.max(2, Math.floor((prop.height - 3.7) / 2.2)));
        for (let r = 0; r < sideRows; r++) {
          const wy1 = 3.85 + r * 2.2;
          const wy2 = wy1 + 1.05;
          if (wy2 > prop.height - 0.65) break;
          for (let c = 0; c < 2; c++) {
            if ((prop.windowSeed + r * 3 + c) % 5 === 0) continue;
            const wz1 = prop.z + prop.depth * (0.14 + c * 0.44);
            const wz2 = wz1 + prop.depth * 0.26;
            if (wz2 <= nearPlaneZ) continue;
            this.fillClippedQuad3D(
              ctx,
              innerX, wy1, wz2,
              innerX, wy2, wz2,
              innerX, wy2, wz1,
              innerX, wy1, wz1,
              cam,
              winColor
            );
          }
        }

        // Recessed ground-floor storefront tucked cleanly behind the wide sidewalk gap (shallow compact awning strictly below cornice!)
        if ((prop.windowSeed % 2 === 0) && fog < 0.65) {
          const awningColors: RGB[] = [
            { r: 190, g: 24, b: 93 },
            { r: 126, g: 34, b: 206 },
            { r: 220, g: 38, b: 38 },
            { r: 14, g: 116, b: 144 },
          ];
          const baseAwn = awningColors[prop.colorIndex % awningColors.length];
          const awnTopCol = shadeFaceRGB(baseAwn, 'front', theme, fog);
          const awnLipCol = shadeFaceRGB(baseAwn, 'side', theme, fog);
          const awnZ1 = prop.z + prop.depth * 0.16;
          const awnZ2 = prop.z + prop.depth * 0.8;
          if (awnZ2 > nearPlaneZ) {
            // Ground-floor dark recessed storefront frame
            this.fillClippedQuad3D(
              ctx,
              innerX, 0.18, awnZ2,
              innerX, 1.98, awnZ2,
              innerX, 1.98, awnZ1,
              innerX, 0.18, awnZ1,
              cam,
              shadeFaceRGB({ r: 18, g: 26, b: 46 }, 'side', theme, fog)
            );
            // Warm recessed shop glass window inside the bay
            this.fillClippedQuad3D(
              ctx,
              innerX, 0.56, awnZ2 - 0.55,
              innerX, 1.68, awnZ2 - 0.55,
              innerX, 1.68, awnZ1 + 0.55,
              innerX, 0.56, awnZ1 + 0.55,
              cam,
              rgbCss(theme.windowLit, Math.min(0.62, theme.windowAlpha * 0.65) * (1 - fog))
            );
            // Shallow compact awning tucked close to facade (only 0.24m deep, leaving ~0.87m open sidewalk before track curb!)
            const awnEdgeX = innerX - side * 0.24;
            this.fillClippedQuad3D(
              ctx,
              innerX, 2.38, awnZ2,
              awnEdgeX, 2.04, awnZ2,
              awnEdgeX, 2.04, awnZ1,
              innerX, 2.38, awnZ1,
              cam,
              awnTopCol
            );
            // Neat valance lip along canopy front edge
            this.fillClippedQuad3D(
              ctx,
              awnEdgeX, 2.04, awnZ2,
              awnEdgeX, 1.88, awnZ2,
              awnEdgeX, 1.88, awnZ1,
              awnEdgeX, 2.04, awnZ1,
              cam,
              awnLipCol
            );
          }
        }
      }

      // Front facade ground plinth, roof cornice strip & window grid (only when front face is in front of near plane and on screen!)
      if (prop.z >= nearPlaneZ && this.quality !== 'low') {
        const fLeft = Math.min(nBL.x, nBR.x);
        const fWidth = Math.abs(nBR.x - nBL.x);
        const fTop = nTL.y;
        const fHeight = nBL.y - nTL.y;
        if (
          fWidth > 20 &&
          fHeight > 26 &&
          fLeft + fWidth >= -20 &&
          fLeft <= cam.width + 20 &&
          fTop + fHeight >= -20 &&
          fTop <= cam.height + 20
        ) {
          // Ground foundation plinth strip
          ctx.fillStyle = shadeFaceRGB(STEEL_DARK_RGB, 'front', theme, fog);
          ctx.fillRect(fLeft, nBL.y - fHeight * 0.12, fWidth, fHeight * 0.12);

          // Crisp sunlit roof parapet ledge strip
          ctx.fillStyle = shadeFaceRGB(baseCol, 'top', theme, fog);
          ctx.fillRect(fLeft, fTop, fWidth, Math.max(3, fHeight * 0.045));

          // Window grid with recessed dark frames
          const cols = Math.min(4, Math.max(2, Math.floor(prop.width / 2.2)));
          const rows = Math.min(4, Math.max(2, Math.floor(prop.height / 2.4)));
          const colW = fWidth / (cols + 1);
          const rowH = (fHeight * 0.84) / (rows + 1.0);
          const ww = colW * 0.46;
          const wh = rowH * 0.48;

          ctx.fillStyle = `rgba(15, 23, 42, ${(0.35 * (1 - fog)).toFixed(2)})`;
          ctx.beginPath();
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if ((prop.windowSeed + r * 5 + c * 2) % 6 === 0) continue;
              ctx.rect(fLeft + colW * (c + 0.75) - ww * 0.5, fTop + fHeight * 0.06 + rowH * (r + 0.55) + 2, ww, wh);
            }
          }
          ctx.fill();

          ctx.fillStyle = rgbCss(theme.windowLit, theme.windowAlpha * 0.86 * (1 - fog));
          ctx.beginPath();
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if ((prop.windowSeed + r * 5 + c * 2) % 6 === 0) continue;
              ctx.rect(fLeft + colW * (c + 0.75) - ww * 0.5, fTop + fHeight * 0.06 + rowH * (r + 0.55), ww, wh);
            }
          }
          ctx.fill();
        }
      }

      // Keep close-up Subway Surfers flanking facades clean without overhanging billboards clipping into adjacent walls
      void this.posterAtlas;
    }

    ctx.restore();
    void nTR;
    void nowSec;
  }

  /**
   * Paints the one-and-only "STREET DASH" street-art mural in true 3D perspective on the blank side wall
   * next to the starting train, complete with an animated aerosol Spray Paint Can spraying live mist!
   */
  private drawTitleWallGraffiti(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    prop: SceneryProp,
    innerX: number,
    fog: number,
    nowSec: number
  ): void {
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const zNear = Math.max(nearPlaneZ + 0.08, prop.z + 0.15);
    const zFar = prop.z + 6.15;
    if (zFar <= zNear + 0.2) return;

    const wallX = innerX - prop.side * 0.03;
    const yBot = 1.65;
    const yTop = 5.35;

    // 1. Perspective-sliced HD "STREET DASH" graffiti mural flat on the building side wall
    if (this.titleGraffitiCanvas) {
      const slices = 14;
      const srcW = this.titleGraffitiCanvas.width;
      const srcH = this.titleGraffitiCanvas.height;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - fog * 0.85);
      for (let i = 0; i < slices; i++) {
        const t0 = i / slices;
        const t1 = (i + 1) / slices;
        // On right wall (+1), near z is rightmost on screen and far z is leftmost, so read left-to-right from far->near!
        const wzLeft = prop.side > 0 ? zFar - (zFar - zNear) * t0 : zNear + (zFar - zNear) * t0;
        const wzRight = prop.side > 0 ? zFar - (zFar - zNear) * t1 : zNear + (zFar - zNear) * t1;
        if (wzLeft <= nearPlaneZ || wzRight <= nearPlaneZ) continue;

        projectPoint(wallX, yTop, wzLeft, cam, this.pA);
        projectPoint(wallX, yBot, wzLeft, cam, this.pB);
        projectPoint(wallX, yTop, wzRight, cam, this.pC);
        projectPoint(wallX, yBot, wzRight, cam, this.pD);

        const dx = this.pC.x - this.pA.x;
        if (Math.abs(dx) < 0.3) continue;
        const dyTop = this.pC.y - this.pA.y;
        const hLeft = this.pB.y - this.pA.y;
        if (hLeft < 4) continue;

        // Affine slice transform multiplies into current DPR/camera matrix to preserve exact top/bottom perspective taper!
        const sx = t0 * srcW;
        const sw = srcW / slices;
        ctx.save();
        ctx.transform(
          dx / sw,
          dyTop / sw,
          0,
          hLeft / srcH,
          this.pA.x,
          this.pA.y
        );
        ctx.drawImage(this.titleGraffitiCanvas, sx, 0, sw + 0.8, srcH, 0, 0, sw + 0.8, srcH);
        ctx.restore();
      }
      ctx.restore();
    }

    // 2. Animated Spray Paint Can floating right beside the bottom edge of the graffiti spraying shimmering paint mist!
    const bobZ = prop.z + 0.85 + Math.sin(nowSec * 2.1) * 0.32;
    const bobY = 1.88 + Math.cos(nowSec * 3.4) * 0.18;
    if (bobZ <= nearPlaneZ + 0.15) return;

    const canPt = projectPoint(innerX - prop.side * 0.64, bobY, bobZ, cam);
    const hitPt = projectPoint(wallX, bobY + 0.62, bobZ + 0.65, cam);
    if (canPt.scale <= 4 || canPt.x < -80 || canPt.x > cam.width + 80) return;

    const s = Math.min(1.55, Math.max(0.32, canPt.scale / 60));
    const sprayPulse = 0.78 + Math.sin(nowSec * 16) * 0.22;

    ctx.save();
    // Live glowing spray mist cone shooting from nozzle onto the "STREET DASH" wall
    const nozzleX = canPt.x - prop.side * 8 * s;
    const nozzleY = canPt.y - 24 * s;
    const mistGrad = ctx.createLinearGradient(nozzleX, nozzleY, hitPt.x, hitPt.y);
    mistGrad.addColorStop(0, `rgba(56, 189, 248, ${(0.92 * sprayPulse).toFixed(2)})`);
    mistGrad.addColorStop(0.5, `rgba(250, 204, 21, ${(0.52 * sprayPulse).toFixed(2)})`);
    mistGrad.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = mistGrad;
    ctx.beginPath();
    ctx.moveTo(nozzleX, nozzleY);
    ctx.lineTo(hitPt.x - 24 * s, hitPt.y - 32 * s);
    ctx.lineTo(hitPt.x + 26 * s, hitPt.y + 22 * s);
    ctx.closePath();
    ctx.fill();

    // Animated sparkling paint mist particles flying toward the wall
    const mistColors = ['#38BDF8', '#FACC15', '#F472B6', '#FFFFFF'];
    for (let i = 0; i < 10; i++) {
      const frac = ((nowSec * 2.8 + i * 0.1) % 1);
      const px = nozzleX + (hitPt.x - nozzleX) * frac + Math.sin(nowSec * 12 + i * 2.1) * 16 * s * frac;
      const py = nozzleY + (hitPt.y - nozzleY) * frac + Math.cos(nowSec * 10 + i * 1.7) * 18 * s * frac;
      ctx.fillStyle = mistColors[i % mistColors.length];
      ctx.globalAlpha = (1 - frac) * 0.9;
      ctx.beginPath();
      ctx.arc(px, py, (2.4 + (i % 3) * 1.2) * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Stylized HD Aerosol Spray Paint Can body angled toward the wall graffiti
    ctx.translate(canPt.x, canPt.y);
    ctx.rotate(prop.side > 0 ? -0.32 + Math.sin(nowSec * 4.2) * 0.06 : 0.32 - Math.sin(nowSec * 4.2) * 0.06);

    const cw = 26 * s;
    const ch = 46 * s;

    // Soft drop shadow behind floating can
    ctx.fillStyle = 'rgba(8, 12, 24, 0.34)';
    ctx.beginPath();
    ctx.ellipse(2 * s, ch * 0.52, cw * 0.62, 5.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Metallic cylinder body
    const bodyGrad = ctx.createLinearGradient(-cw * 0.5, 0, cw * 0.5, 0);
    bodyGrad.addColorStop(0, '#0284C7');
    bodyGrad.addColorStop(0.35, '#38BDF8');
    bodyGrad.addColorStop(0.7, '#0EA5E9');
    bodyGrad.addColorStop(1, '#0C4A6E');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1.6, 2.6 * s);
    ctx.beginPath();
    ctx.roundRect(-cw * 0.5, -ch * 0.32, cw, ch * 0.8, 5 * s);
    ctx.fill();
    ctx.stroke();

    // Vibrant yellow-pink street-art wraparound label band on can
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-cw * 0.46, -ch * 0.08, cw * 0.92, ch * 0.32);
    ctx.fillStyle = '#F43F5E';
    ctx.beginPath();
    ctx.arc(0, ch * 0.08, cw * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-cw * 0.32, -ch * 0.26, cw * 0.14, ch * 0.66);

    // Chrome domed top shoulder
    const domeGrad = ctx.createLinearGradient(-cw * 0.45, 0, cw * 0.45, 0);
    domeGrad.addColorStop(0, '#94A3B8');
    domeGrad.addColorStop(0.45, '#F8FAFC');
    domeGrad.addColorStop(1, '#475569');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(0, -ch * 0.32, cw * 0.46, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // White pressable spray nozzle cap + dark spray tip dot
    const capW = cw * 0.34;
    const capH = 9 * s;
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(-capW * 0.5, -ch * 0.32 - cw * 0.42 - capH * 0.7, capW, capH, 2.5 * s);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(prop.side * capW * 0.28, -ch * 0.32 - cw * 0.42 - capH * 0.22, 2.1 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    void theme;
  }

  /**
   * Layer 4: Renders 100% solid, opaque overhead structures (Station Canopy, Heavy Concrete Overpass Bridge,
   * and Vaulted Metro Tunnel Roof) strictly sorted far-to-near with high coins & airborne runner so NOTHING
   * behind or below the bridge/tunnel can ever leak or clip through its roof!
   */
  private drawOverheadRoof(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    prop: SceneryProp,
    nowSec: number
  ): void {
    const fog = computeFogFactor(prop.z);
    if (fog >= 0.985) return;
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const zFar = prop.z + prop.depth;
    if (zFar <= nearPlaneZ) return;

    // 1. Station Canopy overhead beam & glowing departure marquee
    if (prop.kind === 'station_arch') {
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.42;
      const beamBotY = 4.15;
      const beamTopY = 5.05;
      const canopyRGB: RGB = { r: 30, g: 41, b: 74 };

      this.drawShadedBox(
        ctx,
        -halfSpan,
        halfSpan,
        beamBotY,
        beamTopY,
        prop.z,
        zFar,
        canopyRGB,
        cam,
        theme,
        fog,
        this.box,
        0.42
      );

      if (prop.z >= nearPlaneZ && fog < 0.72) {
        const [nBL, nBR, nTR, nTL] = this.box;
        const w = nBR.x - nBL.x;
        const h = nBL.y - nTL.y;
        if (w > 40 && h > 10) {
          ctx.save();
          ctx.fillStyle = blendHexOrRgbWithFog({ r: 250, g: 204, b: 21 }, theme.fogColor, fog);
          ctx.fillRect(nBL.x, nBL.y - Math.max(3, h * 0.14), w, Math.max(3, h * 0.14));

          const signW = w * 0.42;
          const signH = h * 0.58;
          const signX = (nTL.x + nTR.x) * 0.5 - signW * 0.5;
          const signY = nTL.y + h * 0.16;
          ctx.fillStyle = '#0F172A';
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = Math.max(1.5, nBL.scale * 0.025);
          ctx.fillRect(signX, signY, signW, signH);
          ctx.strokeRect(signX, signY, signW, signH);

          if (signH > 12) {
            ctx.fillStyle = '#F8FAFC';
            ctx.font = `900 ${Math.max(10, Math.min(26, Math.round(signH * 0.54)))}px system-ui, -apple-system, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(this.activeStationTitle, (nTL.x + nTR.x) * 0.5, signY + signH * 0.52);
          }

          const laneColors = ['#F59E0B', '#22C55E', '#F59E0B'];
          for (let li = 0; li < 3; li++) {
            const laneX = GameConfig.LANE_WORLD_X[GameConfig.LANES[li]];
            projectPoint(laneX, beamBotY - 0.16, prop.z, cam, this.pA);
            const r = Math.min(14, Math.max(3, this.pA.scale * 0.14));
            ctx.fillStyle = laneColors[li];
            ctx.beginPath();
            ctx.arc(this.pA.x, this.pA.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(this.pA.x, this.pA.y, r * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      return;
    }

    // 2. Slim 100% Solid Concrete & Steel Overpass Bridge (single opaque girder box — never shows hollow interior when passing underneath!)
    if (prop.kind === 'overpass_bridge') {
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 1.5;
      const deckBotY = GameConfig.OVERPASS_BRIDGE_BOTTOM_Y;
      const deckTopY = GameConfig.OVERPASS_BRIDGE_TOP_Y;
      const camBelowDeck = cam.camHeight < deckBotY - 0.04;

      // Single 100% solid concrete girder box (automatically clips cleanly against nearPlaneZ and paints opaque bottom/top/front faces)
      this.drawShadedBox(
        ctx,
        -halfSpan,
        halfSpan,
        deckBotY,
        deckTopY,
        prop.z,
        zFar,
        CONCRETE_BRIDGE_RGB,
        cam,
        theme,
        fog,
        this.box,
        0.52
      );

      // Solid dark steel-concrete soffit seal strictly when camera is below the bridge (never bleeds through top or inside!)
      if (camBelowDeck && zFar > nearPlaneZ) {
        const soffitCol = blendHexOrRgbWithFog({ r: 28, g: 35, b: 52 }, theme.fogColor, fog);
        this.fillClippedQuad3D(
          ctx,
          -halfSpan, deckBotY, prop.z,
          halfSpan, deckBotY, prop.z,
          halfSpan, deckBotY, zFar,
          -halfSpan, deckBotY, zFar,
          cam,
          soffitCol,
          `rgba(10, 15, 28, ${(0.52 * (1 - fog)).toFixed(2)})`,
          1.4
        );
      }

      // Front bridge architectural details strictly when front fascia is in front of nearPlaneZ (paints ON TOP of front face only)
      if (prop.z >= nearPlaneZ && fog < 0.8) {
        const [nBL, nBR, , nTL] = this.box;
        const w = nBR.x - nBL.x;
        const h = nBL.y - nTL.y;
        if (w > 28 && h > 8) {
          ctx.save();

          // Crisp concrete/winter snow top coping trim along upper fascia edge
          const topTrimH = Math.max(2.5, h * 0.14);
          const copingRGB: RGB =
            this.activeSnowIntensity > 0.25 ? { r: 238, g: 248, b: 255 } : { r: 172, g: 184, b: 202 };
          ctx.fillStyle = blendHexOrRgbWithFog(copingRGB, theme.fogColor, fog);
          ctx.fillRect(nBL.x, nTL.y, w, topTrimH);

          // Solid dark steel bottom I-beam flange sealing lower edge
          const flangeH = Math.max(2.5, h * 0.15);
          ctx.fillStyle = shadeFaceRGB(STEEL_DARK_RGB, 'front', theme, fog);
          ctx.fillRect(nBL.x, nBL.y - flangeH, w, flangeH);

          // Vertical concrete panel seam lines across bridge fascia
          ctx.strokeStyle = `rgba(15, 23, 42, ${(0.34 * (1 - fog)).toFixed(2)})`;
          ctx.lineWidth = Math.max(1, nBL.scale * 0.016);
          for (let p = 1; p < 6; p++) {
            const px = nBL.x + (w * p) / 6;
            ctx.beginPath();
            ctx.moveTo(px, nTL.y + topTrimH);
            ctx.lineTo(px, nBL.y - flangeH);
            ctx.stroke();
          }

          // High-visibility yellow/black clearance caution band right above bottom flange
          const stripeH = Math.max(2.5, h * 0.14);
          const sy = nBL.y - flangeH - stripeH;
          ctx.fillStyle = blendHexOrRgbWithFog({ r: 250, g: 204, b: 21 }, theme.fogColor, fog);
          ctx.fillRect(nBL.x, sy, w, stripeH);
          ctx.fillStyle = `rgba(15, 23, 42, ${(0.85 * (1 - fog)).toFixed(2)})`;
          const step = w / 12;
          for (let i = 0; i < 12; i += 2) {
            ctx.fillRect(nBL.x + i * step, sy, step * 0.55, stripeH);
          }

          // Compact steel "METRO BRIDGE" sign centered cleanly on slim fascia
          if (h > 18) {
            const pW = w * 0.38;
            const pH = h * 0.38;
            const pX = nBL.x + (w - pW) * 0.5;
            const pY = nTL.y + topTrimH + (sy - (nTL.y + topTrimH) - pH) * 0.5;
            ctx.fillStyle = '#0F172A';
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = Math.max(1.2, nBL.scale * 0.016);
            ctx.fillRect(pX, pY, pW, pH);
            ctx.strokeRect(pX, pY, pW, pH);
            ctx.fillStyle = '#38BDF8';
            ctx.font = `900 ${Math.max(8, Math.min(16, Math.round(pH * 0.54)))}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('METRO BRIDGE', nBL.x + w * 0.5, pY + pH * 0.54);
          }
          ctx.restore();
        }
      }
      return;
    }

    // 3. Heavy Solid Vaulted Metro Tunnel Ceiling & Tall Concrete Portal Headwall
    if (prop.kind === 'metro_tunnel') {
      const halfSpan = GameConfig.TRACK_HALF_WIDTH + 2.75;
      const roofBotY = 5.75;
      const roofTopY = 8.4;
      const camBelowTunnel = cam.camHeight < roofBotY - 0.04;

      // Solid dark charcoal concrete vaulted ceiling spanning entire tunnel length
      if (camBelowTunnel) {
        const tunnelCeilCol = blendHexOrRgbWithFog({ r: 20, g: 26, b: 42 }, theme.fogColor, fog);
        this.fillClippedQuad3D(
          ctx,
          -halfSpan, roofBotY, prop.z,
          halfSpan, roofBotY, prop.z,
          halfSpan, roofBotY, zFar,
          -halfSpan, roofBotY, zFar,
          cam,
          tunnelCeilCol
        );
      }

      // Massive solid concrete tunnel roof & portal headwall block
      this.drawShadedBox(
        ctx,
        -halfSpan,
        halfSpan,
        roofBotY,
        roofTopY,
        prop.z,
        zFar,
        TUNNEL_WALL_RGB,
        cam,
        theme,
        fog,
        this.box,
        0.54
      );

      // Glowing overhead fluorescent neon strips lined down the tunnel ceiling (only when camera is below roof)
      if (camBelowTunnel) {
        const lightRGB: RGB =
          theme.starAlpha > 0.35 ? { r: 56, g: 189, b: 248 } : { r: 254, g: 240, b: 138 };
        const lightFill = blendHexOrRgbWithFog(lightRGB, theme.fogColor, fog * 0.55);
        for (let li = 0; li < 4; li++) {
          const lz0 = prop.z + 2.2 + li * 4.8;
          const lz1 = lz0 + 2.1;
          if (lz1 <= nearPlaneZ) continue;
          this.fillClippedQuad3D(
            ctx,
            -1.6, roofBotY - 0.04, lz0,
            1.6, roofBotY - 0.04, lz0,
            1.6, roofBotY - 0.04, lz1,
            -1.6, roofBotY - 0.04, lz1,
            cam,
            lightFill
          );
        }
      }

      if (prop.z >= nearPlaneZ && fog < 0.8) {
        const [nBL, nBR, , nTL] = this.box;
        const w = nBR.x - nBL.x;
        const h = nBL.y - nTL.y;
        if (w > 34 && h > 12) {
          ctx.save();
          ctx.fillStyle = blendHexOrRgbWithFog({ r: 56, g: 189, b: 248 }, theme.fogColor, fog);
          ctx.fillRect(nBL.x, nBL.y - Math.max(3, h * 0.1), w, Math.max(3, h * 0.1));

          if (h > 20) {
            const signW = w * 0.34;
            const signH = h * 0.36;
            const signX = nBL.x + (w - signW) * 0.5;
            const signY = nTL.y + h * 0.32;
            ctx.fillStyle = '#090D1A';
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = Math.max(1.4, nBL.scale * 0.02);
            ctx.fillRect(signX, signY, signW, signH);
            ctx.strokeRect(signX, signY, signW, signH);
            ctx.fillStyle = '#FACC15';
            ctx.font = `900 ${Math.max(8, Math.min(20, Math.round(signH * 0.56)))}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('METRO TUNNEL', nBL.x + w * 0.5, signY + signH * 0.54);
          }
          ctx.restore();
        }
      }
      void nowSec;
    }
  }

  private drawObstacle(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    obs: Obstacle,
    nowSec: number
  ): void {
    // Keep trains & track obstacles rich, solid, and colorful all the way down the track
    // (cap atmospheric fog washout at 0.30 so distant trains NEVER fade into ghostly white-white).
    const fog = Math.min(0.3, computeFogFactor(obs.z) * 0.32);
    const cx = GameConfig.LANE_WORLD_X[obs.lane];

    ctx.save();
    if (obs.kind === 'hurdle') {
      this.drawHurdle3D(ctx, cam, theme, obs, cx, fog);
    } else if (obs.kind === 'beam') {
      this.drawOverheadBeam3D(ctx, cam, theme, obs, cx, fog, nowSec);
    } else if (obs.kind === 'ramp_wagon') {
      this.drawRampWagon3D(ctx, cam, theme, obs, cx, fog);
    } else if (obs.kind === 'wagon') {
      this.drawTrainCar3D(ctx, cam, theme, obs, cx, false, fog, nowSec);
    } else {
      this.drawTrainCar3D(ctx, cam, theme, obs, cx, true, fog, nowSec);
    }
    ctx.restore();
  }

  /**
   * True 3D Half-Open Climbable Ramp Train (`ramp_wagon`):
   * Slopes smoothly from ground at `obs.z` up to full train roof height (`obs.height`)
   * at `obs.z + GameConfig.RAMP_SLOPE_LENGTH`, followed by a solid flat rooftop deck to `obs.z + obs.length`.
   */
  private drawRampWagon3D(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    obs: Obstacle,
    cx: number,
    fog: number
  ): void {
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const halfW = 0.82;
    const zNear = obs.z;
    const zSlopeEnd = obs.z + GameConfig.RAMP_SLOPE_LENGTH;
    const zFar = obs.z + obs.length;
    if (zFar <= nearPlaneZ) return;

    const h = obs.height;
    const baseRGB = WAGON_BASE_RGB[obs.colorIndex % WAGON_BASE_RGB.length];
    const stripeHex = GameConfig.WAGON_COLORS[obs.colorIndex % GameConfig.WAGON_COLORS.length].stripe;
    const stripeRGB = hexToRGB(stripeHex);

    // Contact shadow under full ramp + rear train deck
    this.fillClippedQuad3D(
      ctx,
      cx - halfW - 0.14, 0, zFar,
      cx + halfW + 0.14, 0, zFar,
      cx + halfW + 0.14, 0, zNear - 0.12,
      cx - halfW - 0.14, 0, zNear - 0.12,
      cam,
      `rgba(6, 10, 22, ${(0.45 * (1 - fog)).toFixed(2)})`
    );

    // 1. Rear solid flat-roof train section (zSlopeEnd .. zFar)
    if (zFar > nearPlaneZ) {
      this.drawShadedBox(
        ctx,
        cx - halfW,
        cx + halfW,
        0.14,
        h,
        zSlopeEnd,
        zFar,
        baseRGB,
        cam,
        theme,
        fog,
        this.box,
        0.52
      );
      if (h < cam.camHeight) {
        this.fillClippedQuad3D(
          ctx,
          cx - 0.24, h + 0.02, zFar - 0.2,
          cx + 0.24, h + 0.02, zFar - 0.2,
          cx + 0.24, h + 0.02, zSlopeEnd + 0.1,
          cx - 0.24, h + 0.02, zSlopeEnd + 0.1,
          cam,
          shadeFaceRGB(AC_UNIT_RGB, 'top', theme, fog)
        );
      }
    }

    // 2. Sloped outer side wedge walls (curve-exact visible side facing camera)
    const sideStroke = `rgba(10, 15, 30, ${(0.52 * (1 - fog)).toFixed(2)})`;
    const sideCol = shadeFaceRGB(baseRGB, 'side', theme, fog);
    const slopeFaces = getVisibleBoxFaces(cx - halfW, cx + halfW, 0.14, h, zNear, zSlopeEnd, cam, NEAR_PLANE_DEPTH);
    if (slopeFaces.rightSide) {
      this.fillClippedQuad3D(
        ctx,
        cx + halfW, 0.14, zNear,
        cx + halfW, 0.28, zNear,
        cx + halfW, h, zSlopeEnd,
        cx + halfW, 0.14, zSlopeEnd,
        cam,
        sideCol,
        sideStroke,
        1.6
      );
    } else if (slopeFaces.leftSide) {
      this.fillClippedQuad3D(
        ctx,
        cx - halfW, 0.14, zNear,
        cx - halfW, 0.28, zNear,
        cx - halfW, h, zSlopeEnd,
        cx - halfW, 0.14, zSlopeEnd,
        cam,
        sideCol,
        sideStroke,
        1.6
      );
    }

    // 3. Main climbable sloped ramp deck (y: 0.12 at zNear -> h at zSlopeEnd)
    this.fillClippedQuad3D(
      ctx,
      cx - halfW, h, zSlopeEnd,
      cx + halfW, h, zSlopeEnd,
      cx + halfW, 0.12, zNear,
      cx - halfW, 0.12, zNear,
      cam,
      shadeFaceRGB(RAMP_DECK_RGB, 'top', theme, fog),
      sideStroke,
      1.6
    );

    // High-visibility safety side trim rails along the ramp edges
    const trimCol = blendHexOrRgbWithFog(RAMP_TRIM_RGB, theme.fogColor, fog);
    for (const side of [-1, 1] as const) {
      const rx0 = side < 0 ? cx - halfW : cx + halfW - 0.14;
      const rx1 = rx0 + 0.14;
      this.fillClippedQuad3D(
        ctx,
        rx0, h + 0.02, zSlopeEnd,
        rx1, h + 0.02, zSlopeEnd,
        rx1, 0.14, zNear,
        rx0, 0.14, zNear,
        cam,
        trimCol
      );
    }

    // Guiding climb chevron stripes across the ramp deck so players immediately know they can run up it
    const chevronCol = blendHexOrRgbWithFog(stripeRGB, theme.fogColor, fog);
    for (let i = 0; i < 3; i++) {
      const t0 = 0.18 + i * 0.26;
      const t1 = t0 + 0.11;
      const cz0 = zNear + GameConfig.RAMP_SLOPE_LENGTH * t0;
      const cz1 = zNear + GameConfig.RAMP_SLOPE_LENGTH * t1;
      if (cz1 <= nearPlaneZ) continue;
      const cy0 = 0.12 + (h - 0.12) * t0 + 0.03;
      const cy1 = 0.12 + (h - 0.12) * t1 + 0.03;
      this.fillClippedQuad3D(
        ctx,
        cx - halfW * 0.56, cy1, cz1,
        cx + halfW * 0.56, cy1, cz1,
        cx + halfW * 0.56, cy0, cz0,
        cx - halfW * 0.56, cy0, cz0,
        cam,
        chevronCol
      );
    }
  }

  /**
   * True 3D Hurdle matching exact hitbox (halfW=0.78, height=0.9, length=0.85).
   */
  private drawHurdle3D(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    obs: Obstacle,
    cx: number,
    fog: number
  ): void {
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const halfW = 0.78;
    const zNear = obs.z;
    const zFar = obs.z + obs.length;
    if (zFar <= nearPlaneZ) return;

    // Ground contact shadow matching full 3D footprint (near-plane clipped!)
    this.fillClippedQuad3D(
      ctx,
      cx - halfW - 0.08, 0, zFar + 0.12,
      cx + halfW + 0.08, 0, zFar + 0.12,
      cx + halfW + 0.08, 0, zNear - 0.08,
      cx - halfW - 0.08, 0, zNear - 0.08,
      cam,
      `rgba(8, 12, 24, ${(0.38 * (1 - fog)).toFixed(2)})`
    );

    // Two true 3D steel side leg boxes
    const legW = 0.16;
    this.drawShadedBox(ctx, cx - halfW, cx - halfW + legW, 0, obs.height * 0.95, zNear, zFar, STEEL_DARK_RGB, cam, theme, fog, this.subBox, 0.48);
    this.drawShadedBox(ctx, cx + halfW - legW, cx + halfW, 0, obs.height * 0.95, zNear, zFar, STEEL_DARK_RGB, cam, theme, fog, this.subBox, 0.48);

    // True 3D extruded orange barrier board box (y: 0.36..0.90)
    const ok = this.drawShadedBox(
      ctx,
      cx - halfW,
      cx + halfW,
      obs.height * 0.4,
      obs.height,
      zNear,
      zFar,
      HURDLE_ORANGE_RGB,
      cam,
      theme,
      fog,
      this.box,
      0.55
    );
    if (!ok) return;

    // High-contrast diagonal white caution stripes clipped cleanly onto the 3D front face
    const [nBL, nBR, , nTL] = this.box;
    const w = nBR.x - nBL.x;
    const h = nBL.y - nTL.y;
    if (
      w > 8 &&
      h > 4 &&
      zNear >= nearPlaneZ &&
      nBR.x >= -16 &&
      nTL.x <= cam.width + 16 &&
      nBL.y >= -16 &&
      nTL.y <= cam.height + 16
    ) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(nTL.x, nTL.y, w, h);
      ctx.clip();
      ctx.fillStyle = blendHexOrRgbWithFog({ r: 255, g: 247, b: 237 }, theme.fogColor, fog);
      const stripes = 4;
      const step = w / stripes;
      for (let i = 0; i < stripes; i++) {
        const sx = nTL.x + i * step;
        ctx.beginPath();
        ctx.moveTo(sx, nTL.y);
        ctx.lineTo(sx + step * 0.46, nTL.y);
        ctx.lineTo(sx + step * 0.16, nTL.y + h);
        ctx.lineTo(sx - step * 0.3, nTL.y + h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      ctx.strokeStyle = `rgba(15, 23, 42, ${(0.62 * (1 - fog)).toFixed(2)})`;
      ctx.lineWidth = Math.min(3.2, Math.max(1.2, nBL.scale * 0.028));
      ctx.strokeRect(nTL.x, nTL.y, w, h);
    }
  }

  /**
   * True 3D Overhead Beam / Signal Gantry matching exact hitbox
   * (halfW=0.78, open slide clearance 0..1.2, beam 1.2..2.6, length=0.9).
   */
  private drawOverheadBeam3D(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    obs: Obstacle,
    cx: number,
    fog: number,
    nowSec: number
  ): void {
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const halfW = 0.78;
    const zNear = obs.z;
    const zFar = obs.z + obs.length;
    if (zFar <= nearPlaneZ) return;
    const postW = 0.17;

    // Ground contact shadow bar under gantry (near-plane clipped!)
    this.fillClippedQuad3D(
      ctx,
      cx - halfW - 0.08, 0, zFar + 0.12,
      cx + halfW + 0.08, 0, zFar + 0.12,
      cx + halfW + 0.08, 0, zNear - 0.08,
      cx - halfW - 0.08, 0, zNear - 0.08,
      cam,
      `rgba(8, 12, 24, ${(0.28 * (1 - fog)).toFixed(2)})`
    );

    // Two true 3D steel side pillars spanning 0..obs.height (clear open gap underneath!)
    this.drawShadedBox(ctx, cx - halfW, cx - halfW + postW, 0, obs.height, zNear, zFar, STEEL_DARK_RGB, cam, theme, fog, this.subBox, 0.5);
    this.drawShadedBox(ctx, cx + halfW - postW, cx + halfW, 0, obs.height, zNear, zFar, STEEL_DARK_RGB, cam, theme, fog, this.subBox, 0.5);

    // True 3D overhead caution beam box spanning exact y: obs.bottomY (1.2) .. obs.height (2.6)
    const ok = this.drawShadedBox(
      ctx,
      cx - halfW - 0.04,
      cx + halfW + 0.04,
      obs.bottomY,
      obs.height,
      zNear,
      zFar,
      BEAM_YELLOW_RGB,
      cam,
      theme,
      fog,
      this.box,
      0.55
    );
    if (!ok) return;

    const [nBL, nBR, , nTL] = this.box;
    const w = nBR.x - nBL.x;
    const h = nBL.y - nTL.y;
    if (
      w > 10 &&
      h > 6 &&
      zNear >= nearPlaneZ &&
      nBR.x >= -16 &&
      nTL.x <= cam.width + 16 &&
      nBL.y >= -16 &&
      nTL.y <= cam.height + 16
    ) {
      // Dark caution chevrons along lower edge of overhead beam
      const stripH = h * 0.34;
      const stripY = nBL.y - stripH;
      ctx.save();
      ctx.beginPath();
      ctx.rect(nTL.x, stripY, w, stripH);
      ctx.clip();
      ctx.fillStyle = blendHexOrRgbWithFog({ r: 24, g: 32, b: 48 }, theme.fogColor, fog);
      const count = 5;
      const stepW = w / count;
      for (let i = 0; i < count; i++) {
        const sx = nTL.x + i * stepW;
        ctx.beginPath();
        ctx.moveTo(sx, stripY);
        ctx.lineTo(sx + stepW * 0.5, stripY);
        ctx.lineTo(sx + stepW * 0.2, nBL.y);
        ctx.lineTo(sx - stepW * 0.3, nBL.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Blinking railway warning signal lights with subtle glow
      const blinkA = Math.sin(nowSec * 9.5) > 0;
      const lightR = Math.min(28, Math.max(2.2, h * 0.16));
      const ly = nTL.y + h * 0.34;
      const lights = [
        { x: nTL.x + w * 0.28, lit: blinkA },
        { x: nTL.x + w * 0.72, lit: !blinkA },
      ];
      for (const l of lights) {
        if (l.lit && this.quality !== 'low') {
          this.drawGlowSprite(ctx, this.glowRed, l.x, ly, lightR * 3.2, 0.85 * (1 - fog));
        }
        ctx.fillStyle = l.lit ? '#EF4444' : '#7F1D1D';
        ctx.beginPath();
        ctx.arc(l.x, ly, lightR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = Math.min(3, Math.max(1, nBL.scale * 0.02));
        ctx.stroke();
      }
    }
  }

  /**
   * True 3D Train Wagon & Oncoming Express Train matching exact hitbox
   * (halfW=0.82, height=3.2/3.3, length=10/13).
   * Features 8-corner 3D body with true near-plane polygon clipping (`depth >= 0.1`),
   * roof strip & 3D AC boxes, world-locked doors & lit night windows,
   * front racing stripes, protruding 3D bumper, and oncoming headlight beams.
   */
  private drawTrainCar3D(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    obs: Obstacle,
    cx: number,
    isOncoming: boolean,
    fog: number,
    nowSec: number
  ): void {
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
    const halfW = 0.82;
    const zFar = obs.z + obs.length;
    if (zFar <= nearPlaneZ) return;

    const h = obs.height;
    const baseRGB = isOncoming
      ? ONCOMING_BASE_RGB
      : WAGON_BASE_RGB[obs.colorIndex % WAGON_BASE_RGB.length];
    const stripeHex = isOncoming
      ? '#F43F5E'
      : GameConfig.WAGON_COLORS[obs.colorIndex % GameConfig.WAGON_COLORS.length].stripe;
    const stripeRGB = hexToRGB(stripeHex);

    // Oncoming express train projected headlight cones on the track ahead of the train (near-plane clipped!)
    if (isOncoming && obs.z > nearPlaneZ && fog < 0.85) {
      const beamLen = 16;
      const beamEndZ = obs.z - beamLen;
      const baseBeamAlpha = (0.34 + theme.starAlpha * 0.24) * (1 - fog);
      this.fillClippedQuad3D(
        ctx,
        cx - 0.52, 0.06, obs.z,
        cx + 0.52, 0.06, obs.z,
        cx + 1.05, 0.06, beamEndZ,
        cx - 1.05, 0.06, beamEndZ,
        cam,
        `rgba(254, 240, 138, ${(baseBeamAlpha * 0.55).toFixed(2)})`
      );
    }

    // Soft contact shadow directly underneath the full 3D train footprint (near-plane clipped!)
    const segCount = obs.length >= 6 && Math.abs(cam.worldCurveX) > 0.00005 ? 3 : 1;
    const segLen = obs.length / segCount;

    // Ground contact shadow (segmented on curves so it hugs the curved rails seamlessly)
    const shadowFill = `rgba(6, 10, 22, ${(0.48 * (1 - fog)).toFixed(2)})`;
    for (let s = segCount - 1; s >= 0; s--) {
      const sz0 = s === 0 ? obs.z - 0.12 : obs.z + s * segLen;
      const sz1 = obs.z + (s + 1) * segLen;
      if (sz1 <= nearPlaneZ) continue;
      this.fillClippedQuad3D(
        ctx,
        cx - halfW - 0.14, 0, sz1,
        cx + halfW + 0.14, 0, sz1,
        cx + halfW + 0.14, 0, sz0,
        cx - halfW - 0.14, 0, sz0,
        cam,
        shadowFill
      );
    }

    // 1. Main 3D train car body — segmented back-to-front on curves so side walls & roof follow
    // the exact track curve with zero chord gaps, zero missing sides, and crisp outer framing.
    if (!this.projectBox(cx - halfW, cx + halfW, 0.14, h, obs.z, zFar, cam, this.box)) return;

    const [nBL, nBR, , nTL] = this.box;
    const strokeCol = `rgba(10, 15, 30, ${(0.56 * (1 - fog)).toFixed(2)})`;
    const strokeW = Math.min(3.2, Math.max(1, nBL.scale * 0.024));
    const sideFill = shadeFaceRGB(baseRGB, 'side', theme, fog);
    const topFill = shadeFaceRGB(baseRGB, 'top', theme, fog);

    for (let s = segCount - 1; s >= 0; s--) {
      const sz0 = obs.z + s * segLen;
      // Tiny 0.04m overlap between interior curved slices eliminates subpixel seam hairlines
      const sz1 = s < segCount - 1 ? obs.z + (s + 1) * segLen + 0.04 : zFar;
      if (sz1 <= nearPlaneZ) continue;
      const segFaces = getVisibleBoxFaces(cx - halfW, cx + halfW, 0.14, h, sz0, sz1, cam, NEAR_PLANE_DEPTH);
      if (!segFaces.anyVisible) continue;

      const edgeStroke = segCount === 1 ? strokeCol : sideFill;
      const edgeW = segCount === 1 ? strokeW : 0.9;

      if (segFaces.rightSide) {
        this.fillClippedQuad3D(
          ctx,
          cx + halfW, 0.14, sz0,
          cx + halfW, h, sz0,
          cx + halfW, h, sz1,
          cx + halfW, 0.14, sz1,
          cam,
          sideFill,
          edgeStroke,
          edgeW
        );
      } else if (segFaces.leftSide) {
        this.fillClippedQuad3D(
          ctx,
          cx - halfW, 0.14, sz0,
          cx - halfW, h, sz0,
          cx - halfW, h, sz1,
          cx - halfW, 0.14, sz1,
          cam,
          sideFill,
          edgeStroke,
          edgeW
        );
      }

      if (segFaces.top) {
        this.fillClippedQuad3D(
          ctx,
          cx - halfW, h, sz1,
          cx + halfW, h, sz1,
          cx + halfW, h, sz0,
          cx - halfW, h, sz0,
          cam,
          topFill,
          segCount === 1 ? strokeCol : topFill,
          segCount === 1 ? strokeW : 0.9
        );
      }
    }

    // 2. Roof central metallic strip + subtle snow frost dusting (in Winter) + 3D rooftop AC unit boxes
    if (h < cam.camHeight) {
      const snowDustFill = `rgba(235, 246, 255, ${(0.34 * (1 - fog)).toFixed(2)})`;
      const roofStripFill = shadeFaceRGB(AC_UNIT_RGB, 'top', theme, fog);
      for (let s = segCount - 1; s >= 0; s--) {
        const sz0 = s === 0 ? obs.z + 0.18 : obs.z + s * segLen;
        const sz1 = s === segCount - 1 ? zFar - 0.18 : obs.z + (s + 1) * segLen + 0.04;
        if (sz1 <= nearPlaneZ) continue;
        if (this.activeSnowIntensity > 0.25) {
          this.fillClippedQuad3D(
            ctx,
            cx - halfW + 0.08, h + 0.025, sz1,
            cx + halfW - 0.08, h + 0.025, sz1,
            cx + halfW - 0.08, h + 0.025, sz0,
            cx - halfW + 0.08, h + 0.025, sz0,
            cam,
            snowDustFill
          );
        }
        this.fillClippedQuad3D(
          ctx,
          cx - 0.24, h + 0.03, sz1,
          cx + 0.24, h + 0.03, sz1,
          cx + 0.24, h + 0.03, sz0,
          cx - 0.24, h + 0.03, sz0,
          cam,
          roofStripFill
        );
      }

      // Two 3D rooftop AC / ventilation boxes (each clipped cleanly against near plane)
      if (this.quality !== 'low' && fog < 0.72) {
        const ac1Z = obs.z + obs.length * 0.24;
        const ac2Z = obs.z + obs.length * 0.64;
        if (ac1Z + 1.6 > nearPlaneZ) {
          this.drawShadedBox(ctx, cx - 0.42, cx + 0.42, h, h + 0.24, ac1Z, ac1Z + 1.6, AC_UNIT_RGB, cam, theme, fog, this.subBox, 0.35);
        }
        if (ac2Z + 1.6 > nearPlaneZ) {
          this.drawShadedBox(ctx, cx - 0.42, cx + 0.42, h, h + 0.24, ac2Z, ac2Z + 1.6, AC_UNIT_RGB, cam, theme, fog, this.subBox, 0.35);
        }
      }
    }

    // 3. Detailed track-facing side wall anchored in true 3D world space (curve-exact side per Z slice!)
    this.drawTrainSideDetails3D(
      ctx,
      cx,
      halfW,
      0.14,
      h,
      obs.z,
      zFar,
      stripeRGB,
      obs.colorIndex,
      !isOncoming,
      cam,
      theme,
      fog
    );

    // 3b. Solid front face of the train car drawn AFTER side walls & side details so it cleanly caps the nose
    if (obs.z >= nearPlaneZ) {
      const frontBase = shadeFaceRGB(baseRGB, 'front', theme, fog);
      let frontFill: string | CanvasGradient = frontBase;
      const fhFront = nBL.y - nTL.y;
      if (this.quality === 'high' && fhFront > 48 && fog < 0.45) {
        const grad = ctx.createLinearGradient(0, nTL.y, 0, nBL.y);
        grad.addColorStop(0, frontBase);
        grad.addColorStop(1, sideFill);
        frontFill = grad;
      }
      this.fillClippedQuad3D(
        ctx,
        cx - halfW, 0.14, obs.z,
        cx + halfW, 0.14, obs.z,
        cx + halfW, h, obs.z,
        cx - halfW, h, obs.z,
        cam,
        frontFill,
        strokeCol,
        strokeW
      );
    }

    // 4. Front face details (only when front face is in front of near plane AND overlaps viewport)
    if (
      obs.z >= nearPlaneZ &&
      nBR.x >= -16 &&
      nTL.x <= cam.width + 16 &&
      nBL.y >= -16 &&
      nTL.y <= cam.height + 16
    ) {
      const fw = nBR.x - nBL.x;
      const fh = nBL.y - nTL.y;

      // Bold racing stripe across front
      ctx.fillStyle = blendHexOrRgbWithFog(stripeRGB, theme.fogColor, fog);
      ctx.fillRect(nTL.x, nTL.y + fh * 0.56, fw, fh * 0.11);

      // Dark metal under-skirt
      ctx.fillStyle = shadeFaceRGB(BUMPER_RGB, 'side', theme, fog);
      ctx.fillRect(nTL.x, nBL.y - fh * 0.14, fw, fh * 0.14);

      // Recessed cab windshield (warmly lit interior tint at night)
      const winPad = fw * 0.12;
      const winW = fw - winPad * 2;
      const winH = fh * 0.32;
      const winX = nTL.x + winPad;
      const winY = nTL.y + fh * 0.16;

      const glassBase = isOncoming
        ? { r: 14, g: 165, b: 233 }
        : theme.starAlpha > 0.35
          ? lerpRGB({ r: 30, g: 41, b: 59 }, theme.windowLit, 0.42)
          : { r: 24, g: 36, b: 56 };
      ctx.fillStyle = blendHexOrRgbWithFog(glassBase, theme.fogColor, fog);
      ctx.fillRect(winX, winY, winW, winH);

      // Diagonal glass glare streak
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.28 * (1 - fog)).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(winX + winW * 0.1, winY);
      ctx.lineTo(winX + winW * 0.34, winY);
      ctx.lineTo(winX + winW * 0.14, winY + winH);
      ctx.lineTo(winX, winY + winH);
      ctx.closePath();
      ctx.fill();

      // Windshield dark frame + center cab mullion
      ctx.strokeStyle = `rgba(10, 15, 30, ${(0.72 * (1 - fog)).toFixed(2)})`;
      ctx.lineWidth = Math.min(3.5, Math.max(1.2, nBL.scale * 0.028));
      ctx.strokeRect(winX, winY, winW, winH);
      ctx.beginPath();
      ctx.moveTo(winX + winW * 0.5, winY);
      ctx.lineTo(winX + winW * 0.5, winY + winH);
      ctx.stroke();

      // Destination LED sign bar above windshield
      const ledRGB = isOncoming ? { r: 244, g: 63, b: 94 } : { r: 250, g: 204, b: 21 };
      ctx.fillStyle = blendHexOrRgbWithFog(ledRGB, theme.fogColor, fog);
      ctx.fillRect(nTL.x + fw * 0.25, nTL.y + fh * 0.05, fw * 0.5, fh * 0.065);

      // Subtle center emergency front door outline below stripe
      ctx.strokeStyle = `rgba(10, 15, 30, ${(0.32 * (1 - fog)).toFixed(2)})`;
      ctx.lineWidth = Math.min(3, Math.max(1, nBL.scale * 0.02));
      ctx.strokeRect(nTL.x + fw * 0.36, nTL.y + fh * 0.5, fw * 0.28, fh * 0.36);

      // Headlights
      const lightY = nTL.y + fh * 0.76;
      const lightR = Math.min(40, Math.max(2.2, fw * 0.085));
      const pulse = isOncoming ? 0.82 + 0.18 * Math.sin(nowSec * 22) : 1;

      for (const lx of [nTL.x + fw * 0.21, nTL.x + fw * 0.79]) {
        if ((isOncoming || theme.starAlpha > 0.35) && this.quality !== 'low') {
          const glowR = lightR * (isOncoming ? 4.0 : 2.4);
          this.drawGlowSprite(
            ctx,
            this.glowWarm,
            lx,
            lightY,
            glowR,
            (isOncoming ? 0.92 : 0.55) * pulse * (1 - fog)
          );
        }
        ctx.fillStyle = isOncoming || theme.starAlpha > 0.35 ? '#FEF9C3' : '#E2E8F0';
        ctx.beginPath();
        ctx.arc(lx, lightY, lightR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = Math.min(3.2, Math.max(1, nBL.scale * 0.024));
        ctx.stroke();
      }
    }

    // True 3D protruding metallic front bumper box at the bottom nose (clipped cleanly against near plane!)
    if (fog < 0.72 && obs.z + 0.06 > nearPlaneZ) {
      this.drawShadedBox(
        ctx,
        cx - halfW * 0.88,
        cx + halfW * 0.88,
        0.08,
        0.38,
        obs.z - 0.18,
        obs.z + 0.06,
        BUMPER_RGB,
        cam,
        theme,
        fog,
        this.subBox,
        0.5
      );
    }
  }

  /**
   * Draws world-locked 3D train side details (racing stripe, double sliding doors,
   * dark-tinted or warmly lit passenger windows) clipped individually against the camera
   * near plane (`depth >= 0.1`) and strictly matched to the curve-exact visible side wall!
   */
  private drawTrainSideDetails3D(
    ctx: CanvasRenderingContext2D,
    cx: number,
    halfW: number,
    minY: number,
    maxY: number,
    zStart: number,
    zEnd: number,
    stripeRGB: RGB,
    colorIndex: number,
    hasGraffiti: boolean,
    cam: CameraParams,
    theme: ThemePalette,
    fog: number
  ): void {
    const bodyH = maxY - minY;
    const len = zEnd - zStart;
    const nearPlaneZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);

    // Helper: returns exact visible side X (`cx + halfW` or `cx - halfW`) for a curved Z span, or null if edge-on
    const getVisibleSideX = (za: number, zb: number): number | null => {
      const f = getVisibleBoxFaces(cx - halfW, cx + halfW, minY, maxY, za, zb, cam, NEAR_PLANE_DEPTH);
      if (f.rightSide) return cx + halfW;
      if (f.leftSide) return cx - halfW;
      return null;
    };

    // Side racing stripe along the body (segmented to hug curved train walls)
    const stripeBot = maxY - bodyH * 0.72;
    const stripeTop = maxY - bodyH * 0.62;
    const stripeFill = blendHexOrRgbWithFog(stripeRGB, theme.fogColor, fog);
    const segCount = len >= 6 && Math.abs(cam.worldCurveX) > 0.00005 ? 3 : 1;
    const segLen = len / segCount;
    for (let s = segCount - 1; s >= 0; s--) {
      const sz0 = zStart + s * segLen;
      const sz1 = s < segCount - 1 ? zStart + (s + 1) * segLen + 0.04 : zEnd;
      if (sz1 <= nearPlaneZ) continue;
      const sx = getVisibleSideX(sz0, sz1);
      if (sx === null) continue;
      this.fillClippedQuad3D(
        ctx,
        sx, stripeBot, sz0,
        sx, stripeTop, sz0,
        sx, stripeTop, sz1,
        sx, stripeBot, sz1,
        cam,
        stripeFill
      );
    }

    if (fog > 0.76) return;

    // Vibrant Subway Surfers Street Graffiti Art Murals along lower-mid train side panels
    if (hasGraffiti && this.quality !== 'low') {
      const pal = GRAFFITI_PALETTES[colorIndex % GRAFFITI_PALETTES.length];
      const outlineCol = `rgba(10, 15, 30, ${(0.82 * (1 - fog)).toFixed(2)})`;
      const gBot = minY + bodyH * 0.12;
      const gTop = minY + bodyH * 0.56;
      const zA = zStart + len * 0.1;
      const zB = zStart + len * 0.42;
      const zC = zStart + len * 0.56;
      const zD = zStart + len * 0.88;

      if (zB > nearPlaneZ) {
        const sx1 = getVisibleSideX(zA, zB);
        if (sx1 !== null) {
          this.fillClippedQuad3D(
            ctx,
            sx1, gBot, zA,
            sx1, gTop * 0.92, zA + 0.55,
            sx1, gTop, zB,
            sx1, gBot + 0.18, zB - 0.45,
            cam,
            blendHexOrRgbWithFog(pal[0], theme.fogColor, fog),
            outlineCol,
            1.6
          );
          this.fillClippedQuad3D(
            ctx,
            sx1, gBot + 0.24, zA + 0.55,
            sx1, gTop - 0.18, zA + 1.05,
            sx1, gTop - 0.28, zB - 0.35,
            sx1, gBot + 0.34, zB - 0.75,
            cam,
            blendHexOrRgbWithFog(pal[2], theme.fogColor, fog)
          );
        }
      }
      if (zD > nearPlaneZ) {
        const sx2 = getVisibleSideX(zC, zD);
        if (sx2 !== null) {
          this.fillClippedQuad3D(
            ctx,
            sx2, gBot + 0.1, zC,
            sx2, gTop, zC + 0.35,
            sx2, gTop - 0.12, zD,
            sx2, gBot, zD - 0.4,
            cam,
            blendHexOrRgbWithFog(pal[1], theme.fogColor, fog),
            outlineCol,
            1.6
          );
        }
      }
    }

    // Perspective side double sliding doors (2 sets along train car, world-locked & clipped)
    const doorFill = `rgba(12, 18, 34, ${(0.34 * (1 - fog)).toFixed(2)})`;
    const doorStroke = `rgba(10, 15, 30, ${(0.64 * (1 - fog)).toFixed(2)})`;
    const doorTop = maxY - bodyH * 0.16;
    const doorBot = maxY - bodyH * 0.94;
    for (let dIdx = 0; dIdx < 2; dIdx++) {
      const dt0 = dIdx === 0 ? 0.28 : 0.66;
      const dz0 = zStart + len * dt0;
      const dz1 = zStart + len * (dt0 + 0.13);
      if (dz1 <= nearPlaneZ) continue;
      const sx = getVisibleSideX(dz0, dz1);
      if (sx === null) continue;
      this.fillClippedQuad3D(
        ctx,
        sx, doorBot, dz0,
        sx, doorTop, dz0,
        sx, doorTop, dz1,
        sx, doorBot, dz1,
        cam,
        doorFill,
        doorStroke,
        1.5
      );
    }

    // Perspective passenger windows (deep dark subway tinted glass by day, warm glow at sunset/night)
    const winRGB =
      theme.starAlpha > 0.35
        ? lerpRGB({ r: 254, g: 240, b: 138 }, theme.windowLit, 0.55)
        : theme.lampGlowAlpha > 0.25
          ? { r: 245, g: 208, b: 120 }
          : { r: 24, g: 46, b: 78 };
    const winFill = blendHexOrRgbWithFog(winRGB, theme.fogColor, fog);
    const winTop = maxY - bodyH * 0.2;
    const winBot = maxY - bodyH * 0.48;
    for (let wIdx = 0; wIdx < 3; wIdx++) {
      const wt0 = wIdx === 0 ? 0.08 : wIdx === 1 ? 0.45 : 0.82;
      const wz0 = zStart + len * wt0;
      const wz1 = zStart + len * (wt0 + 0.15);
      if (wz1 <= nearPlaneZ) continue;
      const sx = getVisibleSideX(wz0, wz1);
      if (sx === null) continue;
      this.fillClippedQuad3D(
        ctx,
        sx, winBot, wz0,
        sx, winTop, wz0,
        sx, winTop, wz1,
        sx, winBot, wz1,
        cam,
        winFill,
        doorStroke,
        1.4
      );
    }
  }

  /**
   * True 3D spinning gold coin disc with visible cylindrical rim thickness,
   * metallic gold gradient, soft glow aura, and ground contact shadow.
   */
  private drawCoin(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    _theme: ThemePalette,
    coin: Coin
  ): void {
    const fog = computeFogFactor(coin.z);
    if (fog >= 0.985) return;

    projectPoint(coin.worldX, coin.worldY, coin.z, cam, this.pA);
    if (this.pA.x < -40 || this.pA.x > cam.width + 40) return;

    projectPoint(coin.worldX, 0, coin.z, cam, this.pB);

    const r = Math.max(2.6, this.pA.scale * 0.35);
    const cosSpin = Math.cos(coin.spinPhase);
    const sinSpin = Math.sin(coin.spinPhase);
    const rx = Math.max(r * 0.18, Math.abs(cosSpin) * r);
    // Visible 3D rim thickness widens when coin turns edge-on!
    const thickness = Math.max(1.2, r * 0.28 * (0.35 + 0.65 * Math.abs(sinSpin)));
    const dir = sinSpin >= 0 ? 1 : -1;

    ctx.save();
    ctx.globalAlpha = 1 - fog * 0.92;

    // Ground contact shadow
    if (coin.worldY < 4.5) {
      const shadowScale = Math.max(0.28, 1 - coin.worldY * 0.17);
      ctx.fillStyle = 'rgba(8, 12, 24, 0.3)';
      ctx.beginPath();
      ctx.ellipse(this.pB.x, this.pB.y, r * shadowScale * 0.92, r * shadowScale * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(this.pA.x, this.pA.y);

    // Soft golden glow behind coin (pre-baked radial sprite)
    if (this.quality !== 'low' && r > 5) {
      this.drawGlowSprite(ctx, this.glowWarm, 0, 0, r * 1.65, 0.45);
    }

    // 3D cylinder rim back disc + connecting edge band
    const rimOffsetX = dir * thickness;
    ctx.fillStyle = '#B45309';
    ctx.beginPath();
    ctx.ellipse(rimOffsetX, 0, rx, r, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rim bridge rectangle connecting back & front ellipses
    ctx.fillStyle = '#D97706';
    ctx.fillRect(Math.min(0, rimOffsetX), -r, thickness, r * 2);

    // Front metallic gold face with crisp specular sheen
    ctx.fillStyle = '#EAB308';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner bright metallic disc + diagonal sheen + raised vertical emblem bar
    if (rx > r * 0.3) {
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.74, r * 0.74, 0, 0, Math.PI * 2);
      ctx.fill();

      // Upper-left metallic specular highlight crescent
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.ellipse(-rx * 0.16, -r * 0.2, rx * 0.38, r * 0.28, -0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#B45309';
      ctx.fillRect(-rx * 0.13, -r * 0.34, rx * 0.26, r * 0.68);
    }

    ctx.restore();
  }

  private drawPowerUp(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    _theme: ThemePalette,
    item: PowerUpItem,
    nowSec: number
  ): void {
    const fog = computeFogFactor(item.z);
    if (fog >= 0.985) return;

    const bob = Math.sin(item.bobPhase) * 0.22;
    const wx = GameConfig.LANE_WORLD_X[item.lane];
    projectPoint(wx, item.worldY + bob, item.z, cam, this.pA);
    if (this.pA.x < -50 || this.pA.x > cam.width + 50) return;

    projectPoint(wx, 0, item.z, cam, this.pB);

    const r = Math.max(
      5.5,
      this.pA.scale *
        (item.kind === 'magnet' || item.kind === 'mystery_box' || item.kind === 'word_letter' ? 0.68 : 0.58)
    );
    const accent =
      item.kind === 'magnet'
        ? '#F43F5E'
        : item.kind === 'coin2x'
          ? '#F59E0B'
          : item.kind === 'surfer'
            ? '#06B6D4'
            : item.kind === 'super_shoes'
              ? '#22C55E'
              : item.kind === 'pogo_stick'
                ? '#84CC16'
                : item.kind === 'mystery_box'
                  ? '#C084FC'
                  : item.kind === 'word_letter'
                    ? '#FACC15'
                    : item.kind === 'shield'
                      ? '#38BDF8'
                      : item.kind === 'score2x'
                        ? '#FACC15'
                        : '#FB923C';

    ctx.save();
    ctx.globalAlpha = 1 - fog * 0.9;

    // Ground contact shadow
    ctx.fillStyle = 'rgba(8, 12, 24, 0.34)';
    ctx.beginPath();
    ctx.ellipse(this.pB.x, this.pB.y, r * 0.85, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(this.pA.x, this.pA.y);

    // Outer pulsing radial glow halo (pre-baked sprite)
    const pulse = 1 + 0.16 * Math.sin(nowSec * 8 + item.bobPhase);
    const pSprite =
      item.kind === 'magnet'
        ? this.glowRed
        : item.kind === 'shield' || item.kind === 'surfer' || item.kind === 'mystery_box'
          ? this.glowNeon
          : this.glowWarm;
    this.drawGlowSprite(
      ctx,
      pSprite,
      0,
      0,
      r * (item.kind === 'magnet' || item.kind === 'mystery_box' ? 2.25 : 1.95) * pulse,
      item.kind === 'magnet' || item.kind === 'mystery_box' ? 0.92 : 0.72
    );

    // Emblem medallion
    ctx.globalAlpha = 1 - fog * 0.9;
    ctx.fillStyle =
      item.kind === 'mystery_box'
        ? '#3B0764'
        : item.kind === 'word_letter'
          ? '#422006'
          : item.kind === 'magnet'
            ? '#1E1B4B'
            : '#0F172A';
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, r * 0.17);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Specular rim arc
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, -Math.PI * 0.82, -Math.PI * 0.35);
    ctx.stroke();

    // Distinct world-matched glyph inside medallion
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (item.kind === 'magnet') {
      // Bold glowing red-and-silver horseshoe Magnet with bright electric spark arc
      ctx.lineWidth = Math.max(2.6, r * 0.28);
      ctx.strokeStyle = '#FB7185';
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 0.45, Math.PI, 0, false);
      ctx.lineTo(r * 0.45, r * 0.36);
      ctx.moveTo(-r * 0.45, -r * 0.08);
      ctx.lineTo(-r * 0.45, r * 0.36);
      ctx.stroke();

      ctx.lineWidth = Math.max(1.8, r * 0.16);
      ctx.strokeStyle = '#F43F5E';
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 0.45, Math.PI, 0, false);
      ctx.lineTo(r * 0.45, r * 0.36);
      ctx.moveTo(-r * 0.45, -r * 0.08);
      ctx.lineTo(-r * 0.45, r * 0.36);
      ctx.stroke();

      // Bright metallic silver pole tips
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-r * 0.6, r * 0.2, r * 0.3, r * 0.24);
      ctx.fillRect(r * 0.3, r * 0.2, r * 0.3, r * 0.24);

      // Flickering golden electric spark between magnet poles
      const sparkOffset = Math.sin(nowSec * 24 + item.bobPhase) * r * 0.12;
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = Math.max(1.4, r * 0.11);
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, r * 0.32);
      ctx.lineTo(-r * 0.06, r * 0.44 + sparkOffset);
      ctx.lineTo(r * 0.1, r * 0.24 - sparkOffset);
      ctx.lineTo(r * 0.28, r * 0.32);
      ctx.stroke();
    } else if (item.kind === 'coin2x') {
      // Back & front golden coins with bold 2X emblem
      ctx.fillStyle = '#D97706';
      ctx.beginPath();
      ctx.arc(-r * 0.18, r * 0.12, r * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = Math.max(1.2, r * 0.09);
      ctx.beginPath();
      ctx.arc(r * 0.14, -r * 0.06, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#78350F';
      ctx.font = `800 ${Math.round(r * 0.62)}px "Bungee", "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2X', r * 0.14, -r * 0.03);
    } else if (item.kind === 'surfer') {
      // Angled neon cyan/magenta hoverboard with thruster lines
      ctx.save();
      ctx.rotate(-0.46);
      ctx.fillStyle = '#06B6D4';
      ctx.strokeStyle = '#E0F2FE';
      ctx.lineWidth = Math.max(1.2, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.66, -r * 0.24, r * 1.32, r * 0.48, r * 0.24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EC4899';
      ctx.beginPath();
      ctx.roundRect(-r * 0.4, -r * 0.1, r * 0.8, r * 0.2, r * 0.1);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#67E8F9';
      ctx.lineWidth = Math.max(1.3, r * 0.11);
      ctx.beginPath();
      ctx.moveTo(-r * 0.44, r * 0.46);
      ctx.lineTo(-r * 0.08, r * 0.46);
      ctx.moveTo(r * 0.1, r * 0.46);
      ctx.lineTo(r * 0.46, r * 0.46);
      ctx.stroke();
    } else if (item.kind === 'super_shoes') {
      // Bouncy golden spring coil under bright emerald sneaker
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(1.6, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, r * 0.26);
      ctx.lineTo(r * 0.32, r * 0.36);
      ctx.lineTo(-r * 0.3, r * 0.48);
      ctx.lineTo(r * 0.34, r * 0.58);
      ctx.stroke();
      ctx.fillStyle = '#22C55E';
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = Math.max(1.2, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.48, r * 0.18);
      ctx.lineTo(-r * 0.48, -r * 0.38);
      ctx.lineTo(-r * 0.08, -r * 0.38);
      ctx.lineTo(r * 0.12, -r * 0.12);
      ctx.lineTo(r * 0.52, -r * 0.02);
      ctx.lineTo(r * 0.52, r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (item.kind === 'shield') {
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.48, -r * 0.32);
      ctx.lineTo(r * 0.38, r * 0.22);
      ctx.lineTo(0, r * 0.58);
      ctx.lineTo(-r * 0.38, r * 0.22);
      ctx.lineTo(-r * 0.48, -r * 0.32);
      ctx.closePath();
      ctx.fill();
    } else if (item.kind === 'score2x') {
      ctx.fillStyle = '#FACC15';
      ctx.font = `800 ${Math.round(r * 1.05)}px "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2X', 0, r * 0.05);
    } else if (item.kind === 'pogo_stick') {
      // Bouncy neon-lime spring Pogo Stick with T-handlebar & coiled golden spring
      ctx.save();
      ctx.rotate(-0.24);
      // T-Handlebar
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(2.2, r * 0.18);
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.48);
      ctx.lineTo(r * 0.42, -r * 0.48);
      ctx.stroke();
      // Main neon-lime shaft
      ctx.strokeStyle = '#84CC16';
      ctx.lineWidth = Math.max(2.4, r * 0.2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.48);
      ctx.lineTo(0, r * 0.26);
      ctx.stroke();
      // Foot pegs
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.8, r * 0.14);
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, r * 0.12);
      ctx.lineTo(r * 0.34, r * 0.12);
      ctx.stroke();
      // Bottom golden bounce spring
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(1.6, r * 0.12);
      ctx.beginPath();
      ctx.moveTo(-r * 0.16, r * 0.26);
      ctx.lineTo(r * 0.16, r * 0.38);
      ctx.lineTo(-r * 0.16, r * 0.5);
      ctx.lineTo(0, r * 0.62);
      ctx.stroke();
      ctx.restore();
    } else if (item.kind === 'mystery_box') {
      // Glowing purple & gold Mystery Box crate with crisp "?" badge
      const bx = r * 0.56;
      ctx.fillStyle = '#7E22CE';
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(1.8, r * 0.13);
      ctx.beginPath();
      ctx.roundRect(-bx, -bx, bx * 2, bx * 2, r * 0.18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.font = `900 ${Math.round(r * 1.1)}px "Bungee", "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, r * 0.06);
    } else if (item.kind === 'word_letter') {
      // Giant glowing golden Daily Word Hunt 3D letter tile
      const ch = (item.letterChar ?? 'W').toUpperCase();
      ctx.fillStyle = '#FACC15';
      ctx.font = `900 ${Math.round(r * 1.18)}px "Bungee", "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.strokeStyle = '#78350F';
      ctx.strokeText(ch, 0, r * 0.06);
      ctx.fillText(ch, 0, r * 0.06);
    } else {
      // Twin-thruster Jetpack pickup with metallic harness & bright rocket flames
      ctx.fillStyle = '#475569';
      ctx.fillRect(-r * 0.24, -r * 0.24, r * 0.48, r * 0.28);
      ctx.fillStyle = '#FB923C';
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = Math.max(1.2, r * 0.08);
      ctx.beginPath();
      ctx.roundRect(-r * 0.48, -r * 0.46, r * 0.34, r * 0.68, r * 0.14);
      ctx.roundRect(r * 0.14, -r * 0.46, r * 0.34, r * 0.68, r * 0.14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-r * 0.42, -r * 0.28, r * 0.22, r * 0.12);
      ctx.fillRect(r * 0.2, -r * 0.28, r * 0.22, r * 0.12);
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(-r * 0.43, r * 0.22);
      ctx.lineTo(-r * 0.19, r * 0.22);
      ctx.lineTo(-r * 0.31, r * 0.68);
      ctx.moveTo(r * 0.19, r * 0.22);
      ctx.lineTo(r * 0.43, r * 0.22);
      ctx.lineTo(r * 0.31, r * 0.68);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(-r * 0.37, r * 0.22);
      ctx.lineTo(-r * 0.25, r * 0.22);
      ctx.lineTo(-r * 0.31, r * 0.5);
      ctx.moveTo(r * 0.25, r * 0.22);
      ctx.lineTo(r * 0.37, r * 0.22);
      ctx.lineTo(r * 0.31, r * 0.5);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawParticle(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    pt: Particle
  ): void {
    projectPoint(pt.worldX, pt.worldY, pt.z, cam, this.pA);
    if (this.pA.x < -30 || this.pA.x > cam.width + 30) return;

    const alpha = Math.max(0, pt.life / pt.maxLife);
    const radius = Math.max(
      1.5,
      pt.size * this.pA.scale * (pt.shape === 'ring' ? 1.85 - alpha * 0.85 : 0.42 + alpha * 0.72)
    );

    ctx.save();
    ctx.globalAlpha = alpha;
    if (pt.shape === 'ring') {
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = Math.max(1.5, radius * 0.18);
      ctx.beginPath();
      ctx.arc(this.pA.x, this.pA.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (pt.shape === 'spark') {
      ctx.fillStyle = pt.color;
      ctx.translate(this.pA.x, this.pA.y);
      ctx.rotate(pt.life * 10);
      ctx.fillRect(-radius, -radius * 0.34, radius * 2, radius * 0.68);
      ctx.fillRect(-radius * 0.34, -radius, radius * 0.68, radius * 2);
    } else {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(this.pA.x, this.pA.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    engine: GameEngine,
    selectedSkinId: string,
    nowSec: number
  ): void {
    const skin = getSkinById(selectedSkinId);
    const playerZ = engine.gameState === 'title' ? 1.15 : 0;
    const groundPt = projectPoint(engine.playerX, engine.currentSupportY, playerZ, cam);
    const playerPt = projectPoint(engine.playerX, engine.playerY, playerZ, cam);

    // Compute visual frame dt without altering engine simulation
    const dt =
      this.lastRenderSec >= 0 ? Math.max(0, Math.min(GameConfig.MAX_DT, nowSec - this.lastRenderSec)) : 0.016;
    this.lastRenderSec = nowSec;
    this.lastFrameDt = dt;

    const isIdle = engine.gameState === 'title' || engine.playPhase === 'countdown';
    const isPaused = engine.gameState === 'paused' || engine.gameState === 'gameover';

    if (isIdle && !this.wasIdle) {
      this.runnerAnimator.resetToIdle();
      this.guardFollowX = engine.playerX;
    }
    this.wasIdle = isIdle;

    const m = this.runnerMotionInput;
    m.dt = dt;
    m.speed = engine.currentSpeed;
    m.playerX = engine.playerX;
    m.playerY = engine.playerY;
    m.playerVy = engine.playerVy;
    m.supportY = engine.currentSupportY;
    m.isJumping = engine.isJumping;
    m.isSliding = engine.isSliding;
    m.slideTimer = engine.slideTimer;
    m.isSwitchingLanes = engine.isSwitchingLanes;
    m.laneStartX = engine.laneStartX;
    m.laneTargetX = engine.laneTargetX;
    m.laneSwitchElapsed = engine.laneSwitchElapsed;
    m.stumbleWobbleTimer = engine.stumbleWobbleTimer;
    m.isJetpackFlying = engine.isJetpackFlying;
    m.isSurfing = engine.surferTimer > 0 && !engine.isJetpackFlying;
    m.isIdle = isIdle;
    m.isDying = engine.playPhase === 'dying';
    m.isPaused = isPaused;

    const rig = this.runnerAnimator.update(m);

    const visualScale = 0.56;

    // Soft ambient shadow directly on support surface beneath runner (complements individual foot shadows)
    const heightAboveSupport = Math.max(0, engine.playerY - engine.currentSupportY);
    const shadowFade = Math.max(0.14, 1 - heightAboveSupport * 0.22);
    ctx.save();
    ctx.fillStyle = `rgba(8, 12, 24, ${(0.28 * shadowFade).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(
      groundPt.x,
      groundPt.y + groundPt.scale * 0.03,
      groundPt.scale * 0.44 * visualScale * shadowFade,
      groundPt.scale * 0.13 * visualScale * shadowFade,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    let pose: RunnerPose = 'run';
    let animTime = engine.runCycleDist * 1.12;
    if (isIdle) {
      pose = 'idle';
      animTime = engine.idleTime;
    } else if (engine.isJetpackFlying) {
      pose = 'jetpack';
      animTime = nowSec * 2;
    } else if (engine.stumbleWobbleTimer > 0 || engine.playPhase === 'dying') {
      pose = 'stumble';
      animTime = nowSec * 2.5;
    } else if (engine.isSliding) {
      pose = 'slide';
      animTime = nowSec;
    } else if (engine.isJumping) {
      pose = 'jump';
      animTime = nowSec;
    }

    const facingFront =
      engine.gameState === 'title' ||
      (engine.playPhase === 'countdown' && engine.countdownLabel !== 'GO!');

    drawRunnerCharacter(ctx, {
      x: playerPt.x,
      y: playerPt.y,
      scale: playerPt.scale * visualScale,
      skin,
      pose,
      animTime,
      rig,
      groundY: groundPt.y,
      squashX: engine.squashX,
      squashY: engine.squashY,
      leanAngle: 0,
      shieldActive: engine.shieldTimer > 0,
      magnetActive: engine.magnetTimer > 0,
      score2xActive: engine.score2xTimer > 0,
      coin2xActive: engine.coin2xTimer > 0,
      surferActive: engine.surferTimer > 0,
      superShoesActive: engine.superShoesTimer > 0,
      blinking: engine.invincibilityTimer > 0 && engine.gameState === 'playing' && engine.playPhase === 'running',
      hitFlash: engine.hitFlashTimer > 0,
      facingFront,
    });
  }

  private drawGuard(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    engine: GameEngine
  ): void {
    const dt = this.lastFrameDt;
    const isPaused = engine.gameState === 'paused' || engine.gameState === 'gameover';
    if (!isPaused && dt > 0) {
      // Smoothly shadow the runner's lane on the ground track
      this.guardFollowX += (engine.playerX - this.guardFollowX) * Math.min(1, dt * 7.5);
    }

    // Slight horizontal offset during Opening Chase so runner's feet & hoverboard stay framed between Inspector & K9 Dog
    const inspectorOffset =
      engine.openingChaseTimer > 0 && engine.guardTimer <= 1.2
        ? this.guardFollowX >= 0
          ? 0.24
          : -0.24
        : 0;
    const inspectorWorldX = this.guardFollowX + inspectorOffset;

    // Use TRUE ground-level 3D projection (never clamp Y up onto screen so Guard never floats or goes over top!)
    const pt = projectPoint(inspectorWorldX, 0, engine.guardVisualZ, cam);
    if (pt.y - pt.scale * 2.15 > cam.height + 8 || pt.scale <= 1) return;

    // Seamless opacity glide when entering/exiting behind camera bottom edge (zero sudden pop-in/pop-out!)
    const fadeAlpha = Math.max(0, Math.min(1, (engine.guardVisualZ - -4.15) / 1.65));
    if (fadeAlpha <= 0.01) return;

    const gm = this.guardMotionInput;
    gm.dt = dt;
    gm.speed = Math.max(GameConfig.START_SPEED * 0.85, engine.currentSpeed * (engine.guardTimer > 1.2 ? 1.05 : 0.96));
    gm.playerX = inspectorWorldX;
    gm.playerY = 0;
    gm.playerVy = 0;
    gm.supportY = 0;
    gm.isJumping = false;
    gm.isSliding = false;
    gm.isSwitchingLanes = Math.abs(engine.playerX - this.guardFollowX) > 0.18;
    gm.laneStartX = this.guardFollowX;
    gm.laneTargetX = engine.playerX;
    gm.laneSwitchElapsed = 0.05;
    gm.isIdle = engine.playPhase === 'countdown';
    gm.isPaused = isPaused;

    const guardRig = this.guardAnimator.update(gm);
    const guardVisualScale = 0.72;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;

    // Galloping K9 Police Dog sprinting eagerly on the opposite side of the lane!
    const dogSide = this.guardFollowX >= 0 ? -0.58 : 0.58;
    const dogPt = projectPoint(this.guardFollowX + dogSide, 0, engine.guardVisualZ + 0.36, cam);
    if (dogPt.scale > 1 && dogPt.y - dogPt.scale * 1.1 < cam.height + 16) {
      drawGuardDog(ctx, dogPt.x, dogPt.y, dogPt.scale * 0.84, engine.runCycleDist * 1.35);
    }

    ctx.fillStyle = 'rgba(8, 12, 24, 0.34)';
    ctx.beginPath();
    ctx.ellipse(
      pt.x,
      pt.y + pt.scale * 0.03,
      pt.scale * 0.46 * guardVisualScale,
      pt.scale * 0.14 * guardVisualScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    drawGuardCharacter(ctx, pt.x, pt.y, pt.scale * guardVisualScale, engine.runCycleDist * 1.15, guardRig);
    ctx.restore();
  }

  private drawOncomingWarnings(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    engine: GameEngine,
    nowSec: number
  ): void {
    if (engine.gameState !== 'playing' || engine.playPhase !== 'running') return;
    const flash = Math.sin(nowSec * 22) > -0.15;
    if (!flash) return;

    for (let i = 0; i < 3; i++) {
      if (!engine.warningLanes[i]) continue;
      const lane = (i - 1) as -1 | 0 | 1;
      const wx = GameConfig.LANE_WORLD_X[lane];
      projectPoint(wx, 1.85, 8.5, cam, this.pA);
      const sz = Math.max(22, Math.min(40, this.pA.scale * 0.8));

      ctx.save();
      ctx.translate(this.pA.x, Math.max(cam.horizonY + 34, this.pA.y));

      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -sz * 0.72);
      ctx.lineTo(sz * 0.68, sz * 0.48);
      ctx.lineTo(-sz * 0.68, sz * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(sz * 0.72)}px "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, sz * 0.08);

      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-sz * 0.34, sz * 0.74);
      ctx.lineTo(0, sz * 1.06);
      ctx.lineTo(sz * 0.34, sz * 0.74);
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawScreenEffects(
    ctx: CanvasRenderingContext2D,
    cam: CameraParams,
    theme: ThemePalette,
    engine: GameEngine,
    nowSec: number
  ): void {
    const { width: W, height: H, centerX, horizonY } = cam;

    // Speed lines at high speed (> 20 u/s) or Jetpack flight
    if (engine.gameState === 'playing' && engine.playPhase === 'running') {
      const speedRatio = Math.max(
        engine.isJetpackFlying ? 0.9 : 0,
        (engine.currentSpeed - 20) / (GameConfig.MAX_SPEED - 20)
      );
      if (speedRatio > 0.02) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(speedRatio * 0.38).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        const count = this.quality === 'low' ? 10 : 16;
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2 + Math.floor(nowSec * 20) * 0.14;
          const r1 = Math.min(W, H) * (0.33 + ((i * 19) % 10) * 0.015);
          const r2 = Math.max(W, H) * 0.8;
          ctx.beginPath();
          ctx.moveTo(centerX + Math.cos(angle) * r1, horizonY * 1.3 + Math.sin(angle) * r1);
          ctx.lineTo(centerX + Math.cos(angle) * r2, horizonY * 1.3 + Math.sin(angle) * r2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Floating 3D world-space jump-streak score boost callouts (+50 · 2x STREAK)
    if (engine.gameState === 'playing' || engine.gameState === 'paused') {
      for (const fc of engine.floatingCallouts) {
        if (!fc.active || fc.life <= 0) continue;
        projectPoint(fc.worldX, fc.worldY, fc.z, cam, this.pA);
        if (this.pA.scale <= 0) continue;
        const progress = 1 - fc.life / fc.maxLife;
        const alpha = progress < 0.16 ? progress / 0.16 : Math.max(0, 1 - (progress - 0.52) / 0.48);
        if (alpha <= 0.02) continue;
        const popScale = progress < 0.18 ? 0.78 + (progress / 0.18) * 0.3 : 1.08 - progress * 0.1;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(this.pA.x, this.pA.y);
        ctx.scale(popScale, popScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.font = '800 24px "Bricolage Grotesque", system-ui, sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(11, 16, 32, 0.92)';
        ctx.strokeText(fc.text, 0, -8);
        ctx.fillStyle = fc.color;
        ctx.fillText(fc.text, 0, -8);

        if (fc.subtext) {
          ctx.font = '800 12px "Bricolage Grotesque", system-ui, sans-serif';
          ctx.lineWidth = 3.5;
          ctx.strokeText(fc.subtext, 0, 12);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(fc.subtext, 0, 12);
        }
        ctx.restore();
      }
    }

    // Impact flash on crash or stumble
    if (engine.hitFlashTimer > 0) {
      const flashAlpha = Math.min(0.55, (engine.hitFlashTimer / 0.22) * 0.55);
      const isFatal = engine.playPhase === 'dying';
      ctx.fillStyle = isFatal
        ? `rgba(255, 235, 235, ${flashAlpha.toFixed(3)})`
        : `rgba(254, 215, 170, ${(flashAlpha * 0.72).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Multi-layer 3D Snowfall (automatic in New York Winter or enabled via Settings)
    if (this.activeSnowIntensity > 0.02) {
      const snowCount = this.quality === 'low' ? 42 : SNOWFLAKES.length;
      ctx.save();
      for (let i = 0; i < snowCount; i++) {
        const fl = SNOWFLAKES[i];
        const yFrac = (fl.y + nowSec * fl.speedY) % 1;
        const xBase = (fl.x + nowSec * 0.025) % 1;
        const sx = xBase * W + Math.sin(nowSec * fl.driftFreq + fl.phase) * fl.driftAmp;
        const sy = yFrac * H;
        const alpha = fl.alpha * this.activeSnowIntensity;
        ctx.fillStyle = i % 3 === 0 ? `rgba(224, 242, 254, ${alpha.toFixed(3)})` : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, fl.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Subtle atmospheric tunnel ceiling shadow while sprinting through a Metro Tunnel
    if (this.activeTunnelShade > 0.01) {
      const tunGrad = ctx.createLinearGradient(0, 0, 0, H * 0.55);
      tunGrad.addColorStop(0, `rgba(6, 10, 24, ${(this.activeTunnelShade * 1.45).toFixed(3)})`);
      tunGrad.addColorStop(1, 'rgba(6, 10, 24, 0)');
      ctx.fillStyle = tunGrad;
      ctx.fillRect(0, 0, W, H * 0.55);
    }

    // Subtle cinematic edge vignette (keeps Guard arrival/exit completely seamless with zero flashing border)
    if (this.quality !== 'low' && this.vignetteDark) {
      ctx.save();
      ctx.globalAlpha = 0.28 + theme.starAlpha * 0.18;
      ctx.drawImage(this.vignetteDark, 0, 0, W, H);
      ctx.restore();
    }
  }
}
