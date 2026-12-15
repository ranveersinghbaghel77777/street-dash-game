import { GameConfig } from './GameConfig';
import type { CameraParams, RGB, ThemePalette } from './types';

export interface ProjectedPoint {
  x: number;
  y: number;
  scale: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Minimum camera depth (z + camBack) for near-plane clipping.
 * Every 3D face polygon is clipped against `z >= -cam.camBack + NEAR_PLANE_DEPTH`
 * before projection so division by ~0 or negative depth never happens.
 */
export const NEAR_PLANE_DEPTH = 0.1;

/**
 * Computes camera parameters tuned for a low, grounded behind-the-runner chase perspective:
 * - Horizon sits at ~43% of viewport height
 * - Player feet (z=0, y=0) sit at ~81% of viewport height
 * - The 3 lanes (worldX in [-3, +3], width 6.0) span ~95% of screen width on portrait,
 *   and a balanced proportion on wide desktop monitors without stretching.
 * - Optional visual-only speedFovBoost (0..1) subtly zooms out (wider FOV) at high speed,
 *   and camOffsetX adds a gentle visual camera sway on lane changes.
 */
export function computeCamera(
  width: number,
  height: number,
  jetpackCamLift = 0,
  shakeX = 0,
  shakeY = 0,
  camOffsetX = 0,
  speedFovBoost = 0,
  worldCurveX = 0
): CameraParams {
  const safeW = Math.max(240, width);
  const safeH = Math.max(320, height);
  const centerX = safeW * 0.5;
  const isPortrait = safeH > safeW * 1.05;
  const horizonRatio = isPortrait ? GameConfig.PORTRAIT_HORIZON_Y_RATIO : GameConfig.HORIZON_Y_RATIO;
  const horizonY = safeH * horizonRatio;
  const feetY = safeH * GameConfig.PLAYER_FEET_Y_RATIO;

  const fovScale = 1 - Math.max(0, Math.min(1, speedFovBoost)) * 0.085;
  const trackWidthAtPlayer =
    Math.min(
      safeW * GameConfig.PORTRAIT_TRACK_WIDTH_RATIO,
      safeH * GameConfig.DESKTOP_TRACK_WIDTH_HEIGHT_RATIO
    ) * fovScale;

  // 3 lanes of width 2.0 each = 6.0 world units
  const scaleAtPlayer = trackWidthAtPlayer / (GameConfig.LANE_WIDTH * 3);
  const camBack = GameConfig.CAM_BACK * (1 + Math.max(0, Math.min(1, speedFovBoost)) * 0.12);
  const focal = scaleAtPlayer * camBack;
  const baseCamHeight = (feetY - horizonY) / scaleAtPlayer;

  return {
    width: safeW,
    height: safeH,
    centerX,
    horizonY,
    camBack,
    camHeight: baseCamHeight + jetpackCamLift,
    focal,
    camOffsetX,
    shakeX,
    shakeY,
    worldCurveX,
  };
}

/**
 * Exact pseudo-3D perspective projection formula with optional Subway Surfers world curve:
 *   scale = focal / (z + camBack)
 *   curvedX = worldX + (z > 0 ? worldCurveX * z * z : 0)
 *   screenX = centerX + (curvedX - camOffsetX) * scale
 *   screenY = horizonY + (camHeight - worldY) * scale
 */
export function projectPoint(
  worldX: number,
  worldY: number,
  z: number,
  cam: CameraParams,
  out?: ProjectedPoint
): ProjectedPoint {
  const denom = Math.max(NEAR_PLANE_DEPTH, z + cam.camBack);
  const scale = cam.focal / denom;
  const curveShiftX = z > 0 && cam.worldCurveX !== 0 ? cam.worldCurveX * z * z : 0;
  const x = cam.centerX + (worldX + curveShiftX - cam.camOffsetX) * scale + cam.shakeX;
  const y = cam.horizonY + (cam.camHeight - worldY) * scale + cam.shakeY;
  if (out) {
    out.x = x;
    out.y = y;
    out.scale = scale;
    return out;
  }
  return { x, y, scale };
}

/**
 * World-space Z coordinate of the camera near clipping plane.
 */
export function getNearPlaneZ(cam: CameraParams, nearDepth = NEAR_PLANE_DEPTH): number {
  return -cam.camBack + nearDepth;
}

/**
 * Clips a 3D convex polygon against the camera near plane `z >= -cam.camBack + nearDepth`
 * (depth >= 0.1) using Sutherland-Hodgman edge clipping, then projects all resulting
 * vertices into `outPoints` with zero heap allocations.
 *
 * Returns the number of projected vertices (0 if the entire face is behind the near plane;
 * 3..5 for a clipped quad).
 */
export function clipAndProjectPolygon3D(
  verts: readonly Vec3[],
  vertCount: number,
  cam: CameraParams,
  outPoints: ProjectedPoint[],
  nearDepth = NEAR_PLANE_DEPTH
): number {
  const nearZ = -cam.camBack + nearDepth;
  let outCount = 0;

  for (let i = 0; i < vertCount; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % vertCount];
    const aIn = a.z >= nearZ;
    const bIn = b.z >= nearZ;

    if (aIn && outCount < outPoints.length) {
      projectPoint(a.x, a.y, a.z, cam, outPoints[outCount++]);
    }

    if (aIn !== bIn && outCount < outPoints.length) {
      const t = (nearZ - a.z) / (b.z - a.z);
      const ix = a.x + (b.x - a.x) * t;
      const iy = a.y + (b.y - a.y) * t;
      projectPoint(ix, iy, nearZ, cam, outPoints[outCount++]);
    }
  }

