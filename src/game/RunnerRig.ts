import { GameConfig } from './GameConfig';

export type LocomotionState =
  | 'idle'
  | 'run'
  | 'surf'
  | 'jump'
  | 'fall'
  | 'slide'
  | 'stumble'
  | 'jetpack';

export interface Vec3Mut {
  x: number;
  y: number;
  z: number;
}

export interface FootRigOutput {
  hip: Vec3Mut;
  knee: Vec3Mut;
  ankle: Vec3Mut;
  toe: Vec3Mut;
  heel: Vec3Mut;
  /** Foot pitch in radians: + = heel strike / toe up, 0 = flat, - = toe-off / sole visible behind */
  footPitch: number;
  /** Height of sole above support surface (0 = firmly grounded) */
  groundClearance: number;
  /** 0..1 contact weight (1 = firmly planted on track) */
  stanceWeight: number;
  /** Knee bend angle in radians (0 = straight, ~1.9 = 110 deg heel kick) */
  kneeBendRad: number;
  /** Hip flexion angle in radians (- behind, + forward) */
  hipSwingRad: number;
  /** Contact shadow world offset & intensity */
  shadowX: number;
  shadowZ: number;
  shadowAlpha: number;
  shadowRadius: number;
}

export interface ArmRigOutput {
  shoulder: Vec3Mut;
  elbow: Vec3Mut;
  wrist: Vec3Mut;
  hand: Vec3Mut;
  shoulderSwingRad: number;
  elbowBendRad: number;
}

export interface SecondarySpringOutput {
  /** Cape / cloak trail angle & lateral swing */
  capeLift: number;
  capeSway: number;
  capeWavePhase: number;
  /** Hood / hair / helmet accessory delayed vertical bob & sway */
  headgearBob: number;
  headgearSway: number;
  /** Shield / hammer / thruster accessory follow-through */
  accessoryBounce: number;
  accessoryLag: number;
}

export interface RunnerRigFrame {
  state: LocomotionState;
  /** Smooth 0..1 tuck weight for slide/roll visual styling (never snaps) */
  slideBlend: number;
  /** Smooth 0..1 jetpack pose weight */
  jetpackBlend: number;
  /** Smooth 0..1 stumble intensity */
  stumbleBlend: number;
  /** Current cadence in steps per second */
  cadenceStepsPerSec: number;
  /** Current normalized run phase [0, 1) */
  runPhase: number;
  /** Body root / pelvis in runner-local 3D meters (y=0 is ground surface) */
  pelvis: Vec3Mut;
  /** Spine midpoint */
  spine: Vec3Mut;
  /** Chest / ribcage center */
  chest: Vec3Mut;
  /** Neck base */
  neck: Vec3Mut;
  /** Head center */
  head: Vec3Mut;
  /** Torso forward lean (rad, + leans forward toward +Z) */
  torsoPitch: number;
  /** Torso lateral bank (rad, + leans right toward +X) */
  torsoRoll: number;
  /** Upper torso counter-rotation yaw (rad) */
  shoulderYaw: number;
  /** Pelvis yaw (rad) */
  pelvisYaw: number;
  /** Pelvis roll (rad) */
  pelvisRoll: number;
  /** Stabilized head pitch & roll (rad) */
  headPitch: number;
  headRoll: number;
  /** Left & right legs (full 2-bone IK solved) */
  leftLeg: FootRigOutput;
  rightLeg: FootRigOutput;
  /** Left & right arms (2-bone FK with bent elbows) */
  leftArm: ArmRigOutput;
  rightArm: ArmRigOutput;
  /** Spring-damped secondary motion */
  secondary: SecondarySpringOutput;
  /** Overall animation clock for lightning/spark accents */
  clockSec: number;
}

/**
 * Proportional cartoon-athletic skeleton dimensions (in world units `u`, total height ~1.85u).
 * Legs are ~50% of total height (pelvis at 0.90u, foot sole at 0.0u), with heroically chunky
 * hands, boots, and head so silhouettes read clearly from behind-and-above.
 */
export const SKELETON = {
  TOTAL_HEIGHT: 1.85,
  HIP_HEIGHT: 0.9,
  HIP_HALF_WIDTH: 0.145,
  THIGH_LEN: 0.44,
  SHIN_LEN: 0.42,
  ANKLE_HEIGHT: 0.085,
  FOOT_LENGTH: 0.3,
  TORSO_LEN: 0.56,
  SHOULDER_HALF_WIDTH: 0.295,
  UPPER_ARM_LEN: 0.3,
  FOREARM_LEN: 0.27,
  NECK_LEN: 0.08,
  HEAD_RADIUS: 0.245,
} as const;

/** Internal flat pose channels blended smoothly across all locomotion states (zero per-frame allocs). */
interface PoseChannels {
  pelvisX: number;
  pelvisY: number;
  pelvisZ: number;
  pelvisRoll: number;
  pelvisYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  shoulderYaw: number;
  headPitch: number;
  headRoll: number;
  // Left foot IK target relative to pelvis X/ground Y/runner Z
  lFootX: number;
  lFootY: number;
  lFootZ: number;
  lFootPitch: number;
  lStance: number;
  // Right foot IK target
  rFootX: number;
  rFootY: number;
  rFootZ: number;
  rFootPitch: number;
  rStance: number;
  // Arms (pitch: + forward, - back; abduct: + outward; elbow: flexion rad ~1.57 = 90 deg)
  lShoulderPitch: number;
  lShoulderAbduct: number;
  lElbowFlex: number;
  rShoulderPitch: number;
  rShoulderAbduct: number;
  rElbowFlex: number;
  // Visual state blends
  slideBlend: number;
  jetpackBlend: number;
  stumbleBlend: number;
}

interface Spring1D {
  value: number;
  velocity: number;
}

export interface RunnerMotionInput {
  dt: number;
  speed: number;
  playerX: number;
  playerY: number;
  playerVy: number;
  supportY: number;
  isJumping: boolean;
  isSliding: boolean;
  slideTimer: number;
  isSwitchingLanes: boolean;
  laneStartX: number;
  laneTargetX: number;
  laneSwitchElapsed: number;
  stumbleWobbleTimer: number;
  isJetpackFlying: boolean;
  isSurfing?: boolean;
  isIdle: boolean;
  isDying: boolean;
  isPaused?: boolean;
}

/** 4-key-pose definition for one leg across normalized phase p in [0, 1). */
interface LegKeyframe {
  p: number;
  /** Foot forward/back position in world units (+ forward, - behind) */
  z: number;
  /** Ankle lift above grounded ankle height (0 = firmly planted on track) */
  liftY: number;
  /** Foot pitch in radians (+ heel strike, 0 flat, - toe push-off / sole up behind) */
  footPitch: number;
  /** 1 while grounded in stance, 0 in swing */
  stance: number;
}

/**
 * 4 distinct biomechanical run keyframes per side (NOT a single sine wave):
 * 0.00 Contact      -> heel strike ahead, knee ~30 deg, grounded
 * 0.18 Down         -> mid-stance weight absorption, flat foot directly under hip, lowest bob
 * 0.42 Passing/Push -> toe-off behind hip, ground-locked backward travel, toe pointed
 * 0.72 Up/High-Knee -> high rear heel kick (knee ~110 deg, sole clearly visible from behind),
 *                      swinging smoothly forward into high knee (+40 deg hip) at flight peak
 */
const RUN_LEG_KEYS: readonly LegKeyframe[] = [
  { p: 0.0, z: 0.21, liftY: 0.0, footPitch: 0.24, stance: 1.0 },
  { p: 0.18, z: 0.0, liftY: 0.0, footPitch: 0.0, stance: 1.0 },
  { p: 0.42, z: -0.22, liftY: 0.0, footPitch: -0.48, stance: 1.0 },
  { p: 0.68, z: -0.2, liftY: 0.24, footPitch: -0.82, stance: 0.0 },
  { p: 0.86, z: 0.2, liftY: 0.15, footPitch: 0.1, stance: 0.0 },
];

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function createZeroChannels(): PoseChannels {
  return {
    pelvisX: 0,
    pelvisY: SKELETON.HIP_HEIGHT,
    pelvisZ: 0,
    pelvisRoll: 0,
    pelvisYaw: 0,
    torsoPitch: 0,
    torsoRoll: 0,
    shoulderYaw: 0,
    headPitch: 0,
    headRoll: 0,
    lFootX: -SKELETON.HIP_HALF_WIDTH,
    lFootY: 0,
    lFootZ: 0,
    lFootPitch: 0,
    lStance: 1,
    rFootX: SKELETON.HIP_HALF_WIDTH,
    rFootY: 0,
    rFootZ: 0,
    rFootPitch: 0,
    rStance: 1,
    lShoulderPitch: 0,
    lShoulderAbduct: 0.12,
    lElbowFlex: 1.4,
    rShoulderPitch: 0,
    rShoulderAbduct: 0.12,
    rElbowFlex: 1.4,
    slideBlend: 0,
    jetpackBlend: 0,
    stumbleBlend: 0,
  };
}

