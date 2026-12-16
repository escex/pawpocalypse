import { hash01, type CarveOp, type TerrainGrid, type ThemeDef } from '@pawpocalypse/shared';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

interface MatRgb {
  base: RGB;
  dark: RGB;
  light: RGB;
}

interface PaintPalette {
  top: RGB;
  topDark: RGB;
  topLight: RGB;
  mats: Record<number, MatRgb>;
  fallback: MatRgb;
}

const paletteCache = new Map<string, PaintPalette>();

function buildPalette(theme: ThemeDef): PaintPalette {
  const key = theme.id;
  const cached = paletteCache.get(key);
  if (cached) return cached;
  const mats: Record<number, MatRgb> = {};
  for (const k of Object.keys(theme.materials)) {
    const p = theme.materials[Number(k)];
    mats[Number(k)] = { base: hexToRgb(p.base), dark: hexToRgb(p.dark), light: hexToRgb(p.light) };
  }
  const fallback: MatRgb = { base: hexToRgb(theme.dirt), dark: hexToRgb(theme.dirtDark), light: hexToRgb(theme.dirtLight) };
  const palette: PaintPalette = {
    top: hexToRgb(theme.terrainTop),
    topDark: hexToRgb(theme.terrainTopDark),
    topLight: hexToRgb(theme.terrainTopLight),
    mats,
    fallback,
  };
  paletteCache.set(key, palette);
  return palette;
}

function pixelColor(pal: PaintPalette, material: number, depth: number, h: number, x: number, y: number): RGB {
  if (depth <= 3) {
    const c = h < 0.3 ? pal.topLight : pal.top;
    return h > 0.93 ? pal.topDark : c;
  }
  if (depth <= 5) return h < 0.18 ? pal.top : mix(pal.top, pal.topDark, 0.35);
  if (depth <= 7) return pal.topDark;
  const m = pal.mats[material] ?? pal.fallback;
  if (depth <= 10) return mix(pal.topDark, m.dark, (depth - 7) / 3);

  let c: RGB;
  const colOffset = Math.floor(4 * Math.sin(x * 0.041));
  if (material === 5) {
    // wood: plank bands and grain
    const plank = (y + colOffset) % 9;
    c = plank === 0 ? m.dark : m.base;
    if (h < 0.1) c = m.light;
    else if (h > 0.9) c = m.dark;
    if ((x + (y % 3) * 3) % 14 === 0) c = m.dark;
  } else if (material === 6) {
    // metal: panels + rivets
    const band = (y + colOffset) % 12;
    c = band === 0 ? m.dark : m.base;
    if ((x + y * 2) % 16 === 0) c = m.light;
    if (h < 0.06) c = m.light;
    else if (h > 0.92) c = m.dark;
  } else if (material === 4) {
    // ice: glossy crystalline
    c = h < 0.14 ? m.light : h > 0.9 ? m.dark : m.base;
    if ((x + y) % 11 === 0 && h < 0.45) c = m.light;
    if (h > 0.985) c = [255, 255, 255];
  } else if (material === 3) {
    // rock: cracks and strata
    const band = Math.floor((y + colOffset) / 18) & 1;
    c = mix(m.base, m.dark, band ? 0.35 : 0.1);
    if (h < 0.06) c = m.light;
    else if (h > 0.9) c = m.dark;
    if (h > 0.992) c = m.light;
  } else {
    // dirt / dense earth
    c = h < 0.07 ? m.light : h > 0.94 ? m.dark : m.base;
    if ((y + colOffset) % 26 < 2 && (material === 2 || depth > 28)) c = mix(c, m.dark, 0.25);
    if (depth > 110 && h > 0.55) c = mix(c, m.dark, 0.3);
  }
  // darken slightly with depth for shading
  if (depth > 40 && h < 0.25) c = mix(c, m.dark, 0.18);
  return c;
}

function paintColumns(
  ctx: CanvasRenderingContext2D,
  terrain: TerrainGrid,
  pal: PaintPalette,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const w = x1 - x0;
  const hgt = y1 - y0;
  if (w <= 0 || hgt <= 0) return;
  const img = ctx.createImageData(w, hgt);
  const data = img.data;
  const W = terrain.width;
  for (let x = x0; x < x1; x++) {
    // depth of solid run at y0 for this column
    let depth = 0;
    for (let y = 0; y < y0; y++) {
      depth = terrain.data[y * W + x] === 1 ? depth + 1 : 0;
    }
    for (let y = y0; y < y1; y++) {
      const solid = terrain.data[y * W + x] === 1;
      if (!solid) {
        depth = 0;
        continue;
      }
      depth++;
      const mat = terrain.materials[y * W + x];
      const h = hash01(x, y, 9173);
      const c = pixelColor(pal, mat, depth, h, x, y);
      const i = ((y - y0) * w + (x - x0)) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, x0, y0);
}

export function paintTerrain(ctx: CanvasRenderingContext2D, terrain: TerrainGrid, theme: ThemeDef): void {
  const pal = buildPalette(theme);
  paintColumns(ctx, terrain, pal, 0, 0, terrain.width, terrain.height);
}

/** Repaints only a rectangular region (used after carves/collapses) so materials & crater shapes stay pixel-accurate. */
export function paintTerrainRegion(ctx: CanvasRenderingContext2D, terrain: TerrainGrid, theme: ThemeDef, x0: number, y0: number, x1: number, y1: number): void {
  const cx0 = Math.max(0, Math.floor(x0));
  const cy0 = Math.max(0, Math.floor(y0));
  const cx1 = Math.min(terrain.width, Math.ceil(x1));
  const cy1 = Math.min(terrain.height, Math.ceil(y1));
  if (cx1 <= cx0 || cy1 <= cy0) return;
  const pal = buildPalette(theme);
  paintColumns(ctx, terrain, pal, cx0, cy0, cx1, cy1);
}

/** Legacy helper kept for compatibility; crater rendering now repaints from the material-aware mask. */
export function carveOnCanvas(ctx: CanvasRenderingContext2D, op: CarveOp): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(op.x + 0.5, op.y + 0.5, op.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