  return outCount;
}

// Pre-allocated scratch buffers for zero-GC 2D viewport polygon clipping (max 10 vertices for a 5-gon clipped against 4 edges)
const CLIP_BUF_A: ProjectedPoint[] = Array.from({ length: 12 }, () => ({ x: 0, y: 0, scale: 1 }));
const CLIP_BUF_B: ProjectedPoint[] = Array.from({ length: 12 }, () => ({ x: 0, y: 0, scale: 1 }));

function clipPolyEdge2D(
  src: readonly ProjectedPoint[],
  srcCount: number,
  dst: ProjectedPoint[],
  edge: 0 | 1 | 2 | 3,
  bound: number
): number {
  let outCount = 0;
  for (let i = 0; i < srcCount; i++) {
    const a = src[i];
    const b = src[(i + 1) % srcCount];
    const aIn =
      edge === 0 ? a.x >= bound : edge === 1 ? a.x <= bound : edge === 2 ? a.y >= bound : a.y <= bound;
    const bIn =
      edge === 0 ? b.x >= bound : edge === 1 ? b.x <= bound : edge === 2 ? b.y >= bound : b.y <= bound;

    if (aIn && outCount < dst.length) {
      const p = dst[outCount++];
      p.x = a.x;
      p.y = a.y;
      p.scale = a.scale;
    }

    if (aIn !== bIn && outCount < dst.length) {
      const denom = edge <= 1 ? b.x - a.x : b.y - a.y;
      const t = denom === 0 ? 0 : (bound - (edge <= 1 ? a.x : a.y)) / denom;
      const p = dst[outCount++];
      p.x = edge <= 1 ? bound : a.x + (b.x - a.x) * t;
      p.y = edge <= 1 ? a.y + (b.y - a.y) * t : bound;
      p.scale = a.scale + (b.scale - a.scale) * t;
    }
  }
  return outCount;
}

/**
 * Clips a projected 2D convex polygon against the viewport guard-band `[-margin, width + margin] x [-margin, height + margin]`.
 * Prevents Canvas2D from rasterizing giant off-screen polygons when vertices lie right on the `depth = 0.1` near plane,
 * while producing 100% pixel-identical geometry inside the viewport.
 */
export function clipProjectedPolygonToViewport(
  pts: ProjectedPoint[],
  count: number,
  cam: CameraParams,
  margin = 12
): number {
  if (count < 3) return 0;
  let c = clipPolyEdge2D(pts, count, CLIP_BUF_A, 0, -margin);
  if (c < 3) return 0;
  c = clipPolyEdge2D(CLIP_BUF_A, c, CLIP_BUF_B, 1, cam.width + margin);
  if (c < 3) return 0;
  c = clipPolyEdge2D(CLIP_BUF_B, c, CLIP_BUF_A, 2, -margin);
  if (c < 3) return 0;
  c = clipPolyEdge2D(CLIP_BUF_A, c, pts, 3, cam.height + margin);
  return c >= 3 ? c : 0;
}