function copyChannels(dst: PoseChannels, src: PoseChannels): void {
  dst.pelvisX = src.pelvisX;
  dst.pelvisY = src.pelvisY;
  dst.pelvisZ = src.pelvisZ;
  dst.pelvisRoll = src.pelvisRoll;
  dst.pelvisYaw = src.pelvisYaw;
  dst.torsoPitch = src.torsoPitch;
  dst.torsoRoll = src.torsoRoll;
  dst.shoulderYaw = src.shoulderYaw;
  dst.headPitch = src.headPitch;
  dst.headRoll = src.headRoll;
  dst.lFootX = src.lFootX;
  dst.lFootY = src.lFootY;
  dst.lFootZ = src.lFootZ;
  dst.lFootPitch = src.lFootPitch;
  dst.lStance = src.lStance;
  dst.rFootX = src.rFootX;
  dst.rFootY = src.rFootY;
  dst.rFootZ = src.rFootZ;
  dst.rFootPitch = src.rFootPitch;
  dst.rStance = src.rStance;
  dst.lShoulderPitch = src.lShoulderPitch;
  dst.lShoulderAbduct = src.lShoulderAbduct;
  dst.lElbowFlex = src.lElbowFlex;
  dst.rShoulderPitch = src.rShoulderPitch;
  dst.rShoulderAbduct = src.rShoulderAbduct;
  dst.rElbowFlex = src.rElbowFlex;
  dst.slideBlend = src.slideBlend;
  dst.jetpackBlend = src.jetpackBlend;
  dst.stumbleBlend = src.stumbleBlend;
}

function blendChannels(out: PoseChannels, a: PoseChannels, b: PoseChannels, t: number): void {
  const e = smoothstep(t);
  out.pelvisX = lerp(a.pelvisX, b.pelvisX, e);
  out.pelvisY = lerp(a.pelvisY, b.pelvisY, e);
  out.pelvisZ = lerp(a.pelvisZ, b.pelvisZ, e);
  out.pelvisRoll = lerp(a.pelvisRoll, b.pelvisRoll, e);
  out.pelvisYaw = lerp(a.pelvisYaw, b.pelvisYaw, e);
  out.torsoPitch = lerp(a.torsoPitch, b.torsoPitch, e);
  out.torsoRoll = lerp(a.torsoRoll, b.torsoRoll, e);
  out.shoulderYaw = lerp(a.shoulderYaw, b.shoulderYaw, e);
  out.headPitch = lerp(a.headPitch, b.headPitch, e);
  out.headRoll = lerp(a.headRoll, b.headRoll, e);
  out.lFootX = lerp(a.lFootX, b.lFootX, e);
  out.lFootY = lerp(a.lFootY, b.lFootY, e);
  out.lFootZ = lerp(a.lFootZ, b.lFootZ, e);
  out.lFootPitch = lerp(a.lFootPitch, b.lFootPitch, e);
  out.lStance = lerp(a.lStance, b.lStance, e);
  out.rFootX = lerp(a.rFootX, b.rFootX, e);
  out.rFootY = lerp(a.rFootY, b.rFootY, e);
  out.rFootZ = lerp(a.rFootZ, b.rFootZ, e);
  out.rFootPitch = lerp(a.rFootPitch, b.rFootPitch, e);
  out.rStance = lerp(a.rStance, b.rStance, e);
  out.lShoulderPitch = lerp(a.lShoulderPitch, b.lShoulderPitch, e);
  out.lShoulderAbduct = lerp(a.lShoulderAbduct, b.lShoulderAbduct, e);
  out.lElbowFlex = lerp(a.lElbowFlex, b.lElbowFlex, e);
  out.rShoulderPitch = lerp(a.rShoulderPitch, b.rShoulderPitch, e);
  out.rShoulderAbduct = lerp(a.rShoulderAbduct, b.rShoulderAbduct, e);
  out.rElbowFlex = lerp(a.rElbowFlex, b.rElbowFlex, e);
  out.slideBlend = lerp(a.slideBlend, b.slideBlend, e);
  out.jetpackBlend = lerp(a.jetpackBlend, b.jetpackBlend, e);
  out.stumbleBlend = lerp(a.stumbleBlend, b.stumbleBlend, e);
}

/**
 * Computes sprint cadence (steps/sec) smoothly matched to world speed:
 * starts at a crisp ~3.45 steps/s at START_SPEED (17.0 u/s),
 * drops cleanly during stumbles (~2.18 steps/s), and accelerates progressively
 * step-by-step up to ~7.3 steps/s as the game reaches MAX_SPEED (39.0 u/s).
 */
export function computeRunCadence(speed: number): number {
  if (speed <= 0) return 0;
  const clampedSpeed = clamp(speed, 4.0, GameConfig.MAX_SPEED * 1.15);
  const speedFactor = clampedSpeed / GameConfig.START_SPEED;
  return 3.45 * Math.pow(speedFactor, 0.9);
}

/**
 * Analytical 2-bone IK solver in the sagittal (Z, Y) plane for human legs.
 * Solves exact knee position so the knee ALWAYS bends forward (+Z) and bone lengths
 * are preserved with zero NaN and zero popping even at full extension or tight tuck.
 */
export function solveTwoBoneLegIK(
  hipX: number,
  hipY: number,
  hipZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  thighLen: number,
  shinLen: number,
  outKnee: Vec3Mut,
  outAnkle: Vec3Mut
): { hipSwingRad: number; kneeBendRad: number } {
  const dx = targetX - hipX;
  const dy = targetY - hipY;
  const dz = targetZ - hipZ;

  // 3D Euclidean distance from hip to desired ankle
  const rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const minDist = Math.abs(thighLen - shinLen) + 0.025;
  const maxDist = thighLen + shinLen - 0.006;
  const dist = clamp(rawDist, minDist, maxDist);

  // Scale target onto reachable sphere if out of reach
  let reachX = targetX;
  let reachY = targetY;
  let reachZ = targetZ;
  if (rawDist > 1e-5 && (rawDist > maxDist || rawDist < minDist)) {
    const s = dist / rawDist;
    reachX = hipX + dx * s;
    reachY = hipY + dy * s;
    reachZ = hipZ + dz * s;
  }

  outAnkle.x = reachX;
  outAnkle.y = reachY;
  outAnkle.z = reachZ;

  // Project into sagittal plane (z, y) for clean forward knee hinge while preserving lateral X
  const sDy = reachY - hipY;
  const sDz = reachZ - hipZ;
  const sDx = reachX - hipX;
  const planarSq = sDy * sDy + sDz * sDz;
  const planarDist = Math.max(0.02, Math.sqrt(planarSq));

  // Effective sagittal bone lengths accounting for lateral hip-to-ankle spread
  const lateralRatio = clamp(Math.abs(sDx) / dist, 0, 0.7);
  const lateralScale = Math.sqrt(Math.max(0.25, 1 - lateralRatio * lateralRatio));
  const l1 = thighLen * lateralScale;
  const l2 = shinLen * lateralScale;
  const clampedPlanar = clamp(planarDist, Math.abs(l1 - l2) + 0.008, l1 + l2 - 0.004);

  // Law of cosines for hip-to-knee offset angle
  const cosAlpha = clamp(
    (l1 * l1 + clampedPlanar * clampedPlanar - l2 * l2) / (2 * l1 * clampedPlanar),
    -1,
    1
  );
  const alpha = Math.acos(cosAlpha);

  // Base vector from hip to ankle in (z, y)
  const dirZ = sDz / planarDist;
  const dirY = sDy / planarDist;

  // Forward normal perpendicular to hip->ankle pointing toward +Z (knee ALWAYS bends forward!)
  let perpZ = -dirY;
  let perpY = dirZ;
  if (perpZ < 0) {
    perpZ = -perpZ;
    perpY = -perpY;
  }

  const along = l1 * Math.cos(alpha);
  const bendOut = l1 * Math.sin(alpha);

  outKnee.x = hipX + sDx * (thighLen / (thighLen + shinLen));
  outKnee.y = hipY + dirY * along + perpY * bendOut;
  outKnee.z = hipZ + dirZ * along + perpZ * bendOut;

  // Hip swing angle relative to straight down (-Y): + is knee forward (+Z), - is leg behind (-Z)
  const thighZ = outKnee.z - hipZ;
  const thighY = outKnee.y - hipY;
  const hipSwingRad = Math.atan2(thighZ, -thighY);

  // Knee flexion angle (0 = straight leg, PI = completely folded heel-to-glute)
  const cosKneeInner = clamp(
    (l1 * l1 + l2 * l2 - clampedPlanar * clampedPlanar) / (2 * l1 * l2),
    -1,
    1
  );
  const kneeBendRad = Math.PI - Math.acos(cosKneeInner);

  return { hipSwingRad, kneeBendRad };
}

