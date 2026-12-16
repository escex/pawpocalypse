import {
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  computeDecorations,
  mulberry32,
  valueNoise1D,
  type TerrainDecoration,
  type TerrainGrid,
  type ThemeDef,
} from '@pawpocalypse/shared';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function rgbStr(c: RGB, alpha = 1): string {
  const r = Math.round(c[0]);
  const g = Math.round(c[1]);
  const b = Math.round(c[2]);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function mixCss(a: string, b: string, t: number): string {
  return rgbStr(mixRgb(hexToRgb(a), hexToRgb(b), t));
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function pixelCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, step = 4, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += step) {
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const x0 = Math.round((cx - half) / step) * step;
    const x1 = Math.round((cx + half) / step) * step;
    ctx.fillRect(x0, Math.round((cy + dy) / step) * step, Math.max(step, x1 - x0), step);
  }
  ctx.restore();
}

function drawHillLayer(ctx: CanvasRenderingContext2D, seed: number, baseY: number, amp: number, color: string, freq: number, octaveSeed: number, step = 8): void {
  ctx.fillStyle = color;
  for (let x = 0; x < WORLD_WIDTH; x += step) {
    const y =
      Math.round(
        (baseY + amp * valueNoise1D(seed ^ octaveSeed, x * freq) + amp * 0.35 * valueNoise1D(seed ^ (octaveSeed + 17), x * freq * 2.4 + 11)) / step,
      ) * step;
    ctx.fillRect(x, y, step, WORLD_HEIGHT - y);
  }
}

function drawMountainLayer(ctx: CanvasRenderingContext2D, seed: number, baseY: number, amp: number, color: string, freq: number, octaveSeed: number): void {
  ctx.fillStyle = color;
  const step = 12;
  for (let x = 0; x < WORLD_WIDTH; x += step) {
    const jag = Math.abs(valueNoise1D(seed ^ octaveSeed, x * freq)) + 0.5 * Math.abs(valueNoise1D(seed ^ (octaveSeed + 9), x * freq * 2.2 + 3));
    const y = Math.round((baseY - amp * jag) / step) * step;
    ctx.fillRect(x, y, step, WORLD_HEIGHT - y);
  }
}

function drawHills(ctx: CanvasRenderingContext2D, seed: number, baseY: number, amp: number, color: string, freq: number, octaveSeed: number): void {
  drawHillLayer(ctx, seed, baseY, amp, color, freq, octaveSeed);
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, step = 5): void {
  pixelCircle(ctx, x, y, r, color, step);
}

// ---------------------------------------------------------------------------
// Decorations
// ---------------------------------------------------------------------------

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const trunk = 28 * s;
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(Math.round(x - 4 * s), Math.round(y - trunk), Math.round(8 * s), Math.round(trunk + 6));
  ctx.fillStyle = '#7a4f2e';
  ctx.fillRect(Math.round(x - 3 * s), Math.round(y - trunk), Math.round(3 * s), Math.round(trunk));
  ctx.fillStyle = '#3f2a18';
  ctx.fillRect(Math.round(x + 2 * s), Math.round(y - trunk * 0.4), Math.round(2 * s), Math.round(trunk * 0.4));
  const topY = y - trunk - 14 * s;
  blob(ctx, x, topY, 22 * s, '#2c7a36', 5);
  blob(ctx, x - 16 * s, topY + 13 * s, 15 * s, '#2c7a36', 5);
  blob(ctx, x + 16 * s, topY + 14 * s, 15 * s, '#2c7a36', 5);
  blob(ctx, x, topY - 8 * s, 12 * s, '#2c7a36', 5);
  blob(ctx, x - 2 * s, topY - 2 * s, 17 * s, '#4bbf4f', 5);
  blob(ctx, x - 15 * s, topY + 11 * s, 11 * s, '#4bbf4f', 5);
  blob(ctx, x + 13 * s, topY + 12 * s, 10 * s, '#4bbf4f', 5);
  blob(ctx, x - 6 * s, topY - 8 * s, 9 * s, '#8fe06a', 5);
  blob(ctx, x + 9 * s, topY + 4 * s, 5 * s, '#a8f07e', 5);
  if (variant === 1) {
    ctx.fillStyle = '#ff5a5a';
    ctx.fillRect(Math.round(x + 6 * s), Math.round(topY + 15 * s), Math.round(4 * s), Math.round(4 * s));
    ctx.fillRect(Math.round(x - 16 * s), Math.round(topY + 4 * s), Math.round(4 * s), Math.round(4 * s));
    ctx.fillRect(Math.round(x - 2 * s), Math.round(topY - 16 * s), Math.round(4 * s), Math.round(4 * s));
  } else if (variant === 2) {
    ctx.fillStyle = '#ff9ec7';
    ctx.fillRect(Math.round(x - 12 * s), Math.round(topY - 6 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 8 * s), Math.round(topY - 2 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 2 * s), Math.round(topY + 9 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x - 18 * s), Math.round(topY + 12 * s), Math.round(4 * s), Math.round(4 * s));
  }
}