/**
 * Tests ALL projected vertices of a clipped polygon against the viewport bounds.
 * Returns true if the polygon's 2D bounding box overlaps the screen (plus optional margin).
 */
export function isProjectedPolygonOnScreen(
  pts: readonly ProjectedPoint[],
  count: number,
  cam: CameraParams,
  margin = 8
): boolean {
  if (count < 3) return false;
  let minX = pts[0].x;
  let maxX = pts[0].x;
  let minY = pts[0].y;
  let maxY = pts[0].y;
  for (let i = 1; i < count; i++) {
    const px = pts[i].x;
    const py = pts[i].y;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return maxX >= -margin && minX <= cam.width + margin && maxY >= -margin && minY <= cam.height + margin;
}

/**
 * Determines which faces of an axis-aligned 3D box `[minX, maxX] x [minY, maxY] x [zNear, zFar]`
 * face the camera positioned at `(cam.camOffsetX, cam.camHeight, -cam.camBack)`.
 */
export function getVisibleBoxFaces(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  zNear: number,
  zFar: number,
  cam: CameraParams,
  nearDepth = NEAR_PLANE_DEPTH
): {
  anyVisible: boolean;
  front: boolean;
  top: boolean;
  bottom: boolean;
  leftSide: boolean;
  rightSide: boolean;
} {
  const nearZ = -cam.camBack + nearDepth;
  if (zFar <= nearZ) {
    return { anyVisible: false, front: false, top: false, bottom: false, leftSide: false, rightSide: false };
  }
  const front = zNear >= nearZ;
  const top = cam.camHeight > maxY;
  const bottom = cam.camHeight < minY;

  const zn = Math.max(nearZ, zNear);
  const zf = zFar;
  let rightSide: boolean;
  let leftSide: boolean;

  if (cam.worldCurveX === 0 || zf - zn < 0.01) {
    rightSide = cam.camOffsetX > maxX;
    leftSide = cam.camOffsetX < minX;
  } else {
    const scaleNear = cam.focal / Math.max(NEAR_PLANE_DEPTH, zn + cam.camBack);
    const scaleFar = cam.focal / Math.max(NEAR_PLANE_DEPTH, zf + cam.camBack);
    const curveNear = zn > 0 ? cam.worldCurveX * zn * zn : 0;
    const curveFar = zf > 0 ? cam.worldCurveX * zf * zf : 0;

    // A vertical plane x = const is camera-facing in curved screen space iff its far edge
    // shifts outward from its near edge (right plane shifts +X, left plane shifts -X).
    const rightNearX = (maxX + curveNear - cam.camOffsetX) * scaleNear;
    const rightFarX = (maxX + curveFar - cam.camOffsetX) * scaleFar;
    const leftNearX = (minX + curveNear - cam.camOffsetX) * scaleNear;
    const leftFarX = (minX + curveFar - cam.camOffsetX) * scaleFar;

    rightSide = rightFarX > rightNearX + 0.05;
    leftSide = leftFarX < leftNearX - 0.05;
  }

  return {
    anyVisible: front || top || bottom || leftSide || rightSide,
    front,
    top,
    bottom,
    leftSide,
    rightSide,
  };
}

/**
 * Distance fog factor in [0, 1] where 0 = crisp near camera, 1 = fully blended into horizon fog.
 */
export function computeFogFactor(z: number): number {
  if (z <= GameConfig.FOG_START_Z) return 0;
  if (z >= GameConfig.FOG_END_Z) return 1;
  const t = (z - GameConfig.FOG_START_Z) / (GameConfig.FOG_END_Z - GameConfig.FOG_START_Z);
  return t * t;
}

export function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpRGB(a: RGB, b: RGB, t: number): RGB {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Fixed directional sun/moon lighting shader for 3D box faces:
 * - 'top'   : brightest face, catches warm sun / cool moon tint
 * - 'front' : medium face
 * - 'side'  : darkest shadowed face
 */
export function shadeFaceRGB(
  base: RGB,
  face: 'top' | 'front' | 'side',
  theme: ThemePalette,
  fogFactor: number
): string {
  const factor = face === 'top' ? 1.18 : face === 'front' ? 0.98 : 0.72;
  const sunTintWeight = face === 'top' ? 0.16 : face === 'front' ? 0.06 : 0.0;
  const ambientWeight = face === 'side' ? 0.12 : 0.0;

  let r = base.r * factor + theme.sunColor.r * sunTintWeight + theme.skyTop.r * ambientWeight;
  let g = base.g * factor + theme.sunColor.g * sunTintWeight + theme.skyTop.g * ambientWeight;
  let b = base.b * factor + theme.sunColor.b * sunTintWeight + theme.skyTop.b * ambientWeight;

  r = clampByte(r);
  g = clampByte(g);
  b = clampByte(b);

  if (fogFactor > 0.001) {
    r = Math.round(r + (theme.fogColor.r - r) * fogFactor);
    g = Math.round(g + (theme.fogColor.g - g) * fogFactor);
    b = Math.round(b + (theme.fogColor.b - b) * fogFactor);
  }
  return `rgb(${r}, ${g}, ${b})`;
}

export function hexToRGB(hex: string): RGB {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbCss(c: RGB, alpha = 1): string {
  if (alpha >= 0.999) {
    return `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha.toFixed(3)})`;
}

export function blendHexOrRgbWithFog(color: RGB, fog: RGB, fogFactor: number): string {
  if (fogFactor <= 0.001) return rgbCss(color);
  return rgbCss(lerpRGB(color, fog, fogFactor));
}

/**
 * Smoothly blends Day City -> Sunset Boulevard -> Night Neon every 1000 m.
 */
export function getBlendedTheme(distanceMeters: number): ThemePalette {
  const themes = GameConfig.THEMES;
  const cycle = Math.max(0, distanceMeters) / GameConfig.THEME_BLEND_DISTANCE;
  const idxA = Math.floor(cycle) % themes.length;
  const idxB = (idxA + 1) % themes.length;
  const frac = cycle - Math.floor(cycle);
  // Hold the primary theme for 65% of the segment, then smoothly crossfade over the remaining 35%
  const t = frac < 0.65 ? 0 : (frac - 0.65) / 0.35;
  const smoothT = t * t * (3 - 2 * t);

  if (smoothT <= 0.001) {
    return themes[idxA];
  }

  const a = themes[idxA];
  const b = themes[idxB];
  return {
    name: smoothT < 0.5 ? a.name : b.name,
    skyTop: lerpRGB(a.skyTop, b.skyTop, smoothT),
    skyMid: lerpRGB(a.skyMid, b.skyMid, smoothT),
    skyHorizon: lerpRGB(a.skyHorizon, b.skyHorizon, smoothT),
    sunColor: lerpRGB(a.sunColor, b.sunColor, smoothT),
    skylineFar: lerpRGB(a.skylineFar, b.skylineFar, smoothT),
    skylineNear: lerpRGB(a.skylineNear, b.skylineNear, smoothT),
    fogColor: lerpRGB(a.fogColor, b.fogColor, smoothT),
    ballast: lerpRGB(a.ballast, b.ballast, smoothT),
    ballastEdge: lerpRGB(a.ballastEdge, b.ballastEdge, smoothT),
    sleeper: lerpRGB(a.sleeper, b.sleeper, smoothT),
    rail: lerpRGB(a.rail, b.rail, smoothT),
    railHighlight: lerpRGB(a.railHighlight, b.railHighlight, smoothT),
    wall: lerpRGB(a.wall, b.wall, smoothT),
    buildingPalette: a.buildingPalette.map((col, i) =>
      lerpRGB(col, b.buildingPalette[i % b.buildingPalette.length], smoothT)
    ),
    windowLit: lerpRGB(a.windowLit, b.windowLit, smoothT),
    windowAlpha: lerpNum(a.windowAlpha, b.windowAlpha, smoothT),
    lampGlowAlpha: lerpNum(a.lampGlowAlpha, b.lampGlowAlpha, smoothT),
    starAlpha: lerpNum(a.starAlpha, b.starAlpha, smoothT),
  };
}