/**
 * Evaluates one leg's 4-pose biomechanical run cycle at phase p in [0, 1).
 * Uses ground-locked backward velocity during stance (p in [0, 0.42]) so feet NEVER slide,
 * then lifts into an expressive high heel-kick and forward swing arc.
 */
function sampleRunLegPose(
  pRaw: number,
  strideScale: number,
  out: { z: number; liftY: number; footPitch: number; stance: number }
): void {
  const p = ((pRaw % 1) + 1) % 1;

  // Stance phase [0.00 .. 0.42]: foot firmly planted on track (liftY = 0),
  // moving linearly backward at exact track scroll velocity so it NEVER slides!
  if (p <= 0.42) {
    const u = p / 0.42; // 0 at Contact -> 1 at Toe-off
    const zContact = 0.21 * strideScale;
    const zPushOff = -0.25 * strideScale;
    out.z = lerp(zContact, zPushOff, u);
    out.liftY = 0;
    out.stance = 1;

    // Foot rolls naturally heel -> flat -> toe push-off
    if (u < 0.28) {
      // Heel strike rolling smoothly flat
      out.footPitch = lerp(0.24, 0.0, smoothstep(u / 0.28));
    } else if (u < 0.65) {
      // Flat mid-stance supporting body weight
      out.footPitch = 0.0;
    } else {
      // Heel lifts, rolling onto toe to push off into flight
      const pt = smoothstep((u - 0.65) / 0.35);
      out.footPitch = lerp(0.0, -0.48, pt);
    }
    return;
  }

  // Swing phase (0.42 .. 1.00): heel whips up behind (knee ~110 deg, sole clearly visible from behind),
  // then drives knee high forward (+40 deg hip) and extends cleanly into next Contact.
  const keys = RUN_LEG_KEYS;
  let k0 = keys[2];
  let k1 = keys[3];
  let segT = 0;

  if (p < keys[3].p) {
    k0 = keys[2];
    k1 = keys[3];
    segT = (p - k0.p) / (k1.p - k0.p);
  } else if (p < keys[4].p) {
    k0 = keys[3];
    k1 = keys[4];
    segT = (p - k0.p) / (k1.p - k0.p);
  } else {
    k0 = keys[4];
    k1 = keys[0];
    segT = (p - k0.p) / (1.0 - k0.p);
  }

  const e = smoothstep(segT);
  out.z = lerp(k0.z, k1.z, e) * strideScale;
  out.liftY = lerp(k0.liftY, k1.liftY, e) * (0.95 + 0.06 * strideScale);
  out.footPitch = lerp(k0.footPitch, k1.footPitch, e);
  out.stance = 0;
}

function createFootOutput(): FootRigOutput {
  return {
    hip: { x: 0, y: 0, z: 0 },
    knee: { x: 0, y: 0, z: 0 },
    ankle: { x: 0, y: 0, z: 0 },
    toe: { x: 0, y: 0, z: 0 },
    heel: { x: 0, y: 0, z: 0 },
    footPitch: 0,
    groundClearance: 0,
    stanceWeight: 1,
    kneeBendRad: 0.3,
    hipSwingRad: 0,
    shadowX: 0,
    shadowZ: 0,
    shadowAlpha: 0.45,
    shadowRadius: 0.17,
  };
}

function createArmOutput(): ArmRigOutput {
  return {
    shoulder: { x: 0, y: 0, z: 0 },
    elbow: { x: 0, y: 0, z: 0 },
    wrist: { x: 0, y: 0, z: 0 },
    hand: { x: 0, y: 0, z: 0 },
    shoulderSwingRad: 0,
    elbowBendRad: 1.57,
  };
}

function stepSpring(spring: Spring1D, target: number, stiffness: number, damping: number, dt: number): number {
  const force = (target - spring.value) * stiffness;
  spring.velocity += (force - spring.velocity * damping) * dt;
  spring.value += spring.velocity * dt;
  return spring.value;
}

/**
 * Stateful, zero-allocation skeletal runner animator.
 * Reads gameplay state without altering any game logic or timing, produces smooth
 * pose-blended 3D joint positions, 2-bone leg IK, and spring-damped secondary motion.
 */
export class RunnerAnimator {
  public readonly frame: RunnerRigFrame;

  private currentState: LocomotionState = 'idle';
  private transitionElapsed = 1;
  private transitionDuration = 0.12;

  private runPhase = 0;
  private idleClock = 0;
  private clockSec = 0;

  // Visual-only state overlay timers (never delay or alter gameplay physics!)
  private jumpVisualTime = 0;
  private wasJumping = false;
  private landingTimer = 0;
  private landingDuration = 0.11;

  private stumbleVisualTimer = 0;
  private stumbleDuration = 0.6;
  private prevEngineStumble = 0;
  private stumbleSide = 1;

  private laneDir = 0;
  private laneLeanCarry = 0;
  private visualSpeed: number = GameConfig.START_SPEED;
  private runStartRamp = 1;

  private prevPelvisY: number = SKELETON.HIP_HEIGHT;
  private prevPlayerX = 0;

  // Pre-allocated channel buffers (zero per-frame allocations)
  private readonly fromChannels: PoseChannels = createZeroChannels();
  private readonly targetChannels: PoseChannels = createZeroChannels();
  private readonly blendedChannels: PoseChannels = createZeroChannels();
  private readonly legSampleScratch = { z: 0, liftY: 0, footPitch: 0, stance: 1 };

  // Spring-damped secondary motion states
  private readonly capeLiftSpring: Spring1D = { value: 0, velocity: 0 };
  private readonly capeSwaySpring: Spring1D = { value: 0, velocity: 0 };
  private readonly headgearBobSpring: Spring1D = { value: 0, velocity: 0 };
  private readonly headgearSwaySpring: Spring1D = { value: 0, velocity: 0 };
  private readonly accessoryBounceSpring: Spring1D = { value: 0, velocity: 0 };
  private readonly accessoryLagSpring: Spring1D = { value: 0, velocity: 0 };

  constructor() {
    this.frame = {
      state: 'idle',
      slideBlend: 0,
      jetpackBlend: 0,
      stumbleBlend: 0,
      cadenceStepsPerSec: 2.8,
      runPhase: 0,
      pelvis: { x: 0, y: SKELETON.HIP_HEIGHT, z: 0 },
      spine: { x: 0, y: SKELETON.HIP_HEIGHT + 0.28, z: 0 },
      chest: { x: 0, y: SKELETON.HIP_HEIGHT + 0.52, z: 0 },
      neck: { x: 0, y: SKELETON.HIP_HEIGHT + 0.59, z: 0 },
      head: { x: 0, y: SKELETON.HIP_HEIGHT + 0.74, z: 0 },
      torsoPitch: 0,
      torsoRoll: 0,
      shoulderYaw: 0,
      pelvisYaw: 0,
      pelvisRoll: 0,
      headPitch: 0,
      headRoll: 0,
      leftLeg: createFootOutput(),
      rightLeg: createFootOutput(),
      leftArm: createArmOutput(),
      rightArm: createArmOutput(),
      secondary: {
        capeLift: 0,
        capeSway: 0,
        capeWavePhase: 0,
        headgearBob: 0,
        headgearSway: 0,
        accessoryBounce: 0,
        accessoryLag: 0,
      },
      clockSec: 0,
    };

    // Initialize valid idle skeleton immediately
    this.evaluateStateChannels('idle', this.blendedChannels, 14, 0, 0, 0, 0);
    copyChannels(this.fromChannels, this.blendedChannels);
    copyChannels(this.targetChannels, this.blendedChannels);
    this.solveSkeletonFromChannels(this.blendedChannels, 0);
  }

  public resetToIdle(): void {
    this.currentState = 'idle';
    this.transitionElapsed = 1;
    this.runPhase = 0;
    this.jumpVisualTime = 0;
    this.wasJumping = false;
    this.landingTimer = 0;
    this.stumbleVisualTimer = 0;
    this.prevEngineStumble = 0;
    this.laneLeanCarry = 0;
    this.visualSpeed = GameConfig.START_SPEED;
    this.runStartRamp = 0;
    this.evaluateStateChannels('idle', this.blendedChannels, GameConfig.START_SPEED, 0, 0, 0, 0);
    copyChannels(this.fromChannels, this.blendedChannels);
    copyChannels(this.targetChannels, this.blendedChannels);
    this.solveSkeletonFromChannels(this.blendedChannels, 0);
  }