function drawPine(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  const trunk = 18 * s;
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(Math.round(x - 2.5 * s), Math.round(y - trunk), Math.round(5 * s), Math.round(trunk + 5));
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const halfW = (24 - i * 4) * s;
    const baseY = y - trunk - i * 13 * s;
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const w = Math.max(4, Math.round((((r + 1) / rows) * halfW) / 2) * 2);
      ctx.fillStyle = i % 2 === 0 ? '#1f6a4a' : '#27795a';
      ctx.fillRect(Math.round(x - w), Math.round(baseY - (rows - r) * 2 * s), w * 2, Math.ceil(2 * s) + 1);
    }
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

function drawCactus(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const h = 34 * s;
  ctx.fillStyle = '#2f7a4a';
  ctx.fillRect(Math.round(x - 4 * s), Math.round(y - h), Math.round(8 * s), Math.round(h + 4));
  ctx.fillStyle = '#4dbb63';
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - h + 3), Math.round(3 * s), Math.round(h - 6));
  ctx.fillStyle = '#2f7a4a';
  ctx.fillRect(Math.round(x - 12 * s), Math.round(y - h * 0.6), Math.round(8 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x - 12 * s), Math.round(y - h * 0.6 - 10 * s), Math.round(4 * s), Math.round(12 * s));
  ctx.fillRect(Math.round(x + 4 * s), Math.round(y - h * 0.5), Math.round(8 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x + 8 * s), Math.round(y - h * 0.5 - 8 * s), Math.round(4 * s), Math.round(12 * s));
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - h - 3 * s), Math.round(3 * s), Math.round(3 * s));
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number, dark = false): void {
  const w = (14 + variant * 2) * s;
  const h = (10 + (variant % 3) * 3) * s;
  ctx.fillStyle = dark ? '#4a3f4c' : '#6b6f82';
  ctx.fillRect(Math.round(x - w), Math.round(y - h * 0.6), Math.round(w * 2), Math.round(h * 0.6 + 4));
  ctx.fillRect(Math.round(x - w * 0.7), Math.round(y - h), Math.round(w * 1.4), Math.round(h * 0.5));
  ctx.fillStyle = dark ? '#6b5c6b' : '#8f93a8';
  ctx.fillRect(Math.round(x - w * 0.6), Math.round(y - h + 2), Math.round(w * 0.5), Math.round(h * 0.25));
  ctx.fillStyle = dark ? '#332a38' : '#4c4f60';
  ctx.fillRect(Math.round(x + w * 0.2), Math.round(y - h * 0.5), Math.round(w * 0.5), Math.round(h * 0.2));
  if (dark) {
    // glowing lava crack
    ctx.fillStyle = '#ff7a1a';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - h * 0.55), Math.round(2 * s), Math.round(h * 0.5));
    ctx.fillRect(Math.round(x - 4 * s), Math.round(y - h * 0.35), Math.round(3 * s), Math.round(2 * s));
    ctx.fillStyle = '#ffe067';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - h * 0.45), Math.round(1 * s), Math.round(3 * s));
  }
}

function drawFlower(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number, env: string): void {
  if (env === 'kitchen') {
    // giant lollipop / candy flower
    ctx.fillStyle = '#f2e6d0';
    ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 18 * s), Math.round(2 * s), Math.round(19 * s));
    const colors = ['#ff6b6b', '#ffd23f', '#7bd8ff', '#ff9ec7'];
    const col = colors[variant % colors.length];
    pixelCircle(ctx, x, y - 24 * s, 8 * s, col, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(x - 3 * s), Math.round(y - 28 * s), Math.round(3 * s), Math.round(3 * s));
    ctx.fillRect(Math.round(x + 2 * s), Math.round(y - 22 * s), Math.round(3 * s), Math.round(2 * s));
    return;
  }
  const colors = ['#ff7bb0', '#ffd23f', '#7bd8ff', '#ff9a3c'];
  const color = colors[variant % colors.length];
  ctx.fillStyle = '#2f8a3a';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 14 * s), Math.round(2 * s), Math.round(15 * s));
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x - 5 * s), Math.round(y - 18 * s), Math.round(4 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x + 1 * s), Math.round(y - 18 * s), Math.round(4 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 22 * s), Math.round(4 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 14 * s), Math.round(4 * s), Math.round(4 * s));
  ctx.fillStyle = '#ffe067';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 18 * s), Math.round(2 * s), Math.round(2 * s));
}

