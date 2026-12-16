import { CATS_PER_TEAM, WATER_Y, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { clamp, mulberry32, randRange, shuffle, valueNoise1D } from './rng';
import type { CarveOp, ThemeId, Vec2 } from './types';

export type TerrainProfile = 'hills' | 'islands' | 'floating';

export class TerrainGrid {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width: number, height: number, data?: Uint8Array) {
    this.width = width;
    this.height = height;
    this.data = data ?? new Uint8Array(width * height);
  }

  clone(): TerrainGrid {
    return new TerrainGrid(this.width, this.height, this.data.slice());
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(px: number, py: number): number {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return 0;
    return this.data[py * this.width + px];
  }

  isSolid(x: number, y: number): boolean {
    return this.get(Math.floor(x), Math.floor(y)) === 1;
  }

  set(px: number, py: number, solid: boolean): void {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    this.data[py * this.width + px] = solid ? 1 : 0;
  }

  fillRect(x0: number, y0: number, x1: number, y1: number, solid: boolean): void {
    const sx = Math.max(0, Math.floor(x0));
    const sy = Math.max(0, Math.floor(y0));
    const ex = Math.min(this.width, Math.floor(x1));
    const ey = Math.min(this.height, Math.floor(y1));
    for (let y = sy; y < ey; y++) {
      const row = y * this.width;
      for (let x = sx; x < ex; x++) {
        this.data[row + x] = solid ? 1 : 0;
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, solid: boolean): void {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) {
          this.data[y * this.width + x] = solid ? 1 : 0;
        }
      }
    }
  }
}

export interface GeneratedMap {
  terrain: TerrainGrid;
  seed: number;
  theme: ThemeId;
  profile: TerrainProfile;
}

interface Gap {
  x: number;
  half: number;
  depth: number;
}

export function generateTerrain(seed: number, _theme: ThemeId): TerrainGrid {
  return generateMap(seed, _theme).terrain;
}

export function generateMap(seed: number, theme: ThemeId): GeneratedMap {
  const W = WORLD_WIDTH;
  const H = WORLD_HEIGHT;
  const rng = mulberry32(seed ^ 0x51f15eed);
  const profileRoll = rng();
  const profile: TerrainProfile = profileRoll < 0.36 ? 'hills' : profileRoll < 0.74 ? 'islands' : 'floating';

  const gaps: Gap[] = [];
  if (profile === 'islands') {
    gaps.push({ x: 0.33 * W + randRange(rng, -14, 14), half: randRange(rng, 42, 52), depth: randRange(rng, 225, 260) });
    gaps.push({ x: 0.67 * W + randRange(rng, -14, 14), half: randRange(rng, 42, 52), depth: randRange(rng, 235, 270) });
  }

  const baseLevel = profile === 'floating' ? 532 : profile === 'islands' ? 486 : 472;
  const amp = profile === 'hills' ? 64 : profile === 'islands' ? 52 : 46;
  const seedB = seed ^ 0x5bd1e995;

  const surface = new Int16Array(W);
  for (let x = 0; x < W; x++) {
    let s =
      baseLevel +
      amp * valueNoise1D(seed, x * 0.0042) +
      18 * valueNoise1D(seedB, x * 0.011 + 31) +
      4 * valueNoise1D(seed ^ 0x27d4eb2f, x * 0.022 + 7);

    for (const gap of gaps) {
      const dx = Math.abs(x - gap.x);
      const q = clamp((gap.half * 1.6 - dx) / (gap.half * 0.6), 0, 1);
      const smooth = q * q * (3 - 2 * q);
      s += gap.depth * smooth;
    }

    s = clamp(s, 180, 700);
    surface[x] = Math.round(s);
  }

  const grid = new TerrainGrid(W, H, new Uint8Array(W * H));
  for (let x = 0; x < W; x++) {
    const top = surface[x];
    for (let y = top; y < H; y++) {
      grid.data[y * W + x] = 1;
    }
  }

  if (profile === 'floating') {
    const centers = shuffle(rng, [300, 640, 980]);
    const count = 2;
    for (let i = 0; i < count; i++) {
      const cx = centers[i] + randRange(rng, -36, 36);
      const cy = randRange(rng, 250, 330);
      const rx = randRange(rng, 62, 96);
      const ry = randRange(rng, 15, 25);
      grid.fillEllipse(cx, cy, rx, ry, true);
      // little dangling roots below the island
      grid.fillEllipse(cx - rx * 0.25, cy + ry + 5, 10, 8, true);
      grid.fillEllipse(cx + rx * 0.3, cy + ry + 8, 8, 6, true);
    }
  }

  return { terrain: grid, seed, theme, profile };
}