  public update(input: RunnerMotionInput): RunnerRigFrame {
    const dt = input.isPaused ? 0 : clamp(input.dt, 0, GameConfig.MAX_DT);
    this.clockSec += dt;
    this.idleClock += dt;

    // Detect fresh stumble edge from engine so visual stagger always plays full ~0.60s recovery
    if (input.stumbleWobbleTimer > this.prevEngineStumble + 0.05) {
      this.stumbleVisualTimer = this.stumbleDuration;
      this.stumbleSide = this.runPhase < 0.5 ? 1 : -1;
    }
    this.prevEngineStumble = input.stumbleWobbleTimer;
    if (this.stumbleVisualTimer > 0 && dt > 0) {
      this.stumbleVisualTimer = Math.max(0, this.stumbleVisualTimer - dt);
    }

    // Track visual jump start & soft landing absorption (~0.11s)
    if (input.isJumping && !this.wasJumping) {
      this.jumpVisualTime = 0;
      this.landingTimer = 0;
    } else if (input.isJumping && dt > 0) {
      this.jumpVisualTime += dt;
    } else if (!input.isJumping && this.wasJumping && !input.isSliding && !input.isJetpackFlying) {
      this.landingTimer = this.landingDuration;
    }
    this.wasJumping = input.isJumping;

    if (this.landingTimer > 0 && dt > 0) {
      this.landingTimer = Math.max(0, this.landingTimer - dt);
    }

    // Smoothly track actual world speed and gradually ease into full stride on launch
    const targetSpeed = Math.max(4.0, input.speed);
    if (input.isIdle) {
      this.visualSpeed = GameConfig.START_SPEED;
      this.runStartRamp = 0;
    } else if (dt > 0) {
      this.visualSpeed += (targetSpeed - this.visualSpeed) * Math.min(1, dt * 6.5);
      this.runStartRamp = Math.min(1, this.runStartRamp + dt / 0.55);
    } else {
      this.visualSpeed = targetSpeed;
    }
    const speed = this.visualSpeed;
    const launchFactor = 0.82 + 0.18 * smoothstep(this.runStartRamp);
    const cadence = computeRunCadence(speed) * launchFactor;
    this.frame.cadenceStepsPerSec = cadence;

    // 1 full cycle = 2 steps => cycles/sec = cadence * 0.5 (frozen while surfing on hoverboard)
    if (!input.isIdle && !input.isPaused && !input.isSurfing && dt > 0) {
      const cycleRate = input.isSliding ? cadence * 0.2 : cadence * 0.5;
      this.runPhase = (this.runPhase + cycleRate * dt) % 1;
    }
    this.frame.runPhase = this.runPhase;

    // Determine target locomotion state
    let nextState: LocomotionState = 'run';
    if (input.isIdle) {
      nextState = 'idle';
    } else if (input.isJetpackFlying) {
      nextState = 'jetpack';
    } else if (this.stumbleVisualTimer > 0 || input.stumbleWobbleTimer > 0 || input.isDying) {
      nextState = 'stumble';
    } else if (input.isSliding) {
      nextState = 'slide';
    } else if (input.isSurfing) {
      nextState = 'surf';
    } else if (input.isJumping) {
      nextState = input.playerVy >= -1.2 ? 'jump' : 'fall';
    } else {
      nextState = 'run';
    }

    // Trigger smooth 0.10..0.15s pose blend on any state change (stand straight cleanly on idle/start)
    if (nextState !== this.currentState) {
      copyChannels(this.fromChannels, this.blendedChannels);
      this.currentState = nextState;
      this.transitionElapsed = 0;
      this.transitionDuration =
        nextState === 'idle'
          ? 0.04
          : nextState === 'jump'
            ? 0.1
            : nextState === 'slide'
              ? 0.11
              : nextState === 'stumble'
                ? 0.1
                : nextState === 'fall'
                  ? 0.14
                  : 0.13;
    }

    if (this.transitionElapsed < this.transitionDuration && dt > 0) {
      this.transitionElapsed = Math.min(this.transitionDuration, this.transitionElapsed + dt);
    }
    const blendT =
      this.transitionDuration > 0 ? clamp(this.transitionElapsed / this.transitionDuration, 0, 1) : 1;

    // Slide progress (0 at start -> 1 at end of slide)
    const slideProgress = input.isSliding
      ? clamp(1 - input.slideTimer / GameConfig.SLIDE_DURATION, 0, 1)
      : 0;

    // Stumble progress (0 at impact -> 1 at full 0.6s recovery)
    const stumbleProgress =
      this.stumbleVisualTimer > 0
        ? clamp(1 - this.stumbleVisualTimer / this.stumbleDuration, 0, 1)
        : input.isDying
          ? 0.45
          : 1;

    // Lane-change progress & direction for side-step cross-over & banking lean
    let laneSwitchT = 0;
    let laneSwitchActive = false;
    if (input.isSwitchingLanes) {
      const dir = Math.sign(input.laneTargetX - input.laneStartX);
      if (dir !== 0) {
        this.laneDir = dir;
        laneSwitchActive = true;
        laneSwitchT = clamp(input.laneSwitchElapsed / GameConfig.LANE_SWITCH_DURATION, 0, 1);
      }
    }

    // Evaluate target pose channels
    this.evaluateStateChannels(
      this.currentState,
      this.targetChannels,
      speed,
      slideProgress,
      stumbleProgress,
      laneSwitchActive ? laneSwitchT : 0,
      laneSwitchActive ? this.laneDir : 0,
      input.isJumping
    );

    // Apply soft landing impact absorption overlay (~0.11s) when landing back into run or surf
    if (this.landingTimer > 0 && (this.currentState === 'run' || this.currentState === 'surf')) {
      const lp = 1 - this.landingTimer / this.landingDuration; // 0 at impact -> 1 recovered
      const impact = Math.sin(lp * Math.PI); // Smooth bell curve peaking at ~0.055s
      this.targetChannels.pelvisY -= impact * 0.16;
      this.targetChannels.torsoPitch += impact * 0.18;
      this.targetChannels.lShoulderPitch -= impact * 0.35;
      this.targetChannels.rShoulderPitch -= impact * 0.35;
      this.targetChannels.lShoulderAbduct += impact * 0.22;
      this.targetChannels.rShoulderAbduct += impact * 0.22;
      this.targetChannels.lFootY *= 1 - impact * 0.65;
      this.targetChannels.rFootY *= 1 - impact * 0.65;
    }

    // Smoothly carry & return snappy Subway Surfers banking lean right after lane switch finishes
    const targetLean =
      this.currentState === 'idle'
        ? 0
        : laneSwitchActive
          ? this.laneDir * Math.sin(laneSwitchT * Math.PI) * 0.38
          : 0;
    if (this.currentState === 'idle') {
      this.laneLeanCarry = 0;
    } else if (dt > 0) {
      this.laneLeanCarry += (targetLean - this.laneLeanCarry) * Math.min(1, dt * 20);
    } else if (laneSwitchActive) {
      this.laneLeanCarry = targetLean;
    }
    this.targetChannels.torsoRoll += this.laneLeanCarry;
    this.targetChannels.pelvisRoll += this.laneLeanCarry * 0.62;
    this.targetChannels.headRoll -= this.laneLeanCarry * 0.45;

    // Blend from previous pose into target pose smoothly over 0.10..0.15s
    if (blendT < 1) {
      blendChannels(this.blendedChannels, this.fromChannels, this.targetChannels, blendT);
    } else {
      copyChannels(this.blendedChannels, this.targetChannels);
    }

    // Solve 3D skeleton & 2-bone leg IK from blended channels
    const heightAboveGround = Math.max(0, input.playerY - input.supportY);
    this.solveSkeletonFromChannels(this.blendedChannels, heightAboveGround);

    // Update spring-damped secondary motion (cape, hood/hair, accessories) with delay + slight overshoot
    this.updateSecondarySprings(dt, speed, input.playerX, input.playerVy, input.isIdle);

    this.frame.state = this.currentState;
    this.frame.slideBlend = this.blendedChannels.slideBlend;
    this.frame.jetpackBlend = this.blendedChannels.jetpackBlend;
    this.frame.stumbleBlend = this.blendedChannels.stumbleBlend;
    this.frame.clockSec = this.clockSec;

    return this.frame;
  }