function drawRoot(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number, env: string): void {
  if (env === 'garden') {
    // gnarled root arch / shrub
    ctx.fillStyle = '#5c3a22';
    ctx.fillRect(Math.round(x - 5 * s), Math.round(y - 18 * s), Math.round(10 * s), Math.round(20 * s));
    ctx.fillRect(Math.round(x - 14 * s), Math.round(y - 12 * s), Math.round(12 * s), Math.round(5 * s));
    ctx.fillRect(Math.round(x + 4 * s), Math.round(y - 10 * s), Math.round(13 * s), Math.round(5 * s));
    ctx.fillStyle = '#7a5233';
    ctx.fillRect(Math.round(x - 3 * s), Math.round(y - 16 * s), Math.round(4 * s), Math.round(14 * s));
    ctx.fillStyle = '#3f9a34';
    ctx.fillRect(Math.round(x - 8 * s), Math.round(y - 24 * s), Math.round(16 * s), Math.round(7 * s));
    ctx.fillStyle = '#7bdc4f';
    ctx.fillRect(Math.round(x - 4 * s), Math.round(y - 27 * s), Math.round(8 * s), Math.round(5 * s));
    return;
  }
  // volcano: charred dead tree
  ctx.fillStyle = '#3a2320';
  ctx.fillRect(Math.round(x - 3 * s), Math.round(y - 26 * s), Math.round(6 * s), Math.round(28 * s));
  ctx.fillRect(Math.round(x - 13 * s), Math.round(y - 20 * s), Math.round(11 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x - 13 * s), Math.round(y - 28 * s), Math.round(4 * s), Math.round(10 * s));
  ctx.fillRect(Math.round(x + 3 * s), Math.round(y - 17 * s), Math.round(12 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x + 11 * s), Math.round(y - 24 * s), Math.round(4 * s), Math.round(9 * s));
  ctx.fillStyle = '#ff7a1a';
  ctx.fillRect(Math.round(x - 1 * s), Math.round(y - 22 * s), Math.round(2 * s), Math.round(4 * s));
  ctx.fillRect(Math.round(x + 6 * s), Math.round(y - 19 * s), Math.round(2 * s), Math.round(2 * s));
  void variant;
}

function drawScrap(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  if (variant % 2 === 0) {
    // wrecked car silhouette
    ctx.fillStyle = '#5b6478';
    ctx.fillRect(Math.round(x - 28 * s), Math.round(y - 16 * s), Math.round(56 * s), Math.round(14 * s));
    ctx.fillRect(Math.round(x - 18 * s), Math.round(y - 26 * s), Math.round(34 * s), Math.round(11 * s));
    ctx.fillStyle = '#8f9bb0';
    ctx.fillRect(Math.round(x - 14 * s), Math.round(y - 24 * s), Math.round(11 * s), Math.round(8 * s));
    ctx.fillRect(Math.round(x + 2 * s), Math.round(y - 24 * s), Math.round(11 * s), Math.round(8 * s));
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(Math.round(x - 28 * s), Math.round(y - 12 * s), Math.round(4 * s), Math.round(4 * s));
    ctx.fillStyle = '#1e2230';
    pixelCircle(ctx, x - 16 * s, y - 2 * s, 7 * s, '#1e2230', 4);
    pixelCircle(ctx, x + 16 * s, y - 2 * s, 7 * s, '#1e2230', 4);
    pixelCircle(ctx, x - 16 * s, y - 2 * s, 3 * s, '#6b7488', 3);
    pixelCircle(ctx, x + 16 * s, y - 2 * s, 3 * s, '#6b7488', 3);
  } else {
    // scrap pile + antenna
    ctx.fillStyle = '#6b7488';
    ctx.fillRect(Math.round(x - 18 * s), Math.round(y - 10 * s), Math.round(36 * s), Math.round(11 * s));
    ctx.fillStyle = '#9aa6bb';
    ctx.fillRect(Math.round(x - 12 * s), Math.round(y - 20 * s), Math.round(20 * s), Math.round(11 * s));
    ctx.fillStyle = '#ff7a3d';
    ctx.fillRect(Math.round(x + 4 * s), Math.round(y - 26 * s), Math.round(6 * s), Math.round(7 * s));
    ctx.fillStyle = '#5b6478';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 32 * s), Math.round(3 * s), Math.round(13 * s));
    ctx.fillStyle = '#ff4d5a';
    ctx.fillRect(Math.round(x - 3 * s), Math.round(y - 36 * s), Math.round(5 * s), Math.round(5 * s));
    ctx.fillStyle = '#ffd7da';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 35 * s), Math.round(2 * s), Math.round(2 * s));
  }
}

