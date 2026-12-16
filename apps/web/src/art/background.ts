import {
  computeDecorations,
  hash01,
  mulberry32,
  valueNoise1D,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WATER_Y,
  type TerrainGrid,
  type ThemeDef,
  type TerrainDecoration,
} from '@pawpocalypse/shared';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function rgb(hex: string): string {
  const c = hexToRgb(hex);
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
}

function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgb(
    (() => {
      const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
      const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
      const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
      return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
    })(),
  );
}

function pixelCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, step = 4): void {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += step) {
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const x0 = Math.round((cx - half) / step) * step;
    const x1 = Math.round((cx + half) / step) * step;
    ctx.fillRect(x0, Math.round((cy + dy) / step) * step, Math.max(step, x1 - x0), step);
  }
}

function drawHills(ctx: CanvasRenderingContext2D, seed: number, baseY: number, amp: number, color: string, freq: number, octaveSeed: number): void {
  ctx.fillStyle = color;
  const step = 8;
  for (let x = 0; x < WORLD_WIDTH; x += step) {
    const y = Math.round((baseY + amp * valueNoise1D(seed ^ octaveSeed, x * freq) + amp * 0.35 * valueNoise1D(seed ^ (octaveSeed + 17), x * freq * 2.4 + 11)) / step) * step;
    ctx.fillRect(x, y, step, WORLD_HEIGHT - y);
  }
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const trunk = 26 * s;
  // trunk
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(Math.round(x - 3 * s), Math.round(y - trunk), Math.round(6 * s), Math.round(trunk + 6));
  ctx.fillStyle = '#7a4f2e';
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - trunk), Math.round(2 * s), Math.round(trunk));
  // canopy blobs
  const blob = (bx: number, by: number, r: number, color: string, step: number) => pixelCircle(ctx, bx, by, r, color, step);
  const topY = y - trunk - 12 * s;
  blob(x, topY, 20 * s, '#2c7a36', 5);
  blob(x - 14 * s, topY + 12 * s, 14 * s, '#2c7a36', 5);
  blob(x + 15 * s, topY + 13 * s, 13 * s, '#2c7a36', 5);
  blob(x - 2 * s, topY - 2 * s, 16 * s, '#4bbf4f', 5);
  blob(x - 14 * s, topY + 10 * s, 10 * s, '#4bbf4f', 5);
  blob(x + 12 * s, topY + 11 * s, 9 * s, '#4bbf4f', 5);
  blob(x - 6 * s, topY - 7 * s, 9 * s, '#8fe06a', 5);
  blob(x + 9 * s, topY + 4 * s, 5 * s, '#a8f07e', 5);
  if (variant === 1) {
    // apples
    ctx.fillStyle = '#ff5a5a';
    ctx.fillRect(Math.round(x + 6 * s), Math.round(topY + 14 * s), Math.round(4 * s), Math.round(4 * s));
    ctx.fillRect(Math.round(x - 15 * s), Math.round(topY + 4 * s), Math.round(4 * s), Math.round(4 * s));
  } else if (variant === 2) {
    // blossom
    ctx.fillStyle = '#ff9ec7';
    ctx.fillRect(Math.round(x - 12 * s), Math.round(topY - 6 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 8 * s), Math.round(topY - 2 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 2 * s), Math.round(topY + 9 * s), Math.round(5 * s), Math.round(5 * s));
  }
}

function drawPine(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const trunk = 18 * s;
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(Math.round(x - 2.5 * s), Math.round(y - trunk), Math.round(5 * s), Math.round(trunk + 5));
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const halfW = (22 - i * 4) * s;
    const baseY = y - trunk - i * 13 * s;
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const w = Math.max(4, Math.round(((r + 1) / rows) * halfW * 2 / 2) * 2);
      ctx.fillStyle = i % 2 === 0 ? '#1f6a4a' : '#27795a';
      ctx.fillRect(Math.round(x - w), Math.round(baseY - (rows - r) * 2 * s), w * 2, Math.ceil(2 * s) + 1);
    }
    // snow highlights
    ctx.fillStyle = '#f4fbff';
    const snowW = Math.round(halfW * 0.55);
    ctx.fillRect(Math.round(x - snowW), Math.round(baseY - rows * 2 * s), snowW * 2, Math.max(2, Math.round(2 * s)));
    if (variant === 1) {
      ctx.fillRect(Math.round(x - snowW * 0.4), Math.round(baseY - rows * 2 * s - 2 * s), snowW, Math.max(2, Math.round(1.5 * s)));
    }
  }
  ctx.fillStyle = '#f4fbff';
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - trunk - layers * 13 * s + 4), Math.round(4 * s), Math.round(5 * s));
}