  private evaluateStateChannels(
    state: LocomotionState,
    out: PoseChannels,
    speed: number,
    slideProgress: number,
    stumbleProgress: number,
    laneSwitchT: number,
    laneDir: number,
    isAirborne = false
  ): void {
    const speedRatio = clamp(
      (speed - GameConfig.START_SPEED) / (GameConfig.MAX_SPEED - GameConfig.START_SPEED),
      0,
      1
    );
    const slowFactor = clamp(speed / GameConfig.START_SPEED, 0.55, 1.0);
    // Stride length & arm drive scale dynamically with world speed so cadence * stride tracks ground velocity 1:1
    const strideScale = (0.96 + speedRatio * 0.22) * (0.86 + 0.14 * slowFactor);
    const armScale = (1.0 + speedRatio * 0.52) * (0.85 + 0.15 * slowFactor);

    out.slideBlend = 0;
    out.jetpackBlend = 0;
    out.stumbleBlend = 0;

    if (state === 'idle') {
      // Rock-steady upright standing stance: zero vertical pelvis/knee/foot bobbing!
      out.pelvisX = 0;
      out.pelvisY = SKELETON.HIP_HEIGHT + 0.036;
      out.pelvisZ = 0;
      out.pelvisRoll = 0;
      out.pelvisYaw = 0;
      out.torsoPitch = 0;
      out.torsoRoll = 0;
      out.shoulderYaw = 0;
      out.headPitch = 0;
      out.headRoll = 0;

      // Completely straight, upright, symmetrical standing stance with both feet locked flat on ground
      out.lFootX = -SKELETON.HIP_HALF_WIDTH;
      out.lFootY = 0;
      out.lFootZ = 0;
      out.lFootPitch = 0;
      out.lStance = 1;

      out.rFootX = SKELETON.HIP_HALF_WIDTH;
      out.rFootY = 0;
      out.rFootZ = 0;
      out.rFootPitch = 0;
      out.rStance = 1;

      // Arms straight & poised evenly at sides
      out.lShoulderPitch = 0;
      out.lShoulderAbduct = 0.14;
      out.lElbowFlex = 0.14;
      out.rShoulderPitch = 0;
      out.rShoulderAbduct = 0.14;
      out.rElbowFlex = 0.14;
      return;
    }

    if (state === 'surf') {
      // Planted athletic hoverboard surfing stance: feet locked firmly on the deck (ZERO running/stepping!),
      // knees flexed smoothly, torso angled sideways looking forward, arms out for sleek carving balance!
      const carve = laneDir !== 0 && laneSwitchT > 0 && laneSwitchT < 1 ? laneDir * Math.sin(laneSwitchT * Math.PI) : 0;
      const crouchExtra = isAirborne ? 0.065 : 0;

      out.pelvisX = carve * 0.04;
      out.pelvisY = SKELETON.HIP_HEIGHT - 0.115 - crouchExtra;
      out.pelvisZ = 0;
      out.pelvisRoll = carve * 0.12;
      out.pelvisYaw = 0.32;
      out.torsoPitch = (11 + speedRatio * 5) * DEG + crouchExtra * 0.8;
      out.torsoRoll = carve * 0.16;
      out.shoulderYaw = 0.22;
      out.headPitch = -out.torsoPitch * 0.72;
      out.headRoll = -carve * 0.1;

      // Both boots stay completely planted flat on the surfboard deck (front-left & back-right stance)
      out.lFootX = -SKELETON.HIP_HALF_WIDTH * 1.15;
      out.lFootY = 0;
      out.lFootZ = 0.16;
      out.lFootPitch = 0;
      out.lStance = 1;

      out.rFootX = SKELETON.HIP_HALF_WIDTH * 1.15;
      out.rFootY = 0;
      out.rFootZ = -0.18;
      out.rFootPitch = 0;
      out.rStance = 1;

      // Arms held out wide & relaxed for hoverboard carving balance (zero running pump!)
      const airSpread = isAirborne ? 0.22 : 0;
      out.lShoulderPitch = 0.28 + carve * 0.16;
      out.rShoulderPitch = -0.24 - carve * 0.16;
      out.lShoulderAbduct = 0.68 + airSpread - carve * 0.14;
      out.rShoulderAbduct = 0.66 + airSpread + carve * 0.14;
      out.lElbowFlex = 0.65;
      out.rElbowFlex = 0.62;
      return;
    }

    if (state === 'run') {
      const pL = this.runPhase;
      const pR = (this.runPhase + 0.5) % 1;

      // Sample 4-pose biomechanical cycle for each leg
      sampleRunLegPose(pL, strideScale, this.legSampleScratch);
      const lZ = this.legSampleScratch.z;
      const lY = this.legSampleScratch.liftY;
      const lPitch = this.legSampleScratch.footPitch;
      const lStance = this.legSampleScratch.stance;

      sampleRunLegPose(pR, strideScale, this.legSampleScratch);
      const rZ = this.legSampleScratch.z;
      const rY = this.legSampleScratch.liftY;
      const rPitch = this.legSampleScratch.footPitch;
      const rStance = this.legSampleScratch.stance;

      // Vertical sprint drive (~3.4% at start up to ~4.4% at max speed) with TWO peaks per cycle:
      // Lowers center of gravity slightly into an aerodynamic sprint crouch as world speed climbs
      // while keeping pelvis elevated so lifted feet & knees NEVER clip into buttocks!
      const bobWave = -Math.cos((this.runPhase - 0.16) * TAU * 2);
      const bobAmp = SKELETON.TOTAL_HEIGHT * (0.033 + speedRatio * 0.006);
      const pelvisY = SKELETON.HIP_HEIGHT - (0.068 + speedRatio * 0.042) + bobWave * bobAmp;

      // Hip lateral drive toward stance leg scales up with sprint intensity
      const swayPhase = Math.sin((this.runPhase - 0.04) * TAU);
      const pelvisX = -swayPhase * (0.052 + speedRatio * 0.016);
      const pelvisRoll = swayPhase * (0.075 + speedRatio * 0.028);

      // Pelvis & shoulder counter-rotation ramps powerfully with sprint speed
      const hipYaw = swayPhase * ((8.5 + speedRatio * 4.5) * DEG);
      const shoulderYaw = -swayPhase * ((11.0 + speedRatio * 5.5) * DEG);

      // Aerodynamic forward sprint lean: ~9.5 deg at start speed, driving down to ~19.5 deg at max speed!
      const torsoPitch = (9.5 + speedRatio * 10.0) * DEG + bobWave * ((1.2 + speedRatio * 0.6) * DEG);

      out.pelvisX = pelvisX;
      out.pelvisY = pelvisY;
      out.pelvisZ = 0;
      out.pelvisRoll = pelvisRoll;
      out.pelvisYaw = hipYaw;
      out.torsoPitch = torsoPitch;
      out.torsoRoll = -pelvisRoll * 0.45;
      out.shoulderYaw = shoulderYaw;

      // Head stays steady and looks straight ahead down the track even in deep sprint lean
      out.headPitch = -torsoPitch * 0.74;
      out.headRoll = -pelvisRoll * 0.35;

      // Natural hip-aligned foot placement (keeps left & right legs cleanly separated in rear view)
      let lX = -SKELETON.HIP_HALF_WIDTH * 0.96;
      let rX = SKELETON.HIP_HALF_WIDTH * 0.96;
      let lFinalY = lY;
      let rFinalY = rY;
      let lFinalZ = lZ;
      let rFinalZ = rZ;
      let lFinalPitch = lPitch;
      let rFinalPitch = rPitch;

      // Lane-change quick side-step with controlled cross-over (keeps feet cleanly below pelvis)
      if (laneDir !== 0 && laneSwitchT > 0 && laneSwitchT < 1) {
        const stepArc = Math.sin(laneSwitchT * Math.PI);
        const crossOffset = stepArc * 0.16;
        if (laneDir > 0) {
          rX += stepArc * 0.16;
          rFinalY = Math.min(rFinalY, 0.04 * (1 - stepArc));
          lX += crossOffset;
          lFinalY = Math.max(lFinalY, stepArc * 0.18);
          lFinalZ -= stepArc * 0.08;
          lFinalPitch = lerp(lFinalPitch, -0.45, stepArc * 0.65);
        } else {
          lX -= stepArc * 0.16;
          lFinalY = Math.min(lFinalY, 0.04 * (1 - stepArc));
          rX -= crossOffset;
          rFinalY = Math.max(rFinalY, stepArc * 0.18);
          rFinalZ -= stepArc * 0.08;
          rFinalPitch = lerp(rFinalPitch, -0.45, stepArc * 0.65);
        }
        out.pelvisY += stepArc * 0.072;
      }

      out.lFootX = lX;
      out.lFootY = lFinalY;
      out.lFootZ = lFinalZ;
      out.lFootPitch = lFinalPitch;
      out.lStance = lStance;

      out.rFootX = rX;
      out.rFootY = rFinalY;
      out.rFootZ = rFinalZ;
      out.rFootPitch = rFinalPitch;
      out.rStance = rStance;

      // Arms pump aggressively OPPOSITE to legs, widening & accelerating with world speed!
      const armWave = Math.cos(this.runPhase * TAU);
      const armAmp = 38 * DEG * armScale;
      const lArmPitch = -armWave * armAmp;
      const rArmPitch = armWave * armAmp;

      const baseAbduct = 0.26 + speedRatio * 0.05;
      out.lShoulderPitch = lArmPitch;
      out.rShoulderPitch = rArmPitch;
      out.lShoulderAbduct = baseAbduct + Math.max(0, -lArmPitch) * 0.16;
      out.rShoulderAbduct = baseAbduct + Math.max(0, -rArmPitch) * 0.16;
      out.lElbowFlex = 1.56 + speedRatio * 0.14 + Math.max(0, lArmPitch) * 0.22 - Math.max(0, -lArmPitch) * 0.1;
      out.rElbowFlex = 1.56 + speedRatio * 0.14 + Math.max(0, rArmPitch) * 0.22 - Math.max(0, -rArmPitch) * 0.1;
      return;
    }

    if (state === 'jump') {
      // Visual-only instant take-off crouch & arm-swing anticipation (first 0.075s) -> explosive toe push-off -> tucked air pose
      const tTakeoff = clamp(this.jumpVisualTime / 0.075, 0, 1);
      const tAir = clamp((this.jumpVisualTime - 0.06) / 0.22, 0, 1);
      const crouchPulse = Math.sin(tTakeoff * Math.PI); // 0 -> 1 -> 0 quickly without delaying physics!
      const tuck = smoothstep(tAir);

      out.pelvisX = 0;
      out.pelvisY = SKELETON.HIP_HEIGHT - 0.11 * crouchPulse + 0.06 * tuck;
      out.pelvisZ = 0;
      out.pelvisRoll = 0.04 * tuck;
      out.pelvisYaw = -0.1 * tuck;
      out.torsoPitch = 0.22 * crouchPulse + 0.14 * (1 - crouchPulse);
      out.torsoRoll = 0;
      out.shoulderYaw = 0.12 * tuck;
      out.headPitch = -0.08;
      out.headRoll = 0;

      // Push off through pointed toes -> clean heroic knee bend strictly below pelvis
      out.lFootX = -SKELETON.HIP_HALF_WIDTH * 1.02;
      out.lFootY = lerp(0.04, 0.22, tuck) * (1 - crouchPulse * 0.7);
      out.lFootZ = lerp(-0.12, 0.18, tuck);
      out.lFootPitch = lerp(-0.56, -0.35, tuck);
      out.lStance = 0;

      out.rFootX = SKELETON.HIP_HALF_WIDTH * 1.02;
      out.rFootY = lerp(0.02, 0.28, tuck) * (1 - crouchPulse * 0.7);
      out.rFootZ = lerp(-0.15, -0.16, tuck);
      out.rFootPitch = lerp(-0.62, -0.72, tuck);
      out.rStance = 0;

      // Subway Surfers iconic wide-arm superhero balance flare in mid-air!
      out.lShoulderPitch = lerp(-0.62 * crouchPulse, 0.35, tuck);
      out.rShoulderPitch = lerp(-0.58 * crouchPulse, 0.28, tuck);
      out.lShoulderAbduct = lerp(0.28, 0.92, tuck);
      out.rShoulderAbduct = lerp(0.28, 0.92, tuck);
      out.lElbowFlex = lerp(1.2, 0.68, tuck);
      out.rElbowFlex = lerp(1.2, 0.72, tuck);
      return;
    }

    if (state === 'fall') {
      // Legs reach down cleanly preparing for soft landing absorption; arms spread slightly for air balance
      out.pelvisX = 0;
      out.pelvisY = SKELETON.HIP_HEIGHT - 0.02;
      out.pelvisZ = 0;
      out.pelvisRoll = 0;
      out.pelvisYaw = -0.04;
      out.torsoPitch = 0.14;
      out.torsoRoll = 0;
      out.shoulderYaw = 0.04;
      out.headPitch = -0.1;
      out.headRoll = 0;

      out.lFootX = -SKELETON.HIP_HALF_WIDTH * 1.06;
      out.lFootY = 0.12;
      out.lFootZ = 0.12;
      out.lFootPitch = -0.3;
      out.lStance = 0;

      out.rFootX = SKELETON.HIP_HALF_WIDTH * 1.06;
      out.rFootY = 0.17;
      out.rFootZ = -0.1;
      out.rFootPitch = -0.4;
      out.rStance = 0;

      out.lShoulderPitch = 0.36;
      out.rShoulderPitch = 0.28;
      out.lShoulderAbduct = 0.84;
      out.rShoulderAbduct = 0.82;
      out.lElbowFlex = 0.74;
      out.rElbowFlex = 0.76;
      return;
    }

    if (state === 'slide') {
      // Smooth athletic low power-slide / tucked roll:
      // 0.00..0.18 smooth drop into tuck, 0.18..0.80 sleek low glide, 0.80..1.00 smooth rise to stand-up (no popping!)
      let lowFactor = 1;
      if (slideProgress < 0.18) {
        lowFactor = smoothstep(slideProgress / 0.18);
      } else if (slideProgress > 0.8) {
        lowFactor = 1 - smoothstep((slideProgress - 0.8) / 0.2);
      }

      const glideVib = Math.sin(this.clockSec * 22) * 0.015 * lowFactor;

      out.slideBlend = lowFactor;
      out.pelvisX = 0.05 * lowFactor;
      out.pelvisY = lerp(SKELETON.HIP_HEIGHT - 0.12, 0.25, lowFactor) + glideVib;
      out.pelvisZ = -0.08 * lowFactor;
      out.pelvisRoll = -0.22 * lowFactor;
      out.pelvisYaw = 0.28 * lowFactor;
      // Low aerodynamic forward tuck (fits cleanly under 0.8u overhead beam hitbox!)
      out.torsoPitch = lerp(0.22, 0.88, lowFactor);
      out.torsoRoll = -0.14 * lowFactor;
      out.shoulderYaw = -0.22 * lowFactor;
      out.headPitch = -0.52 * lowFactor;
      out.headRoll = 0.12 * lowFactor;

      // Right leg extended forward sliding low; left knee tucked tightly underneath
      out.rFootX = SKELETON.HIP_HALF_WIDTH * 0.85;
      out.rFootY = 0.02;
      out.rFootZ = lerp(0.18, 0.56, lowFactor);
      out.rFootPitch = lerp(0.1, 0.42, lowFactor);
      out.rStance = 1;

      out.lFootX = -SKELETON.HIP_HALF_WIDTH * 1.45;
      out.lFootY = 0.06 * lowFactor;
      out.lFootZ = lerp(-0.15, -0.34, lowFactor);
      out.lFootPitch = -0.68 * lowFactor;
      out.lStance = 0.7;

      // Trailing arm skims low for balance, lead arm tucked tight
      out.lShoulderPitch = lerp(-0.2, -0.78, lowFactor);
      out.lShoulderAbduct = lerp(0.25, 0.58, lowFactor);
      out.lElbowFlex = lerp(1.4, 1.05, lowFactor);

      out.rShoulderPitch = lerp(0.25, 0.65, lowFactor);
      out.rShoulderAbduct = lerp(0.22, 0.42, lowFactor);
      out.rElbowFlex = lerp(1.5, 1.75, lowFactor);
      return;
    }

    if (state === 'stumble') {
      // Stagger with one leg stepping forward to catch weight, torso pitching forward ~25 deg,
      // arms windmilling wildly, smoothly recovering over ~0.6s!
      const intensity = 1 - smoothstep(clamp((stumbleProgress - 0.15) / 0.85, 0, 1));
      const windmill = stumbleProgress * TAU * 2.2;
      const side = this.stumbleSide;

      out.stumbleBlend = intensity;
      out.pelvisX = side * 0.11 * Math.sin(stumbleProgress * Math.PI) * intensity;
      out.pelvisY = SKELETON.HIP_HEIGHT - 0.14 * intensity + Math.abs(Math.sin(windmill)) * 0.03;
      out.pelvisZ = 0.06 * intensity;
      out.pelvisRoll = side * 0.16 * intensity;
      out.pelvisYaw = -side * 0.24 * intensity;

      // Pitch torso forward ~25 degrees (~0.44 rad) at peak stagger, recovering smoothly to ~8 deg
      out.torsoPitch = lerp(8 * DEG, 26 * DEG, intensity) + Math.sin(windmill * 1.5) * 0.06 * intensity;
      out.torsoRoll = side * Math.sin(windmill * 0.9) * 0.22 * intensity;
      out.shoulderYaw = side * 0.32 * intensity;
      out.headPitch = -out.torsoPitch * 0.55;
      out.headRoll = -out.torsoRoll * 0.5;

      // One leg steps wide/forward to arrest the fall, trailing leg catches up
      const catchStep = smoothstep(clamp(stumbleProgress / 0.45, 0, 1));
      if (side > 0) {
        out.rFootX = SKELETON.HIP_HALF_WIDTH + 0.14 * intensity;
        out.rFootY = Math.sin(catchStep * Math.PI) * 0.18 * intensity;
        out.rFootZ = 0.36 * intensity;
        out.rFootPitch = 0.22 * intensity;
        out.rStance = catchStep > 0.5 ? 1 : 0.3;

        out.lFootX = -SKELETON.HIP_HALF_WIDTH - 0.06 * intensity;
        out.lFootY = 0.24 * intensity * (1 - catchStep * 0.5);
        out.lFootZ = -0.34 * intensity;
        out.lFootPitch = -0.78 * intensity;
        out.lStance = 0.2;
      } else {
        out.lFootX = -SKELETON.HIP_HALF_WIDTH - 0.14 * intensity;
        out.lFootY = Math.sin(catchStep * Math.PI) * 0.18 * intensity;
        out.lFootZ = 0.36 * intensity;
        out.lFootPitch = 0.22 * intensity;
        out.lStance = catchStep > 0.5 ? 1 : 0.3;

        out.rFootX = SKELETON.HIP_HALF_WIDTH + 0.06 * intensity;
        out.rFootY = 0.24 * intensity * (1 - catchStep * 0.5);
        out.rFootZ = -0.34 * intensity;
        out.rFootPitch = -0.78 * intensity;
        out.rStance = 0.2;
      }

      // Windmilling arms trying to regain balance!
      out.lShoulderPitch = Math.sin(windmill) * 1.15 * intensity;
      out.rShoulderPitch = -Math.sin(windmill + 0.5) * 1.15 * intensity;
      out.lShoulderAbduct = 0.35 + (0.48 + 0.2 * Math.cos(windmill)) * intensity;
      out.rShoulderAbduct = 0.35 + (0.48 - 0.2 * Math.cos(windmill)) * intensity;
      out.lElbowFlex = lerp(1.55, 0.72, intensity);
      out.rElbowFlex = lerp(1.55, 0.78, intensity);
      return;
    }

    // Jetpack horizontal lying-flat Superman / Iron-Man supersonic flight pose!
    const hover = Math.sin(this.clockSec * 5.6);
    out.jetpackBlend = 1;
    out.pelvisX = 0;
    out.pelvisY = SKELETON.HIP_HEIGHT + 0.16 + hover * 0.032;
    out.pelvisZ = -0.06;
    out.pelvisRoll = hover * 0.035;
    out.pelvisYaw = 0;
    // Completely horizontal belly-down torso (~80 deg forward pitch), head craned up looking forward!
    out.torsoPitch = 1.4;
    out.torsoRoll = hover * 0.025;
    out.shoulderYaw = 0;
    out.headPitch = -1.2;
    out.headRoll = 0;

    // Legs stretched straight back horizontally behind hips with pointed aerodynamic boots!
    out.lFootX = -SKELETON.HIP_HALF_WIDTH * 0.92;
    out.lFootY = SKELETON.HIP_HEIGHT + 0.06 + hover * 0.038 - SKELETON.ANKLE_HEIGHT;
    out.lFootZ = -0.84;
    out.lFootPitch = -1.35;
    out.lStance = 0;

    out.rFootX = SKELETON.HIP_HALF_WIDTH * 0.92;
    out.rFootY = SKELETON.HIP_HEIGHT + 0.03 - hover * 0.038 - SKELETON.ANKLE_HEIGHT;
    out.rFootZ = -0.78;
    out.rFootPitch = -1.3;
    out.rStance = 0;

    // Arms swept sleekly straight back along the horizontal torso flanks (aerodynamic jet flight)
    out.lShoulderPitch = -1.36 + hover * 0.04;
    out.rShoulderPitch = -1.36 - hover * 0.04;
    out.lShoulderAbduct = 0.26;
    out.rShoulderAbduct = 0.26;
    out.lElbowFlex = 0.22;
    out.rElbowFlex = 0.22;
  }