function drawLavaRock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  drawRock(ctx, x, y, s, variant, true);
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(Math.round(x + 4 * s), Math.round(y - 6 * s), Math.round(3 * s), Math.round(2 * s));
  ctx.globalAlpha = 0.14;
  pixelCircle(ctx, x, y - 10 * s, 26 * s, '#ff7a1a', 6);
  ctx.globalAlpha = 1;
}

function drawUtensil(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, variant: number): void {
  if (variant % 2 === 0) {
    // giant fork stuck in the ground
    ctx.fillStyle = '#c9d2dd';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 34 * s), Math.round(4 * s), Math.round(36 * s));
    ctx.fillRect(Math.round(x - 8 * s), Math.round(y - 46 * s), Math.round(3 * s), Math.round(14 * s));
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 46 * s), Math.round(4 * s), Math.round(14 * s));
    ctx.fillRect(Math.round(x + 5 * s), Math.round(y - 46 * s), Math.round(3 * s), Math.round(14 * s));
    ctx.fillRect(Math.round(x - 8 * s), Math.round(y - 36 * s), Math.round(16 * s), Math.round(4 * s));
    ctx.fillStyle = '#8f9aa8';
    ctx.fillRect(Math.round(x + 1 * s), Math.round(y - 32 * s), Math.round(1 * s), Math.round(32 * s));
  } else {
    // giant spoon
    ctx.fillStyle = '#c9d2dd';
    ctx.fillRect(Math.round(x - 2 * s), Math.round(y - 30 * s), Math.round(4 * s), Math.round(32 * s));
    pixelCircle(ctx, x, y - 38 * s, 10 * s, '#c9d2dd', 4);
    pixelCircle(ctx, x - 2 * s, y - 40 * s, 5 * s, '#eff5fa', 4);
    ctx.fillStyle = '#8f9aa8';
    ctx.fillRect(Math.round(x + 1 * s), Math.round(y - 28 * s), Math.round(1 * s), Math.round(28 * s));
  }
}