function drawCactus(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const h = 38 * s;
  ctx.fillStyle = '#2f8a4a';
  ctx.fillRect(Math.round(x - 5 * s), Math.round(y - h), Math.round(10 * s), Math.round(h + 4));
  ctx.fillStyle = '#4dbb63';
  ctx.fillRect(Math.round(x - 3 * s), Math.round(y - h + 3), Math.round(3 * s), Math.round(h - 6));
  const armY = y - h * 0.62;
  if (variant !== 2) {
    ctx.fillStyle = '#2f8a4a';
    ctx.fillRect(Math.round(x - 15 * s), Math.round(armY), Math.round(10 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x - 15 * s), Math.round(armY - 14 * s), Math.round(5 * s), Math.round(16 * s));
  }
  if (variant !== 1) {
    ctx.fillStyle = '#2f8a4a';
    ctx.fillRect(Math.round(x + 5 * s), Math.round(armY + 8 * s), Math.round(10 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 10 * s), Math.round(armY - 6 * s), Math.round(5 * s), Math.round(16 * s));
  }
  ctx.fillStyle = '#ff7bb0';
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - h - 4 * s), Math.round(4 * s), Math.round(4 * s));
  ctx.fillStyle = '#ffe067';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - h - 3 * s), Math.round(2 * s), Math.round(2 * s));
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const w = (14 + variant * 2) * s;
  const h = (10 + (variant % 2) * 3) * s;
  ctx.fillStyle = '#6b6f82';
  ctx.fillRect(Math.round(x - w), Math.round(y - h * 0.6), Math.round(w * 2), Math.round(h * 0.6 + 4));
  ctx.fillRect(Math.round(x - w * 0.7), Math.round(y - h), Math.round(w * 1.4), Math.round(h * 0.5));
  ctx.fillStyle = '#8f93a8';
  ctx.fillRect(Math.round(x - w * 0.6), Math.round(y - h + 2), Math.round(w * 0.5), Math.round(h * 0.25));
  ctx.fillStyle = '#4c4f60';
  ctx.fillRect(Math.round(x + w * 0.2), Math.round(y - h * 0.5), Math.round(w * 0.5), Math.round(h * 0.2));
}

function drawFlower(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const colors = ['#ff7bb0', '#ffd23f', '#7bd8ff', '#ff9a3c'];
  const color = colors[variant % colors.length];
  ctx.fillStyle = '#2f8a3a';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 12 * s), Math.round(2 * s), Math.round(13 * s));
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x - 4 * s), Math.round(y - 15 * s), Math.round(3 * s), Math.round(3 * s));
  ctx.fillRect(Math.round(x + 1 * s), Math.round(y - 15 * s), Math.round(3 * s), Math.round(3 * s));
  ctx.fillRect(Math.round(x - 1.5 * s), Math.round(y - 18 * s), Math.round(3 * s), Math.round(3 * s));
  ctx.fillRect(Math.round(x - 1.5 * s), Math.round(y - 12 * s), Math.round(3 * s), Math.round(3 * s));
  ctx.fillStyle = '#ffe067';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 15 * s), Math.round(2 * s), Math.round(2 * s));
}