  private solveSkeletonFromChannels(c: PoseChannels, heightAboveGround: number): void {
    const f = this.frame;

    f.pelvis.x = c.pelvisX;
    f.pelvis.y = c.pelvisY;
    f.pelvis.z = c.pelvisZ;
    f.torsoPitch = c.torsoPitch;
    f.torsoRoll = c.torsoRoll;
    f.shoulderYaw = c.shoulderYaw;
    f.pelvisYaw = c.pelvisYaw;
    f.pelvisRoll = c.pelvisRoll;
    f.headPitch = c.headPitch;
    f.headRoll = c.headRoll;

    // Spine, chest, neck, head from torso pitch & roll
    const sinPitch = Math.sin(c.torsoPitch);
    const cosPitch = Math.cos(c.torsoPitch);
    const sinRoll = Math.sin(c.torsoRoll);
    const cosRoll = Math.cos(c.torsoRoll);

    const upX = sinRoll * cosPitch;
    const upY = cosRoll * cosPitch;
    const upZ = sinPitch;

    f.spine.x = f.pelvis.x + upX * (SKELETON.TORSO_LEN * 0.48);
    f.spine.y = f.pelvis.y + upY * (SKELETON.TORSO_LEN * 0.48);
    f.spine.z = f.pelvis.z + upZ * (SKELETON.TORSO_LEN * 0.48);

    f.chest.x = f.pelvis.x + upX * SKELETON.TORSO_LEN;
    f.chest.y = f.pelvis.y + upY * SKELETON.TORSO_LEN;
    f.chest.z = f.pelvis.z + upZ * SKELETON.TORSO_LEN;

    f.neck.x = f.chest.x + upX * SKELETON.NECK_LEN;
    f.neck.y = f.chest.y + upY * SKELETON.NECK_LEN;
    f.neck.z = f.chest.z + upZ * SKELETON.NECK_LEN;

    // Stabilized head rises slightly more upright than torso lean
    const headPitchTot = c.torsoPitch + c.headPitch;
    const headRollTot = c.torsoRoll + c.headRoll;
    const headOffset = SKELETON.HEAD_RADIUS * 0.72;
    f.head.x = f.neck.x + Math.sin(headRollTot) * headOffset;
    f.head.y = f.neck.y + Math.cos(headPitchTot) * Math.cos(headRollTot) * headOffset;
    f.head.z = f.neck.z + Math.sin(headPitchTot) * headOffset;

    // Hip sockets rotated by pelvis roll & yaw
    const cosPY = Math.cos(c.pelvisYaw);
    const sinPY = Math.sin(c.pelvisYaw);
    const cosPR = Math.cos(c.pelvisRoll);
    const sinPR = Math.sin(c.pelvisRoll);

    this.solveOneLeg(
      -1,
      f.pelvis.x - SKELETON.HIP_HALF_WIDTH * cosPY * cosPR,
      f.pelvis.y + SKELETON.HIP_HALF_WIDTH * sinPR,
      f.pelvis.z + SKELETON.HIP_HALF_WIDTH * sinPY,
      c.lFootX,
      SKELETON.ANKLE_HEIGHT + c.lFootY,
      c.lFootZ,
      c.lFootPitch,
      c.lStance,
      c.slideBlend,
      c.jetpackBlend,
      heightAboveGround,
      f.leftLeg
    );

    this.solveOneLeg(
      1,
      f.pelvis.x + SKELETON.HIP_HALF_WIDTH * cosPY * cosPR,
      f.pelvis.y - SKELETON.HIP_HALF_WIDTH * sinPR,
      f.pelvis.z - SKELETON.HIP_HALF_WIDTH * sinPY,
      c.rFootX,
      SKELETON.ANKLE_HEIGHT + c.rFootY,
      c.rFootZ,
      c.rFootPitch,
      c.rStance,
      c.slideBlend,
      c.jetpackBlend,
      heightAboveGround,
      f.rightLeg
    );

    // Shoulder sockets rotated by torso roll & shoulder counter-rotation yaw (+/-10 deg!)
    const cosSY = Math.cos(c.shoulderYaw);
    const sinSY = Math.sin(c.shoulderYaw);

    this.solveOneArm(
      -1,
      f.chest.x - SKELETON.SHOULDER_HALF_WIDTH * cosSY * cosRoll,
      f.chest.y + SKELETON.SHOULDER_HALF_WIDTH * sinRoll - 0.04,
      f.chest.z + SKELETON.SHOULDER_HALF_WIDTH * sinSY,
      c.lShoulderPitch,
      c.lShoulderAbduct,
      c.lElbowFlex,
      c.torsoPitch,
      c.shoulderYaw,
      f.leftArm
    );

    this.solveOneArm(
      1,
      f.chest.x + SKELETON.SHOULDER_HALF_WIDTH * cosSY * cosRoll,
      f.chest.y - SKELETON.SHOULDER_HALF_WIDTH * sinRoll - 0.04,
      f.chest.z - SKELETON.SHOULDER_HALF_WIDTH * sinSY,
      c.rShoulderPitch,
      c.rShoulderAbduct,
      c.rElbowFlex,
      c.torsoPitch,
      c.shoulderYaw,
      f.rightArm
    );
  }

