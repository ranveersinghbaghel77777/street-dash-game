import {
  RunnerAnimator,
  type ArmRigOutput,
  type FootRigOutput,
  type RunnerRigFrame,
  type Vec3Mut,
} from './RunnerRig';
import type { RunnerSkin } from './types';

export type RunnerPose = 'idle' | 'run' | 'jump' | 'slide' | 'stumble' | 'jetpack';

export interface RunnerDrawOptions {
  x: number; // Screen X of feet center on support surface
  y: number; // Screen Y of feet center on support surface
  scale: number; // Pixels per world unit
  skin: RunnerSkin;
  pose: RunnerPose;
  animTime: number; // Phase in radians (fallback if rig is not provided)
  rig?: RunnerRigFrame; // Full articulated IK skeletal pose
  groundY?: number; // Screen Y of track/support surface directly under player for foot shadows
  squashX?: number;
  squashY?: number;
  leanAngle?: number; // Optional extra roll angle (rad)
  shieldActive?: boolean;
  magnetActive?: boolean;
  score2xActive?: boolean;
  coin2xActive?: boolean;
  surferActive?: boolean;
  superShoesActive?: boolean;
  blinking?: boolean;
  hitFlash?: boolean;
  facingFront?: boolean; // True for Shop preview, false (behind-and-above) for gameplay
}

type HeroArchetype =
  | 'iron_man'
  | 'captain_america'
  | 'black_widow'
  | 'hawkeye'
  | 'hulk'
  | 'thor'
  | 'scarlet_witch'
  | 'spider_man'
  | 'black_panther'
  | 'doctor_strange'
  | 'doomsday'
  | 'guard';

export const GUARD_SKIN: RunnerSkin = {
  id: 'guard',
  name: 'Metro Guard',
  subtitle: 'Track Patrol Officer',
  price: 0,
  capColor: '#1E3A8A',
  capBrimColor: '#0F172A',
  hoodieColor: '#172554',
  hoodieAccent: '#38BDF8',
  pantsColor: '#1E293B',
  shoeColor: '#0F172A',
  shoeSoleColor: '#334155',
  skinTone: '#E8BC96',
};

interface ProjPt {
  x: number;
  y: number;
  camZ: number; // Higher = farther from camera (drawn earlier)
  s: number; // Perspective scale multiplier
}

type PartKind =
  | 'leftLeg'
  | 'rightLeg'
  | 'leftArm'
  | 'rightArm'
  | 'torso'
  | 'cape'
  | 'head';

interface DrawSlot {
  kind: PartKind;
  depth: number;
}

// Pre-allocated zero-GC scratch buffers shared across frames
const SCRATCH_P = {
  pelvis: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  spine: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  chest: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  neck: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  head: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lHip: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lKnee: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lAnkle: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lHeel: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lToe: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rHip: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rKnee: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rAnkle: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rHeel: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rToe: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lShoulder: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lElbow: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lWrist: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  lHand: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rShoulder: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rElbow: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rWrist: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
  rHand: { x: 0, y: 0, camZ: 0, s: 1 } as ProjPt,
};

const DRAW_SLOTS: DrawSlot[] = [
  { kind: 'leftLeg', depth: 0 },
  { kind: 'rightLeg', depth: 0 },
  { kind: 'leftArm', depth: 0 },
  { kind: 'rightArm', depth: 0 },
  { kind: 'torso', depth: 0 },
  { kind: 'cape', depth: 0 },
  { kind: 'head', depth: 0 },
];

const FALLBACK_ANIMATOR = new RunnerAnimator();

function resolveHero(skinId: string): HeroArchetype {
  switch (skinId) {
    case 'captain_america':
    case 'black_widow':
    case 'hawkeye':
    case 'hulk':
    case 'thor':
    case 'scarlet_witch':
    case 'spider_man':
    case 'black_panther':
    case 'doctor_strange':
    case 'doomsday':
    case 'guard':
      return skinId;
    default:
      return 'iron_man';
  }
}

/**
 * Projects runner-local 3D joint coordinates (x right, y up, z forward) onto 2D canvas
 * from behind-and-above (gameplay) or front-slightly-above (Shop preview).
 * Controlled Z foreshortening prevents legs/feet from rising visually into the pelvis or flailing wildly.
 */
