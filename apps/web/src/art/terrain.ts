import { hash01, type CarveOp, type TerrainGrid } from '@pawpocalypse/shared';
import type { ThemeDef } from '@pawpocalypse/shared';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const cache = new Map<string, RGB>();
function rgb(hex: string): RGB {
  let c = cache.get(hex);
  if (!c) {
    c = hexToRgb(hex);
    cache.set(hex, c);
  }
  return c;
}

export function paintTerrain(ctx: CanvasRenderingContext2D, terrain: TerrainGrid, theme: ThemeDef): void {
  const W = terrain.width;
  const H = terrain.height;
  const img = ctx.createImageData(W, H);
  const data = img.data;

  const top = rgb(theme.terrainTop);
  const topDark = rgb(theme.terrainTopDark);
  const topLight = rgb(theme.terrainTopLight);
  const dirt = rgb(theme.dirt);
  const dirtDark = rgb(theme.dirtDark);
  const dirtLight = rgb(theme.dirtLight);
  const rock = rgb(theme.rock);
  const rimA = mix(topDark, dirtDark, 0.35);
  const rimB = mix(topDark, dirtDark, 0.75);
  const strata = mix(dirt, dirtDark, 0.22);
  const deep = mix(dirt, dirtDark, 0.35);

  for (let x = 0; x < W; x++) {
    let depth = 0;
    const colOffset = Math.floor(5 * Math.sin(x * 0.045));
    for (let y = 0; y < H; y++) {
      if (terrain.data[y * W + x] === 1) {
        depth++;
        const h = hash01(x, y, 9173);
        let c: RGB;
        if (depth <= 3) {
          c = h < 0.32 ? topLight : top;
        } else if (depth <= 5) {
          c = h < 0.2 ? top : mix(top, topDark, 0.45);
        } else if (depth <= 7) {
          c = topDark;
        } else if (depth <= 10) {
          c = depth <= 8 ? rimA : rimB;
        } else {
          const band = Math.floor((y + colOffset) / 26) & 1;
          c = band === 0 ? strata : dirt;
          if (h < 0.07) c = dirtLight;
          else if (h > 0.94) c = dirtDark;
          if (h > 0.991) c = rock;
          if (depth > 90 && h < 0.55) c = mix(c, deep, 0.55);
          else if (depth > 140 && h > 0.7) c = mix(c, dirtDark, 0.35);
        }
        const i = (y * W + x) * 4;
        data[i] = c[0];
        data[i + 1] = c[1];
        data[i + 2] = c[2];
        data[i + 3] = 255;
      } else {
        depth = 0;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function carveOnCanvas(ctx: CanvasRenderingContext2D, op: CarveOp): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(op.x + 0.5, op.y + 0.5, op.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