export function carveCircle(terrain: TerrainGrid, cx: number, cy: number, radius: number): CarveOp {
  const r = Math.max(0, radius);
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(terrain.width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(terrain.height - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const row = y * terrain.width;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        terrain.data[row + x] = 0;
      }
    }
  }
  return { x: cx, y: cy, r };
}

export function applyCarveOps(terrain: TerrainGrid, ops: CarveOp[]): void {
  for (const op of ops) {
    carveCircle(terrain, op.x, op.y, op.r);
  }
}

/**
 * Finds the top of the main ground (the solid run connected to the bottom of the map) at column x.
 * Floating islands are skipped. Returns -1 when the column is a gap / has no main ground.
 */
export function findMainSurfaceY(terrain: TerrainGrid, x: number): number {
  const px = Math.floor(x);
  if (px < 0 || px >= terrain.width) return -1;
  let y = 0;
  while (y < terrain.height) {
    if (terrain.get(px, y) === 1) {
      const runTop = y;
      let yy = y;
      while (yy + 1 < terrain.height && terrain.get(px, yy + 1) === 1) yy++;
      if (yy >= terrain.height - 1) return runTop;
      y = yy + 1;
      continue;
    }
    y++;
  }
  return -1;
}

export function surfaceSlope(terrain: TerrainGrid, x: number): number {
  const a = findMainSurfaceY(terrain, x - 3);
  const b = findMainSurfaceY(terrain, x + 3);
  if (a < 0 || b < 0) return 999;
  return Math.abs(a - b);
}

export interface SpawnSlot {
  x: number;
  y: number;
  facing: number;
}

export function computeSpawns(terrain: TerrainGrid, teamCount: number, _seed = 0): SpawnSlot[][] {
  const W = terrain.width;
  const teams = clamp(Math.floor(teamCount), 1, 4);
  const margin = 0.22 * W;
  const result: SpawnSlot[][] = [];
  const allPlaced: SpawnSlot[] = [];

  for (let t = 0; t < teams; t++) {
    const center = teams === 1 ? W / 2 : margin + (t * (W - margin * 2)) / (teams - 1);
    const facing = center < W / 2 ? 1 : -1;
    const slots = findTeamCluster(terrain, center, facing, allPlaced);
    result.push(slots);
    allPlaced.push(...slots);
  }
  return result;
}

function validSlot(terrain: TerrainGrid, x: number, facing: number): SpawnSlot | null {
  const W = terrain.width;
  if (x < 24 || x > W - 24) return null;
  const left = Math.floor(x - 8);
  const right = Math.floor(x + 8);
  let highestSurface = Infinity;
  let lowestSurface = -Infinity;
  for (let px = left; px <= right; px++) {
    const top = findMainSurfaceY(terrain, px);
    if (top < 60 || top > WATER_Y - 30) return null;
    if (top < highestSurface) highestSurface = top;
    if (top > lowestSurface) lowestSurface = top;
  }
  if (lowestSurface - highestSurface > 20) return null;
  if (catCollidesForSpawn(terrain, x, highestSurface)) return null;
  return { x, y: highestSurface, facing };
}

function farEnough(slots: SpawnSlot[], existing: SpawnSlot[], minGap: number): boolean {
  for (const s of slots) {
    for (const o of existing) {
      if (Math.abs(s.x - o.x) < minGap) return false;
    }
  }
  return true;
}

