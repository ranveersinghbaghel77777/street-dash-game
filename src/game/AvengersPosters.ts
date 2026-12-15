/**
 * Procedural offscreen Canvas texture atlas for crisp, high-legibility cinema hoardings.
 * Pre-bakes 5 high-resolution (560x320) posters ONCE at startup with huge, high-contrast
 * 1-to-2 line typography and clean hero emblems (zero micro-text, zero clutter).
 */

export interface AvengersPosterAtlas {
  posters: HTMLCanvasElement[];
}

const POSTER_W = 560;
const POSTER_H = 320;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function drawPosterFrame(ctx: CanvasRenderingContext2D, accent: string): void {
  // Subtle dark outer steel bezel + crisp inner highlight trim
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, POSTER_W - 14, POSTER_H - 14);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, POSTER_W - 28, POSTER_H - 28);
}

function drawCrispLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  maxWidth: number
): void {
  ctx.font = `900 ${fontSize}px "Bricolage Grotesque", "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#040812';
  ctx.lineWidth = Math.max(9, Math.round(fontSize * 0.16));
  ctx.strokeText(text, x, y, maxWidth);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y, maxWidth);
}

function drawAvengersEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = Math.max(6, r * 0.14);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, 0.35, Math.PI * 1.88);
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#040812';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.02);
  ctx.lineTo(r * 0.66, r * 0.86);
  ctx.lineTo(r * 0.32, r * 0.86);
  ctx.lineTo(r * 0.17, r * 0.35);
  ctx.lineTo(-r * 0.22, r * 0.35);
  ctx.lineTo(-r * 0.4, r * 0.86);
  ctx.lineTo(-r * 0.72, r * 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#063B2C';
  ctx.beginPath();
  ctx.moveTo(-r * 0.01, -r * 0.46);
  ctx.lineTo(r * 0.13, r * 0.08);
  ctx.lineTo(-r * 0.17, r * 0.08);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.moveTo(-r * 0.2, r * 0.16);
  ctx.lineTo(r * 0.22, r * 0.16);
  ctx.lineTo(r * 0.22, r * 0.02);
  ctx.lineTo(r * 0.56, r * 0.24);
  ctx.lineTo(r * 0.22, r * 0.46);
  ctx.lineTo(r * 0.22, r * 0.32);
  ctx.lineTo(-r * 0.2, r * 0.32);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawIronManHelmet(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = '#DC2626';
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.72, -r * 0.35);
  ctx.quadraticCurveTo(-r * 0.65, -r * 1.04, 0, -r * 1.04);
  ctx.quadraticCurveTo(r * 0.65, -r * 1.04, r * 0.72, -r * 0.35);
  ctx.lineTo(r * 0.58, r * 0.62);
  ctx.lineTo(r * 0.26, r * 0.96);
  ctx.lineTo(-r * 0.26, r * 0.96);
  ctx.lineTo(-r * 0.58, r * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(-r * 0.46, -r * 0.68);
  ctx.lineTo(-r * 0.16, -r * 0.68);
  ctx.lineTo(-r * 0.12, -r * 0.4);
  ctx.lineTo(r * 0.12, -r * 0.4);
  ctx.lineTo(r * 0.16, -r * 0.68);
  ctx.lineTo(r * 0.46, -r * 0.68);
  ctx.lineTo(r * 0.52, r * 0.12);
  ctx.lineTo(r * 0.34, r * 0.74);
  ctx.lineTo(-r * 0.34, r * 0.74);
  ctx.lineTo(-r * 0.52, r * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#E0F2FE';
  ctx.beginPath();
  ctx.moveTo(-r * 0.4, -r * 0.12);
  ctx.lineTo(-r * 0.1, -r * 0.04);
  ctx.lineTo(-r * 0.14, r * 0.09);
  ctx.lineTo(-r * 0.38, r * 0.03);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(r * 0.4, -r * 0.12);
  ctx.lineTo(r * 0.1, -r * 0.04);
  ctx.lineTo(r * 0.14, r * 0.09);
  ctx.lineTo(r * 0.38, r * 0.03);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawCaptainShield(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  const rings: [number, string][] = [
    [1.0, '#DC2626'],
    [0.78, '#F8FAFC'],
    [0.56, '#DC2626'],
    [0.36, '#1D4ED8'],
  ];
  for (const [ratio, col] of rings) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, r * ratio, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI * 0.5 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r * 0.33 : r * 0.14;
    const sx = Math.cos(ang) * rad;
    const sy = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawThorHammer(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.24);

  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-r * 1.1, -r * 0.65);
  ctx.lineTo(-r * 0.58, -r * 0.22);
  ctx.lineTo(-r * 0.86, r * 0.08);
  ctx.moveTo(r * 1.05, -r * 0.62);
  ctx.lineTo(r * 0.55, -r * 0.15);
  ctx.lineTo(r * 0.85, r * 0.18);
  ctx.stroke();

  ctx.fillStyle = '#78350F';
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 4;
  ctx.fillRect(-r * 0.14, 0, r * 0.28, r * 1.0);
  ctx.strokeRect(-r * 0.14, 0, r * 0.28, r * 1.0);

  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(-r * 0.72, -r * 0.72);
  ctx.lineTo(r * 0.72, -r * 0.72);
  ctx.lineTo(r * 0.86, -r * 0.5);
  ctx.lineTo(r * 0.86, -r * 0.06);
  ctx.lineTo(r * 0.72, r * 0.14);
  ctx.lineTo(-r * 0.72, r * 0.14);
  ctx.lineTo(-r * 0.86, -r * 0.06);
  ctx.lineTo(-r * 0.86, -r * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#7DD3FC';
  ctx.lineWidth = 4;
  ctx.strokeRect(-r * 0.46, -r * 0.46, r * 0.92, r * 0.34);

  ctx.restore();
}

function drawDoomMask(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = '#065F46';
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.12);
  ctx.quadraticCurveTo(r * 1.02, -r * 0.68, r * 0.9, r * 0.92);
  ctx.lineTo(-r * 0.9, r * 0.92);
  ctx.quadraticCurveTo(-r * 1.02, -r * 0.68, 0, -r * 1.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-r * 0.56, -r * 0.46);
  ctx.lineTo(0, -r * 0.62);
  ctx.lineTo(r * 0.56, -r * 0.46);
  ctx.lineTo(r * 0.5, r * 0.45);
  ctx.lineTo(0, r * 0.8);
  ctx.lineTo(-r * 0.5, r * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.moveTo(-r * 0.38, -r * 0.14);
  ctx.lineTo(-r * 0.1, -r * 0.04);
  ctx.lineTo(-r * 0.14, r * 0.08);
  ctx.lineTo(-r * 0.36, r * 0.04);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(r * 0.38, -r * 0.14);
  ctx.lineTo(r * 0.1, -r * 0.04);
  ctx.lineTo(r * 0.14, r * 0.08);
  ctx.lineTo(r * 0.36, r * 0.04);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * r * 0.13, r * 0.3);
    ctx.lineTo(i * r * 0.13, r * 0.62);
    ctx.stroke();
  }

  ctx.restore();
}

function bakePosterAvengersDoomsday(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(POSTER_W, POSTER_H);
  if (!ctx) return c;

  const bg = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
  bg.addColorStop(0, '#042F2E');
  bg.addColorStop(1, '#090D16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  drawAvengersEmblem(ctx, 108, 160, 74);
  drawCrispLine(ctx, 'AVENGERS', 362, 118, 66, '#FFFFFF', 330);
  drawCrispLine(ctx, 'DOOMSDAY', 362, 206, 66, '#34D399', 330);

  drawPosterFrame(ctx, '#34D399');
  return c;
}

function bakePosterIronMan(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(POSTER_W, POSTER_H);
  if (!ctx) return c;

  const bg = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
  bg.addColorStop(0, '#7F1D1D');
  bg.addColorStop(1, '#1F0707');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  drawIronManHelmet(ctx, 116, 162, 82);
  drawCrispLine(ctx, 'IRON', 368, 114, 86, '#FACC15', 310);
  drawCrispLine(ctx, 'MAN', 368, 210, 86, '#FFFFFF', 310);

  drawPosterFrame(ctx, '#FACC15');
  return c;
}

function bakePosterCaptainAmerica(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(POSTER_W, POSTER_H);
  if (!ctx) return c;

  const bg = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
  bg.addColorStop(0, '#1E3A8A');
  bg.addColorStop(1, '#0B132B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  drawCaptainShield(ctx, 118, 160, 84);
  drawCrispLine(ctx, 'CAPTAIN', 368, 116, 68, '#FFFFFF', 320);
  drawCrispLine(ctx, 'AMERICA', 368, 206, 68, '#93C5FD', 320);

  drawPosterFrame(ctx, '#38BDF8');
  return c;
}

function bakePosterThor(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(POSTER_W, POSTER_H);
  if (!ctx) return c;

  const bg = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
  bg.addColorStop(0, '#0C4A6E');
  bg.addColorStop(1, '#0B1120');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  drawThorHammer(ctx, 126, 162, 76);
  drawCrispLine(ctx, 'THOR', 376, 162, 108, '#FFFFFF', 300);

  // Clean bold lightning accent bar under name
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(268, 224, 216, 12);

  drawPosterFrame(ctx, '#38BDF8');
  return c;
}

function bakePosterDoomsday(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(POSTER_W, POSTER_H);
  if (!ctx) return c;

  const bg = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
  bg.addColorStop(0, '#064E3B');
  bg.addColorStop(1, '#060A12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  drawDoomMask(ctx, 114, 162, 78);
  drawCrispLine(ctx, 'DOOMSDAY', 368, 162, 70, '#34D399', 325);

  ctx.fillStyle = '#FACC15';
  ctx.fillRect(244, 218, 248, 12);

  drawPosterFrame(ctx, '#10B981');
  return c;
}

export function createAvengersPosterAtlas(): AvengersPosterAtlas {
  return {
    posters: [
      bakePosterAvengersDoomsday(),
      bakePosterIronMan(),
      bakePosterCaptainAmerica(),
      bakePosterThor(),
      bakePosterDoomsday(),
    ],
  };
}