function drawDecoration(ctx: CanvasRenderingContext2D, d: TerrainDecoration): void {
  switch (d.kind) {
    case 'tree':
      drawTree(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'pine':
      drawPine(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'cactus':
      drawCactus(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'rock':
      drawRock(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'flower':
      drawFlower(ctx, d.x, d.y, d.scale, d.variant);
      break;
  }
}

export function paintBackground(
  ctx: CanvasRenderingContext2D,
  theme: ThemeDef,
  seed: number,
  terrain: TerrainGrid,
): void {
  const W = WORLD_WIDTH;
  const H = WORLD_HEIGHT;
  const rng = mulberry32((seed ^ 0x0bacc0de) >>> 0);

  // Sky bands (pixel gradient)
  const bands = 20;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const color = t < 0.58 ? mixHex(theme.skyTop, theme.skyMid, t / 0.58) : mixHex(theme.skyMid, theme.skyBottom, (t - 0.58) / 0.42);
    ctx.fillStyle = color;
    ctx.fillRect(0, Math.floor((i * H) / bands), W, Math.ceil(H / bands) + 1);
  }

  // Stars on dark snow skies
  if (theme.id === 'snow') {
    for (let i = 0; i < 70; i++) {
      const sx = Math.floor(rng() * W);
      const sy = Math.floor(rng() * 260);
      const big = rng() < 0.18;
      ctx.fillStyle = big ? '#ffffff' : rng() < 0.5 ? '#bcd8ff' : '#7bd8ff';
      ctx.globalAlpha = 0.35 + rng() * 0.55;
      ctx.fillRect(sx, sy, big ? 3 : 2, big ? 3 : 2);
    }
    ctx.globalAlpha = 1;
  }

  // Sun / moon
  const sunX = 160 + Math.floor(rng() * (W - 320));
  const sunY = 96 + Math.floor(rng() * 60);
  ctx.globalAlpha = 0.16;
  pixelCircle(ctx, sunX, sunY, 62, theme.sun, 4);
  ctx.globalAlpha = 0.35;
  pixelCircle(ctx, sunX, sunY, 46, theme.sun, 4);
  ctx.globalAlpha = 1;
  pixelCircle(ctx, sunX, sunY, 30, theme.sun, 4);
  pixelCircle(ctx, sunX - 8, sunY - 8, 10, '#ffffff', 4);

  // Blocky clouds
  for (let i = 0; i < 6; i++) {
    const cx = Math.floor(rng() * (W + 160)) - 80;
    const cy = 50 + Math.floor(rng() * 170);
    const s = 0.7 + rng() * 0.8;
    ctx.globalAlpha = 0.55 + rng() * 0.25;
    ctx.fillStyle = theme.cloud;
    ctx.fillRect(Math.round(cx - 52 * s), Math.round(cy), Math.round(104 * s), Math.round(12 * s));
    ctx.fillRect(Math.round(cx - 34 * s), Math.round(cy - 10 * s), Math.round(66 * s), Math.round(12 * s));
    ctx.fillRect(Math.round(cx - 12 * s), Math.round(cy - 18 * s), Math.round(36 * s), Math.round(10 * s));
    ctx.fillRect(Math.round(cx + 22 * s), Math.round(cy - 6 * s), Math.round(28 * s), Math.round(8 * s));
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha *= 0.45;
    ctx.fillRect(Math.round(cx - 26 * s), Math.round(cy - 8 * s), Math.round(30 * s), Math.round(4 * s));
  }
  ctx.globalAlpha = 1;

  // Distant hills / dunes
  drawHills(ctx, seed, 405, 60, theme.hillsFar, 0.0026, 0x1111);
  drawHills(ctx, seed, 470, 48, theme.hillsNear, 0.0041, 0x2222);

  // Decorations rooted in terrain (drawn before terrain, so trunks disappear behind ground)
  const decorations = computeDecorations(terrain, seed, theme.id);
  for (const d of decorations) drawDecoration(ctx, d);

  // Soft haze near the horizon
  const haze = ctx.createLinearGradient(0, 330, 0, 520);
  haze.addColorStop(0, 'rgba(255,255,255,0)');
  haze.addColorStop(0.5, theme.id === 'snow' ? 'rgba(220,240,255,0.10)' : 'rgba(255,255,255,0.10)');
  haze.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 330, W, 190);

  // Vignette-ish bottom fade toward water line
  const bottom = ctx.createLinearGradient(0, WATER_Y - 40, 0, H);
  bottom.addColorStop(0, 'rgba(0,0,0,0)');
  bottom.addColorStop(1, 'rgba(5,10,25,0.35)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, WATER_Y - 40, W, H - WATER_Y + 40);

  // deterministic unused hash touch keeps the seed influence visible
  void hash01(seed, 3, 5);
}