function findTeamCluster(terrain: TerrainGrid, center: number, facing: number, existing: SpawnSlot[]): SpawnSlot[] {
  const spacingOptions = [48, 42, 36, 30];
  const gapOptions = [28, 22];
  for (const gap of gapOptions) {
    for (const spacing of spacingOptions) {
      for (let d = 0; d <= 520; d += 6) {
        const anchors = d === 0 ? [center] : [center + d, center - d];
        for (const rawAnchor of anchors) {
          const anchor = Math.round(rawAnchor);
          const candidateXs = [anchor - spacing, anchor, anchor + spacing];
          const slots: SpawnSlot[] = [];
          let ok = true;
          for (const x of candidateXs) {
            const slot = validSlot(terrain, x, facing);
            if (!slot) {
              ok = false;
              break;
            }
            slots.push(slot);
          }
          if (!ok) continue;
          if (!farEnough(slots, existing, gap)) continue;
          // Also require the team itself to be roughly level (avoid spawns perched on disconnected pillars)
          return slots;
        }
      }
    }
  }

  // Last resort: place individually as close to center as possible.
  const slots: SpawnSlot[] = [];
  for (let k = 0; k < CATS_PER_TEAM; k++) {
    let placed: SpawnSlot | null = null;
    for (let d = 0; d <= 620 && !placed; d += 6) {
      const xs = d === 0 ? [center + (k - 1) * 36] : [center + (k - 1) * 36 + d, center + (k - 1) * 36 - d];
      for (const rawX of xs) {
        const x = Math.round(clamp(rawX, 24, terrain.width - 24));
        const slot = validSlot(terrain, x, facing);
        if (slot && !slots.some((s) => Math.abs(s.x - slot.x) < 20)) {
          placed = slot;
          break;
        }
      }
    }
    if (!placed) {
      placed = { x: Math.round(clamp(center + (k - 1) * 36, 24, terrain.width - 24)), y: 320, facing };
    }
    slots.push(placed);
  }
  // sort slots left to right for stable presentation
  slots.sort((a, b) => a.x - b.x);
  return slots;
}

function catCollidesForSpawn(terrain: TerrainGrid, x: number, y: number): boolean {
  const left = Math.floor(x - 8 + 0.001);
  const right = Math.floor(x + 8 - 0.001);
  const top = Math.floor(y - 24 + 0.001);
  const bottom = Math.floor(y - 0.001);
  for (let py = top; py <= bottom; py++) {
    for (let px = left; px <= right; px++) {
      if (terrain.get(px, py) === 1) return true;
    }
  }
  return false;
}

export interface TerrainDecoration {
  kind: 'tree' | 'cactus' | 'pine' | 'rock' | 'flower';
  x: number;
  y: number;
  scale: number;
  variant: number;
}

export function computeDecorations(terrain: TerrainGrid, seed: number, theme: ThemeId): TerrainDecoration[] {
  const rng = mulberry32(seed ^ 0x7ea5e5);
  const out: TerrainDecoration[] = [];
  const step = 64;
  for (let x = 40; x < terrain.width - 40; x += step) {
    const jitter = Math.floor(randRange(rng, -22, 22));
    const px = x + jitter;
    const top = findMainSurfaceY(terrain, px);
    if (top < 40 || top > WATER_Y - 24) continue;
    const roll = rng();
    const r = rng();
    if (roll < 0.34) {
      out.push({ kind: theme === 'desert' ? 'cactus' : theme === 'snow' ? 'pine' : 'tree', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 3) });
    } else if (roll < 0.6) {
      out.push({ kind: 'rock', x: px, y: top, scale: 0.7 + r * 0.6, variant: Math.floor(r * 4) });
    } else if (roll < 0.86 && theme !== 'snow') {
      out.push({ kind: 'flower', x: px, y: top, scale: 0.8 + r * 0.4, variant: Math.floor(r * 4) });
    }
  }
  return out;
}

export function nearestSurfacePoint(terrain: TerrainGrid, x: number, y: number): Vec2 {
  // Used by previews: returns first solid hit walking down from y, or the point itself if already solid.
  const px = clamp(Math.floor(x), 0, terrain.width - 1);
  let py = Math.max(0, Math.floor(y));
  while (py < terrain.height) {
    if (terrain.get(px, py) === 1) return { x: px, y: py };
    py++;
  }
  return { x: px, y: terrain.height - 1 };
}