  private solveOneLeg(
    _side: -1 | 1,
    hipX: number,
    hipY: number,
    hipZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    footPitch: number,
    stanceWeight: number,
    slideBlend: number,
    jetpackBlend: number,
    heightAboveGround: number,
    out: FootRigOutput
  ): void {
    out.hip.x = hipX;
    out.hip.y = hipY;
    out.hip.z = hipZ;

    // Anatomical pelvis/buttocks clearance: in upright locomotion, the ankle & boot MUST stay
    // strictly below the pelvis/buttocks so the leg never clips into or pokes over the glutes!
    // During slide or horizontal Jetpack flight, legs are free to extend flat along the flight axis.
    const clampUpright = slideBlend < 0.35 && jetpackBlend < 0.3;
    const safeTargetY = clampUpright ? Math.min(targetY, hipY - 0.38) : targetY;
    const safeTargetZ = clampUpright ? clamp(targetZ, -0.295, 0.295) : targetZ;

    const solved = solveTwoBoneLegIK(
      hipX,
      hipY,
      hipZ,
      targetX,
      safeTargetY,
      safeTargetZ,
      SKELETON.THIGH_LEN,
      SKELETON.SHIN_LEN,
      out.knee,
      out.ankle
    );

    out.hipSwingRad = solved.hipSwingRad;
    out.kneeBendRad = solved.kneeBendRad;
    out.footPitch = footPitch;
    out.stanceWeight = stanceWeight;

    // Heel and toe endpoints in 3D from ankle & footPitch
    // footPitch = 0 -> horizontal shoe; + -> toe up (heel strike); - -> toe down (push-off / heel kick)
    const cosF = Math.cos(footPitch);
    const sinF = Math.sin(footPitch);
    const heelLen = SKELETON.FOOT_LENGTH * 0.34;
    const toeLen = SKELETON.FOOT_LENGTH * 0.66;

    out.heel.x = out.ankle.x;
    out.heel.y = out.ankle.y - SKELETON.ANKLE_HEIGHT * 0.55 - sinF * heelLen;
    out.heel.z = out.ankle.z - cosF * heelLen;

    out.toe.x = out.ankle.x;
    out.toe.y = out.ankle.y - SKELETON.ANKLE_HEIGHT * 0.55 + sinF * toeLen;
    out.toe.z = out.ankle.z + cosF * toeLen;

    // Clamp upright heel/toe strictly below pelvis bottom so the shoe never overlaps the glutes
    if (clampUpright) {
      const maxFootY = hipY - 0.31;
      if (out.heel.y > maxFootY) out.heel.y = maxFootY;
      if (out.toe.y > maxFootY) out.toe.y = maxFootY;
    }

    // Clamp lowest point of grounded foot cleanly onto surface y=0 (never sinks or floats)
    const soleLowest = Math.min(out.heel.y, out.toe.y);
    if (stanceWeight > 0.5 && soleLowest < 0) {
      const liftFix = -soleLowest;
      out.heel.y += liftFix;
      out.toe.y += liftFix;
    }
    out.groundClearance = Math.max(0, out.ankle.y - SKELETON.ANKLE_HEIGHT);

    // Individual foot contact shadow directly on the track under each shoe
    const totalHeight = heightAboveGround + out.groundClearance;
    const fade = clamp(1 - totalHeight * 0.52, 0.08, 1);
    out.shadowX = out.ankle.x;
    out.shadowZ = (out.heel.z + out.toe.z) * 0.5;
    out.shadowAlpha = 0.44 * fade * (0.65 + 0.35 * stanceWeight);
    out.shadowRadius = 0.175 * (0.75 + 0.25 * fade);
  }