function projectLocal(
  v: Vec3Mut,
  u: number,
  facingFront: boolean,
  out: ProjPt,
  widthScale = 1,
  jetpackBlend = 0
): void {
  if (!facingFront) {
    const camZ = v.z; // +Z is farther away down the track, -Z is closer to camera
    const persp = 1 / (1 + camZ * (0.16 + jetpackBlend * 0.06));
    const zLift = 0.17 + jetpackBlend * 0.28;
    out.x = v.x * widthScale * u * persp;
    out.y = -(v.y + camZ * zLift) * u * persp;
    out.camZ = camZ;
    out.s = persp;
  } else {
    const camZ = -v.z;
    const persp = 1 / (1 + camZ * 0.15);
    out.x = -v.x * widthScale * u * persp;
    out.y = -(v.y + camZ * 0.12) * u * persp;
    out.camZ = camZ;
    out.s = persp;
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function isFemaleHero(hero: HeroArchetype): boolean {
  return hero === 'black_widow' || hero === 'scarlet_witch';
}

/**
 * Draws an anatomically sculpted human limb segment from joint A (radius rA) to joint B (radius rB)
 * with subtle organic muscle-belly curvature (quads, calves, biceps, forearms), smooth 3D cylindrical
 * shading, and refined non-robotic contour stroke.
 */
function drawTaperedLimb(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  rA: number,
  bx: number,
  by: number,
  rB: number,
  fillColor: string,
  highlightColor: string,
  outline: string,
  strokeW: number,
  bulge = 0.14,
  blendStartCap = false
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.sqrt(dx * dx + dy * dy);

  ctx.fillStyle = fillColor;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.85, strokeW * 0.78);

  if (dist < Math.abs(rA - rB) + 0.5) {
    const r = Math.max(rA, rB);
    const cx = rA >= rB ? ax : bx;
    const cy = rA >= rB ? ay : by;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (strokeW > 0 && !blendStartCap) ctx.stroke();
    return;
  }

  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const baseAngle = Math.atan2(dy, dx);
  const spread = Math.acos(Math.max(-0.98, Math.min(0.98, (rA - rB) / dist)));

  const a1 = baseAngle + spread;
  const a2 = baseAngle - spread;

  const pA1x = ax + Math.cos(a1) * rA;
  const pA1y = ay + Math.sin(a1) * rA;
  const pA2x = ax + Math.cos(a2) * rA;
  const pA2y = ay + Math.sin(a2) * rA;
  const pB1x = bx + Math.cos(a1) * rB;
  const pB1y = by + Math.sin(a1) * rB;
  const pB2x = bx + Math.cos(a2) * rB;
  const pB2y = by + Math.sin(a2) * rB;

  // Muscle belly peaks slightly closer to proximal joint (t = 0.42) for realistic quad/calf/bicep taper
  const bellyT = 0.42;
  const avgR = (rA + rB) * 0.5;
  const bulgePx = avgR * bulge;

  const c1x = pA2x + (pB2x - pA2x) * bellyT - nx * bulgePx;
  const c1y = pA2y + (pB2y - pA2y) * bellyT - ny * bulgePx;
  const c2x = pB1x + (pA1x - pB1x) * (1 - bellyT) + nx * bulgePx;
  const c2y = pB1y + (pA1y - pB1y) * (1 - bellyT) + ny * bulgePx;

  ctx.beginPath();
  ctx.arc(ax, ay, rA, a1, a2, false);
  ctx.quadraticCurveTo(c1x, c1y, pB2x, pB2y);
  ctx.arc(bx, by, rB, a2, a1, false);
  ctx.quadraticCurveTo(c2x, c2y, pA1x, pA1y);
  ctx.closePath();
  ctx.fill();

  // Smooth 3D organic muscle shading across limb diameter (warm lit edge -> soft ambient shadow -> subtle rim bounce)
  if (dist > 2) {
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;
    const cylGrad = ctx.createLinearGradient(
      midX - nx * avgR * 1.1,
      midY - ny * avgR * 1.1,
      midX + nx * avgR * 1.1,
      midY + ny * avgR * 1.1
    );
    cylGrad.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
    cylGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
    cylGrad.addColorStop(0.68, 'rgba(15, 23, 42, 0.11)');
    cylGrad.addColorStop(0.92, 'rgba(2, 6, 23, 0.26)');
    cylGrad.addColorStop(1, 'rgba(148, 163, 184, 0.08)');
    ctx.fillStyle = cylGrad;
    ctx.fill();
  }

  if (strokeW > 0) {
    if (blendStartCap) {
      // Seamless human shoulder/hip transition: stroke outer limb sides & distal end without a dark socket seam!
      ctx.beginPath();
      ctx.moveTo(pA2x, pA2y);
      ctx.quadraticCurveTo(c1x, c1y, pB2x, pB2y);
      ctx.arc(bx, by, rB, a2, a1, false);
      ctx.quadraticCurveTo(c2x, c2y, pA1x, pA1y);
      ctx.stroke();
    } else {
      ctx.stroke();
    }
  }

  // Soft anatomical rim sheen along sunlit upper/outer muscle curve
  if (highlightColor && dist > 2) {
    const sign = ny < 0 ? 1 : -1;
    const hxA = ax + nx * sign * rA * 0.42;
    const hyA = ay + ny * sign * rA * 0.42;
    const hxB = bx + nx * sign * rB * 0.42;
    const hyB = by + ny * sign * rB * 0.42;
    const hCx = hxA + (hxB - hxA) * bellyT + nx * sign * bulgePx * 0.55;
    const hCy = hyA + (hyB - hyA) * bellyT + ny * sign * bulgePx * 0.55;

    ctx.save();
    ctx.strokeStyle = highlightColor;
    ctx.lineWidth = Math.max(0.9, avgR * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hxA, hyA);
    ctx.quadraticCurveTo(hCx, hCy, hxB, hyB);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Draws a seamless 3D-shaded anatomical joint blend over hips, knees, elbows, and shoulders.
 * Defaults to NO harsh circle outline so joints look like continuous real human limbs rather than robot hinges.
 */
function drawJointCap(
  ctx: CanvasRenderingContext2D,
  jx: number,
  jy: number,
  r: number,
  fillColor: string,
  outline: string,
  strokeW: number,
  highlight = true,
  strokeJoint = false
): void {
  if (r <= 0.5) return;
  ctx.fillStyle = fillColor;
  ctx.beginPath();
  ctx.arc(jx, jy, r, 0, Math.PI * 2);
  ctx.fill();

  const sphereGrad = ctx.createRadialGradient(
    jx - r * 0.34,
    jy - r * 0.34,
    r * 0.08,
    jx,
    jy,
    r
  );
  sphereGrad.addColorStop(0, highlight ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.1)');
  sphereGrad.addColorStop(0.58, 'rgba(0, 0, 0, 0)');
  sphereGrad.addColorStop(1, 'rgba(2, 6, 23, 0.22)');
  ctx.fillStyle = sphereGrad;
  ctx.fill();

  if (strokeJoint && strokeW > 0) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(0.85, strokeW * 0.65);
    ctx.stroke();
  }
}

/**
 * Draws a sculpted natural human hand/fist oriented along the forearm axis (wrist -> hand),
 * replacing robotic ball hands with an organic tapered palm, knuckle contour, and tucked thumb.
 */
function drawHumanHand(
  ctx: CanvasRenderingContext2D,
  wristX: number,
  wristY: number,
  handX: number,
  handY: number,
  rHand: number,
  fillColor: string,
  outline: string,
  strokeW: number,
  isRightArm: boolean
): void {
  const angle = Math.atan2(handY - wristY, handX - wristX);
  const thumbSide = isRightArm ? -1 : 1;

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(angle);

  // Sculpted tapered hand / athletic clenched fist silhouette
  ctx.fillStyle = fillColor;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.85, strokeW * 0.72);
  ctx.beginPath();
  ctx.moveTo(-rHand * 0.78, -rHand * 0.52);
  ctx.quadraticCurveTo(rHand * 0.15, -rHand * 0.74, rHand * 0.92, -rHand * 0.38);
  ctx.quadraticCurveTo(rHand * 1.18, 0, rHand * 0.88, rHand * 0.44);
  ctx.quadraticCurveTo(rHand * 0.1, rHand * 0.72, -rHand * 0.78, rHand * 0.52);
  ctx.quadraticCurveTo(-rHand * 0.96, 0, -rHand * 0.78, -rHand * 0.52);
  ctx.closePath();
  ctx.fill();

  // Subtle 3D palm/knuckle shading
  const hGrad = ctx.createRadialGradient(
    -rHand * 0.1,
    -rHand * 0.22,
    rHand * 0.1,
    0,
    0,
    rHand * 1.1
  );
  hGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  hGrad.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
  hGrad.addColorStop(1, 'rgba(15, 23, 42, 0.24)');
  ctx.fillStyle = hGrad;
  ctx.fill();
  ctx.stroke();

  // Natural tucked thumb contour on inner side of hand
  ctx.fillStyle = fillColor;
  ctx.beginPath();
  ctx.ellipse(
    rHand * 0.08,
    thumbSide * rHand * 0.56,
    rHand * 0.42,
    rHand * 0.24,
    thumbSide * 0.25,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  fill: string,
  stroke: string,
  strokeW: number
): void {
  const innerR = outerR * 0.42;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke && strokeW > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeW;
    ctx.stroke();
  }
}

function drawVibraniumShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  outline: string,
  strokeW: number,
  skewX = 1
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(skewX, 1);
  ctx.strokeStyle = outline;
  ctx.lineWidth = strokeW;

  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.76, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1D4ED8';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
  ctx.fill();

  drawFivePointStar(ctx, 0, 0, r * 0.29, '#FFFFFF', '', 0);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.arc(-r * 0.24, -r * 0.24, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawMjolnirInHand(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  u: number,
  clockSec: number,
  wristAngle: number,
  outline: string,
  strokeW: number
): void {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(wristAngle);

  ctx.fillStyle = '#78350F';
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(1.2, strokeW * 0.8);
  roundRectPath(ctx, -u * 0.04, -u * 0.05, u * 0.08, u * 0.24, u * 0.03);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  roundRectPath(ctx, -u * 0.16, -u * 0.22, u * 0.32, u * 0.18, u * 0.04);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(-u * 0.11, -u * 0.17, u * 0.22, u * 0.08);

  const spark = Math.sin(clockSec * 14);
  ctx.strokeStyle = spark > 0 ? '#7DD3FC' : '#38BDF8';
  ctx.lineWidth = Math.max(1.2, u * 0.028);
  ctx.beginPath();
  ctx.moveTo(-u * 0.18, -u * 0.16);
  ctx.lineTo(-u * 0.08, -u * 0.25 + spark * u * 0.03);
  ctx.lineTo(u * 0.05, -u * 0.2);
  ctx.lineTo(u * 0.18, -u * 0.26 - spark * u * 0.03);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws an articulated 2-bone leg (thigh tapered prism -> knee sphere cap -> shin tapered prism ->
 * ankle cap -> chunky articulated boot with visible heel-to-toe roll & sole on rear kick-up).
 */
function drawArticulatedLeg(
  ctx: CanvasRenderingContext2D,
  leg: FootRigOutput,
  hipP: ProjPt,
  kneeP: ProjPt,
  ankleP: ProjPt,
  heelP: ProjPt,
  toeP: ProjPt,
  u: number,
  hero: HeroArchetype,
  skin: RunnerSkin,
  outline: string,
  strokeW: number,
  hitFlash: boolean,
  facingFront: boolean,
  superShoesActive = false
): void {
  const isHulk = hero === 'hulk';
  const isFemale = isFemaleHero(hero);
  const bulk = isHulk ? 1.24 : isFemale ? 0.91 : 0.98;
  const thighColor = hitFlash ? '#E2E8F0' : skin.pantsColor;
  const shinColor = hitFlash
    ? '#E2E8F0'
    : isHulk
      ? '#22C55E'
      : hero === 'spider_man'
        ? '#DC2626'
        : skin.pantsColor;
  const kneeArmor =
    hitFlash
      ? '#FFFFFF'
      : hero === 'iron_man'
        ? '#FACC15'
        : hero === 'captain_america'
          ? '#1E3A8A'
          : hero === 'hulk'
            ? '#16A34A'
            : hero === 'black_panther'
              ? '#4C1D95'
              : hero === 'spider_man'
                ? '#DC2626'
                : hero === 'hawkeye'
                  ? '#3B0764'
                  : hero === 'scarlet_witch'
                    ? '#7F1D1D'
                    : hero === 'thor'
                      ? '#475569'
                      : skin.pantsColor;
  const bootColor = hitFlash ? '#FFFFFF' : superShoesActive ? '#22C55E' : skin.shoeColor;
  const soleColor = hitFlash ? '#E2E8F0' : superShoesActive ? '#FACC15' : skin.shoeSoleColor;

  // Natural human thigh -> knee -> slim ankle proportions
  const rHip = u * (isFemale ? 0.124 : 0.118) * (isHulk ? 1.24 : 1.0) * hipP.s;
  const rKnee = u * 0.084 * bulk * kneeP.s;
  const rAnkle = u * 0.062 * bulk * ankleP.s;

  // Determine whether shin is closer to camera than knee (clean rear kick-up overlap)
  const shinCloser = ankleP.camZ < kneeP.camZ;

  const drawThigh = () => {
    drawTaperedLimb(
      ctx,
      hipP.x,
      hipP.y,
      rHip,
      kneeP.x,
      kneeP.y,
      rKnee,
      thighColor,
      'rgba(255, 255, 255, 0.14)',
      outline,
      strokeW,
      isHulk ? 0.22 : isFemale ? 0.17 : 0.16,
      hero !== 'iron_man'
    );
    // Full-HD Iron Man Mark 85 brushed-gold thigh armor & metallic specular strip
    if (hero === 'iron_man' && !hitFlash) {
      const mx = (hipP.x + kneeP.x) * 0.5;
      const my = (hipP.y + kneeP.y) * 0.5;
      drawTaperedLimb(
        ctx,
        hipP.x + (mx - hipP.x) * 0.22,
        hipP.y + (my - hipP.y) * 0.22,
        rHip * 0.66,
        kneeP.x + (mx - kneeP.x) * 0.22,
        kneeP.y + (my - kneeP.y) * 0.22,
        rKnee * 0.64,
        '#EAB308',
        'rgba(254, 249, 195, 0.55)',
        '#090D1A',
        Math.max(0.85, strokeW * 0.58),
        0.1
      );
      // Razor-sharp metallic seam & specular glint down thigh plate
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.72)';
      ctx.lineWidth = Math.max(0.9, rHip * 0.14);
      ctx.beginPath();
      ctx.moveTo(hipP.x + (mx - hipP.x) * 0.32 - rHip * 0.18, hipP.y + (my - hipP.y) * 0.32);
      ctx.lineTo(kneeP.x + (mx - kneeP.x) * 0.3 - rKnee * 0.16, kneeP.y + (my - kneeP.y) * 0.3);
      ctx.stroke();
      ctx.restore();
    }
  };

  const drawShinAndBoot = () => {
    drawTaperedLimb(
      ctx,
      kneeP.x,
      kneeP.y,
      rKnee * 0.96,
      ankleP.x,
      ankleP.y,
      rAnkle,
      shinColor,
      hero === 'iron_man' ? 'rgba(254, 202, 202, 0.38)' : 'rgba(255, 255, 255, 0.14)',
      outline,
      strokeW,
      isHulk ? 0.24 : 0.19
    );
    // Full-HD Iron Man Mark 85 shin greave metallic highlight & gold ankle collar
    if (hero === 'iron_man' && !hitFlash) {
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 226, 226, 0.65)';
      ctx.lineWidth = Math.max(0.95, rKnee * 0.16);
      ctx.beginPath();
      ctx.moveTo(kneeP.x - rKnee * 0.24, kneeP.y + (ankleP.y - kneeP.y) * 0.16);
      ctx.lineTo(ankleP.x - rAnkle * 0.2, ankleP.y - (ankleP.y - kneeP.y) * 0.18);
      ctx.stroke();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = Math.max(1.0, rAnkle * 0.28);
      ctx.beginPath();
      ctx.moveTo(ankleP.x - rAnkle * 0.72, ankleP.y - rAnkle * 0.35);
      ctx.lineTo(ankleP.x + rAnkle * 0.72, ankleP.y - rAnkle * 0.35);
      ctx.stroke();
      ctx.restore();
    }
    drawJointCap(ctx, ankleP.x, ankleP.y, rAnkle * 0.96, bootColor, outline, strokeW, false, false);

    // Sleek athletic fitted boot/sneaker showing clean heel-to-toe roll & readable rear sole
    const bootScale = ankleP.s;
    const soleVisibleFromBehind = !facingFront && leg.footPitch < -0.35;
    const soleVisibleFromFront = facingFront && leg.footPitch > 0.16;

    const bx = (heelP.x + toeP.x) * 0.5;
    const by = (heelP.y + toeP.y) * 0.5;
    const bootW = u * 0.106 * bulk * bootScale;
    const bootH = u * 0.08 * bulk * bootScale;

    if (soleVisibleFromBehind) {
      const soleFactor = Math.min(1, (-leg.footPitch - 0.34) / 0.62);
      const bootY = ankleP.y + u * 0.024 * bootScale;
      ctx.fillStyle = bootColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.ellipse(
        ankleP.x,
        bootY,
        bootW * 0.98,
        bootH * (0.98 + soleFactor * 0.2),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.stroke();

      const soleY = ankleP.y + u * (0.044 - soleFactor * 0.02) * bootScale;
      const soleH = bootH * (0.58 + soleFactor * 0.44);
      ctx.fillStyle = soleColor;
      ctx.beginPath();
      ctx.ellipse(ankleP.x, soleY, bootW * 0.86, soleH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (hero === 'iron_man') {
        // Crisp 3-ring Mark 85 boot thruster nozzle
        ctx.fillStyle = '#0284C7';
        ctx.beginPath();
        ctx.ellipse(ankleP.x, soleY, bootW * 0.56, soleH * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.ellipse(ankleP.x, soleY, bootW * 0.4, soleH * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(ankleP.x, soleY, bootW * 0.22, soleH * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (hero === 'doomsday' || hero === 'black_panther') {
        ctx.fillStyle = hero === 'black_panther' ? '#D8B4FE' : '#6EE7B7';
        ctx.beginPath();
        ctx.ellipse(ankleP.x, soleY, bootW * 0.42, soleH * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = Math.max(1, u * 0.018 * bootScale);
        ctx.beginPath();
        ctx.moveTo(ankleP.x - bootW * 0.48, soleY - soleH * 0.24);
        ctx.lineTo(ankleP.x + bootW * 0.48, soleY - soleH * 0.24);
        ctx.moveTo(ankleP.x - bootW * 0.48, soleY + soleH * 0.2);
        ctx.lineTo(ankleP.x + bootW * 0.48, soleY + soleH * 0.2);
        ctx.stroke();
      }
    } else {
      drawTaperedLimb(
        ctx,
        heelP.x,
        heelP.y - u * 0.03 * bootScale,
        u * 0.088 * bulk * bootScale,
        toeP.x,
        toeP.y - u * 0.022 * bootScale,
        u * 0.085 * bulk * bootScale,
        bootColor,
        'rgba(255, 255, 255, 0.18)',
        outline,
        strokeW
      );

      ctx.fillStyle = soleColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, strokeW * 0.75);
      ctx.beginPath();
      ctx.ellipse(
        bx,
        Math.max(heelP.y, toeP.y) + u * 0.014 * bootScale,
        bootW * (superShoesActive ? 1.2 : facingFront ? 1.04 : 0.96),
        soleVisibleFromFront ? bootH * 0.56 : bootH * (superShoesActive ? 0.55 : 0.42),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.stroke();
    }

    // Glowing Jumping Shoes coiled gold jump-spring mounted under each sneaker!
    if (superShoesActive && !hitFlash) {
      const spX = soleVisibleFromBehind ? ankleP.x : bx;
      const spTopY = Math.max(ankleP.y, heelP.y, toeP.y) + u * 0.03 * bootScale;
      const spW = bootW * 0.72;
      const spH = u * 0.095 * bootScale;
      ctx.save();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = Math.max(1.8, u * 0.028 * bootScale);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(spX - spW, spTopY);
      ctx.lineTo(spX + spW, spTopY + spH * 0.34);
      ctx.lineTo(spX - spW, spTopY + spH * 0.68);
      ctx.lineTo(spX + spW, spTopY + spH);
      ctx.stroke();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.beginPath();
      ctx.ellipse(spX, spTopY + spH * 0.4, bootW * 1.15, spH * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    void by;
  };

  // Seamless organic hip & knee joint blending (no harsh robotic ring outlines!)
  drawJointCap(ctx, hipP.x, hipP.y, rHip * 0.94, thighColor, outline, strokeW, false, false);
  const showArmoredKneeRim = hero === 'iron_man';

  if (shinCloser) {
    drawThigh();
    drawJointCap(ctx, kneeP.x, kneeP.y, rKnee * 0.98, kneeArmor, outline, strokeW, true, showArmoredKneeRim);
    drawShinAndBoot();
  } else {
    drawShinAndBoot();
    drawJointCap(ctx, kneeP.x, kneeP.y, rKnee * 0.98, kneeArmor, outline, strokeW, true, showArmoredKneeRim);
    drawThigh();
  }
}

/**
 * Draws an articulated 2-bone arm (upper arm tapered prism -> elbow sphere cap ->
 * forearm tapered prism -> chunky armored fist/gauntlet) with optional Mjolnir/repulsor.
 */
function drawArticulatedArm(
  ctx: CanvasRenderingContext2D,
  _arm: ArmRigOutput,
  shoulderP: ProjPt,
  elbowP: ProjPt,
  wristP: ProjPt,
  handP: ProjPt,
  u: number,
  hero: HeroArchetype,
  outline: string,
  strokeW: number,
  hitFlash: boolean,
  isRightArm: boolean,
  clockSec: number,
  accessoryLag: number
): void {
  const isHulk = hero === 'hulk';
  const isFemale = isFemaleHero(hero);
  const bulk = isHulk ? 1.3 : isFemale ? 0.84 : 0.96;

  let sleeveColor = '#334155';
  let forearmColor = '#64748B';
  let gauntletColor = '#94A3B8';
  let pauldronColor = '#64748B';

  if (hitFlash) {
    sleeveColor = forearmColor = gauntletColor = pauldronColor = '#FFFFFF';
  } else {
    switch (hero) {
      case 'iron_man':
        sleeveColor = '#FACC15';
        forearmColor = '#DC2626';
        gauntletColor = '#DC2626';
        pauldronColor = '#DC2626';
        break;
      case 'captain_america':
        sleeveColor = '#1E3A8A';
        forearmColor = '#B91C1C';
        gauntletColor = '#991B1B';
        pauldronColor = '#1E3A8A';
        break;
      case 'black_widow':
        sleeveColor = '#18181B';
        forearmColor = '#18181B';
        gauntletColor = '#27272A';
        pauldronColor = '#27272A';
        break;
      case 'hawkeye':
        sleeveColor = '#3B0764';
        forearmColor = '#1E1B4B';
        gauntletColor = '#5B21B6';
        pauldronColor = '#5B21B6';
        break;
      case 'hulk':
        sleeveColor = '#22C55E';
        forearmColor = '#16A34A';
        gauntletColor = '#22C55E';
        pauldronColor = '#22C55E';
        break;
      case 'thor':
        sleeveColor = '#475569';
        forearmColor = '#94A3B8';
        gauntletColor = '#94A3B8';
        pauldronColor = '#64748B';
        break;
      case 'scarlet_witch':
        sleeveColor = '#7F1D1D';
        forearmColor = '#991B1B';
        gauntletColor = '#F5CFB5';
        pauldronColor = '#991B1B';
        break;
      case 'spider_man':
        sleeveColor = '#1D4ED8';
        forearmColor = '#DC2626';
        gauntletColor = '#DC2626';
        pauldronColor = '#DC2626';
        break;
      case 'black_panther':
        sleeveColor = '#111827';
        forearmColor = '#1F2937';
        gauntletColor = '#0F172A';
        pauldronColor = '#1E1B4B';
        break;
      case 'doctor_strange':
        sleeveColor = '#1E3A8A';
        forearmColor = '#1E293B';
        gauntletColor = '#F2C5A2';
        pauldronColor = '#1E3A8A';
        break;
      case 'guard':
        sleeveColor = '#172554';
        forearmColor = '#1E3A8A';
        gauntletColor = '#E8BC96';
        pauldronColor = '#172554';
        break;
      default:
        sleeveColor = '#334155';
        forearmColor = '#64748B';
        gauntletColor = '#94A3B8';
        pauldronColor = '#334155';
    }
  }

  // Natural athletic human arm proportions (sleek deltoid -> bicep -> tapered forearm -> slender wrist)
  const rShoulder = u * 0.08 * bulk * shoulderP.s;
  const rElbow = u * 0.064 * bulk * elbowP.s;
  const rWrist = u * 0.052 * bulk * wristP.s;
  const rHand = u * 0.07 * (isHulk ? 1.32 : isFemale ? 0.84 : 0.94) * handP.s;

  const forearmCloser = handP.camZ < shoulderP.camZ;

  const drawUpper = () => {
    drawTaperedLimb(
      ctx,
      shoulderP.x,
      shoulderP.y,
      rShoulder,
      elbowP.x,
      elbowP.y,
      rElbow,
      sleeveColor,
      hero === 'iron_man' ? 'rgba(254, 249, 195, 0.52)' : 'rgba(255, 255, 255, 0.18)',
      outline,
      strokeW,
      isHulk ? 0.24 : 0.17,
      hero !== 'iron_man'
    );
    // Crisp Mark 85 brushed-gold bicep specular glint & crimson deltoid cap seam
    if (hero === 'iron_man' && !hitFlash) {
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.72)';
      ctx.lineWidth = Math.max(0.85, rShoulder * 0.14);
      ctx.beginPath();
      ctx.moveTo(shoulderP.x + (elbowP.x - shoulderP.x) * 0.25 - rShoulder * 0.22, shoulderP.y + (elbowP.y - shoulderP.y) * 0.25);
      ctx.lineTo(shoulderP.x + (elbowP.x - shoulderP.x) * 0.78 - rElbow * 0.18, shoulderP.y + (elbowP.y - shoulderP.y) * 0.78);
      ctx.stroke();
      ctx.restore();
    }
  };

  const drawForearmAndFist = () => {
    drawTaperedLimb(
      ctx,
      elbowP.x,
      elbowP.y,
      rElbow * 0.96,
      wristP.x,
      wristP.y,
      rWrist,
      forearmColor,
      hero === 'iron_man' ? 'rgba(254, 202, 202, 0.44)' : 'rgba(255, 255, 255, 0.2)',
      outline,
      strokeW,
      isHulk ? 0.2 : 0.15,
      hero !== 'iron_man'
    );

    // Full-HD Iron Man gold gauntlet cuff & specular highlight
    if (hero === 'iron_man' && !hitFlash) {
      drawJointCap(ctx, wristP.x, wristP.y, rWrist * 1.06, '#FACC15', '#090D1A', Math.max(0.75, strokeW * 0.55), true, true);
    }

    // Black Widow electric-blue Widow's Bite wrist bracelets
    if (hero === 'black_widow' && !hitFlash) {
      drawJointCap(ctx, wristP.x, wristP.y, rWrist * 1.18, '#38BDF8', outline, Math.max(0.8, strokeW * 0.55), true, true);
    }

    // Black Panther glowing violet Vibranium wrist ring
    if (hero === 'black_panther' && !hitFlash) {
      drawJointCap(ctx, wristP.x, wristP.y, rWrist * 1.14, '#A855F7', outline, Math.max(0.8, strokeW * 0.55), false, true);
    }

    // Sculpted natural human hand/fist oriented along forearm (replaces robotic ball hand!)
    drawHumanHand(
      ctx,
      wristP.x,
      wristP.y,
      handP.x,
      handP.y,
      rHand,
      gauntletColor,
      outline,
      strokeW,
      isRightArm
    );

    // Iron Man high-definition 3-ring cyan palm repulsor
    if (hero === 'iron_man' && !hitFlash) {
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 0.18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scarlet Witch glowing crimson Chaos Magic energy sphere around hands!
    if (hero === 'scarlet_witch' && !hitFlash) {
      const pulse = 1 + 0.16 * Math.sin(clockSec * 12 + (isRightArm ? 0 : Math.PI));
      ctx.save();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.36)';
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 1.65 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FDA4AF';
      ctx.lineWidth = Math.max(1.1, u * 0.022);
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 1.22 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Doctor Strange golden Eldritch magic mandala ring around hand!
    if (hero === 'doctor_strange' && !hitFlash) {
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = Math.max(1.2, u * 0.024);
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 1.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = Math.max(0.9, u * 0.015);
      ctx.beginPath();
      ctx.arc(handP.x, handP.y, rHand * 1.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Thor's Uru-steel Mjolnir in right hand
    if (hero === 'thor' && isRightArm) {
      const forearmAngle = Math.atan2(handP.y - elbowP.y, handP.x - elbowP.x);
      drawMjolnirInHand(
        ctx,
        handP.x,
        handP.y,
        u * handP.s,
        clockSec,
        forearmAngle * 0.35 + 0.35 + accessoryLag * 0.8,
        outline,
        strokeW
      );
    }
  };

  // Seamless organic elbow blend (NO action-figure ball-joint spheres on human shoulders!)
  if (forearmCloser) {
    drawUpper();
    drawJointCap(ctx, elbowP.x, elbowP.y, rElbow * 0.92, forearmColor, outline, strokeW, false, false);
    drawForearmAndFist();
  } else {
    drawForearmAndFist();
    drawJointCap(ctx, elbowP.x, elbowP.y, rElbow * 0.92, forearmColor, outline, strokeW, false, false);
    drawUpper();
  }

  // Armored shoulder pauldron ONLY on mechanical Mark 85 Iron Man armor; organic humans flow seamlessly from torso
  if (hero === 'iron_man') {
    drawJointCap(
      ctx,
      shoulderP.x,
      shoulderP.y,
      rShoulder * 1.04,
      pauldronColor,
      outline,
      strokeW,
      true,
      true
    );
  }
}

/**
 * Draws a dynamic cape/cloak (Thor crimson / Doomsday emerald) driven by spring-damped secondary motion.
 */
function drawSpringCape(
  ctx: CanvasRenderingContext2D,
  rig: RunnerRigFrame,
  u: number,
  hero: HeroArchetype,
  outline: string,
  strokeW: number,
  facingFront: boolean
): void {
  const capeColor =
    hero === 'thor'
      ? '#B91C1C'
      : hero === 'doctor_strange'
        ? '#DC2626'
        : hero === 'scarlet_witch'
          ? '#881337'
          : '#065F46';
  const capeShade =
    hero === 'thor' || hero === 'doctor_strange'
      ? '#991B1B'
      : hero === 'scarlet_witch'
        ? '#4C0519'
        : '#022C22';
  const capeTrim =
    hero === 'scarlet_witch' ? '#FB7185' : hero === 'doctor_strange' ? '#F59E0B' : '#FACC15';

  const ls = SCRATCH_P.lShoulder;
  const rs = SCRATCH_P.rShoulder;
  const pel = SCRATCH_P.pelvis;

  const lift = rig.secondary.capeLift;
  const sway = rig.secondary.capeSway * (facingFront ? -1 : 1);
  const wave1 = Math.sin(rig.secondary.capeWavePhase) * u * 0.065;
  const wave2 = Math.cos(rig.secondary.capeWavePhase * 1.35) * u * 0.045;

  const isCoatTail = hero === 'scarlet_witch';
  const capeLen = u * ((isCoatTail ? 0.68 : 0.84) - rig.slideBlend * 0.25 + Math.max(-0.1, lift * 0.14));
  const hemY = pel.y + u * ((isCoatTail ? 0.24 : 0.34) - lift * 0.3 - rig.slideBlend * 0.16);
  const spread = u * ((isCoatTail ? 0.34 : facingFront ? 0.45 : 0.38) + Math.abs(lift) * 0.1);

  const midTopX = (ls.x + rs.x) * 0.5;
  const midTopY = (ls.y + rs.y) * 0.5;
  const hemCenterX = midTopX + sway * u * 0.42 + wave1;
  const shoulderOut = facingFront && !isCoatTail ? u * 0.055 : 0;
  const shSign = rs.x >= ls.x ? 1 : -1;

  ctx.save();
  ctx.fillStyle = capeColor;
  ctx.strokeStyle = outline;
  ctx.lineWidth = strokeW;

  ctx.beginPath();
  ctx.moveTo(ls.x - shSign * shoulderOut, ls.y - u * 0.02);
  ctx.lineTo(rs.x + shSign * shoulderOut, rs.y - u * 0.02);
  ctx.quadraticCurveTo(
    rs.x + sway * u * 0.22 + u * (facingFront ? 0.13 : 0.08),
    midTopY + capeLen * 0.48,
    hemCenterX + spread + wave2,
    hemY
  );
  ctx.quadraticCurveTo(
    hemCenterX,
    hemY - u * (0.055 + lift * 0.06) + wave2 * 0.4,
    hemCenterX - spread + wave2 * 0.6,
    hemY
  );
  ctx.quadraticCurveTo(
    ls.x + sway * u * 0.22 - u * (facingFront ? 0.13 : 0.08),
    midTopY + capeLen * 0.48,
    ls.x - shSign * shoulderOut,
    ls.y - u * 0.02
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dynamic cloth fold shadow line
  ctx.strokeStyle = capeShade;
  ctx.lineWidth = Math.max(1.2, u * 0.025);
  ctx.beginPath();
  ctx.moveTo(midTopX - u * 0.08, midTopY + u * 0.06);
  ctx.quadraticCurveTo(
    midTopX + sway * u * 0.18 - u * 0.05,
    (midTopY + hemY) * 0.52,
    hemCenterX - spread * 0.32,
    hemY - u * 0.06
  );
  ctx.moveTo(midTopX + u * 0.08, midTopY + u * 0.06);
  ctx.quadraticCurveTo(
    midTopX + sway * u * 0.18 + u * 0.05,
    (midTopY + hemY) * 0.52,
    hemCenterX + spread * 0.32,
    hemY - u * 0.06
  );
  ctx.stroke();

  // Gold embroidered hem trim
  ctx.strokeStyle = capeTrim;
  ctx.lineWidth = Math.max(1.4, u * 0.03);
  ctx.beginPath();
  ctx.moveTo(hemCenterX - spread * 0.84 + wave2 * 0.6, hemY - u * 0.055);
  ctx.quadraticCurveTo(
    hemCenterX,
    hemY - u * (0.1 + lift * 0.05),
    hemCenterX + spread * 0.84 + wave2,
    hemY - u * 0.055
  );
  ctx.stroke();

  // Twin gold shoulder clasps in back view
  if (!facingFront) {
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1, strokeW * 0.65);
    ctx.beginPath();
    ctx.arc(ls.x + (rs.x - ls.x) * 0.16, ls.y + u * 0.04, u * 0.052, 0, Math.PI * 2);
    ctx.arc(rs.x - (rs.x - ls.x) * 0.16, rs.y + u * 0.04, u * 0.052, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws the sculpted torso bridging pelvis -> chest with genuine 3D yaw twist, forward pitch
 * foreshortening, and hero-specific armor/shield/jetpack details.
 */
function drawArticulatedTorso(
  ctx: CanvasRenderingContext2D,
  rig: RunnerRigFrame,
  u: number,
  hero: HeroArchetype,
  skin: RunnerSkin,
  outline: string,
  strokeW: number,
  hitFlash: boolean,
  facingFront: boolean
): void {
  const armor = hitFlash ? '#FFFFFF' : skin.hoodieColor;
  const isFemale = isFemaleHero(hero);
  const isHulk = hero === 'hulk';
  const ls = SCRATCH_P.lShoulder;
  const rs = SCRATCH_P.rShoulder;
  const lh = SCRATCH_P.lHip;
  const rh = SCRATCH_P.rHip;
  const chest = SCRATCH_P.chest;
  const neck = SCRATCH_P.neck;
  const pel = SCRATCH_P.pelvis;

  const shSpan = rs.x - ls.x;
  const shDir = shSpan >= 0 ? 1 : -1;
  const absSpan = Math.max(u * 0.28, Math.abs(shSpan));
  const hipHalf = Math.max(
    u * (isFemale ? 0.215 : isHulk ? 0.24 : 0.2),
    Math.abs(rh.x - lh.x) * (isFemale ? 0.78 : 0.72)
  );
  const waistHalf = absSpan * (isFemale ? 0.27 : isHulk ? 0.39 : 0.34);
  const ribHalf = absSpan * (isFemale ? 0.39 : isHulk ? 0.49 : 0.45);
  const neckBaseHalf = u * (isFemale ? 0.068 : isHulk ? 0.125 : 0.088) * chest.s;

  const waistY = pel.y - (pel.y - chest.y) * 0.28;
  const ribY = chest.y + (pel.y - chest.y) * 0.32;
  const neckY = Math.min(ls.y, rs.y) - u * (isHulk ? 0.115 : 0.085) * chest.s;
  const trapX = (ls.x + rs.x) * 0.5;

  // Seamless sculpted human lower pelvis/hips (blends naturally with upper legs, no chunky belt block)
  ctx.fillStyle = hitFlash ? '#E2E8F0' : skin.pantsColor;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.85, strokeW * 0.76);
  ctx.beginPath();
  ctx.moveTo(pel.x - shDir * waistHalf, waistY);
  ctx.quadraticCurveTo(
    pel.x - shDir * hipHalf * 1.08,
    pel.y - u * 0.02 * pel.s,
    pel.x - shDir * hipHalf * 0.88,
    pel.y + u * 0.095 * pel.s
  );
  ctx.quadraticCurveTo(pel.x, pel.y + u * 0.155 * pel.s, pel.x + shDir * hipHalf * 0.88, pel.y + u * 0.095 * pel.s);
  ctx.quadraticCurveTo(
    pel.x + shDir * hipHalf * 1.08,
    pel.y - u * 0.02 * pel.s,
    pel.x + shDir * waistHalf,
    waistY
  );
  ctx.closePath();
  ctx.fill();

  const pelGrad = ctx.createLinearGradient(pel.x - hipHalf, pel.y, pel.x + hipHalf, pel.y);
  pelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  pelGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  pelGrad.addColorStop(1, 'rgba(2, 6, 23, 0.24)');
  ctx.fillStyle = pelGrad;
  ctx.fill();
  ctx.stroke();

  // Organic anatomical human torso path (flows naturally out into deltoids so arms connect seamlessly!)
  const shoulderCapPad = u * (isHulk ? 0.055 : isFemale ? 0.028 : 0.042);
  const lsOuterX = ls.x - shDir * shoulderCapPad;
  const rsOuterX = rs.x + shDir * shoulderCapPad;
  const traceTorsoPath = () => {
    ctx.beginPath();
    // Left outer deltoid shoulder & trapezius slope rising gently to base of neck
    ctx.moveTo(lsOuterX, ls.y + u * 0.025 * ls.s);
    ctx.quadraticCurveTo(
      ls.x + shDir * absSpan * 0.16,
      ls.y - u * 0.072 * ls.s,
      trapX - shDir * neckBaseHalf,
      neckY
    );
    ctx.quadraticCurveTo(neck.x, neckY - u * 0.015 * chest.s, trapX + shDir * neckBaseHalf, neckY);
    // Right trapezius curving smoothly over right deltoid shoulder
    ctx.quadraticCurveTo(
      rs.x - shDir * absSpan * 0.16,
      rs.y - u * 0.072 * rs.s,
      rsOuterX,
      rs.y + u * 0.025 * rs.s
    );
    // Right lat/ribcage S-curve tapering organically into waist, then subtly flaring to pelvis
    ctx.bezierCurveTo(
      chest.x + shDir * ribHalf * 1.04,
      ribY,
      pel.x + shDir * waistHalf * 0.96,
      waistY,
      pel.x + shDir * hipHalf * 0.86,
      pel.y + u * 0.02 * pel.s
    );
    ctx.quadraticCurveTo(pel.x, pel.y + u * 0.075 * pel.s, pel.x - shDir * hipHalf * 0.86, pel.y + u * 0.02 * pel.s);
    // Left waist & lat S-curve rising back to left shoulder
    ctx.bezierCurveTo(
      pel.x - shDir * waistHalf * 0.96,
      waistY,
      chest.x - shDir * ribHalf * 1.04,
      ribY,
      lsOuterX,
      ls.y + u * 0.025 * ls.s
    );
    ctx.closePath();
  };

  ctx.fillStyle = armor;
  traceTorsoPath();
  ctx.fill();

  // Sculpted 3D anatomical torso shading (lit upper chest/shoulder -> subtle waistline contour -> cool flank shadow)
  const tGrad = ctx.createLinearGradient(ls.x, neckY, rs.x, pel.y);
  tGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  tGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.05)');
  tGrad.addColorStop(0.72, 'rgba(15, 23, 42, 0.12)');
  tGrad.addColorStop(1, 'rgba(2, 6, 23, 0.28)');
  ctx.fillStyle = tGrad;
  ctx.fill();

  // Soft vertical chest/back anatomical volume (brighter upper pecs/shoulders, soft shadow at waist)
  const vGrad = ctx.createLinearGradient(chest.x, neckY, pel.x, pel.y + u * 0.06);
  vGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  vGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  vGrad.addColorStop(1, 'rgba(2, 6, 23, 0.18)');
  ctx.fillStyle = vGrad;
  ctx.fill();

  // Subtle torso shading side-panel reflecting shoulder yaw twist!
  const yawShift = rig.shoulderYaw * (facingFront ? -1 : 1);
  const centerX = (chest.x + pel.x) * 0.5 + yawShift * u * 0.22;
  const centerY = (chest.y + pel.y) * 0.5;
  const torsoH = Math.max(u * 0.26, Math.abs(pel.y - chest.y));
  const torsoW = Math.max(u * 0.3, absSpan * (isFemale ? 0.86 : 0.96));
  const torsoTilt = Math.atan2(chest.x - pel.x, pel.y - chest.y);

  // Clip flush suit patterns/belts/stripes inside the sculpted torso silhouette so square edges never stick out!
  const hasProtrudingBackGear =
    !facingFront &&
    (rig.jetpackBlend > 0.35 || hero === 'captain_america' || hero === 'black_widow' || hero === 'hawkeye');

  ctx.save();
  if (!hasProtrudingBackGear) {
    traceTorsoPath();
    ctx.clip();
  }
  ctx.translate(centerX, centerY);
  ctx.rotate(torsoTilt * 0.65);

  const accBounce = rig.secondary.accessoryBounce * u;
  const accLag = rig.secondary.accessoryLag * u * (facingFront ? -1 : 1);

  if (facingFront) {
    if (hero === 'iron_man') {
      // Full-HD Mark 85 Metallic Crimson-and-Gold Front Chest Armor
      const goldGrad = ctx.createLinearGradient(-torsoW * 0.36, -torsoH * 0.46, torsoW * 0.36, torsoH * 0.44);
      goldGrad.addColorStop(0, '#FEF9C3');
      goldGrad.addColorStop(0.28, '#FACC15');
      goldGrad.addColorStop(0.7, '#CA8A04');
      goldGrad.addColorStop(1, '#A16207');

      const seamInk = '#1E1B4B';
      ctx.strokeStyle = seamInk;
      ctx.lineWidth = Math.max(0.95, strokeW * 0.62);

      // Sculpted twin 24k gold collarbone/shoulder yoke plates
      ctx.fillStyle = goldGrad;
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.42, -torsoH * 0.46);
      ctx.lineTo(-torsoW * 0.14, -torsoH * 0.46);
      ctx.lineTo(-torsoW * 0.1, -torsoH * 0.26);
      ctx.lineTo(-torsoW * 0.36, -torsoH * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(torsoW * 0.42, -torsoH * 0.46);
      ctx.lineTo(torsoW * 0.14, -torsoH * 0.46);
      ctx.lineTo(torsoW * 0.1, -torsoH * 0.26);
      ctx.lineTo(torsoW * 0.36, -torsoH * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glossy crimson beveled pectoral plates with crisp specular highlights
      const pecGrad = ctx.createLinearGradient(-torsoW * 0.34, -torsoH * 0.34, torsoW * 0.34, torsoH * 0.08);
      pecGrad.addColorStop(0, '#FCA5A5');
      pecGrad.addColorStop(0.22, '#EF4444');
      pecGrad.addColorStop(0.65, '#DC2626');
      pecGrad.addColorStop(1, '#7F1D1D');
      ctx.fillStyle = pecGrad;
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.36, -torsoH * 0.26);
      ctx.lineTo(-torsoW * 0.11, -torsoH * 0.28);
      ctx.lineTo(torsoW * 0.11, -torsoH * 0.28);
      ctx.lineTo(torsoW * 0.36, -torsoH * 0.26);
      ctx.lineTo(torsoW * 0.31, torsoH * 0.05);
      ctx.lineTo(0, torsoH * 0.12);
      ctx.lineTo(-torsoW * 0.31, torsoH * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sculpted segmented metallic gold oblique & abdominal plates
      ctx.fillStyle = goldGrad;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * torsoW * 0.29, torsoH * 0.08);
        ctx.lineTo(s * torsoW * 0.08, torsoH * 0.14);
        ctx.lineTo(s * torsoW * 0.07, torsoH * 0.32);
        ctx.lineTo(s * torsoW * 0.25, torsoH * 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Metallic crimson waist chevron & silver-titanium center ab seams
      ctx.fillStyle = '#991B1B';
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.32, torsoH * 0.31);
      ctx.lineTo(0, torsoH * 0.39);
      ctx.lineTo(torsoW * 0.32, torsoH * 0.31);
      ctx.lineTo(torsoW * 0.28, torsoH * 0.46);
      ctx.lineTo(-torsoW * 0.28, torsoH * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Razor-sharp horizontal panel seams across mid-chest
      ctx.strokeStyle = 'rgba(254, 226, 226, 0.65)';
      ctx.lineWidth = Math.max(0.85, u * 0.014);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.3, -torsoH * 0.2);
      ctx.lineTo(-torsoW * 0.12, -torsoH * 0.22);
      ctx.moveTo(torsoW * 0.12, -torsoH * 0.22);
      ctx.lineTo(torsoW * 0.3, -torsoH * 0.2);
      ctx.stroke();

      // Full-HD Mark 85 Hexagonal Shield Arc Reactor (crisp titanium housing + glowing plasma core)
      const arY = -torsoH * 0.08;
      const arR = u * 0.112;
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1.0, strokeW * 0.65);
      ctx.beginPath();
      ctx.moveTo(-arR * 0.92, arY - arR * 0.68);
      ctx.lineTo(arR * 0.92, arY - arR * 0.68);
      ctx.lineTo(arR * 1.04, arY - arR * 0.04);
      ctx.lineTo(0, arY + arR * 1.05);
      ctx.lineTo(-arR * 1.04, arY - arR * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Outer electric cyan chamber
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(-arR * 0.76, arY - arR * 0.52);
      ctx.lineTo(arR * 0.76, arY - arR * 0.52);
      ctx.lineTo(arR * 0.84, arY - arR * 0.02);
      ctx.lineTo(0, arY + arR * 0.84);
      ctx.lineTo(-arR * 0.84, arY - arR * 0.02);
      ctx.closePath();
      ctx.fill();

      // Bright inner cyan plasma core
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(-arR * 0.58, arY - arR * 0.36);
      ctx.lineTo(arR * 0.58, arY - arR * 0.36);
      ctx.lineTo(arR * 0.64, arY);
      ctx.lineTo(0, arY + arR * 0.62);
      ctx.lineTo(-arR * 0.64, arY);
      ctx.closePath();
      ctx.fill();

      // Crisp white specular heart + micro energy struts
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, arY - arR * 0.02, arR * 0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#0369A1';
      ctx.lineWidth = Math.max(0.75, u * 0.012);
      ctx.beginPath();
      ctx.moveTo(-arR * 0.55, arY - arR * 0.34);
      ctx.lineTo(0, arY - arR * 0.02);
      ctx.lineTo(arR * 0.55, arY - arR * 0.34);
      ctx.moveTo(0, arY - arR * 0.02);
      ctx.lineTo(0, arY + arR * 0.58);
      ctx.stroke();
    } else if (hero === 'captain_america') {
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(-torsoW * 0.34, torsoH * 0.08, torsoW * 0.68, torsoH * 0.25);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-torsoW * 0.2, torsoH * 0.08, torsoW * 0.13, torsoH * 0.25);
      ctx.fillRect(torsoW * 0.07, torsoH * 0.08, torsoW * 0.13, torsoH * 0.25);

      ctx.fillStyle = '#78350F';
      ctx.fillRect(-torsoW * 0.38, torsoH * 0.3, torsoW * 0.76, torsoH * 0.16);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(-torsoW * 0.1, torsoH * 0.3, torsoW * 0.2, torsoH * 0.16);

      drawFivePointStar(ctx, 0, -torsoH * 0.16, u * 0.125, '#FFFFFF', outline, Math.max(1, strokeW * 0.55));
    } else if (hero === 'thor') {
      ctx.fillStyle = '#E2E8F0';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1, strokeW * 0.65);
      for (const sx of [-0.2, 0.2]) {
        for (const sy of [-0.28, -0.02, 0.22]) {
          ctx.beginPath();
          ctx.arc(sx * torsoW, sy * torsoH, u * 0.052, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.fillStyle = '#78350F';
      ctx.fillRect(-torsoW * 0.38, torsoH * 0.3, torsoW * 0.76, torsoH * 0.16);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-torsoW * 0.12, torsoH * 0.29, torsoW * 0.24, torsoH * 0.18);
    } else if (hero === 'doomsday') {
      ctx.fillStyle = '#065F46';
      roundRectPath(ctx, -torsoW * 0.24, -torsoH * 0.44, torsoW * 0.48, torsoH * 0.86, u * 0.05);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(-torsoW * 0.28, -torsoH * 0.34, u * 0.062, 0, Math.PI * 2);
      ctx.arc(torsoW * 0.28, -torsoH * 0.34, u * 0.062, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-torsoW * 0.38, torsoH * 0.3, torsoW * 0.76, torsoH * 0.16);
      ctx.fillStyle = '#34D399';
      roundRectPath(ctx, -u * 0.085, torsoH * 0.28, u * 0.17, u * 0.11, u * 0.03);
      ctx.fill();
      ctx.stroke();
    } else if (hero === 'black_widow') {
      ctx.strokeStyle = '#3F3F46';
      ctx.lineWidth = Math.max(1.4, u * 0.028);
      ctx.beginPath();
      ctx.moveTo(0, -torsoH * 0.42);
      ctx.lineTo(0, torsoH * 0.32);
      ctx.stroke();
      // Red Black Widow hourglass belt buckle
      ctx.fillStyle = '#18181B';
      ctx.fillRect(-torsoW * 0.38, torsoH * 0.28, torsoW * 0.76, torsoH * 0.16);
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.moveTo(-u * 0.07, torsoH * 0.28);
      ctx.lineTo(u * 0.07, torsoH * 0.28);
      ctx.lineTo(0, torsoH * 0.36);
      ctx.lineTo(u * 0.07, torsoH * 0.44);
      ctx.lineTo(-u * 0.07, torsoH * 0.44);
      ctx.lineTo(0, torsoH * 0.36);
      ctx.closePath();
      ctx.fill();
    } else if (hero === 'hawkeye') {
      // Purple tactical chevron & diagonal quiver strap
      ctx.fillStyle = '#7C3AED';
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.34, -torsoH * 0.34);
      ctx.lineTo(0, -torsoH * 0.04);
      ctx.lineTo(torsoW * 0.34, -torsoH * 0.34);
      ctx.lineTo(torsoW * 0.34, -torsoH * 0.14);
      ctx.lineTo(0, torsoH * 0.16);
      ctx.lineTo(-torsoW * 0.34, -torsoH * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(2, u * 0.045);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.32, -torsoH * 0.4);
      ctx.lineTo(torsoW * 0.3, torsoH * 0.36);
      ctx.stroke();
    } else if (hero === 'hulk') {
      // Massive sculpted gamma chest & abs definition
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = Math.max(1.5, u * 0.032);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.3, -torsoH * 0.1);
      ctx.quadraticCurveTo(-torsoW * 0.14, torsoH * 0.02, -u * 0.02, -torsoH * 0.06);
      ctx.moveTo(torsoW * 0.3, -torsoH * 0.1);
      ctx.quadraticCurveTo(torsoW * 0.14, torsoH * 0.02, u * 0.02, -torsoH * 0.06);
      ctx.moveTo(0, -torsoH * 0.2);
      ctx.lineTo(0, torsoH * 0.24);
      ctx.stroke();
      // Tattered purple shorts waistband
      ctx.fillStyle = '#6B21A8';
      ctx.fillRect(-torsoW * 0.42, torsoH * 0.28, torsoW * 0.84, torsoH * 0.2);
    } else if (hero === 'scarlet_witch') {
      // Crimson mystic V-corset & glowing chaos core
      ctx.fillStyle = '#BE123C';
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.3, -torsoH * 0.32);
      ctx.lineTo(torsoW * 0.3, -torsoH * 0.32);
      ctx.lineTo(torsoW * 0.2, torsoH * 0.32);
      ctx.lineTo(-torsoW * 0.2, torsoH * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FB7185';
      ctx.beginPath();
      ctx.moveTo(0, -torsoH * 0.18);
      ctx.lineTo(u * 0.075, -torsoH * 0.02);
      ctx.lineTo(0, torsoH * 0.14);
      ctx.lineTo(-u * 0.075, -torsoH * 0.02);
      ctx.closePath();
      ctx.fill();
    } else if (hero === 'spider_man') {
      // Royal-blue side panels + crisp black Spider emblem on chest!
      ctx.fillStyle = '#1D4ED8';
      ctx.fillRect(-torsoW * 0.42, -torsoH * 0.05, torsoW * 0.16, torsoH * 0.44);
      ctx.fillRect(torsoW * 0.26, -torsoH * 0.05, torsoW * 0.16, torsoH * 0.44);
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(0, -torsoH * 0.12, u * 0.065, u * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.3, u * 0.024);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * u * 0.04, -torsoH * 0.16);
        ctx.lineTo(s * u * 0.17, -torsoH * 0.26);
        ctx.moveTo(s * u * 0.05, -torsoH * 0.1);
        ctx.lineTo(s * u * 0.18, -torsoH * 0.06);
        ctx.moveTo(s * u * 0.04, -torsoH * 0.05);
        ctx.lineTo(s * u * 0.15, torsoH * 0.08);
        ctx.stroke();
      }
    } else if (hero === 'black_panther') {
      // Silver Wakandan claw necklace + glowing violet kinetic lines
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.5, u * 0.03);
      ctx.beginPath();
      ctx.arc(0, -torsoH * 0.42, torsoW * 0.28, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * u * 0.055 - u * 0.015, -torsoH * 0.22);
        ctx.lineTo(i * u * 0.055 + u * 0.015, -torsoH * 0.22);
        ctx.lineTo(i * u * 0.055, -torsoH * 0.11);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = Math.max(1.3, u * 0.024);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.22, -torsoH * 0.04);
      ctx.lineTo(0, torsoH * 0.12);
      ctx.lineTo(torsoW * 0.22, -torsoH * 0.04);
      ctx.stroke();
    } else if (hero === 'doctor_strange') {
      // Mystic layered sash + glowing Eye of Agamotto medallion!
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-torsoW * 0.38, torsoH * 0.24, torsoW * 0.76, torsoH * 0.2);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = Math.max(1.5, u * 0.03);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.32, -torsoH * 0.38);
      ctx.lineTo(torsoW * 0.32, torsoH * 0.26);
      ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(0, -torsoH * 0.22, u * 0.082, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#22C55E';
      ctx.beginPath();
      ctx.arc(0, -torsoH * 0.22, u * 0.044, 0, Math.PI * 2);
      ctx.fill();
    } else if (hero === 'guard') {
      // Crisp patrol officer jacket: high-vis trim, gold star badge, tactical utility belt
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(-torsoW * 0.36, -torsoH * 0.32, torsoW * 0.72, torsoH * 0.11);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-torsoW * 0.39, torsoH * 0.26, torsoW * 0.78, torsoH * 0.16);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-torsoW * 0.09, torsoH * 0.26, torsoW * 0.18, torsoH * 0.16);
      drawFivePointStar(ctx, torsoW * 0.18, -torsoH * 0.14, u * 0.068, '#FACC15', outline, Math.max(1, strokeW * 0.45));
    }
  } else {
    // BACK VIEW (Gameplay) — signature hero gear, emblems, weapons, or Jetpack thrusters
    if (rig.jetpackBlend > 0.35) {
      // Center metallic harness bridge & energy core connecting twin thrusters
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = outline;
      ctx.lineWidth = strokeW;
      roundRectPath(ctx, -u * 0.24, -torsoH * 0.32, u * 0.48, torsoH * 0.42, u * 0.06);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(0, -torsoH * 0.11, u * 0.055, 0, Math.PI * 2);
      ctx.fill();

      for (const side of [-1, 1]) {
        const cx = side * u * 0.19;
        const topY = -torsoH * 0.48;
        const tankH = torsoH * 0.72;
        const nozzleY = topY + tankH;

        // Twin brushed-titanium rocket boosters
        ctx.fillStyle = '#E2E8F0';
        ctx.strokeStyle = outline;
        ctx.lineWidth = strokeW;
        roundRectPath(ctx, cx - u * 0.115, topY, u * 0.23, tankH, u * 0.09);
        ctx.fill();
        ctx.stroke();

        // Bold high-visibility orange fuel band & specular highlight
        ctx.fillStyle = '#F97316';
        ctx.fillRect(cx - u * 0.098, topY + tankH * 0.24, u * 0.196, tankH * 0.28);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(cx - u * 0.07, topY + tankH * 0.1, u * 0.045, tankH * 0.72);

        // Flared thruster exhaust nozzle bell
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(cx - u * 0.08, nozzleY - u * 0.02);
        ctx.lineTo(cx + u * 0.08, nozzleY - u * 0.02);
        ctx.lineTo(cx + u * 0.11, nozzleY + u * 0.085);
        ctx.lineTo(cx - u * 0.11, nozzleY + u * 0.085);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Roaring multi-layered supersonic rocket flame blasting straight back behind horizontal hero
        const flicker = 0.85 + 0.32 * Math.sin(rig.clockSec * 38 + side * 2.1);
        const flameTop = nozzleY + u * 0.08;
        const flameH = u * (0.76 + rig.jetpackBlend * 0.22) * flicker;

        ctx.fillStyle = '#F97316';
        ctx.beginPath();
        ctx.moveTo(cx - u * 0.12, flameTop);
        ctx.lineTo(cx + u * 0.12, flameTop);
        ctx.lineTo(cx, flameTop + flameH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.moveTo(cx - u * 0.078, flameTop);
        ctx.lineTo(cx + u * 0.078, flameTop);
        ctx.lineTo(cx, flameTop + flameH * 0.72);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(cx - u * 0.036, flameTop);
        ctx.lineTo(cx + u * 0.036, flameTop);
        ctx.lineTo(cx, flameTop + flameH * 0.38);
        ctx.closePath();
        ctx.fill();
      }
    } else if (hero === 'captain_america') {
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = Math.max(2, u * 0.05);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.34, -torsoH * 0.4);
      ctx.lineTo(torsoW * 0.34, torsoH * 0.38);
      ctx.moveTo(torsoW * 0.34, -torsoH * 0.4);
      ctx.lineTo(-torsoW * 0.34, torsoH * 0.38);
      ctx.stroke();

      const shieldSkew = Math.max(0.84, Math.cos(rig.shoulderYaw * 1.4));
      drawVibraniumShield(
        ctx,
        accLag * 0.35,
        accBounce * 0.45,
        u * (0.275 - rig.slideBlend * 0.04),
        outline,
        strokeW,
        shieldSkew
      );
    } else if (hero === 'iron_man') {
      // Full-HD Mark 85 Dorsal Back Armor (seen throughout gameplay — razor-sharp metallic plates!)
      const bxOff = accLag * 0.14;
      const byOff = accBounce * 0.2;

      const backGold = ctx.createLinearGradient(-torsoW * 0.35, -torsoH * 0.44, torsoW * 0.35, torsoH * 0.44);
      backGold.addColorStop(0, '#FEF9C3');
      backGold.addColorStop(0.32, '#FACC15');
      backGold.addColorStop(0.72, '#CA8A04');
      backGold.addColorStop(1, '#854D0E');

      const backCrimson = ctx.createLinearGradient(-torsoW * 0.4, -torsoH * 0.4, torsoW * 0.4, torsoH * 0.42);
      backCrimson.addColorStop(0, '#FCA5A5');
      backCrimson.addColorStop(0.24, '#EF4444');
      backCrimson.addColorStop(0.62, '#B91C1C');
      backCrimson.addColorStop(1, '#450A0A');

      ctx.strokeStyle = '#090D1A';
      ctx.lineWidth = Math.max(0.95, strokeW * 0.68);

      // Twin sculpted shoulder-blade dorsal flight stabilizer flaps (sleek aero bevels + cyan vent slits)
      for (const s of [-1, 1]) {
        ctx.fillStyle = backCrimson;
        ctx.beginPath();
        ctx.moveTo(bxOff + s * torsoW * 0.09, byOff - torsoH * 0.42);
        ctx.lineTo(bxOff + s * torsoW * 0.39, byOff - torsoH * 0.36);
        ctx.lineTo(bxOff + s * torsoW * 0.34, byOff + torsoH * 0.04);
        ctx.lineTo(bxOff + s * torsoW * 0.1, byOff - torsoH * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crisp 24k gold trim strip along outer stabilizer edge
        ctx.fillStyle = backGold;
        ctx.beginPath();
        ctx.moveTo(bxOff + s * torsoW * 0.28, byOff - torsoH * 0.38);
        ctx.lineTo(bxOff + s * torsoW * 0.38, byOff - torsoH * 0.35);
        ctx.lineTo(bxOff + s * torsoW * 0.33, byOff + torsoH * 0.02);
        ctx.lineTo(bxOff + s * torsoW * 0.25, byOff - torsoH * 0.01);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crisp electric-cyan aero cooling slit inside each stabilizer wing
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(1.0, u * 0.016);
        ctx.beginPath();
        ctx.moveTo(bxOff + s * torsoW * 0.16, byOff - torsoH * 0.28);
        ctx.lineTo(bxOff + s * torsoW * 0.24, byOff - torsoH * 0.11);
        ctx.stroke();

        // Lower-back gold flank plates tapering into waist
        ctx.strokeStyle = '#090D1A';
        ctx.lineWidth = Math.max(0.9, strokeW * 0.62);
        ctx.fillStyle = backGold;
        ctx.beginPath();
        ctx.moveTo(bxOff + s * torsoW * 0.28, byOff + torsoH * 0.08);
        ctx.lineTo(bxOff + s * torsoW * 0.11, byOff + torsoH * 0.12);
        ctx.lineTo(bxOff + s * torsoW * 0.1, byOff + torsoH * 0.34);
        ctx.lineTo(bxOff + s * torsoW * 0.24, byOff + torsoH * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Segmented brushed-gold & titanium vertebral spine column down center back
      ctx.fillStyle = backGold;
      ctx.strokeStyle = '#090D1A';
      ctx.lineWidth = Math.max(0.95, strokeW * 0.65);
      roundRectPath(
        ctx,
        bxOff - u * 0.115,
        byOff - torsoH * 0.43,
        u * 0.23,
        torsoH * 0.84,
        u * 0.045
      );
      ctx.fill();
      ctx.stroke();

      // Precision titanium vertebra segment seams + crisp top specular line
      ctx.strokeStyle = '#450A0A';
      ctx.lineWidth = Math.max(0.95, u * 0.018);
      for (const frac of [-0.26, -0.1, 0.14, 0.28]) {
        ctx.beginPath();
        ctx.moveTo(bxOff - u * 0.092, byOff + torsoH * frac);
        ctx.lineTo(bxOff + u * 0.092, byOff + torsoH * frac);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.78)';
      ctx.lineWidth = Math.max(0.85, u * 0.014);
      ctx.beginPath();
      ctx.moveTo(bxOff - u * 0.048, byOff - torsoH * 0.38);
      ctx.lineTo(bxOff - u * 0.048, byOff + torsoH * 0.35);
      ctx.stroke();

      // High-Definition Rear Arc-Core Stabilizer Node (crisp titanium bezel -> cyan plasma -> white star)
      const coreX = bxOff;
      const coreY = byOff - torsoH * 0.02;
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.0, u * 0.018);
      ctx.beginPath();
      ctx.arc(coreX, coreY, u * 0.094, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.arc(coreX, coreY, u * 0.074, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(coreX, coreY, u * 0.056, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(coreX, coreY, u * 0.032, 0, Math.PI * 2);
      ctx.fill();

      // Crisp specular glint across upper-left shoulder armor
      ctx.strokeStyle = 'rgba(254, 226, 226, 0.75)';
      ctx.lineWidth = Math.max(0.9, u * 0.014);
      ctx.beginPath();
      ctx.moveTo(bxOff - torsoW * 0.34, byOff - torsoH * 0.33);
      ctx.lineTo(bxOff - torsoW * 0.14, byOff - torsoH * 0.38);
      ctx.stroke();
    } else if (hero === 'black_widow') {
      // Twin crossed glowing electric-blue tactical batons on Natasha's back!
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = Math.max(2.4, u * 0.052);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.32, -torsoH * 0.44);
      ctx.lineTo(torsoW * 0.3, torsoH * 0.3);
      ctx.moveTo(torsoW * 0.32, -torsoH * 0.44);
      ctx.lineTo(-torsoW * 0.3, torsoH * 0.3);
      ctx.stroke();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.5, u * 0.03);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.24, -torsoH * 0.34);
      ctx.lineTo(torsoW * 0.22, torsoH * 0.22);
      ctx.moveTo(torsoW * 0.24, -torsoH * 0.34);
      ctx.lineTo(-torsoW * 0.22, torsoH * 0.22);
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-u * 0.09, torsoH * 0.28, u * 0.18, u * 0.08);
    } else if (hero === 'hawkeye') {
      // Diagonal arrow quiver with feathered arrows + recurve bow across Hawkeye's back!
      ctx.save();
      ctx.translate(accLag * 0.25, accBounce * 0.3);
      // Curved black recurve bow
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(2.2, u * 0.045);
      ctx.beginPath();
      ctx.moveTo(-torsoW * 0.36, -torsoH * 0.56);
      ctx.quadraticCurveTo(torsoW * 0.42, 0, -torsoW * 0.32, torsoH * 0.46);
      ctx.stroke();
      // Quiver cylinder
      ctx.rotate(-0.42);
      ctx.fillStyle = '#1E1B4B';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.2, strokeW * 0.8);
      roundRectPath(ctx, -u * 0.09, -torsoH * 0.44, u * 0.18, torsoH * 0.86, u * 0.04);
      ctx.fill();
      ctx.stroke();
      // Purple accent band + 3 arrow fletchings peeking out top!
      ctx.fillStyle = '#A855F7';
      ctx.fillRect(-u * 0.09, -torsoH * 0.16, u * 0.18, u * 0.09);
      for (const ax of [-0.05, 0, 0.05]) {
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = Math.max(1.2, u * 0.022);
        ctx.beginPath();
        ctx.moveTo(ax * u, -torsoH * 0.44);
        ctx.lineTo(ax * u, -torsoH * 0.62);
        ctx.stroke();
        ctx.fillStyle = '#F43F5E';
        ctx.fillRect(ax * u - u * 0.02, -torsoH * 0.65, u * 0.04, u * 0.065);
      }
      ctx.restore();
    } else if (hero === 'hulk') {
      // Muscular gamma back/spine definition & tattered purple waistband
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = Math.max(1.6, u * 0.032);
      ctx.beginPath();
      ctx.moveTo(0, -torsoH * 0.36);
      ctx.lineTo(0, torsoH * 0.28);
      ctx.moveTo(-torsoW * 0.26, -torsoH * 0.18);
      ctx.quadraticCurveTo(-torsoW * 0.14, -torsoH * 0.04, -u * 0.03, -torsoH * 0.1);
      ctx.moveTo(torsoW * 0.26, -torsoH * 0.18);
      ctx.quadraticCurveTo(torsoW * 0.14, -torsoH * 0.04, u * 0.03, -torsoH * 0.1);
      ctx.stroke();
    } else if (hero === 'spider_man') {
      // Iconic bold Spider-Man back spider emblem + royal-blue flanks!
      ctx.fillStyle = '#1D4ED8';
      ctx.fillRect(-torsoW * 0.42, -torsoH * 0.04, torsoW * 0.15, torsoH * 0.42);
      ctx.fillRect(torsoW * 0.27, -torsoH * 0.04, torsoW * 0.15, torsoH * 0.42);
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(0, -torsoH * 0.06, u * 0.085, u * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.5, u * 0.028);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * u * 0.05, -torsoH * 0.12);
        ctx.lineTo(s * u * 0.2, -torsoH * 0.26);
        ctx.moveTo(s * u * 0.06, -torsoH * 0.06);
        ctx.lineTo(s * u * 0.22, -torsoH * 0.06);
        ctx.moveTo(s * u * 0.06, 0);
        ctx.lineTo(s * u * 0.2, torsoH * 0.14);
        ctx.stroke();
      }
    } else if (hero === 'black_panther') {
      // Glowing violet Wakandan Vibranium spine & shoulder stripes
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = Math.max(1.6, u * 0.032);
      ctx.beginPath();
      ctx.moveTo(0, -torsoH * 0.36);
      ctx.lineTo(0, torsoH * 0.3);
      ctx.moveTo(-torsoW * 0.26, -torsoH * 0.24);
      ctx.lineTo(0, -torsoH * 0.06);
      ctx.lineTo(torsoW * 0.26, -torsoH * 0.24);
      ctx.moveTo(-torsoW * 0.2, torsoH * 0.06);
      ctx.lineTo(0, torsoH * 0.2);
      ctx.lineTo(torsoW * 0.2, torsoH * 0.06);
      ctx.stroke();
    } else if (hero === 'guard') {
      // Patrol officer rear tactical jacket: reflective stripe, shoulder epaulettes, utility belt & buckle
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(-torsoW * 0.36, -torsoH * 0.26, torsoW * 0.72, torsoH * 0.11);
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(-torsoW * 0.32, -torsoH * 0.22, torsoW * 0.64, torsoH * 0.035);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-torsoW * 0.39, torsoH * 0.25, torsoW * 0.78, torsoH * 0.16);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-torsoW * 0.08, torsoH * 0.25, torsoW * 0.16, torsoH * 0.16);
      // Radio holster on utility belt
      ctx.fillStyle = '#334155';
      roundRectPath(ctx, torsoW * 0.16, torsoH * 0.2, u * 0.09, u * 0.13, u * 0.025);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();

  // Crisp subtle silhouette stroke framing the clipped torso garments cleanly
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.85, strokeW * 0.72);
  traceTorsoPath();
  ctx.stroke();

  if (facingFront && hero === 'captain_america') {
    const shX = (SCRATCH_P.lElbow.x + SCRATCH_P.lHand.x) * 0.55;
    const shY = (SCRATCH_P.lElbow.y + SCRATCH_P.lHand.y) * 0.55;
    drawVibraniumShield(ctx, shX, shY, u * 0.235, outline, Math.max(1.3, strokeW * 0.85), 0.92);
  }
}

/**
 * Draws the stabilized heroic head (Mark 85 helmet / Super-Soldier helmet / Thor Asgardian hair /
 * Doomsday sovereign hood) with spring-damped secondary motion on hair, hood, and wing crests.
 */
function drawSculptedFaceBase(
  ctx: CanvasRenderingContext2D,
  hs: number,
  skinTone: string,
  outline: string,
  strokeW: number,
  faceStyle: 'male' | 'female' = 'male'
): void {
  const isFem = faceStyle === 'female';
  const skinEdge = 'rgba(72, 36, 22, 0.5)';
  const edgeW = Math.max(0.75, strokeW * 0.62);

  // Subtle natural compact ears with inner-ear shadow tucked cleanly beside cheeks
  for (const s of [-1, 1]) {
    const ex = s * hs * (isFem ? 0.172 : 0.184);
    ctx.fillStyle = skinTone;
    ctx.strokeStyle = skinEdge;
    ctx.lineWidth = edgeW * 0.88;
    ctx.beginPath();
    ctx.ellipse(ex, hs * 0.018, hs * 0.018, hs * 0.038, s * -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(120, 53, 28, 0.22)';
    ctx.beginPath();
    ctx.ellipse(ex - s * hs * 0.004, hs * 0.02, hs * 0.008, hs * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lifelike sculpted portrait human face silhouette (slender graceful oval/heart for female, refined athletic jaw for male)
  const traceFacePath = () => {
    ctx.beginPath();
    if (isFem) {
      ctx.moveTo(-hs * 0.174, -hs * 0.055);
      ctx.quadraticCurveTo(-hs * 0.182, -hs * 0.232, 0, -hs * 0.232);
      ctx.quadraticCurveTo(hs * 0.182, -hs * 0.232, hs * 0.174, -hs * 0.055);
      ctx.bezierCurveTo(hs * 0.17, hs * 0.088, hs * 0.106, hs * 0.192, 0, hs * 0.238);
      ctx.bezierCurveTo(-hs * 0.106, hs * 0.192, -hs * 0.17, hs * 0.088, -hs * 0.174, -hs * 0.055);
    } else {
      ctx.moveTo(-hs * 0.185, -hs * 0.055);
      ctx.quadraticCurveTo(-hs * 0.19, -hs * 0.236, 0, -hs * 0.236);
      ctx.quadraticCurveTo(hs * 0.19, -hs * 0.236, hs * 0.185, -hs * 0.055);
      ctx.quadraticCurveTo(hs * 0.182, hs * 0.098, hs * 0.132, hs * 0.172);
      ctx.quadraticCurveTo(hs * 0.062, hs * 0.238, 0, hs * 0.244);
      ctx.quadraticCurveTo(-hs * 0.062, hs * 0.238, -hs * 0.132, hs * 0.172);
      ctx.quadraticCurveTo(-hs * 0.182, hs * 0.098, -hs * 0.185, -hs * 0.055);
    }
    ctx.closePath();
  };

  ctx.fillStyle = skinTone;
  traceFacePath();
  ctx.fill();

  // Soft 3D portrait skin lighting (warm sunlit upper-left forehead/cheek -> natural temple & jawline contour)
  const skinGrad = ctx.createRadialGradient(
    -hs * 0.042,
    -hs * 0.075,
    hs * 0.03,
    0,
    hs * 0.01,
    hs * 0.255
  );
  skinGrad.addColorStop(0, 'rgba(255, 250, 244, 0.26)');
  skinGrad.addColorStop(0.54, 'rgba(255, 255, 255, 0)');
  skinGrad.addColorStop(0.84, 'rgba(138, 66, 38, 0.13)');
  skinGrad.addColorStop(1, 'rgba(92, 42, 24, 0.26)');
  ctx.fillStyle = skinGrad;
  ctx.fill();

  // Warm healthy rosy cheek tint (subsurface skin glow)
  const blushAlpha = isFem ? 0.21 : 0.1;
  for (const s of [-1, 1]) {
    const bx = s * hs * 0.092;
    const by = hs * 0.048;
    const bGrad = ctx.createRadialGradient(bx, by, hs * 0.005, bx, by, hs * 0.052);
    bGrad.addColorStop(0, `rgba(239, 98, 108, ${blushAlpha})`);
    bGrad.addColorStop(1, 'rgba(239, 98, 108, 0)');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(bx, by, hs * 0.052, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle cheekbone & forehead luminance highlights
  ctx.fillStyle = 'rgba(255, 252, 246, 0.18)';
  ctx.beginPath();
  ctx.ellipse(-hs * 0.032, -hs * 0.112, hs * 0.066, hs * 0.032, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // Delicate skin contour outline (never thick black ink on a human face!)
  ctx.strokeStyle = skinEdge;
  ctx.lineWidth = edgeW;
  traceFacePath();
  ctx.stroke();
  void outline;
}

function drawHeroicEyesAndFeatures(
  ctx: CanvasRenderingContext2D,
  hs: number,
  opts: {
    irisColor: string;
    browColor: string;
    mouthColor?: string;
    eyeY?: number;
    glowEye?: boolean;
    intense?: boolean;
    lipTint?: string;
    female?: boolean;
    hideMouth?: boolean;
  }
): void {
  const ey = opts.eyeY ?? 0;
  const isFem = !!opts.female;

  // Natural sculpted tapered eyebrows (graceful arch, never blunt cartoon sticks!)
  ctx.fillStyle = opts.browColor;
  for (const s of [-1, 1]) {
    const innerY = ey - hs * (opts.intense ? 0.044 : isFem ? 0.058 : 0.054);
    const archY = ey - hs * (opts.intense ? 0.066 : isFem ? 0.076 : 0.068);
    const outerY = ey - hs * (opts.intense ? 0.058 : isFem ? 0.058 : 0.054);
    const thickness = hs * (isFem ? 0.014 : 0.019);

    ctx.beginPath();
    ctx.moveTo(s * hs * 0.026, innerY - thickness * 0.45);
    ctx.quadraticCurveTo(s * hs * 0.078, archY - thickness * 0.65, s * hs * 0.124, outerY);
    ctx.quadraticCurveTo(s * hs * 0.078, archY + thickness * 0.35, s * hs * 0.026, innerY + thickness * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  // Expressive, bright almond human eyes with eyelid crease, shaded sclera, vivid multi-tone iris, lashes & dual catchlights
  for (const s of [-1, 1]) {
    const ex = s * hs * 0.068;
    const ew = hs * (isFem ? 0.044 : 0.041);
    const eh = hs * (isFem ? 0.029 : 0.025);

    // Subtle upper eyelid crease fold above eye
    ctx.strokeStyle = 'rgba(110, 54, 34, 0.32)';
    ctx.lineWidth = Math.max(0.65, hs * 0.008);
    ctx.beginPath();
    ctx.moveTo(ex - s * ew * 0.82, ey - eh * 1.04);
    ctx.quadraticCurveTo(ex, ey - eh * 1.66, ex + s * ew * 0.88, ey - eh * 0.94);
    ctx.stroke();

    // Almond eye path
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex - s * ew, ey + eh * 0.12);
    ctx.quadraticCurveTo(ex, ey - eh * 1.38, ex + s * ew, ey - eh * 0.06);
    ctx.quadraticCurveTo(ex, ey + eh * 1.24, ex - s * ew, ey + eh * 0.12);
    ctx.closePath();

    if (!opts.glowEye) {
      ctx.fillStyle = '#FCFBF9';
      ctx.fill();
      ctx.clip();

      // Subtle upper eyelid shadow across top of sclera for natural 3D depth
      ctx.fillStyle = 'rgba(100, 116, 139, 0.15)';
      ctx.fillRect(ex - ew, ey - eh * 1.2, ew * 2, eh * 0.65);

      // Rich multi-layered iris (dark limbal ring -> vivid color -> sunlit lower crescent -> deep pupil)
      const irisR = hs * (isFem ? 0.0245 : 0.022);
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(ex, ey + eh * 0.03, irisR * 1.07, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = opts.irisColor;
      ctx.beginPath();
      ctx.arc(ex, ey + eh * 0.03, irisR * 0.93, 0, Math.PI * 2);
      ctx.fill();

      // Luminous lower-iris bounce light
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.beginPath();
      ctx.arc(ex + hs * 0.003, ey + eh * 0.32, irisR * 0.48, 0, Math.PI * 2);
      ctx.fill();

      // Crisp dark pupil
      ctx.fillStyle = '#090D16';
      ctx.beginPath();
      ctx.arc(ex, ey + eh * 0.01, irisR * 0.46, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Mystical glowing eyes (e.g. Scarlet Witch chaos magic) with luminous iris glow
      ctx.fillStyle = '#FFF1F2';
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = opts.irisColor;
      ctx.beginPath();
      ctx.arc(ex, ey, hs * 0.026, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FDA4AF';
      ctx.beginPath();
      ctx.arc(ex, ey, hs * 0.014, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dual crisp specular catchlights (primary upper-left + tiny secondary lower-right sparkle!)
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - hs * 0.008, ey - hs * 0.008, hs * 0.0085, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(ex + hs * 0.007, ey + hs * 0.008, hs * 0.004, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Defined curved upper eyelash line (gracefully fuller & subtly winged for female heroes)
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(1.0, hs * (isFem ? 0.017 : 0.013));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - s * ew * 0.95, ey + eh * 0.1);
    ctx.quadraticCurveTo(ex, ey - eh * 1.38, ex + s * ew * (isFem ? 1.15 : 1.02), ey - eh * (isFem ? 0.24 : 0.04));
    ctx.stroke();

    // Soft subtle lower lash / under-eye shadow
    ctx.strokeStyle = 'rgba(85, 45, 34, 0.25)';
    ctx.lineWidth = Math.max(0.6, hs * 0.007);
    ctx.beginPath();
    ctx.moveTo(ex - s * ew * 0.65, ey + eh * 0.52);
    ctx.quadraticCurveTo(ex, ey + eh * 1.05, ex + s * ew * 0.72, ey + eh * 0.45);
    ctx.stroke();
  }

  // Delicate sculpted human nose (soft bridge highlight + gentle under-tip shadow + tiny nostril hints)
  ctx.strokeStyle = 'rgba(255, 250, 245, 0.38)';
  ctx.lineWidth = Math.max(0.8, hs * 0.011);
  ctx.beginPath();
  ctx.moveTo(-hs * 0.003, ey + hs * 0.01);
  ctx.lineTo(-hs * 0.005, ey + hs * 0.056);
  ctx.stroke();

  ctx.fillStyle = 'rgba(128, 62, 36, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-hs * 0.02, ey + hs * 0.062);
  ctx.quadraticCurveTo(0, ey + hs * 0.078, hs * 0.02, ey + hs * 0.062);
  ctx.quadraticCurveTo(0, ey + hs * 0.068, -hs * 0.02, ey + hs * 0.062);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(110, 50, 28, 0.36)';
  ctx.lineWidth = Math.max(0.7, hs * 0.009);
  ctx.beginPath();
  ctx.moveTo(-hs * 0.016, ey + hs * 0.063);
  ctx.quadraticCurveTo(0, ey + hs * 0.072, hs * 0.016, ey + hs * 0.063);
  ctx.stroke();

  if (opts.hideMouth) return;

  // Lifelike sculpted human lips (Cupid's bow upper lip + softly shaded fuller lower lip + gloss highlight)
  const my = ey + hs * 0.114;
  const mw = hs * (isFem ? 0.044 : 0.048);
  const upperLipColor = opts.lipTint ?? 'rgba(168, 78, 68, 0.62)';
  const lowerLipColor = opts.lipTint ?? 'rgba(196, 102, 92, 0.56)';

  // Upper lip with Cupid's bow
  ctx.fillStyle = upperLipColor;
  ctx.beginPath();
  ctx.moveTo(-mw, my);
  ctx.quadraticCurveTo(-mw * 0.36, my - hs * (isFem ? 0.017 : 0.012), 0, my - hs * 0.007);
  ctx.quadraticCurveTo(mw * 0.36, my - hs * (isFem ? 0.017 : 0.012), mw, my);
  ctx.quadraticCurveTo(0, my + hs * 0.008, -mw, my);
  ctx.closePath();
  ctx.fill();

  // Lower fuller lip
  ctx.fillStyle = lowerLipColor;
  ctx.beginPath();
  ctx.moveTo(-mw * 0.88, my + hs * 0.002);
  ctx.quadraticCurveTo(0, my + hs * (isFem ? 0.028 : 0.021), mw * 0.88, my + hs * 0.002);
  ctx.quadraticCurveTo(0, my + hs * 0.009, -mw * 0.88, my + hs * 0.002);
  ctx.closePath();
  ctx.fill();

  // Subtle lip-parting line & gentle corners
  ctx.strokeStyle = opts.mouthColor ?? 'rgba(116, 46, 36, 0.72)';
  ctx.lineWidth = Math.max(0.75, hs * 0.01);
  ctx.beginPath();
  ctx.moveTo(-mw, my);
  ctx.quadraticCurveTo(0, my + hs * 0.01, mw, my);
  ctx.stroke();

  // Soft glossy highlight on center lower lip + subtle chin dimple shadow underneath
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.ellipse(0, my + hs * 0.012, mw * 0.32, hs * 0.0045, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(110, 50, 28, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, my + hs * 0.032, mw * 0.45, hs * 0.006, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawHeroHead(
  ctx: CanvasRenderingContext2D,
  rig: RunnerRigFrame,
  u: number,
  hero: HeroArchetype,
  skin: RunnerSkin,
  outline: string,
  strokeW: number,
  hitFlash: boolean,
  facingFront: boolean
): void {
  const neckP = SCRATCH_P.neck;
  const headP = SCRATCH_P.head;
  const isFem = isFemaleHero(hero);
  // Natural human head-to-body proportion (less bobblehead, finer silhouette!)
  const hs = u * headP.s * (isFem ? 0.95 : 0.98);

  const neckColor =
    hero === 'iron_man' || hero === 'spider_man'
      ? '#B91C1C'
      : hero === 'hulk'
        ? '#16A34A'
        : hero === 'doomsday'
          ? '#065F46'
          : hero === 'black_widow' ||
              hero === 'scarlet_witch' ||
              hero === 'hawkeye' ||
              hero === 'doctor_strange' ||
              hero === 'thor' ||
              hero === 'guard'
            ? skin.skinTone
            : '#1E293B';

  const neckOutline =
    neckColor === skin.skinTone ? 'rgba(72, 36, 22, 0.46)' : outline;

  // Graceful anatomically tapered human neck
  drawTaperedLimb(
    ctx,
    SCRATCH_P.chest.x,
    SCRATCH_P.chest.y - u * 0.02 * SCRATCH_P.chest.s,
    u * (hero === 'hulk' ? 0.13 : isFem ? 0.068 : 0.088) * SCRATCH_P.chest.s,
    headP.x,
    headP.y + hs * 0.14,
    u * (hero === 'hulk' ? 0.104 : isFem ? 0.056 : 0.072) * headP.s,
    neckColor,
    '',
    neckOutline,
    Math.max(0.75, strokeW * 0.6),
    -0.06
  );

  const headTilt = (rig.torsoRoll + rig.headRoll) * 0.55 * (facingFront ? -1 : 1);
  const hgBob = rig.secondary.headgearBob * hs;
  const hgSway = rig.secondary.headgearSway * hs * (facingFront ? -1 : 1);

  ctx.save();
  ctx.translate(headP.x, headP.y);
  ctx.rotate(headTilt);

  // Subtle realistic chin-cast shadow on upper neck right below the jawline
  ctx.fillStyle = 'rgba(42, 20, 14, 0.26)';
  ctx.beginPath();
  ctx.ellipse(0, hs * 0.215, hs * (isFem ? 0.078 : 0.095), hs * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(0.85, strokeW * 0.85);

  if (hero === 'iron_man') {
    const shell = hitFlash ? '#FFFFFF' : '#DC2626';
    const shellDark = hitFlash ? '#E2E8F0' : '#7F1D1D';
    const gold = hitFlash ? '#FEF08A' : '#FACC15';
    const hdInk = '#090D1A';

    // Full-HD sculpted Mark 85 helmet silhouette with rich multi-stop metallic sheen
    ctx.beginPath();
    ctx.moveTo(-hs * 0.215, -hs * 0.05);
    ctx.quadraticCurveTo(-hs * 0.222, -hs * 0.285, 0, -hs * 0.285);
    ctx.quadraticCurveTo(hs * 0.222, -hs * 0.285, hs * 0.215, -hs * 0.05);
    ctx.lineTo(hs * 0.184, hs * 0.16);
    ctx.lineTo(hs * 0.088, hs * 0.245);
    ctx.lineTo(-hs * 0.088, hs * 0.245);
    ctx.lineTo(-hs * 0.184, hs * 0.16);
    ctx.closePath();
    const helmGrad = ctx.createLinearGradient(-hs * 0.22, -hs * 0.26, hs * 0.22, hs * 0.24);
    helmGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#FCA5A5');
    helmGrad.addColorStop(0.22, hitFlash ? '#FFFFFF' : '#EF4444');
    helmGrad.addColorStop(0.55, shell);
    helmGrad.addColorStop(0.85, shellDark);
    helmGrad.addColorStop(1, hitFlash ? '#CBD5E1' : '#450A0A');
    ctx.fillStyle = helmGrad;
    ctx.strokeStyle = hdInk;
    ctx.lineWidth = Math.max(0.95, strokeW * 0.85);
    ctx.fill();
    ctx.stroke();

    // Precision brushed-gold ear-cup temple pods with sharp specular rim
    const earGrad = ctx.createLinearGradient(0, -hs * 0.05, 0, hs * 0.06);
    earGrad.addColorStop(0, '#FEF9C3');
    earGrad.addColorStop(0.5, gold);
    earGrad.addColorStop(1, '#A16207');
    ctx.fillStyle = earGrad;
    ctx.lineWidth = Math.max(0.85, strokeW * 0.58);
    roundRectPath(ctx, -hs * 0.224, -hs * 0.045, hs * 0.028, hs * 0.092, hs * 0.01);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, hs * 0.196, -hs * 0.045, hs * 0.028, hs * 0.092, hs * 0.01);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = Math.max(0.9, strokeW * 0.78);

    // Crisp metallic cherry-red crown specular highlight arc
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(1.0, hs * 0.018);
    ctx.beginPath();
    ctx.arc(0, -hs * 0.08, hs * 0.162, Math.PI * 1.18, Math.PI * 1.62);
    ctx.stroke();

    if (facingFront) {
      // Sculpted Full-HD Mark 85 24k brushed titanium-gold faceplate
      const fpGrad = ctx.createLinearGradient(-hs * 0.16, -hs * 0.19, hs * 0.16, hs * 0.21);
      fpGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#FEF9C3');
      fpGrad.addColorStop(0.28, hitFlash ? '#FFFFFF' : '#FDE047');
      fpGrad.addColorStop(0.62, gold);
      fpGrad.addColorStop(1, hitFlash ? '#E2E8F0' : '#A16207');
      ctx.fillStyle = fpGrad;
      ctx.strokeStyle = hdInk;
      ctx.lineWidth = Math.max(0.9, strokeW * 0.72);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.148, -hs * 0.198);
      ctx.lineTo(-hs * 0.046, -hs * 0.198);
      ctx.lineTo(-hs * 0.03, -hs * 0.108);
      ctx.lineTo(hs * 0.03, -hs * 0.108);
      ctx.lineTo(hs * 0.046, -hs * 0.198);
      ctx.lineTo(hs * 0.148, -hs * 0.198);
      ctx.lineTo(hs * 0.168, hs * 0.025);
      ctx.lineTo(hs * 0.102, hs * 0.206);
      ctx.lineTo(-hs * 0.102, hs * 0.206);
      ctx.lineTo(-hs * 0.168, hs * 0.025);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Razor-sharp faceplate forehead highlight & sculpted brow/cheek mechanical bevels
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = Math.max(0.8, hs * 0.014);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.125, -hs * 0.172);
      ctx.lineTo(-hs * 0.06, -hs * 0.172);
      ctx.moveTo(hs * 0.06, -hs * 0.172);
      ctx.lineTo(hs * 0.125, -hs * 0.172);
      ctx.stroke();

      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = Math.max(0.85, hs * 0.015);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.148, -hs * 0.062);
      ctx.lineTo(-hs * 0.026, -hs * 0.038);
      ctx.lineTo(hs * 0.026, -hs * 0.038);
      ctx.lineTo(hs * 0.148, -hs * 0.062);
      ctx.moveTo(-hs * 0.132, hs * 0.086);
      ctx.lineTo(-hs * 0.074, hs * 0.134);
      ctx.lineTo(hs * 0.074, hs * 0.134);
      ctx.lineTo(hs * 0.132, hs * 0.086);
      ctx.stroke();

      // Crisp Mark 85 glowing white-cyan HUD eyes with dark titanium eye-sockets (NO fuzzy blur!)
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.138, -hs * 0.044);
        ctx.lineTo(s * hs * 0.028, -hs * 0.02);
        ctx.lineTo(s * hs * 0.042, hs * 0.024);
        ctx.lineTo(s * hs * 0.134, hs * 0.008);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.128, -hs * 0.034);
        ctx.lineTo(s * hs * 0.036, -hs * 0.014);
        ctx.lineTo(s * hs * 0.047, hs * 0.017);
        ctx.lineTo(s * hs * 0.124, hs * 0.003);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.114, -hs * 0.024);
        ctx.lineTo(s * hs * 0.048, -hs * 0.009);
        ctx.lineTo(s * hs * 0.056, hs * 0.007);
        ctx.lineTo(s * hs * 0.112, -hs * 0.003);
        ctx.closePath();
        ctx.fill();
      }

      // Precision jaw slit & metallic crimson chin plate accent
      ctx.strokeStyle = hdInk;
      ctx.lineWidth = Math.max(1.15, hs * 0.02);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.074, hs * 0.134);
      ctx.lineTo(hs * 0.074, hs * 0.134);
      ctx.stroke();

      ctx.fillStyle = shell;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.055, hs * 0.205);
      ctx.lineTo(hs * 0.055, hs * 0.205);
      ctx.lineTo(hs * 0.04, hs * 0.242);
      ctx.lineTo(-hs * 0.04, hs * 0.242);
      ctx.closePath();
      ctx.fill();
    } else {
      // Full-HD Rear Mark 85 Helmet View (seen during gameplay!)
      const rearGold = ctx.createLinearGradient(-hs * 0.1, -hs * 0.25, hs * 0.1, hs * 0.08);
      rearGold.addColorStop(0, '#FEF9C3');
      rearGold.addColorStop(0.35, '#FACC15');
      rearGold.addColorStop(1, '#A16207');

      // Sculpted tapering 24k gold occipital crown plate
      ctx.fillStyle = rearGold;
      ctx.strokeStyle = hdInk;
      ctx.lineWidth = Math.max(0.9, strokeW * 0.68);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.088, -hs * 0.242);
      ctx.lineTo(hs * 0.088, -hs * 0.242);
      ctx.lineTo(hs * 0.115, -hs * 0.045);
      ctx.lineTo(hs * 0.068, hs * 0.065);
      ctx.lineTo(-hs * 0.068, hs * 0.065);
      ctx.lineTo(-hs * 0.115, -hs * 0.045);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Razor-sharp metallic crown highlight inside gold rear plate
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = Math.max(0.85, hs * 0.015);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.058, -hs * 0.215);
      ctx.lineTo(hs * 0.058, -hs * 0.215);
      ctx.stroke();

      // Sleek V-shaped occipital titanium seam lines & lower neck armor plates
      ctx.strokeStyle = hdInk;
      ctx.lineWidth = Math.max(0.95, hs * 0.018);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.185, -hs * 0.03);
      ctx.lineTo(-hs * 0.085, hs * 0.085);
      ctx.lineTo(hs * 0.085, hs * 0.085);
      ctx.lineTo(hs * 0.185, -hs * 0.03);
      ctx.moveTo(-hs * 0.125, hs * 0.145);
      ctx.lineTo(0, hs * 0.175);
      ctx.lineTo(hs * 0.125, hs * 0.145);
      ctx.stroke();

      // Subtle glowing cyan nape micro-sensor bar
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.042, hs * 0.115);
      ctx.lineTo(hs * 0.042, hs * 0.115);
      ctx.stroke();
    }
  } else if (hero === 'captain_america') {
    const helm = hitFlash ? '#FFFFFF' : '#1E3A8A';

    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'male');
    } else {
      ctx.fillStyle = skin.skinTone;
      ctx.beginPath();
      ctx.arc(0, 0, hs * 0.205, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Sleek 3D-shaded tactical helmet closely hugging the head
    const capGrad = ctx.createLinearGradient(-hs * 0.2, -hs * 0.24, hs * 0.2, hs * 0.12);
    capGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#2563EB');
    capGrad.addColorStop(0.5, helm);
    capGrad.addColorStop(1, hitFlash ? '#CBD5E1' : '#172554');
    ctx.fillStyle = capGrad;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(0.85, strokeW * 0.78);
    ctx.beginPath();
    if (facingFront) {
      ctx.arc(0, -hs * 0.032, hs * 0.216, Math.PI * 0.9, Math.PI * 2.1);
      ctx.lineTo(hs * 0.172, hs * 0.105);
      ctx.lineTo(hs * 0.132, hs * 0.036);
      ctx.lineTo(hs * 0.114, -hs * 0.052);
      ctx.lineTo(0, -hs * 0.03);
      ctx.lineTo(-hs * 0.114, -hs * 0.052);
      ctx.lineTo(-hs * 0.132, hs * 0.036);
      ctx.lineTo(-hs * 0.172, hs * 0.105);
      ctx.closePath();
    } else {
      ctx.arc(0, -hs * 0.02, hs * 0.218, Math.PI * 0.78, Math.PI * 2.22);
      ctx.lineTo(hs * 0.145, hs * 0.17);
      ctx.lineTo(-hs * 0.145, hs * 0.17);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Subtle matte helmet crown specular highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(-hs * 0.05, -hs * 0.185, hs * 0.08, hs * 0.028, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Authentic MCU Captain America: sleek flush silver wing emblem painted directly on helmet sides (NO protruding horns!)
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = Math.max(0.85, hs * 0.014);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * hs * 0.145, -hs * 0.092);
      ctx.lineTo(side * hs * 0.194, -hs * 0.112);
      ctx.moveTo(side * hs * 0.152, -hs * 0.068);
      ctx.lineTo(side * hs * 0.196, -hs * 0.082);
      ctx.stroke();
    }

    if (facingFront) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.max(8, Math.round(hs * 0.152))}px "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', 0, -hs * 0.145);

      // Refined leather chinstrap resting cleanly along lower jaw rim (keeps lips & chin unobstructed)
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = Math.max(1.0, hs * 0.018);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.132, hs * 0.122);
      ctx.quadraticCurveTo(0, hs * 0.246, hs * 0.132, hs * 0.122);
      ctx.stroke();

      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#2563EB',
        browColor: '#334155',
        eyeY: hs * 0.002,
      });
    } else {
      ctx.strokeStyle = '#93C5FD';
      ctx.lineWidth = Math.max(1.0, hs * 0.02);
      ctx.beginPath();
      ctx.moveTo(0, -hs * 0.215);
      ctx.lineTo(0, hs * 0.12);
      ctx.stroke();
    }
  } else if (hero === 'thor') {
    const hair = hitFlash ? '#FFFFFF' : '#EAB308';
    const hairLight = hitFlash ? '#FFFFFF' : '#FDE047';
    const hairDark = hitFlash ? '#E2E8F0' : '#A16207';

    // Sleek layered golden-blonde hair framing neck & shoulders gracefully
    ctx.fillStyle = hairDark;
    ctx.strokeStyle = 'rgba(113, 63, 18, 0.48)';
    ctx.lineWidth = Math.max(0.75, strokeW * 0.6);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.198, -hs * 0.075);
    ctx.quadraticCurveTo(
      -hs * 0.232 + hgSway * 0.35,
      hs * 0.16 + hgBob * 0.45,
      -hs * 0.155 + hgSway * 0.55,
      hs * 0.28 + hgBob * 0.65
    );
    ctx.lineTo(hs * 0.155 + hgSway * 0.55, hs * 0.28 + hgBob * 0.65);
    ctx.quadraticCurveTo(
      hs * 0.232 + hgSway * 0.35,
      hs * 0.16 + hgBob * 0.45,
      hs * 0.198,
      -hs * 0.075
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'male');

      // Sleek short-groomed Asgardian jawline beard (hugs lower jaw cleanly so cheekbones & lips shine!)
      const beardGrad = ctx.createLinearGradient(0, hs * 0.12, 0, hs * 0.248);
      beardGrad.addColorStop(0, 'rgba(180, 120, 28, 0.32)');
      beardGrad.addColorStop(0.55, 'rgba(161, 98, 7, 0.72)');
      beardGrad.addColorStop(1, 'rgba(120, 70, 12, 0.85)');
      ctx.fillStyle = beardGrad;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.155, hs * 0.095);
      ctx.quadraticCurveTo(-hs * 0.145, hs * 0.188, -hs * 0.062, hs * 0.236);
      ctx.quadraticCurveTo(0, hs * 0.252, hs * 0.062, hs * 0.236);
      ctx.quadraticCurveTo(hs * 0.145, hs * 0.188, hs * 0.155, hs * 0.095);
      ctx.quadraticCurveTo(hs * 0.102, hs * 0.168, hs * 0.056, hs * 0.175);
      ctx.quadraticCurveTo(0, hs * 0.192, -hs * 0.056, hs * 0.175);
      ctx.quadraticCurveTo(-hs * 0.102, hs * 0.168, -hs * 0.155, hs * 0.095);
      ctx.closePath();
      ctx.fill();

      // Neat trimmed golden-brown mustache framing upper lip cleanly
      ctx.fillStyle = 'rgba(146, 86, 12, 0.82)';
      ctx.beginPath();
      ctx.moveTo(-hs * 0.056, hs * 0.104);
      ctx.quadraticCurveTo(-hs * 0.025, hs * 0.088, 0, hs * 0.096);
      ctx.quadraticCurveTo(hs * 0.025, hs * 0.088, hs * 0.056, hs * 0.104);
      ctx.quadraticCurveTo(0, hs * 0.104, -hs * 0.056, hs * 0.104);
      ctx.closePath();
      ctx.fill();

      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#0284C7',
        browColor: '#A16207',
        mouthColor: '#92400E',
        eyeY: -hs * 0.006,
        intense: true,
      });

      // Layered swept golden top hair with glossy crown sheen & framing wisps
      const thGrad = ctx.createLinearGradient(-hs * 0.2, -hs * 0.26, hs * 0.2, -hs * 0.04);
      thGrad.addColorStop(0, hairLight);
      thGrad.addColorStop(0.55, hair);
      thGrad.addColorStop(1, hairDark);
      ctx.fillStyle = thGrad;
      ctx.strokeStyle = 'rgba(113, 63, 18, 0.55)';
      ctx.lineWidth = Math.max(0.8, strokeW * 0.65);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.212, -hs * 0.025);
      ctx.quadraticCurveTo(-hs * 0.222, -hs * 0.275, 0, -hs * 0.27);
      ctx.quadraticCurveTo(hs * 0.222, -hs * 0.275, hs * 0.212, -hs * 0.025);
      ctx.quadraticCurveTo(hs * 0.16, -hs * 0.115, hs * 0.075, -hs * 0.128);
      ctx.quadraticCurveTo(-hs * 0.02, -hs * 0.155, -hs * 0.158, -hs * 0.092);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Silky hair crown sheen
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.55)';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.12, -hs * 0.195);
      ctx.quadraticCurveTo(-hs * 0.02, -hs * 0.235, hs * 0.1, -hs * 0.185);
      ctx.stroke();
    } else {
      const thBack = ctx.createLinearGradient(-hs * 0.2, -hs * 0.26, hs * 0.2, hs * 0.28);
      thBack.addColorStop(0, hairLight);
      thBack.addColorStop(0.48, hair);
      thBack.addColorStop(1, hairDark);
      ctx.fillStyle = thBack;
      ctx.strokeStyle = 'rgba(113, 63, 18, 0.58)';
      ctx.lineWidth = Math.max(0.8, strokeW * 0.68);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.215, -hs * 0.04);
      ctx.quadraticCurveTo(-hs * 0.228, -hs * 0.28, 0, -hs * 0.278);
      ctx.quadraticCurveTo(hs * 0.228, -hs * 0.28, hs * 0.215, -hs * 0.04);
      ctx.lineTo(hs * 0.225 + hgSway * 0.55, hs * 0.27 + hgBob * 0.65);
      ctx.lineTo(hs * 0.09 + hgSway * 0.4, hs * 0.21 + hgBob * 0.5);
      ctx.lineTo(hgSway * 0.65, hs * 0.29 + hgBob * 0.75);
      ctx.lineTo(-hs * 0.09 + hgSway * 0.4, hs * 0.21 + hgBob * 0.5);
      ctx.lineTo(-hs * 0.225 + hgSway * 0.55, hs * 0.27 + hgBob * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(133, 77, 14, 0.48)';
      ctx.lineWidth = Math.max(1.0, hs * 0.018);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.095, -hs * 0.15);
      ctx.quadraticCurveTo(-hs * 0.11, 0, -hs * 0.115 + hgSway * 0.35, hs * 0.16 + hgBob * 0.4);
      ctx.moveTo(0, -hs * 0.185);
      ctx.quadraticCurveTo(hgSway * 0.2, hs * 0.02, hgSway * 0.45, hs * 0.22 + hgBob * 0.5);
      ctx.moveTo(hs * 0.095, -hs * 0.15);
      ctx.quadraticCurveTo(hs * 0.11, 0, hs * 0.115 + hgSway * 0.35, hs * 0.16 + hgBob * 0.4);
      ctx.stroke();
    }

    // Authentic MCU Thor: natural flowing layered golden hair with ZERO protruding helmet horns/wings!
    if (facingFront) {
      ctx.strokeStyle = 'rgba(180, 120, 18, 0.42)';
      ctx.lineWidth = Math.max(0.85, hs * 0.013);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.172, -hs * 0.075);
      ctx.quadraticCurveTo(-hs * 0.196, hs * 0.04, -hs * 0.172, hs * 0.13);
      ctx.moveTo(hs * 0.172, -hs * 0.075);
      ctx.quadraticCurveTo(hs * 0.196, hs * 0.04, hs * 0.172, hs * 0.13);
      ctx.stroke();
    }
  } else if (hero === 'black_widow') {
    const hair = hitFlash ? '#FFFFFF' : '#C2410C';
    const hairBright = hitFlash ? '#FFFFFF' : '#EA580C';
    const hairDark = hitFlash ? '#E2E8F0' : '#7C2D12';

    // Sleek layered auburn-copper waves framing cheekbones & tapering naturally toward shoulders
    ctx.fillStyle = hairDark;
    ctx.strokeStyle = 'rgba(67, 20, 7, 0.5)';
    ctx.lineWidth = Math.max(0.75, strokeW * 0.6);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.194, -hs * 0.065);
    ctx.bezierCurveTo(
      -hs * 0.232 + hgSway * 0.25,
      hs * 0.08 + hgBob * 0.25,
      -hs * 0.205 + hgSway * 0.45,
      hs * 0.2 + hgBob * 0.48,
      -hs * 0.148 + hgSway * 0.58,
      hs * 0.29 + hgBob * 0.62
    );
    ctx.quadraticCurveTo(hgSway * 0.62, hs * 0.32 + hgBob * 0.66, hs * 0.148 + hgSway * 0.58, hs * 0.29 + hgBob * 0.62);
    ctx.bezierCurveTo(
      hs * 0.205 + hgSway * 0.45,
      hs * 0.2 + hgBob * 0.48,
      hs * 0.232 + hgSway * 0.25,
      hs * 0.08 + hgBob * 0.25,
      hs * 0.194,
      -hs * 0.065
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'female');
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#059669',
        browColor: '#9A3412',
        mouthColor: '#881337',
        lipTint: '#E11D48',
        eyeY: hs * 0.002,
        female: true,
      });

      // Soft side-swept auburn bangs & glossy face-framing waves
      const bwGrad = ctx.createLinearGradient(-hs * 0.19, -hs * 0.26, hs * 0.19, hs * 0.05);
      bwGrad.addColorStop(0, hairBright);
      bwGrad.addColorStop(0.55, hair);
      bwGrad.addColorStop(1, hairDark);
      ctx.fillStyle = bwGrad;
      ctx.strokeStyle = 'rgba(67, 20, 7, 0.48)';
      ctx.lineWidth = Math.max(0.75, strokeW * 0.56);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.19, hs * 0.058);
      ctx.quadraticCurveTo(-hs * 0.214, -hs * 0.266, 0, -hs * 0.264);
      ctx.quadraticCurveTo(hs * 0.214, -hs * 0.266, hs * 0.19, hs * 0.058);
      ctx.quadraticCurveTo(hs * 0.18, -hs * 0.072, hs * 0.122, -hs * 0.11);
      ctx.quadraticCurveTo(hs * 0.025, -hs * 0.16, -hs * 0.062, -hs * 0.136);
      ctx.quadraticCurveTo(-hs * 0.145, -hs * 0.098, -hs * 0.19, hs * 0.058);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glossy arched copper crown highlight
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.48)';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.115, -hs * 0.185);
      ctx.quadraticCurveTo(0, -hs * 0.228, hs * 0.11, -hs * 0.18);
      ctx.stroke();
    } else {
      const bwBack = ctx.createLinearGradient(-hs * 0.2, -hs * 0.26, hs * 0.2, hs * 0.3);
      bwBack.addColorStop(0, hairBright);
      bwBack.addColorStop(0.5, hair);
      bwBack.addColorStop(1, hairDark);
      ctx.fillStyle = bwBack;
      ctx.strokeStyle = 'rgba(67, 20, 7, 0.55)';
      ctx.lineWidth = Math.max(0.8, strokeW * 0.65);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.22, -hs * 0.04);
      ctx.quadraticCurveTo(-hs * 0.232, -hs * 0.28, 0, -hs * 0.272);
      ctx.quadraticCurveTo(hs * 0.232, -hs * 0.28, hs * 0.22, -hs * 0.04);
      ctx.lineTo(hs * 0.21 + hgSway * 0.6, hs * 0.28 + hgBob * 0.65);
      ctx.quadraticCurveTo(
        hgSway * 0.65,
        hs * 0.35 + hgBob * 0.75,
        -hs * 0.21 + hgSway * 0.6,
        hs * 0.28 + hgBob * 0.65
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glossy wavy strand highlights on back of hair
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.38)';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.11, -hs * 0.165);
      ctx.quadraticCurveTo(0, -hs * 0.215, hs * 0.11, -hs * 0.165);
      ctx.stroke();
    }
  } else if (hero === 'hawkeye') {
    const hair = hitFlash ? '#FFFFFF' : '#5C3A21';
    const hairLight = hitFlash ? '#FFFFFF' : '#8B5A2B';
    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'male');
    } else {
      ctx.fillStyle = skin.skinTone;
      ctx.beginPath();
      ctx.arc(0, hs * 0.01, hs * 0.195, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const hkGrad = ctx.createLinearGradient(-hs * 0.18, -hs * 0.27, hs * 0.18, -hs * 0.02);
    hkGrad.addColorStop(0, hairLight);
    hkGrad.addColorStop(0.6, hair);
    hkGrad.addColorStop(1, '#3B2314');
    ctx.fillStyle = hkGrad;
    ctx.strokeStyle = 'rgba(45, 25, 14, 0.58)';
    ctx.lineWidth = Math.max(0.8, strokeW * 0.65);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.205, -hs * 0.032);
    ctx.quadraticCurveTo(-hs * 0.22, -hs * 0.2, -hs * 0.1, -hs * 0.275);
    ctx.lineTo(-hs * 0.01, -hs * 0.242);
    ctx.lineTo(hs * 0.095, -hs * 0.275);
    ctx.quadraticCurveTo(hs * 0.22, -hs * 0.19, hs * 0.205, -hs * 0.032);
    if (!facingFront) {
      ctx.lineTo(hs * 0.162, hs * 0.145);
      ctx.lineTo(-hs * 0.162, hs * 0.145);
    } else {
      ctx.quadraticCurveTo(0, -hs * 0.138, -hs * 0.205, -hs * 0.032);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      // Sculpted nose & confident lips below visor
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#3B82F6',
        browColor: '#451A03',
        eyeY: hs * 0.002,
      });

      // Sleek contoured translucent violet tactical visor over eyes
      const visGrad = ctx.createLinearGradient(-hs * 0.15, -hs * 0.048, hs * 0.15, hs * 0.038);
      visGrad.addColorStop(0, 'rgba(139, 92, 246, 0.92)');
      visGrad.addColorStop(0.5, 'rgba(109, 40, 217, 0.95)');
      visGrad.addColorStop(1, 'rgba(76, 29, 149, 0.95)');
      ctx.fillStyle = visGrad;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(0.85, strokeW * 0.68);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.156, -hs * 0.044);
      ctx.quadraticCurveTo(0, -hs * 0.056, hs * 0.156, -hs * 0.044);
      ctx.lineTo(hs * 0.142, hs * 0.022);
      ctx.quadraticCurveTo(hs * 0.068, hs * 0.038, 0, hs * 0.016);
      ctx.quadraticCurveTo(-hs * 0.068, hs * 0.038, -hs * 0.142, hs * 0.022);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = Math.max(1.0, hs * 0.015);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.11, -hs * 0.032);
      ctx.lineTo(-hs * 0.064, hs * 0.012);
      ctx.moveTo(hs * 0.048, -hs * 0.032);
      ctx.lineTo(hs * 0.094, hs * 0.012);
      ctx.stroke();
    }
  } else if (hero === 'hulk') {
    const green = hitFlash ? '#FFFFFF' : '#22C55E';
    const greenDark = hitFlash ? '#CBD5E1' : '#15803D';

    // Compact Hulk ears tucked tight to sculpted muscular jaw
    ctx.fillStyle = green;
    ctx.strokeStyle = 'rgba(20, 83, 45, 0.6)';
    ctx.lineWidth = Math.max(0.8, strokeW * 0.6);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * hs * 0.21, hs * 0.012, hs * 0.02, hs * 0.042, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Sculpted strong athletic Hulk jawline & brow contour (refined taller human proportions!)
    const hGrad = ctx.createRadialGradient(-hs * 0.048, -hs * 0.08, hs * 0.03, 0, hs * 0.01, hs * 0.27);
    hGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#4ADE80');
    hGrad.addColorStop(0.55, green);
    hGrad.addColorStop(1, greenDark);
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.moveTo(-hs * 0.208, -hs * 0.055);
    ctx.quadraticCurveTo(-hs * 0.214, -hs * 0.242, 0, -hs * 0.242);
    ctx.quadraticCurveTo(hs * 0.214, -hs * 0.242, hs * 0.208, -hs * 0.055);
    ctx.quadraticCurveTo(hs * 0.204, hs * 0.135, hs * 0.142, hs * 0.215);
    ctx.quadraticCurveTo(0, hs * 0.264, -hs * 0.142, hs * 0.215);
    ctx.quadraticCurveTo(-hs * 0.204, hs * 0.135, -hs * 0.208, -hs * 0.055);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Natural thick layered messy dark hair (authentic MCU Hulk — no sharp spiky triangles!)
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(0.8, strokeW * 0.65);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.214, -hs * 0.07);
    ctx.quadraticCurveTo(-hs * 0.224, -hs * 0.245, -hs * 0.115, -hs * 0.268);
    ctx.quadraticCurveTo(-hs * 0.02, -hs * 0.292, hs * 0.075, -hs * 0.272);
    ctx.quadraticCurveTo(hs * 0.218, -hs * 0.252, hs * 0.214, -hs * 0.062);
    if (!facingFront) {
      ctx.lineTo(hs * 0.184, hs * 0.135);
      ctx.lineTo(-hs * 0.184, hs * 0.135);
    } else {
      ctx.quadraticCurveTo(hs * 0.08, -hs * 0.145, 0, -hs * 0.132);
      ctx.quadraticCurveTo(-hs * 0.1, -hs * 0.15, -hs * 0.214, -hs * 0.07);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#166534',
        browColor: '#0F172A',
        mouthColor: '#14532D',
        eyeY: hs * 0.002,
        intense: true,
        hideMouth: true,
      });
      // Fierce sculpted grit mouth (anatomical curved grimace instead of rectangular box!)
      ctx.fillStyle = '#14532D';
      ctx.beginPath();
      ctx.moveTo(-hs * 0.105, hs * 0.135);
      ctx.quadraticCurveTo(0, hs * 0.1, hs * 0.105, hs * 0.135);
      ctx.quadraticCurveTo(0, hs * 0.175, -hs * 0.105, hs * 0.135);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(-hs * 0.085, hs * 0.132);
      ctx.quadraticCurveTo(0, hs * 0.112, hs * 0.085, hs * 0.132);
      ctx.quadraticCurveTo(0, hs * 0.156, -hs * 0.085, hs * 0.132);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hero === 'scarlet_witch') {
    const hair = hitFlash ? '#FFFFFF' : '#7C2D12';
    const hairLight = hitFlash ? '#FFFFFF' : '#B45309';
    const hairDark = hitFlash ? '#E2E8F0' : '#451A03';
    const crown = hitFlash ? '#FFFFFF' : '#DC2626';

    // Sleek flowing chestnut-auburn waves tapering organically past jawline toward shoulders
    ctx.fillStyle = hairDark;
    ctx.strokeStyle = 'rgba(45, 18, 8, 0.48)';
    ctx.lineWidth = Math.max(0.75, strokeW * 0.6);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.198, -hs * 0.055);
    ctx.bezierCurveTo(
      -hs * 0.242 + hgSway * 0.28,
      hs * 0.1 + hgBob * 0.28,
      -hs * 0.22 + hgSway * 0.48,
      hs * 0.24 + hgBob * 0.52,
      -hs * 0.162 + hgSway * 0.62,
      hs * 0.35 + hgBob * 0.68
    );
    ctx.quadraticCurveTo(hgSway * 0.68, hs * 0.385 + hgBob * 0.72, hs * 0.162 + hgSway * 0.62, hs * 0.35 + hgBob * 0.68);
    ctx.bezierCurveTo(
      hs * 0.22 + hgSway * 0.48,
      hs * 0.24 + hgBob * 0.52,
      hs * 0.242 + hgSway * 0.28,
      hs * 0.1 + hgBob * 0.28,
      hs * 0.198,
      -hs * 0.055
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'female');
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#F43F5E',
        browColor: '#5C240E',
        mouthColor: '#881337',
        lipTint: '#E11D48',
        eyeY: hs * 0.01,
        glowEye: true,
        female: true,
      });

      // Soft parted chestnut-auburn hair framing forehead & cheekbones
      const swGrad = ctx.createLinearGradient(-hs * 0.19, -hs * 0.24, hs * 0.19, hs * 0.04);
      swGrad.addColorStop(0, hairLight);
      swGrad.addColorStop(0.55, hair);
      swGrad.addColorStop(1, hairDark);
      ctx.fillStyle = swGrad;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.192, hs * 0.058);
      ctx.quadraticCurveTo(-hs * 0.208, -hs * 0.252, 0, -hs * 0.254);
      ctx.quadraticCurveTo(hs * 0.208, -hs * 0.252, hs * 0.192, hs * 0.058);
      ctx.quadraticCurveTo(hs * 0.176, -hs * 0.07, hs * 0.124, -hs * 0.112);
      ctx.quadraticCurveTo(0, -hs * 0.148, -hs * 0.124, -hs * 0.112);
      ctx.quadraticCurveTo(-hs * 0.176, -hs * 0.07, -hs * 0.192, hs * 0.058);
      ctx.closePath();
      ctx.fill();
    } else {
      const swBack = ctx.createLinearGradient(-hs * 0.22, -hs * 0.26, hs * 0.22, hs * 0.34);
      swBack.addColorStop(0, hairLight);
      swBack.addColorStop(0.5, hair);
      swBack.addColorStop(1, hairDark);
      ctx.fillStyle = swBack;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.225, -hs * 0.04);
      ctx.quadraticCurveTo(-hs * 0.238, -hs * 0.28, 0, -hs * 0.272);
      ctx.quadraticCurveTo(hs * 0.238, -hs * 0.28, hs * 0.225, -hs * 0.04);
      ctx.lineTo(hs * 0.228 + hgSway * 0.65, hs * 0.33 + hgBob * 0.7);
      ctx.quadraticCurveTo(
        hgSway * 0.7,
        hs * 0.4 + hgBob * 0.8,
        -hs * 0.228 + hgSway * 0.65,
        hs * 0.33 + hgBob * 0.7
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.11, -hs * 0.16);
      ctx.quadraticCurveTo(0, -hs * 0.21, hs * 0.11, -hs * 0.16);
      ctx.stroke();
    }

    // Authentic sleek MCU Scarlet Witch delicate crimson filigree headpiece (graceful low brow tiara — NO tall horns!)
    if (facingFront) {
      const tiaraGrad = ctx.createLinearGradient(-hs * 0.16, -hs * 0.21, hs * 0.16, -hs * 0.1);
      tiaraGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#FB7185');
      tiaraGrad.addColorStop(0.5, crown);
      tiaraGrad.addColorStop(1, hitFlash ? '#CBD5E1' : '#991B1B');
      ctx.fillStyle = tiaraGrad;
      ctx.strokeStyle = 'rgba(69, 10, 10, 0.72)';
      ctx.lineWidth = Math.max(0.75, strokeW * 0.52);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.168, -hs * 0.095);
      ctx.quadraticCurveTo(-hs * 0.145, -hs * 0.168, -hs * 0.095, -hs * 0.186);
      ctx.quadraticCurveTo(-hs * 0.04, -hs * 0.142, 0, -hs * 0.202);
      ctx.quadraticCurveTo(hs * 0.04, -hs * 0.142, hs * 0.095, -hs * 0.186);
      ctx.quadraticCurveTo(hs * 0.145, -hs * 0.168, hs * 0.168, -hs * 0.095);
      ctx.quadraticCurveTo(hs * 0.088, -hs * 0.128, 0, -hs * 0.112);
      ctx.quadraticCurveTo(-hs * 0.088, -hs * 0.128, -hs * 0.168, -hs * 0.095);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (hero === 'spider_man') {
    // Sleek anatomical Spider-Man mask with 3D spherical fabric lighting
    const spGrad = ctx.createRadialGradient(-hs * 0.06, -hs * 0.1, hs * 0.02, 0, 0, hs * 0.27);
    spGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#EF4444');
    spGrad.addColorStop(0.6, hitFlash ? '#FFFFFF' : '#DC2626');
    spGrad.addColorStop(1, hitFlash ? '#CBD5E1' : '#991B1B');
    ctx.fillStyle = spGrad;
    ctx.beginPath();
    ctx.moveTo(-hs * 0.204, -hs * 0.04);
    ctx.quadraticCurveTo(-hs * 0.21, -hs * 0.25, 0, -hs * 0.25);
    ctx.quadraticCurveTo(hs * 0.21, -hs * 0.25, hs * 0.204, -hs * 0.04);
    ctx.quadraticCurveTo(hs * 0.19, hs * 0.142, 0, hs * 0.238);
    ctx.quadraticCurveTo(-hs * 0.19, hs * 0.142, -hs * 0.204, -hs * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle web contour lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
    ctx.lineWidth = Math.max(0.8, hs * 0.013);
    ctx.beginPath();
    ctx.moveTo(0, -hs * 0.242);
    ctx.lineTo(0, hs * 0.232);
    ctx.moveTo(-hs * 0.195, -hs * 0.04);
    ctx.lineTo(hs * 0.195, -hs * 0.04);
    ctx.moveTo(-hs * 0.165, hs * 0.088);
    ctx.lineTo(hs * 0.165, hs * 0.088);
    ctx.stroke();

    if (facingFront) {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.4, strokeW * 0.85);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.03, hs * 0.012);
        ctx.quadraticCurveTo(s * hs * 0.1, -hs * 0.098, s * hs * 0.168, -hs * 0.068);
        ctx.quadraticCurveTo(s * hs * 0.158, hs * 0.056, s * hs * 0.03, hs * 0.012);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (hero === 'black_panther') {
    const bpGrad = ctx.createRadialGradient(-hs * 0.06, -hs * 0.1, hs * 0.02, 0, 0, hs * 0.27);
    bpGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#334155');
    bpGrad.addColorStop(0.55, hitFlash ? '#FFFFFF' : '#111827');
    bpGrad.addColorStop(1, hitFlash ? '#CBD5E1' : '#020617');
    ctx.fillStyle = bpGrad;
    // Sleek low-profile MCU Black Panther Vibranium cowl ridges (compact rounded feline contour — NOT tall horns!)
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * hs * 0.112, -hs * 0.195);
      ctx.quadraticCurveTo(s * hs * 0.156, -hs * 0.252, s * hs * 0.178, -hs * 0.155);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-hs * 0.204, -hs * 0.04);
    ctx.quadraticCurveTo(-hs * 0.21, -hs * 0.242, 0, -hs * 0.242);
    ctx.quadraticCurveTo(hs * 0.21, -hs * 0.242, hs * 0.204, -hs * 0.04);
    ctx.quadraticCurveTo(hs * 0.19, hs * 0.142, 0, hs * 0.238);
    ctx.quadraticCurveTo(-hs * 0.19, hs * 0.142, -hs * 0.204, -hs * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      ctx.fillStyle = '#F1F5F9';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.138, -hs * 0.04);
        ctx.lineTo(s * hs * 0.036, -hs * 0.008);
        ctx.lineTo(s * hs * 0.126, hs * 0.018);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = Math.max(1.0, hs * 0.016);
      ctx.beginPath();
      ctx.moveTo(0, -hs * 0.202);
      ctx.lineTo(0, -hs * 0.052);
      ctx.moveTo(-hs * 0.105, hs * 0.088);
      ctx.lineTo(0, hs * 0.142);
      ctx.lineTo(hs * 0.105, hs * 0.088);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = Math.max(1.0, hs * 0.018);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.072, -hs * 0.165);
      ctx.lineTo(-hs * 0.072, hs * 0.125);
      ctx.moveTo(hs * 0.072, -hs * 0.165);
      ctx.lineTo(hs * 0.072, hs * 0.125);
      ctx.stroke();
    }
  } else if (hero === 'doctor_strange') {
    // Authentic MCU Doctor Strange: natural draped crimson velvet Cloak of Levitation neck collar (rests cleanly below jawline — NO red horns sticking up beside ears!)
    const colGrad = ctx.createLinearGradient(-hs * 0.22, hs * 0.1, hs * 0.22, hs * 0.28);
    colGrad.addColorStop(0, '#EF4444');
    colGrad.addColorStop(0.55, '#DC2626');
    colGrad.addColorStop(1, '#991B1B');
    ctx.fillStyle = colGrad;
    ctx.strokeStyle = 'rgba(69, 10, 10, 0.72)';
    ctx.lineWidth = Math.max(0.8, strokeW * 0.62);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.225, hs * 0.255);
    ctx.quadraticCurveTo(-hs * 0.215, hs * 0.115, -hs * 0.132, hs * 0.135);
    ctx.quadraticCurveTo(0, hs * 0.185, hs * 0.132, hs * 0.135);
    ctx.quadraticCurveTo(hs * 0.215, hs * 0.115, hs * 0.225, hs * 0.255);
    ctx.quadraticCurveTo(0, hs * 0.295, -hs * 0.225, hs * 0.255);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle gold embroidery rim along folded Cloak collar
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = Math.max(0.8, hs * 0.012);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.205, hs * 0.232);
    ctx.quadraticCurveTo(-hs * 0.192, hs * 0.135, -hs * 0.125, hs * 0.15);
    ctx.moveTo(hs * 0.205, hs * 0.232);
    ctx.quadraticCurveTo(hs * 0.192, hs * 0.135, hs * 0.125, hs * 0.15);
    ctx.stroke();

    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'male');
    } else {
      ctx.fillStyle = skin.skinTone;
      ctx.beginPath();
      ctx.arc(0, 0, hs * 0.195, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Swept dark hair with natural silver temple streaks
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.lineWidth = Math.max(0.8, strokeW * 0.65);
    ctx.beginPath();
    ctx.arc(0, -hs * 0.04, hs * 0.208, Math.PI * 0.94, Math.PI * 2.06);
    if (!facingFront) {
      ctx.lineTo(hs * 0.184, hs * 0.15);
      ctx.lineTo(-hs * 0.184, hs * 0.15);
    } else {
      ctx.quadraticCurveTo(0, -hs * 0.142, -hs * 0.205, -hs * 0.04);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = Math.max(0.9, hs * 0.014);
    ctx.beginPath();
    ctx.moveTo(-hs * 0.1, -hs * 0.18);
    ctx.quadraticCurveTo(0, -hs * 0.22, hs * 0.1, -hs * 0.175);
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.ellipse(-hs * 0.176, -hs * 0.048, hs * 0.02, hs * 0.042, 0.12, 0, Math.PI * 2);
    ctx.ellipse(hs * 0.176, -hs * 0.048, hs * 0.02, hs * 0.042, -0.12, 0, Math.PI * 2);
    ctx.fill();

    if (facingFront) {
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#0F766E',
        browColor: '#1E293B',
        eyeY: hs * 0.002,
      });
      // Refined Sorcerer Van Dyke mustache & pointed chin goatee (frames lips cleanly without covering them!)
      ctx.fillStyle = '#1E293B';
      // Thin contoured mustache above upper lip
      ctx.beginPath();
      ctx.moveTo(-hs * 0.06, hs * 0.105);
      ctx.quadraticCurveTo(-hs * 0.026, hs * 0.088, 0, hs * 0.097);
      ctx.quadraticCurveTo(hs * 0.026, hs * 0.088, hs * 0.06, hs * 0.105);
      ctx.quadraticCurveTo(0, hs * 0.106, -hs * 0.06, hs * 0.105);
      ctx.closePath();
      ctx.fill();
      // Pointed chin beard below lower lip
      ctx.beginPath();
      ctx.moveTo(-hs * 0.048, hs * 0.155);
      ctx.quadraticCurveTo(0, hs * 0.165, hs * 0.048, hs * 0.155);
      ctx.lineTo(hs * 0.036, hs * 0.205);
      ctx.lineTo(0, hs * 0.238);
      ctx.lineTo(-hs * 0.036, hs * 0.205);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hero === 'guard') {
    // Transit Patrol Officer: realistic human face + crisp shaded peaked uniform cap
    if (facingFront) {
      drawSculptedFaceBase(ctx, hs, skin.skinTone, outline, strokeW, 'male');
      drawHeroicEyesAndFeatures(ctx, hs, {
        irisColor: '#1E293B',
        browColor: '#0F172A',
        eyeY: hs * 0.01,
        intense: true,
      });
      // Neat sculpted patrol mustache above mouth
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.moveTo(-hs * 0.068, hs * 0.102);
      ctx.quadraticCurveTo(0, hs * 0.074, hs * 0.068, hs * 0.102);
      ctx.quadraticCurveTo(0, hs * 0.108, -hs * 0.068, hs * 0.102);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = skin.skinTone;
      ctx.beginPath();
      ctx.arc(0, hs * 0.02, hs * 0.194, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(0, hs * 0.01, hs * 0.198, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(hs * 0.152, hs * 0.138);
      ctx.lineTo(-hs * 0.152, hs * 0.138);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp peaked Patrol Officer cap with glossy brim & gold emblem
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(0.85, strokeW * 0.78);
    ctx.beginPath();
    ctx.ellipse(0, -hs * 0.095, hs * 0.248, hs * 0.074, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const gCap = ctx.createLinearGradient(-hs * 0.22, -hs * 0.26, hs * 0.22, -hs * 0.1);
    gCap.addColorStop(0, '#2563EB');
    gCap.addColorStop(0.55, '#1E3A8A');
    gCap.addColorStop(1, '#172554');
    ctx.fillStyle = gCap;
    ctx.beginPath();
    ctx.moveTo(-hs * 0.2, -hs * 0.1);
    ctx.lineTo(-hs * 0.224, -hs * 0.23);
    ctx.quadraticCurveTo(0, -hs * 0.28, hs * 0.224, -hs * 0.23);
    ctx.lineTo(hs * 0.2, -hs * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-hs * 0.192, -hs * 0.13, hs * 0.384, hs * 0.03);
    if (facingFront) {
      ctx.beginPath();
      ctx.arc(0, -hs * 0.18, hs * 0.034, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Authentic MCU Doctor Doom: softly draped deep-emerald sovereign hood (NO sharp pointed cone/horn!)
    const hood = hitFlash ? '#FFFFFF' : '#065F46';
    const hoodDark = hitFlash ? '#E2E8F0' : '#022C22';

    const tipX = hgSway * 0.42;
    const tipY = -hs * 0.272 + hgBob * 0.35;

    const hoodGrad = ctx.createLinearGradient(-hs * 0.24, -hs * 0.24, hs * 0.24, hs * 0.22);
    hoodGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#059669');
    hoodGrad.addColorStop(0.55, hood);
    hoodGrad.addColorStop(1, hoodDark);
    ctx.fillStyle = hoodGrad;
    ctx.beginPath();
    ctx.moveTo(-hs * 0.236, hs * 0.225);
    ctx.quadraticCurveTo(-hs * 0.255, -hs * 0.245, tipX, tipY);
    ctx.quadraticCurveTo(hs * 0.255, -hs * 0.245, hs * 0.236, hs * 0.225);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (facingFront) {
      ctx.fillStyle = hoodDark;
      ctx.beginPath();
      ctx.ellipse(0, hs * 0.02, hs * 0.185, hs * 0.212, 0, 0, Math.PI * 2);
      ctx.fill();

      const maskGrad = ctx.createLinearGradient(-hs * 0.14, -hs * 0.16, hs * 0.14, hs * 0.2);
      maskGrad.addColorStop(0, hitFlash ? '#FFFFFF' : '#F1F5F9');
      maskGrad.addColorStop(0.5, hitFlash ? '#FFFFFF' : '#CBD5E1');
      maskGrad.addColorStop(1, hitFlash ? '#E2E8F0' : '#64748B');
      ctx.fillStyle = maskGrad;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.148, -hs * 0.12);
      ctx.lineTo(0, -hs * 0.182);
      ctx.lineTo(hs * 0.148, -hs * 0.12);
      ctx.lineTo(hs * 0.136, hs * 0.115);
      ctx.lineTo(0, hs * 0.212);
      ctx.lineTo(-hs * 0.136, hs * 0.115);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = Math.max(0.85, hs * 0.014);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.128, -hs * 0.056);
      ctx.lineTo(0, -hs * 0.022);
      ctx.lineTo(hs * 0.128, -hs * 0.056);
      ctx.stroke();

      ctx.fillStyle = '#34D399';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * hs * 0.11, -hs * 0.04);
        ctx.lineTo(s * hs * 0.025, -hs * 0.014);
        ctx.lineTo(s * hs * 0.036, hs * 0.018);
        ctx.lineTo(s * hs * 0.104, hs * 0.008);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.0, hs * 0.017);
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * hs * 0.033, hs * 0.072);
        ctx.lineTo(i * hs * 0.033, hs * 0.154);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = Math.max(1.0, hs * 0.02);
      ctx.beginPath();
      ctx.moveTo(tipX * 0.9, tipY + hs * 0.04);
      ctx.lineTo(0, hs * 0.188);
      ctx.stroke();

      ctx.strokeStyle = '#022C22';
      ctx.lineWidth = Math.max(1.0, hs * 0.018);
      ctx.beginPath();
      ctx.moveTo(-hs * 0.125 + tipX * 0.2, -hs * 0.105);
      ctx.quadraticCurveTo(-hs * 0.09, hs * 0.05, -hs * 0.162, hs * 0.192);
      ctx.moveTo(hs * 0.125 + tipX * 0.2, -hs * 0.105);
      ctx.quadraticCurveTo(hs * 0.09, hs * 0.05, hs * 0.162, hs * 0.192);
      ctx.stroke();
    }
  }

  ctx.restore();
  void neckP;
}

function drawFootContactShadows(
  ctx: CanvasRenderingContext2D,
  rig: RunnerRigFrame,
  x: number,
  groundY: number,
  u: number,
  facingFront: boolean
): void {
  const feet = [rig.leftLeg, rig.rightLeg];
  ctx.save();
  for (let i = 0; i < 2; i++) {
    const leg = feet[i];
    if (leg.shadowAlpha <= 0.02) continue;
    const sx = facingFront ? -leg.shadowX : leg.shadowX;
    const sz = facingFront ? -leg.shadowZ : leg.shadowZ;
    const persp = 1 / (1 + sz * 0.24);
    const px = x + sx * u * persp;
    const py = groundY - sz * (facingFront ? 0.14 : 0.3) * u * persp;
    const rx = leg.shadowRadius * u * persp * 1.15;
    const ry = leg.shadowRadius * u * persp * 0.42;

    ctx.fillStyle = `rgba(8, 12, 24, ${leg.shadowAlpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders the 4 bespoke playable heroes (Iron Man, Captain America, Thor, Doomsday) using a
 * full 2-bone IK articulated skeleton, tapered rounded limb prisms, seamless joint caps,
 * individual foot contact shadows, and spring-damped secondary motion.
 */
export function drawRunnerCharacter(
  ctx: CanvasRenderingContext2D,
  opts: RunnerDrawOptions
): void {
  const {
    x,
    y,
    scale,
    skin,
    pose,
    animTime,
    rig: providedRig,
    groundY = y,
    squashX = 1,
    squashY = 1,
    leanAngle = 0,
    shieldActive = false,
    magnetActive = false,
    score2xActive = false,
    coin2xActive = false,
    surferActive = false,
    superShoesActive = false,
    blinking = false,
    hitFlash = false,
    facingFront = false,
  } = opts;

  if (blinking && Math.floor(animTime * 4.5) % 2 === 0) {
    return;
  }

  // Use live stateful RunnerAnimator rig, or fallback cleanly if called standalone
  const rig =
    providedRig ??
    FALLBACK_ANIMATOR.update({
      dt: 0.016,
      speed: 14,
      playerX: 0,
      playerY: 0,
      playerVy: 0,
      supportY: 0,
      isJumping: pose === 'jump',
      isSliding: pose === 'slide',
      slideTimer: pose === 'slide' ? 0.35 : 0,
      isSwitchingLanes: false,
      laneStartX: 0,
      laneTargetX: 0,
      laneSwitchElapsed: 1,
      stumbleWobbleTimer: pose === 'stumble' ? 0.3 : 0,
      isJetpackFlying: pose === 'jetpack',
      isIdle: pose === 'idle',
      isDying: false,
    });

  const u = scale;
  const hero = resolveHero(skin.id);
  // Crisp Full-HD metallic contour ink for Iron Man; refined anatomical ink for other heroes
  const outline = hero === 'iron_man' ? '#090D1A' : 'rgba(15, 23, 42, 0.72)';
  const strokeW = hero === 'iron_man' ? Math.max(1.05, u * 0.023) : Math.max(0.95, u * 0.022);

  // Per-foot ground contact shadows directly under each foot on the track surface
  drawFootContactShadows(ctx, rig, x, groundY, u, facingFront);

  ctx.save();
  ctx.translate(x, y);

  // Soft feathered radial aura in gameplay only (omitted for Iron Man so Mark 85 armor stays razor-sharp with zero haze!)
  if (skin.glowColor && hero !== 'iron_man' && !facingFront && rig.slideBlend < 0.7) {
    ctx.save();
    ctx.globalAlpha = (1 - rig.slideBlend * 0.7) * 0.55;
    const auraGrad = ctx.createRadialGradient(0, -u * 0.92, u * 0.08, 0, -u * 0.92, u * 0.76);
    auraGrad.addColorStop(0, skin.glowColor);
    auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.arc(0, -u * 0.92, u * 0.76, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Magnet dual animated field rings
  if (magnetActive) {
    ctx.save();
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const pulse = (rig.clockSec * 1.1 + ringIdx * 0.5) % 1;
      ctx.strokeStyle = `rgba(244, 63, 94, ${((1 - pulse) * 0.78).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, u * 0.045);
      ctx.beginPath();
      ctx.ellipse(0, -u * 0.9, u * (0.4 + pulse * 0.75), u * (0.5 + pulse * 0.68), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Score x2 or Coin x2 golden ring + orbiting sparkles
  if (score2xActive || coin2xActive) {
    ctx.save();
    ctx.strokeStyle = coin2xActive ? 'rgba(251, 191, 36, 0.82)' : 'rgba(250, 204, 21, 0.62)';
    ctx.lineWidth = Math.max(2, u * 0.038);
    ctx.setLineDash([u * 0.15, u * 0.1]);
    ctx.beginPath();
    ctx.ellipse(0, -u * 0.95, u * 0.72, u * 0.98, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#FEF08A';
    const orbCount = coin2xActive ? 4 : 3;
    for (let i = 0; i < orbCount; i++) {
      const a = rig.clockSec * 4.8 + (i * Math.PI * 2) / orbCount;
      ctx.beginPath();
      ctx.arc(
        Math.cos(a) * u * 0.72,
        -u * 0.95 + Math.sin(a) * u * 0.98,
        Math.max(2.2, u * 0.072),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }

  // Surfer Hoverboard floating right under the hero's feet with glowing neon thrusters!
  if (surferActive && rig.jetpackBlend < 0.4) {
    const hoverBob = Math.sin(rig.clockSec * 9.5) * u * 0.026;
    const boardTilt = rig.torsoRoll * 0.42;
    ctx.save();
    ctx.translate(0, hoverBob);
    ctx.rotate(boardTilt);

    // Neon cyan under-glow pool on hover plane
    ctx.fillStyle = 'rgba(34, 211, 238, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, u * 0.05, u * 0.58, u * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sleek angled hoverboard deck (pointed forward nose + rear thruster tail)
    ctx.fillStyle = '#06B6D4';
    ctx.strokeStyle = outline;
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(0, -u * 0.3);
    ctx.quadraticCurveTo(u * 0.44, -u * 0.16, u * 0.4, u * 0.08);
    ctx.quadraticCurveTo(u * 0.24, u * 0.17, 0, u * 0.16);
    ctx.quadraticCurveTo(-u * 0.24, u * 0.17, -u * 0.4, u * 0.08);
    ctx.quadraticCurveTo(-u * 0.44, -u * 0.16, 0, -u * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hot-pink racing center deck stripe & white highlights
    ctx.fillStyle = '#EC4899';
    ctx.beginPath();
    ctx.ellipse(0, -u * 0.05, u * 0.18, u * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing twin rear hover jets
    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.ellipse(-u * 0.18, u * 0.12, u * 0.07, u * 0.038, 0, 0, Math.PI * 2);
    ctx.ellipse(u * 0.18, u * 0.12, u * 0.07, u * 0.038, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Seat runner's planted boots squarely on the hoverboard deck
    ctx.translate(0, -u * 0.09 + hoverBob);
  }

  // Subtle residual elastic squash & lean (kept gentle so articulated limbs remain crisp)
  if (leanAngle !== 0) ctx.rotate(leanAngle);
  if (squashX !== 1 || squashY !== 1) {
    const gentleSX = 1 + (squashX - 1) * 0.35;
    const gentleSY = 1 + (squashY - 1) * 0.35;
    ctx.scale(gentleSX, gentleSY);
  }

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Natural human build width proportions: muscular Hulk, athletic male, graceful female shoulders
  const isFem = isFemaleHero(hero);
  const bodyWidth = hero === 'hulk' ? 1.18 : 1.0;
  const upperWidth = hero === 'hulk' ? 1.2 : isFem ? 0.87 : 1.0;
  const jp = rig.jetpackBlend;

  // Project all 23 skeleton joints into pre-allocated scratch buffer (ZERO allocations)
  projectLocal(rig.pelvis, u, facingFront, SCRATCH_P.pelvis, bodyWidth, jp);
  projectLocal(rig.spine, u, facingFront, SCRATCH_P.spine, bodyWidth, jp);
  projectLocal(rig.chest, u, facingFront, SCRATCH_P.chest, upperWidth, jp);
  projectLocal(rig.neck, u, facingFront, SCRATCH_P.neck, bodyWidth, jp);
  projectLocal(rig.head, u, facingFront, SCRATCH_P.head, bodyWidth, jp);

  projectLocal(rig.leftLeg.hip, u, facingFront, SCRATCH_P.lHip, bodyWidth, jp);
  projectLocal(rig.leftLeg.knee, u, facingFront, SCRATCH_P.lKnee, bodyWidth, jp);
  projectLocal(rig.leftLeg.ankle, u, facingFront, SCRATCH_P.lAnkle, bodyWidth, jp);
  projectLocal(rig.leftLeg.heel, u, facingFront, SCRATCH_P.lHeel, bodyWidth, jp);
  projectLocal(rig.leftLeg.toe, u, facingFront, SCRATCH_P.lToe, bodyWidth, jp);

  projectLocal(rig.rightLeg.hip, u, facingFront, SCRATCH_P.rHip, bodyWidth, jp);
  projectLocal(rig.rightLeg.knee, u, facingFront, SCRATCH_P.rKnee, bodyWidth, jp);
  projectLocal(rig.rightLeg.ankle, u, facingFront, SCRATCH_P.rAnkle, bodyWidth, jp);
  projectLocal(rig.rightLeg.heel, u, facingFront, SCRATCH_P.rHeel, bodyWidth, jp);
  projectLocal(rig.rightLeg.toe, u, facingFront, SCRATCH_P.rToe, bodyWidth, jp);

  projectLocal(rig.leftArm.shoulder, u, facingFront, SCRATCH_P.lShoulder, upperWidth, jp);
  projectLocal(rig.leftArm.elbow, u, facingFront, SCRATCH_P.lElbow, upperWidth, jp);
  projectLocal(rig.leftArm.wrist, u, facingFront, SCRATCH_P.lWrist, upperWidth, jp);
  projectLocal(rig.leftArm.hand, u, facingFront, SCRATCH_P.lHand, upperWidth, jp);

  projectLocal(rig.rightArm.shoulder, u, facingFront, SCRATCH_P.rShoulder, upperWidth, jp);
  projectLocal(rig.rightArm.elbow, u, facingFront, SCRATCH_P.rElbow, upperWidth, jp);
  projectLocal(rig.rightArm.wrist, u, facingFront, SCRATCH_P.rWrist, upperWidth, jp);
  projectLocal(rig.rightArm.hand, u, facingFront, SCRATCH_P.rHand, upperWidth, jp);

  // Depth-sort all 7 body groups back-to-front in place (higher depth draws FIRST)
  const hasCape =
    (hero === 'thor' || hero === 'doomsday' || hero === 'doctor_strange' || hero === 'scarlet_witch') &&
    rig.jetpackBlend < 0.45;
  const torsoZ = (SCRATCH_P.pelvis.camZ + SCRATCH_P.chest.camZ) * 0.5;
  const rawLLegZ = (SCRATCH_P.lKnee.camZ + SCRATCH_P.lAnkle.camZ) * 0.5;
  const rawRLegZ = (SCRATCH_P.rKnee.camZ + SCRATCH_P.rAnkle.camZ) * 0.5;

  // In upright rear chase view (!facingFront), legs draw BEFORE pelvis/torso so thighs never overlap glutes.
  // During horizontal lying-flat Jetpack flight (jp > 0.35), outstretched legs trail CLOSER to camera behind torso!
  const isHorizontalFlight = !facingFront && jp > 0.35;
  const lLegZ = isHorizontalFlight
    ? torsoZ - 0.55 + rawLLegZ * 0.15
    : !facingFront
      ? torsoZ + 0.55 + rawLLegZ * 0.2
      : rawLLegZ + 0.08;
  const rLegZ = isHorizontalFlight
    ? torsoZ - 0.55 + rawRLegZ * 0.15
    : !facingFront
      ? torsoZ + 0.55 + rawRLegZ * 0.2
      : rawRLegZ + 0.08;

  const lArmZ = (SCRATCH_P.lElbow.camZ + SCRATCH_P.lHand.camZ) * 0.5;
  const rArmZ = (SCRATCH_P.rElbow.camZ + SCRATCH_P.rHand.camZ) * 0.5;

  // Cape sits behind body in front view (farther) and drapes cleanly over back of torso in rear view (closer)
  const capeZ = facingFront ? torsoZ + 0.85 : torsoZ - 0.18;
  // In horizontal jetpack flight, head is farthest forward (+Z) ahead of shoulders; upright stays cleanly readable above
  const headZ = isHorizontalFlight ? SCRATCH_P.head.camZ + 0.35 : SCRATCH_P.head.camZ - 0.26;

  DRAW_SLOTS[0].kind = 'leftLeg';
  DRAW_SLOTS[0].depth = lLegZ;
  DRAW_SLOTS[1].kind = 'rightLeg';
  DRAW_SLOTS[1].depth = rLegZ;
  DRAW_SLOTS[2].kind = 'leftArm';
  DRAW_SLOTS[2].depth = lArmZ;
  DRAW_SLOTS[3].kind = 'rightArm';
  DRAW_SLOTS[3].depth = rArmZ;
  DRAW_SLOTS[4].kind = 'torso';
  DRAW_SLOTS[4].depth = torsoZ;
  DRAW_SLOTS[5].kind = 'cape';
  DRAW_SLOTS[5].depth = capeZ;
  DRAW_SLOTS[6].kind = 'head';
  DRAW_SLOTS[6].depth = headZ;

  // Insertion sort 7 elements descending by depth (zero allocations)
  for (let i = 1; i < 7; i++) {
    const keyKind = DRAW_SLOTS[i].kind;
    const keyDepth = DRAW_SLOTS[i].depth;
    let j = i - 1;
    while (j >= 0 && DRAW_SLOTS[j].depth < keyDepth) {
      DRAW_SLOTS[j + 1].kind = DRAW_SLOTS[j].kind;
      DRAW_SLOTS[j + 1].depth = DRAW_SLOTS[j].depth;
      j--;
    }
    DRAW_SLOTS[j + 1].kind = keyKind;
    DRAW_SLOTS[j + 1].depth = keyDepth;
  }

  for (let i = 0; i < 7; i++) {
    const part = DRAW_SLOTS[i].kind;
    if (part === 'leftLeg') {
      drawArticulatedLeg(
        ctx,
        rig.leftLeg,
        SCRATCH_P.lHip,
        SCRATCH_P.lKnee,
        SCRATCH_P.lAnkle,
        SCRATCH_P.lHeel,
        SCRATCH_P.lToe,
        u,
        hero,
        skin,
        outline,
        strokeW,
        hitFlash,
        facingFront,
        superShoesActive
      );
    } else if (part === 'rightLeg') {
      drawArticulatedLeg(
        ctx,
        rig.rightLeg,
        SCRATCH_P.rHip,
        SCRATCH_P.rKnee,
        SCRATCH_P.rAnkle,
        SCRATCH_P.rHeel,
        SCRATCH_P.rToe,
        u,
        hero,
        skin,
        outline,
        strokeW,
        hitFlash,
        facingFront,
        superShoesActive
      );
    } else if (part === 'leftArm') {
      drawArticulatedArm(
        ctx,
        rig.leftArm,
        SCRATCH_P.lShoulder,
        SCRATCH_P.lElbow,
        SCRATCH_P.lWrist,
        SCRATCH_P.lHand,
        u,
        hero,
        outline,
        strokeW,
        hitFlash,
        false,
        rig.clockSec,
        rig.secondary.accessoryLag
      );
    } else if (part === 'rightArm') {
      drawArticulatedArm(
        ctx,
        rig.rightArm,
        SCRATCH_P.rShoulder,
        SCRATCH_P.rElbow,
        SCRATCH_P.rWrist,
        SCRATCH_P.rHand,
        u,
        hero,
        outline,
        strokeW,
        hitFlash,
        true,
        rig.clockSec,
        rig.secondary.accessoryLag
      );
    } else if (part === 'torso') {
      drawArticulatedTorso(ctx, rig, u, hero, skin, outline, strokeW, hitFlash, facingFront);
    } else if (part === 'cape') {
      if (hasCape) {
        drawSpringCape(ctx, rig, u, hero, outline, strokeW, facingFront);
      }
    } else if (part === 'head') {
      drawHeroHead(ctx, rig, u, hero, skin, outline, strokeW, hitFlash, facingFront);
    }
  }

  // Glowing cyan Shield bubble with specular rim & double highlights
  if (shieldActive) {
    ctx.save();
    const centerY = -u * (0.95 - rig.slideBlend * 0.45);
    const radius = u * (1.15 - rig.slideBlend * 0.36);
    const grad = ctx.createRadialGradient(
      -radius * 0.28,
      centerY - radius * 0.28,
      radius * 0.12,
      0,
      centerY,
      radius
    );
    grad.addColorStop(0, 'rgba(224, 242, 254, 0.18)');
    grad.addColorStop(0.68, 'rgba(56, 189, 248, 0.22)');
    grad.addColorStop(0.92, 'rgba(14, 165, 233, 0.48)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0.72)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, centerY, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.95)';
    ctx.lineWidth = Math.max(2, u * 0.048);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = Math.max(2, u * 0.045);
    ctx.beginPath();
    ctx.arc(0, centerY, radius * 0.82, -Math.PI * 0.82, -Math.PI * 0.42);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.lineWidth = Math.max(1.5, u * 0.03);
    ctx.beginPath();
    ctx.arc(0, centerY, radius * 0.84, Math.PI * 0.15, Math.PI * 0.35);
    ctx.stroke();
    ctx.restore();
  }

  // Prominent active Horseshoe Magnet floating beside the hero's shoulder/hand with electric sparks!
  if (magnetActive) {
    ctx.save();
    const bob = Math.sin(rig.clockSec * 9.5) * u * 0.045;
    const mx = u * 0.54;
    const my = -u * (1.28 - rig.slideBlend * 0.5) + bob;
    const mr = u * 0.19;

    // Glowing rose magnetic aura
    ctx.fillStyle = 'rgba(244, 63, 94, 0.34)';
    ctx.beginPath();
    ctx.arc(mx, my, mr * 1.65, 0, Math.PI * 2);
    ctx.fill();

    // Bold crimson horseshoe U-body
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(-0.28 + Math.sin(rig.clockSec * 7) * 0.08);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(4, mr * 0.72);
    ctx.beginPath();
    ctx.arc(0, 0, mr * 0.78, Math.PI, 0, false);
    ctx.lineTo(mr * 0.78, mr * 0.72);
    ctx.moveTo(-mr * 0.78, 0);
    ctx.lineTo(-mr * 0.78, mr * 0.72);
    ctx.stroke();

    ctx.strokeStyle = '#F43F5E';
    ctx.lineWidth = Math.max(2.6, mr * 0.48);
    ctx.beginPath();
    ctx.arc(0, 0, mr * 0.78, Math.PI, 0, false);
    ctx.lineTo(mr * 0.78, mr * 0.72);
    ctx.moveTo(-mr * 0.78, 0);
    ctx.lineTo(-mr * 0.78, mr * 0.72);
    ctx.stroke();

    // Bright silver metallic pole tips
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.2, strokeW * 0.65);
    ctx.fillRect(-mr * 1.04, mr * 0.42, mr * 0.52, mr * 0.38);
    ctx.strokeRect(-mr * 1.04, mr * 0.42, mr * 0.52, mr * 0.38);
    ctx.fillRect(mr * 0.52, mr * 0.42, mr * 0.52, mr * 0.38);
    ctx.strokeRect(mr * 0.52, mr * 0.42, mr * 0.52, mr * 0.38);

    // Crackling electric cyan-yellow magnetic arc between tips
    const zig = Math.sin(rig.clockSec * 28) * mr * 0.2;
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = Math.max(1.5, mr * 0.16);
    ctx.beginPath();
    ctx.moveTo(-mr * 0.5, mr * 0.65);
    ctx.lineTo(-mr * 0.12, mr * 0.82 + zig);
    ctx.lineTo(mr * 0.18, mr * 0.58 - zig);
    ctx.lineTo(mr * 0.5, mr * 0.65);
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws the chasing Guard using the EXACT same articulated 3D skeletal runner character renderer
 * as the player heroes so he looks like a full, high-craft character running seamlessly on the track.
 */
export function drawGuardCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  animTime: number,
  rig?: RunnerRigFrame
): void {
  drawRunnerCharacter(ctx, {
    x,
    y,
    groundY: y,
    scale,
    skin: GUARD_SKIN,
    pose: 'run',
    animTime,
    rig,
    facingFront: false,
  });
}

/**
 * Draws the animated galloping K9 Police Dog racing right beside the chasing Inspector
 * during the Opening Chase and stumble pursuits.
 */
export function drawGuardDog(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  animTime: number
): void {
  const s = scale * 0.56;
  if (s < 3) return;

  const stride = Math.sin(animTime * 2.15);
  const bounce = Math.abs(Math.cos(animTime * 2.15)) * s * 0.16;
  const tailWag = Math.sin(animTime * 4.8) * 0.32;

  ctx.save();
  ctx.translate(x, y);

  // Soft contact shadow directly under bounding dog
  ctx.fillStyle = 'rgba(8, 12, 24, 0.34)';
  ctx.beginPath();
  ctx.ellipse(0, s * 0.02, s * 0.48, s * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -bounce);

  // Articulated hind paws kicking cleanly behind torso
  const strokeCol = '#0F172A';
  const lw = Math.max(1.2, s * 0.055);
  const drawPaw = (px: number, py: number, lift: number) => {
    ctx.fillStyle = '#B45309';
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(px, py - lift, s * 0.13, s * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tan paw pad
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.ellipse(px, py - lift + s * 0.05, s * 0.08, s * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  drawPaw(-s * 0.24, -s * 0.14, Math.max(0, stride) * s * 0.24);
  drawPaw(s * 0.24, -s * 0.14, Math.max(0, -stride) * s * 0.24);

  // Muscular tan hindquarters & back seen from behind-the-runner 3/4 view
  const bodyGrad = ctx.createLinearGradient(0, -s * 0.88, 0, -s * 0.12);
  bodyGrad.addColorStop(0, '#D97706');
  bodyGrad.addColorStop(0.55, '#B45309');
  bodyGrad.addColorStop(1, '#78350F');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.44, s * 0.34, s * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Dark K9 shepherd saddle patch across back
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.56, s * 0.25, s * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // High-visibility red police K9 collar + golden tag
  ctx.strokeStyle = '#EF4444';
  ctx.lineWidth = Math.max(2, s * 0.11);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -s * 0.72, s * 0.22, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  // Expressive head + alert pointed shepherd ears leaning into chase
  ctx.fillStyle = '#D97706';
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.86, s * 0.22, s * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Perked pointed ears
  for (const side of [-1, 1] as const) {
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(side * s * 0.08, -s * 0.98);
    ctx.lineTo(side * s * 0.28, -s * 1.28);
    ctx.lineTo(side * s * 0.24, -s * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Inner ear warm highlight
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(side * s * 0.12, -s * 0.98);
    ctx.lineTo(side * s * 0.24, -s * 1.18);
    ctx.lineTo(side * s * 0.21, -s * 0.93);
    ctx.closePath();
    ctx.fill();
  }

  // Wagging bushy shepherd tail curving energetically upward
  ctx.save();
  ctx.translate(0, -s * 0.34);
  ctx.rotate(tailWag);
  ctx.strokeStyle = '#451A03';
  ctx.lineWidth = Math.max(2.4, s * 0.13);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(s * 0.16, -s * 0.18, s * 0.06, -s * 0.42);
  ctx.stroke();
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = Math.max(1.4, s * 0.075);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}