function drawDecoration(ctx: CanvasRenderingContext2D, d: TerrainDecoration, env: string): void {
  switch (d.kind) {
    case 'tree':
      drawTree(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'pine':
      drawPine(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'cactus':
      drawCactus(ctx, d.x, d.y, d.scale);
      break;
    case 'rock':
      drawRock(ctx, d.x, d.y, d.scale, d.variant, env === 'volcano');
      break;
    case 'flower':
      drawFlower(ctx, d.x, d.y, d.scale, d.variant, env);
      break;
    case 'root':
      drawRoot(ctx, d.x, d.y, d.scale, d.variant, env);
      break;
    case 'scrap':
      drawScrap(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'lavaRock':
      drawLavaRock(ctx, d.x, d.y, d.scale, d.variant);
      break;
    case 'utensil':
      drawUtensil(ctx, d.x, d.y, d.scale, d.variant);
      break;
  }
}

// ---------------------------------------------------------------------------
// Environment backdrops
// ---------------------------------------------------------------------------

function drawSky(ctx: CanvasRenderingContext2D, theme: ThemeDef, seed: number): void {
  const rng = mulberry32((seed ^ 0x0bacc0de) >>> 0);
  const bands = theme.id === 'kitchen' ? 12 : 22;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const color = t < 0.58 ? mixCss(theme.skyTop, theme.skyMid, t / 0.58) : mixCss(theme.skyMid, theme.skyBottom, (t - 0.58) / 0.42);
    ctx.fillStyle = color;
    ctx.fillRect(0, Math.floor((i * WORLD_HEIGHT) / bands), WORLD_WIDTH, Math.ceil(WORLD_HEIGHT / bands) + 1);
  }

  if (theme.id === 'arctic' || theme.id === 'volcano') {
    const starColors = theme.id === 'arctic' ? ['#ffffff', '#bcd8ff', '#7bd8ff'] : ['#ffd9c2', '#ffb38a', '#ffe6c8'];
    for (let i = 0; i < (theme.id === 'arctic' ? 190 : 90); i++) {
      const sx = Math.floor(rng() * WORLD_WIDTH);
      const sy = Math.floor(rng() * (theme.id === 'arctic' ? WORLD_HEIGHT * 0.4 : WORLD_HEIGHT * 0.24));
      const big = rng() < 0.16;
      ctx.fillStyle = starColors[Math.floor(rng() * starColors.length)];
      ctx.globalAlpha = 0.3 + rng() * 0.6;
      ctx.fillRect(sx, sy, big ? 3 : 2, big ? 3 : 2);
    }
    ctx.globalAlpha = 1;
  }

  if (theme.id === 'arctic') {
    // aurora ribbons
    for (let band = 0; band < 3; band++) {
      ctx.save();
      ctx.globalAlpha = 0.16 + band * 0.04;
      const col = band === 0 ? '#5ef2b8' : band === 1 ? '#5ec8f0' : '#b28bff';
      ctx.fillStyle = col;
      for (let x = 0; x < WORLD_WIDTH; x += 12) {
        const y =
          WORLD_HEIGHT * 0.09 +
          band * 58 +
          Math.sin(x * 0.0038 + band * 1.7 + seed * 0.0001) * 54 +
          Math.sin(x * 0.011 + band) * 16;
        ctx.fillRect(x, Math.round(y), 12, Math.round(34 + Math.sin(x * 0.006 + band) * 14));
      }
      ctx.restore();
    }
  }

  if (theme.id === 'kitchen') {
    // tiled backsplash stripes + bright windows spread across the large kitchen wall
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#ffffff';
    for (let x = 0; x < WORLD_WIDTH; x += 48) ctx.fillRect(x, 0, 20, WORLD_HEIGHT * 0.42);
    ctx.globalAlpha = 1;
    const drawWindow = (wx: number): void => {
      const wy = 80;
      ctx.fillStyle = '#8a5a3a';
      ctx.fillRect(wx, wy, 250, 190);
      ctx.fillStyle = '#cfeeff';
      ctx.fillRect(wx + 14, wy + 14, 222, 162);
      ctx.fillStyle = '#e8f7ff';
      ctx.fillRect(wx + 20, wy + 20, 100, 70);
      ctx.fillStyle = '#8a5a3a';
      ctx.fillRect(wx + 120, wy + 14, 10, 162);
      ctx.fillRect(wx + 14, wy + 90, 222, 10);
      ctx.fillStyle = '#fff7d6';
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(wx + 14, wy + 176);
      ctx.lineTo(wx + 236, wy + 176);
      ctx.lineTo(wx + 80, wy + 390);
      ctx.lineTo(wx - 170, wy + 390);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    drawWindow(700);
    drawWindow(2050);
  }

  if (theme.id === 'junkyard') {
    // industrial smog bands
    for (let i = 0; i < 5; i++) {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = i % 2 ? '#8a7a9a' : '#5a5068';
      const y = WORLD_HEIGHT * 0.18 + i * 52;
      ctx.fillRect(0, y, WORLD_WIDTH, 32 + (i % 2) * 12);
    }
    ctx.globalAlpha = 1;
  }
}

function drawSunOrMoon(ctx: CanvasRenderingContext2D, theme: ThemeDef, seed: number): void {
  const rng = mulberry32((seed ^ 0x1234abcd) >>> 0);
  if (theme.id === 'arctic') {
    const mx = 260 + Math.floor(rng() * 520);
    const my = Math.floor(WORLD_HEIGHT * 0.1) + Math.floor(rng() * 50);
    pixelCircle(ctx, mx, my, 54, '#cfe6ff', 4, 0.14);
    pixelCircle(ctx, mx, my, 32, '#ecf6ff', 4, 0.95);
    pixelCircle(ctx, mx - 10, my - 8, 11, '#b9d4f2', 4, 0.8);
    pixelCircle(ctx, mx + 11, my + 10, 6, '#c9dff5', 4, 0.8);
    return;
  }
  if (theme.id === 'volcano') {
    // glow behind horizon
    const top = WATER_Y - 520;
    const g = ctx.createLinearGradient(0, top, 0, top + 380);
    g.addColorStop(0, 'rgba(255,90,40,0)');
    g.addColorStop(1, 'rgba(255,120,40,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, WORLD_WIDTH, 380);
    return;
  }
  const sunX = 300 + Math.floor(rng() * (WORLD_WIDTH - 600));
  const sunY = Math.floor(WORLD_HEIGHT * 0.11) + Math.floor(rng() * 60);
  pixelCircle(ctx, sunX, sunY, 72, theme.sun, 4, 0.14);
  pixelCircle(ctx, sunX, sunY, 52, theme.sun, 4, 0.32);
  pixelCircle(ctx, sunX, sunY, 34, theme.sun, 4, 1);
  pixelCircle(ctx, sunX - 9, sunY - 9, 11, '#ffffff', 4, 0.9);
}

function drawEnvSilhouettes(ctx: CanvasRenderingContext2D, theme: ThemeDef, seed: number): void {
  const rng = mulberry32((seed ^ 0x77aa11) >>> 0);
  const base = WATER_Y - 210;
  ctx.save();
  ctx.globalAlpha = 0.52;
  if (theme.id === 'junkyard') {
    // Cranes, ruined towers and a broken vehicle silhouette across the skyline.
    for (let i = 0; i < 5; i++) {
      const cx = 160 + i * 640 + Math.floor(rng() * 180);
      const h = 170 + Math.floor(rng() * 120);
      ctx.fillStyle = '#3a3348';
      ctx.fillRect(cx, base - h, 14, h + 120);
      ctx.fillRect(cx - 90, base - h, 210, 10);
      ctx.fillRect(cx + 105, base - h, 5, 64);
      ctx.fillStyle = '#4a4158';
      ctx.fillRect(cx + 86, base - h + 64, 38, 24);
      ctx.fillStyle = '#3a3348';
      ctx.fillRect(cx - 46, base - h + 10, 5, 96);
      // rusty ruined tower block
      ctx.fillStyle = '#463d52';
      ctx.fillRect(cx + 240, base - 130 - i * 14, 120, 250);
      ctx.fillStyle = '#2d2838';
      for (let w = 0; w < 3; w++) ctx.fillRect(cx + 254 + w * 32, base - 108 - i * 14, 18, 26);
    }
  } else if (theme.id === 'garden') {
    // Distant giant ancient trees and a tiny overgrown ruin tower.
    for (const [fx, sc] of [[0.18, 1.0], [0.54, 0.82], [0.86, 1.12]] as Array<[number, number]>) {
      const tx = WORLD_WIDTH * fx + Math.floor(rng() * 120);
      ctx.fillStyle = '#3c2c25';
      ctx.fillRect(Math.round(tx - 14 * sc), Math.round(base - 150 * sc), Math.round(28 * sc), Math.round(160 * sc));
      ctx.fillStyle = '#3a7050';
      pixelCircle(ctx, tx, base - 170 * sc, 80 * sc, '#3a7050', 8, 0.85);
      pixelCircle(ctx, tx - 58 * sc, base - 134 * sc, 50 * sc, '#467d59', 8, 0.82);
      pixelCircle(ctx, tx + 62 * sc, base - 132 * sc, 48 * sc, '#3f7653', 8, 0.82);
      ctx.fillStyle = '#5a946c';
      pixelCircle(ctx, tx - 18 * sc, base - 186 * sc, 38 * sc, '#5a946c', 8, 0.5);
    }
    ctx.fillStyle = '#5a4a52';
    ctx.fillRect(Math.round(WORLD_WIDTH * 0.72), base - 190, 84, 310);
    for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(WORLD_WIDTH * 0.72) + 20 + i * 22, base - 210 + i * 4, 12, 20);
  } else if (theme.id === 'arctic') {
    // Frozen ruined keep and glacier spires.
    for (const fx of [0.22, 0.58, 0.84]) {
      const tx = WORLD_WIDTH * fx + Math.floor(rng() * 180);
      ctx.fillStyle = '#425a80';
      ctx.fillRect(tx, base - 210, 150, 330);
      for (let i = 0; i < 4; i++) ctx.fillRect(tx - 8 + i * 42, base - 240, 26, 40);
      ctx.fillStyle = '#8fb8de';
      ctx.fillRect(tx, base - 244, 150, 12);
      ctx.fillStyle = '#2d4263';
      for (let w = 0; w < 3; w++) ctx.fillRect(tx + 22 + w * 42, base - 170, 16, 34);
      ctx.fillStyle = '#bfe6ff';
      pixelCircle(ctx, tx + 75, base - 232, 22, '#bfe6ff', 4, 0.55);
    }
    for (let i = 0; i < 7; i++) {
      const sx = 100 + i * 470 + Math.floor(rng() * 140);
      ctx.fillStyle = '#7ea6cc';
      ctx.beginPath();
      ctx.moveTo(sx, base);
      ctx.lineTo(sx + 34, base - 140 - (i % 3) * 45);
      ctx.lineTo(sx + 76, base);
      ctx.closePath();
      ctx.fill();
    }
  } else if (theme.id === 'volcano') {
    // Jagged lava spires and distant smoking vents.
    for (let i = 0; i < 8; i++) {
      const sx = 120 + i * 410 + Math.floor(rng() * 150);
      const h = 120 + Math.floor(rng() * 150);
      ctx.fillStyle = '#2f1a25';
      ctx.beginPath();
      ctx.moveTo(sx - 46, base + 40);
      ctx.lineTo(sx, base - h);
      ctx.lineTo(sx + 54, base + 40);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff7a1a';
      ctx.fillRect(sx - 4, base - h + 30, 8, Math.round(h * 0.35));
    }
  } else if (theme.id === 'kitchen') {
    // Hanging utensil racks and shelves repeated across the kitchen wall.
    for (let rack = 0; rack < 4; rack++) {
      const rx = 90 + rack * 790 + Math.floor(rng() * 60);
      ctx.fillStyle = '#8a5a3a';
      ctx.fillRect(rx, 80, 330, 10);
      for (let i = 0; i < 5; i++) {
        const x = rx + 30 + i * 60 + Math.floor(rng() * 8);
        ctx.fillStyle = '#9c6e4a';
        ctx.fillRect(x, 90, 5, 38 + (i % 2) * 14);
        if (i % 2 === 0) pixelCircle(ctx, x + 2, 134 + (i % 2) * 14, 12, '#9c6e4a', 3);
        else ctx.fillRect(x - 5, 128, 16, 18);
      }
    }
    for (let shelf = 0; shelf < 3; shelf++) {
      const sx = 480 + shelf * 980 + Math.floor(rng() * 100);
      ctx.fillStyle = '#8a5a3a';
      ctx.fillRect(sx, 220, 170, 10);
      const jarCols = ['#ff9ec7', '#ffd23f', '#7bd8ff'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = jarCols[i];
        ctx.fillRect(sx + 14 + i * 46, 178, 34, 42);
        ctx.fillStyle = '#8a5a3a';
        ctx.fillRect(sx + 10 + i * 46, 171, 42, 9);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(sx + 18 + i * 46, 185, 7, 27);
      }
    }
    // Giant food landmark silhouettes on the counter horizon.
    const foodX = Math.round(WORLD_WIDTH * 0.72);
    ctx.fillStyle = '#c96a6a';
    ctx.fillRect(foodX, base - 130, 180, 90);
    ctx.fillStyle = '#ffd7e0';
    ctx.fillRect(foodX - 10, base - 160, 200, 38);
    ctx.fillStyle = '#e89cb4';
    ctx.fillRect(foodX + 24, base - 184, 132, 28);
    pixelCircle(ctx, foodX + 90, base - 198, 20, '#ff6b6b', 4);
  }
  ctx.restore();
}

function drawCloudsLayer(ctx: CanvasRenderingContext2D, theme: ThemeDef, seed: number): void {
  const rng = mulberry32((seed ^ 0xc10d5) >>> 0);
  const count = theme.id === 'volcano' ? 15 : 18;
  for (let i = 0; i < count; i++) {
    const cx = Math.floor(rng() * (WORLD_WIDTH + 200)) - 100;
    const cy = 54 + Math.floor(rng() * WORLD_HEIGHT * 0.24);
    const s = 0.8 + rng() * 1.2;
    if (theme.id === 'volcano') {
      // ash smoke plumes
      ctx.globalAlpha = 0.32 + rng() * 0.2;
      ctx.fillStyle = '#3a2438';
      ctx.fillRect(Math.round(cx - 54 * s), Math.round(cy), Math.round(108 * s), Math.round(16 * s));
      ctx.fillRect(Math.round(cx - 34 * s), Math.round(cy - 14 * s), Math.round(70 * s), Math.round(16 * s));
      ctx.fillRect(Math.round(cx - 14 * s), Math.round(cy - 26 * s), Math.round(38 * s), Math.round(14 * s));
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = '#ff7a3d';
      ctx.fillRect(Math.round(cx - 20 * s), Math.round(cy + 10 * s), Math.round(40 * s), Math.round(4 * s));
    } else {
      ctx.globalAlpha = theme.id === 'arctic' ? 0.28 + rng() * 0.16 : 0.55 + rng() * 0.25;
      ctx.fillStyle = theme.cloud;
      ctx.fillRect(Math.round(cx - 54 * s), Math.round(cy), Math.round(108 * s), Math.round(12 * s));
      ctx.fillRect(Math.round(cx - 34 * s), Math.round(cy - 10 * s), Math.round(66 * s), Math.round(12 * s));
      ctx.fillRect(Math.round(cx - 12 * s), Math.round(cy - 18 * s), Math.round(36 * s), Math.round(10 * s));
      ctx.fillRect(Math.round(cx + 22 * s), Math.round(cy - 6 * s), Math.round(28 * s), Math.round(8 * s));
      if (theme.id === 'garden' || theme.id === 'kitchen') {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha *= 0.45;
        ctx.fillRect(Math.round(cx - 26 * s), Math.round(cy - 8 * s), Math.round(30 * s), Math.round(4 * s));
      }
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Paints the far backdrop into `ctx` and the slowly drifting cloud layer into `cloudsCtx` (transparent canvas).
 */
export function paintBackground(ctx: CanvasRenderingContext2D, cloudsCtx: CanvasRenderingContext2D | null, theme: ThemeDef, seed: number, terrain: TerrainGrid): void {
  drawSky(ctx, theme, seed);
  drawSunOrMoon(ctx, theme, seed);
  drawEnvSilhouettes(ctx, theme, seed);

  if (theme.id === 'arctic') {
    drawMountainLayer(ctx, seed, WATER_Y - 255, 185, theme.hillsFar, 0.0012, 0x1111);
    drawHills(ctx, seed, WATER_Y - 190, 62, theme.hillsNear, 0.0022, 0x2222);
  } else if (theme.id === 'volcano') {
    drawMountainLayer(ctx, seed, WATER_Y - 245, 165, theme.hillsFar, 0.0014, 0x1111);
    drawHills(ctx, seed, WATER_Y - 185, 58, theme.hillsNear, 0.0024, 0x2222);
  } else if (theme.id === 'kitchen') {
    drawHills(ctx, seed, WATER_Y - 285, 46, theme.hillsFar, 0.0019, 0x1111);
    drawHills(ctx, seed, WATER_Y - 225, 44, theme.hillsNear, 0.0025, 0x2222);
  } else {
    drawHills(ctx, seed, WATER_Y - 320, 96, theme.hillsFar, 0.0014, 0x1111);
    drawHills(ctx, seed, WATER_Y - 230, 72, theme.hillsNear, 0.0023, 0x2222);
  }

  const decorations = computeDecorations(terrain, seed, theme.id);
  for (const d of decorations) drawDecoration(ctx, d, theme.id);

  // Soft horizon haze
  const hazeTop = WATER_Y - 390;
  const haze = ctx.createLinearGradient(0, hazeTop, 0, hazeTop + 290);
  haze.addColorStop(0, 'rgba(255,255,255,0)');
  haze.addColorStop(0.5, theme.id === 'volcano' ? 'rgba(255,120,60,0.10)' : theme.id === 'arctic' ? 'rgba(210,238,255,0.12)' : 'rgba(255,255,255,0.10)');
  haze.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, hazeTop, WORLD_WIDTH, 290);

  const bottom = ctx.createLinearGradient(0, WATER_Y - 50, 0, WORLD_HEIGHT);
  bottom.addColorStop(0, 'rgba(0,0,0,0)');
  bottom.addColorStop(1, theme.id === 'volcano' ? 'rgba(40,5,5,0.45)' : 'rgba(5,10,25,0.35)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, WATER_Y - 50, WORLD_WIDTH, WORLD_HEIGHT - WATER_Y + 50);

  if (cloudsCtx) {
    cloudsCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    drawCloudsLayer(cloudsCtx, theme, seed);
  }
}

export const CLOUD_DRIFT_SPEED: Record<string, number> = {
  garden: 26,
  junkyard: 16,
  arctic: 20,
  volcano: 34,
  kitchen: 18,
};