  private solveOneArm(
    side: -1 | 1,
    sx: number,
    sy: number,
    sz: number,
    shoulderPitch: number,
    abduct: number,
    elbowFlex: number,
    torsoPitch: number,
    shoulderYaw: number,
    out: ArmRigOutput
  ): void {
    out.shoulder.x = sx;
    out.shoulder.y = sy;
    out.shoulder.z = sz;
    out.shoulderSwingRad = shoulderPitch;
    out.elbowBendRad = elbowFlex;

    // Upper arm hangs downward (-Y), swings forward/back by shoulderPitch, and abducts outward
    const pitch = shoulderPitch + torsoPitch * 0.28;
    const sinP = Math.sin(pitch);
    const cosP = Math.cos(pitch);
    const sinA = Math.sin(abduct);
    const cosA = Math.cos(abduct);

    // Direction of upper arm
    const uX = side * sinA;
    const uY = -cosP * cosA;
    const uZ = sinP * cosA;

    out.elbow.x = sx + uX * SKELETON.UPPER_ARM_LEN;
    out.elbow.y = sy + uY * SKELETON.UPPER_ARM_LEN;
    out.elbow.z = sz + uZ * SKELETON.UPPER_ARM_LEN;

    // Forearm bends forward (+Z) around the elbow by elbowFlex (~90 deg = 1.57 rad)
    // and angles slightly inward toward centerline when driving forward (natural athletic sprint form!)
    const forearmPitch = pitch + elbowFlex;
    const fSinP = Math.sin(forearmPitch);
    const fCosP = Math.cos(forearmPitch);
    const inward = -side * (0.05 + Math.max(0, shoulderPitch) * 0.1);

    const yawShift = Math.sin(shoulderYaw) * 0.06;
    const fX = inward + side * sinA * 0.42 + yawShift;
    const fY = -fCosP;
    const fZ = fSinP;
    const fLen = Math.sqrt(fX * fX + fY * fY + fZ * fZ) || 1;

    out.wrist.x = out.elbow.x + (fX / fLen) * SKELETON.FOREARM_LEN;
    out.wrist.y = out.elbow.y + (fY / fLen) * SKELETON.FOREARM_LEN;
    out.wrist.z = out.elbow.z + (fZ / fLen) * SKELETON.FOREARM_LEN;

    out.hand.x = out.wrist.x + (fX / fLen) * 0.06;
    out.hand.y = out.wrist.y + (fY / fLen) * 0.06;
    out.hand.z = out.wrist.z + (fZ / fLen) * 0.06;
  }

  private updateSecondarySprings(
    dt: number,
    speed: number,
    playerX: number,
    playerVy: number,
    isIdle: boolean
  ): void {
    const sec = this.frame.secondary;
    if (dt <= 0) return;

    const pelvisVy = (this.frame.pelvis.y - this.prevPelvisY) / Math.max(0.008, dt);
    const lateralVx = (playerX - this.prevPlayerX) / Math.max(0.008, dt);
    this.prevPelvisY = this.frame.pelvis.y;
    this.prevPlayerX = playerX;

    const speedRatio = clamp(
      (speed - GameConfig.START_SPEED) / (GameConfig.MAX_SPEED - GameConfig.START_SPEED),
      0,
      1
    );

    // Target cape lift & whip speed scale powerfully with world speed so capes/hair stream hard in sprints
    const targetCapeLift = isIdle
      ? 0.05
      : 0.36 + speedRatio * 0.46 + clamp(-playerVy * 0.045, -0.18, 0.42) - pelvisVy * 0.08;

    // Target lateral sway lags OPPOSITE to lane movement & follows torso counter-rotation
    const targetCapeSway = clamp(
      -lateralVx * 0.055 - this.frame.torsoRoll * 0.7 + this.frame.shoulderYaw * 0.45,
      -0.85,
      0.85
    );

    // Underdamped springs (natural slight delay + crisp overshoot!)
    sec.capeLift = stepSpring(this.capeLiftSpring, targetCapeLift, 58, 7.2, dt);
    sec.capeSway = stepSpring(this.capeSwaySpring, targetCapeSway, 52, 6.4, dt);
    sec.capeWavePhase = this.clockSec * (isIdle ? 3.2 : 10.0 + speedRatio * 12.0);

    // Hood / hair / helmet accessory spring follows vertical body bob & lateral turn with overshoot
    const targetHeadBob = clamp(-pelvisVy * 0.028 - playerVy * 0.008, -0.12, 0.14);
    const targetHeadSway = clamp(-lateralVx * 0.022 - this.frame.torsoRoll * 0.35, -0.35, 0.35);
    sec.headgearBob = stepSpring(this.headgearBobSpring, targetHeadBob, 95, 9.0, dt);
    sec.headgearSway = stepSpring(this.headgearSwaySpring, targetHeadSway, 85, 8.2, dt);

    // Back shield / hammer / thruster bounce
    const targetAccBounce = clamp(-pelvisVy * 0.022, -0.09, 0.09);
    const targetAccLag = clamp(-lateralVx * 0.018 + this.frame.shoulderYaw * 0.3, -0.25, 0.25);
    sec.accessoryBounce = stepSpring(this.accessoryBounceSpring, targetAccBounce, 110, 9.5, dt);
    sec.accessoryLag = stepSpring(this.accessoryLagSpring, targetAccLag, 90, 8.5, dt);
  }
}
