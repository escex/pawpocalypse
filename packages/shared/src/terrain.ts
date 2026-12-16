import { CATS_PER_TEAM, WATER_Y, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { clamp, hash01, mulberry32, randRange, shuffle, valueNoise1D } from './rng';
import { materialResistance } from './materials';
import type { CarveOp, CollapseRun, MaterialId, ThemeId, Vec2 } from './types';

export type TerrainProfile = 'hills' | 'islands' | 'floating' | 'terraces';

export class TerrainGrid {
  readonly width: number;
  readonly height: number;
  /** 1 = solid, 0 = air */
  readonly data: Uint8Array;
  /** Material id per pixel (0 = air) */
  readonly materials: Uint8Array;
  /** 1 = constructed pixel that collapses when disconnected from non-collapsible ground */
  readonly collapsible: Uint8Array;
  /** Designed main-ground surface y per column (or -1 for gaps); unaffected by caves/bridges/floats. */
  mainSurface?: Int16Array;

  constructor(width: number, height: number, data?: Uint8Array, materials?: Uint8Array, collapsible?: Uint8Array, mainSurface?: Int16Array) {
    this.width = width;
    this.height = height;
    this.data = data ?? new Uint8Array(width * height);
    this.materials = materials ?? new Uint8Array(width * height).fill(1);
    this.collapsible = collapsible ?? new Uint8Array(width * height);
    this.mainSurface = mainSurface;
  }

  clone(): TerrainGrid {
    return new TerrainGrid(this.width, this.height, this.data.slice(), this.materials.slice(), this.collapsible.slice(), this.mainSurface ? new Int16Array(this.mainSurface) : undefined);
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

  getMaterial(px: number, py: number): number {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return 0;
    return this.materials[py * this.width + px];
  }

  getMaterialAt(x: number, y: number): number {
    return this.getMaterial(Math.floor(x), Math.floor(y));
  }

  set(px: number, py: number, solid: boolean, material: number = 1, collapsible = false): void {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    const idx = py * this.width + px;
    this.data[idx] = solid ? 1 : 0;
    this.materials[idx] = solid ? material : 0;
    this.collapsible[idx] = solid && collapsible ? 1 : 0;
  }

  setMaterial(px: number, py: number, material: number, collapsible?: boolean): void {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    const idx = py * this.width + px;
    if (this.data[idx] === 1) {
      this.materials[idx] = material;
      if (collapsible !== undefined) this.collapsible[idx] = collapsible ? 1 : 0;
    }
  }

  fillRect(x0: number, y0: number, x1: number, y1: number, solid: boolean, material: number = 1, collapsible = false): void {
    const sx = Math.max(0, Math.floor(x0));
    const sy = Math.max(0, Math.floor(y0));
    const ex = Math.min(this.width, Math.floor(x1));
    const ey = Math.min(this.height, Math.floor(y1));
    for (let y = sy; y < ey; y++) {
      const row = y * this.width;
      for (let x = sx; x < ex; x++) {
        const idx = row + x;
        this.data[idx] = solid ? 1 : 0;
        this.materials[idx] = solid ? material : 0;
        this.collapsible[idx] = solid && collapsible ? 1 : 0;
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, solid: boolean, material: number = 1, collapsible = false): void {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) {
          const idx = y * this.width + x;
          this.data[idx] = solid ? 1 : 0;
          this.materials[idx] = solid ? material : 0;
          this.collapsible[idx] = solid && collapsible ? 1 : 0;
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

const SECTOR_COUNT = 32;

/**
 * Carves a crater. Default arguments reproduce V1's perfect circle in soft dirt.
 * Materials resist carving by `clamp(penetration / resistance, 0.12, 1.25)` and
 * `roughness` (0..~0.35) perturbs the radius deterministically per angular sector.
 */
export function carveCircle(terrain: TerrainGrid, cx: number, cy: number, radius: number, penetration = 1, roughness = 0): CarveOp {
  const r = Math.max(0, radius);
  const pen = penetration > 0 ? penetration : 1;
  const rough = clamp(roughness, 0, 0.4);
  const op: CarveOp = { x: cx, y: cy, r };
  if (pen !== 1) op.penetration = pen;
  if (rough !== 0) op.roughness = rough;
  if (r <= 0) return op;

  const factors = new Float32Array(SECTOR_COUNT);
  if (rough > 0) {
    const cxI = Math.round(cx);
    const cyI = Math.round(cy);
    for (let i = 0; i < SECTOR_COUNT; i++) {
      factors[i] = Math.max(0.4, 1 + rough * (hash01(i, cxI + 31, cyI + 101) * 2 - 1));
    }
  } else {
    factors.fill(1);
  }
  // Ice/wood can scale up to 1.25; use max material range for generous bounds.
  const maxScale = clamp(pen / 0.62, 0.12, 1.25);
  const maxR = r * maxScale * (1 + rough);
  const maxR2 = maxR * maxR;
  const x0 = Math.max(0, Math.floor(cx - maxR));
  const x1 = Math.min(terrain.width - 1, Math.ceil(cx + maxR));
  const y0 = Math.max(0, Math.floor(cy - maxR));
  const y1 = Math.min(terrain.height - 1, Math.ceil(cy + maxR));
  const W = terrain.width;
  const data = terrain.data;
  const mats = terrain.materials;
  const coll = terrain.collapsible;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const idx = row + x;
      if (data[idx] !== 1) continue;
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxR2) continue;
      const mat = mats[idx];
      const scale = clamp(pen / materialResistance(mat), 0.12, 1.25);
      let eff: number;
      if (rough > 0) {
        let ang = Math.atan2(dy, dx);
        if (ang < 0) ang += Math.PI * 2;
        const sector = Math.min(SECTOR_COUNT - 1, Math.floor((ang / (Math.PI * 2)) * SECTOR_COUNT));
        eff = r * scale * factors[sector];
      } else {
        eff = r * scale;
      }
      if (d2 <= eff * eff) {
        data[idx] = 0;
        mats[idx] = 0;
        coll[idx] = 0;
      }
    }
  }
  return op;
}

export function applyCarveOps(terrain: TerrainGrid, ops: CarveOp[]): void {
  for (const op of ops) {
    carveCircle(terrain, op.x, op.y, op.r, op.penetration ?? 1, op.roughness ?? 0);
  }
}

/**
 * Removes built structures (collapsible pixels) that lost every connection to non-collapsible ground.
 * Returns the removed pixels as compressed horizontal runs (for deterministic client replay / reconnect).
 */
export function collapseUnsupported(terrain: TerrainGrid): CollapseRun[] {
  const W = terrain.width;
  const H = terrain.height;
  const visited = new Uint8Array(W * H);
  const toRemove: number[] = [];
  const queue: number[] = [];
  const component: number[] = [];

  for (let sy = 0; sy < H; sy++) {
    for (let sx = 0; sx < W; sx++) {
      const startIdx = sy * W + sx;
      if (visited[startIdx] || terrain.data[startIdx] !== 1 || terrain.collapsible[startIdx] !== 1) continue;
      // BFS the collapsible component
      component.length = 0;
      queue.length = 0;
      queue.push(startIdx);
      visited[startIdx] = 1;
      let anchored = false;
      let qh = 0;
      while (qh < queue.length) {
        const idx = queue[qh++];
        component.push(idx);
        const x = idx % W;
        const y = (idx / W) | 0;
        const neighbors = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nidx = ny * W + nx;
          if (terrain.data[nidx] !== 1) continue;
          if (terrain.collapsible[nidx] === 0) {
            anchored = true;
            continue;
          }
          if (!visited[nidx]) {
            visited[nidx] = 1;
            queue.push(nidx);
          }
        }
        if (y >= H - 1 || x <= 0 || x >= W - 1) anchored = true;
      }
      if (!anchored) {
        for (const idx of component) toRemove.push(idx);
      }
    }
  }
  if (toRemove.length === 0) return [];

  // Remove pixels and build horizontal runs per row.
  const rows = new Map<number, number[]>();
  for (const idx of toRemove) {
    terrain.data[idx] = 0;
    terrain.materials[idx] = 0;
    terrain.collapsible[idx] = 0;
    const y = (idx / W) | 0;
    const x = idx % W;
    let arr = rows.get(y);
    if (!arr) {
      arr = [];
      rows.set(y, arr);
    }
    arr.push(x);
  }
  const runs: CollapseRun[] = [];
  const ys = Array.from(rows.keys()).sort((a, b) => a - b);
  for (const y of ys) {
    const xs = rows.get(y)!.sort((a, b) => a - b);
    let start = xs[0];
    let prev = xs[0];
    for (let i = 1; i < xs.length; i++) {
      const x = xs[i];
      if (x === prev + 1) {
        prev = x;
      } else {
        runs.push({ x0: start, x1: prev, y });
        start = x;
        prev = x;
      }
    }
    runs.push({ x0: start, x1: prev, y });
  }
  runs.sort((a, b) => (a.y - b.y) || (a.x0 - b.x0));
  return runs;
}

export function applyCollapseRuns(terrain: TerrainGrid, runs: CollapseRun[]): void {
  const W = terrain.width;
  for (const run of runs) {
    if (run.y < 0 || run.y >= terrain.height) continue;
    const x0 = Math.max(0, run.x0);
    const x1 = Math.min(W - 1, run.x1);
    for (let x = x0; x <= x1; x++) {
      const idx = run.y * W + x;
      terrain.data[idx] = 0;
      terrain.materials[idx] = 0;
      terrain.collapsible[idx] = 0;
    }
  }
}

/** Generic top-down scan for the first solid run connected to the bottom of the map. */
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

/** Designed main-ground surface (or -1 for gaps); falls back to mask scanning for ad-hoc terrain. */
export function terrainSurfaceY(terrain: TerrainGrid, x: number): number {
  const px = Math.floor(x);
  if (px < 0 || px >= terrain.width) return -1;
  if (terrain.mainSurface) return terrain.mainSurface[px];
  return findMainSurfaceY(terrain, px);
}

export function surfaceSlope(terrain: TerrainGrid, x: number): number {
  const a = terrainSurfaceY(terrain, x - 3);
  const b = terrainSurfaceY(terrain, x + 3);
  if (a < 0 || b < 0) return 999;
  return Math.abs(a - b);
}

// ---------------------------------------------------------------------------
// Environment generation
// ---------------------------------------------------------------------------

interface EnvConfig {
  base: number;
  amp: number;
  profiles: TerrainProfile[];
  gapCount: number;
  gapDepth: [number, number];
  quantize: number;
  bridgePlan: Array<'none' | 'wood' | 'metal' | 'ice' | 'rock'>;
  layerTop: MaterialId;
  layerSecond: MaterialId;
  layerThird: MaterialId;
  layerDeep: MaterialId;
  topDepth: number;
  secondDepth: number;
  thirdDepth: number;
  floats: Array<{ material: MaterialId; count: number }>;
  tunnel: boolean;
  cone: boolean;
}

const ENV_CONFIG: Record<ThemeId, EnvConfig> = {
  garden: {
    base: 470,
    amp: 66,
    profiles: ['hills'],
    gapCount: 0,
    gapDepth: [0, 0],
    quantize: 0,
    bridgePlan: [],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 8,
    secondDepth: 62,
    thirdDepth: 128,
    floats: [],
    tunnel: true,
    cone: false,
  },
  junkyard: {
    base: 486,
    amp: 48,
    profiles: ['islands'],
    gapCount: 2,
    gapDepth: [235, 270],
    quantize: 12,
    bridgePlan: ['metal', 'none'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 6,
    layerDeep: 3,
    topDepth: 7,
    secondDepth: 54,
    thirdDepth: 112,
    floats: [],
    tunnel: true,
    cone: false,
  },
  arctic: {
    base: 478,
    amp: 58,
    profiles: ['hills'],
    gapCount: 2,
    gapDepth: [240, 275],
    quantize: 0,
    bridgePlan: ['ice', 'ice'],
    layerTop: 4,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 11,
    secondDepth: 48,
    thirdDepth: 120,
    floats: [{ material: 4, count: 2 }],
    tunnel: true,
    cone: false,
  },
  volcano: {
    base: 492,
    amp: 56,
    profiles: ['islands'],
    gapCount: 2,
    gapDepth: [245, 280],
    quantize: 0,
    bridgePlan: ['rock', 'none'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 7,
    secondDepth: 38,
    thirdDepth: 78,
    floats: [{ material: 3, count: 1 }],
    tunnel: true,
    cone: true,
  },
  kitchen: {
    base: 476,
    amp: 44,
    profiles: ['terraces'],
    gapCount: 2,
    gapDepth: [240, 275],
    quantize: 12,
    bridgePlan: ['wood', 'wood'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 8,
    secondDepth: 58,
    thirdDepth: 118,
    floats: [],
    tunnel: false,
    cone: false,
  },
};

export function generateTerrain(seed: number, theme: ThemeId): TerrainGrid {
  return generateMap(seed, theme).terrain;
}

export function generateMap(seed: number, theme: ThemeId): GeneratedMap {
  const W = WORLD_WIDTH;
  const H = WORLD_HEIGHT;
  const cfg = ENV_CONFIG[theme] ?? ENV_CONFIG.garden;
  const rng = mulberry32(seed ^ 0x51f15eed);
  const profile: TerrainProfile = cfg.profiles[Math.floor(rng() * cfg.profiles.length)];

  const gaps: Gap[] = [];
  if (cfg.gapCount === 2) {
    gaps.push({ x: 0.33 * W + randRange(rng, -6, 6), half: randRange(rng, 40, 46), depth: randRange(rng, cfg.gapDepth[0], cfg.gapDepth[1]) });
    gaps.push({ x: 0.67 * W + randRange(rng, -6, 6), half: randRange(rng, 40, 46), depth: randRange(rng, cfg.gapDepth[0], cfg.gapDepth[1]) });
  }
  // Garden: a non-lethal central valley spanned by the wooden root bridge.
  if (theme === 'garden') {
    gaps.push({ x: 0.5 * W + randRange(rng, -16, 16), half: 50, depth: 90 });
  }

  const seedB = (seed ^ 0x5bd1e995) >>> 0;
  const surface = new Int16Array(W);
  for (let x = 0; x < W; x++) {
    let s =
      cfg.base +
      cfg.amp * valueNoise1D(seed, x * 0.0042) +
      18 * valueNoise1D(seedB, x * 0.011 + 31) +
      4 * valueNoise1D(seed ^ 0x27d4eb2f, x * 0.022 + 7);
    for (const gap of gaps) {
      const dx = Math.abs(x - gap.x);
      const q = clamp((gap.half * 1.6 - dx) / (gap.half * 0.6), 0, 1);
      const smooth = q * q * (3 - 2 * q);
      s += gap.depth * smooth;
    }
    if (cfg.cone) {
      const cx = W * 0.5 + valueNoise1D(seed ^ 0x77aa, 3) * 30;
      const cone = 54 * Math.exp(-Math.pow((x - cx) / 260, 2));
      s -= cone;
    }
    s = clamp(s, 132, 700);
    if (cfg.quantize > 0) {
      const q = cfg.quantize;
      s = Math.round(s / q) * q;
      // Smooth terraces slightly so cliffs remain jumpable
      s = clamp(s, 132, 700);
    }
    surface[x] = Math.round(s);
  }

  // Gentle smoothing for non-quantized envs near quantized cliffs edges to avoid 1px spikes
  if (cfg.quantize > 0) {
    for (let pass = 0; pass < 1; pass++) {
      const copy = new Int16Array(surface);
      for (let x = 1; x < W - 1; x++) {
        // keep hard plateau edges; no smoothing needed
      }
      void copy;
    }
  }

  const grid = new TerrainGrid(W, H, new Uint8Array(W * H), new Uint8Array(W * H), new Uint8Array(W * H));
  grid.data.fill(0);
  grid.materials.fill(0);
  grid.collapsible.fill(0);

  // Fill base ground
  for (let x = 0; x < W; x++) {
    const top = surface[x];
    const rowTop = top * W;
    for (let y = top; y < H; y++) grid.data[y * W + x] = 1;
    void rowTop;
  }

  // Material layering based on depth below the base surface
  for (let x = 0; x < W; x++) {
    const top = surface[x];
    for (let y = top; y < H; y++) {
      const depth = y - top + 1;
      const idx = y * W + x;
      let mat: number;
      if (depth <= cfg.topDepth) mat = cfg.layerTop;
      else if (depth <= cfg.secondDepth) mat = cfg.layerSecond;
      else if (depth <= cfg.thirdDepth) mat = cfg.layerThird;
      else mat = cfg.layerDeep;
      // Rock pockets / strata variation
      const h = hash01(x, y, seed ^ 0x3c6ef372);
      if (depth > 26 && depth <= cfg.secondDepth + 12 && h > 0.86) mat = 3;
      if (theme === 'volcano' && depth > 12 && h > 0.8) mat = 3;
      if (theme === 'junkyard' && depth > 20 && h > 0.93) mat = 6;
      if (theme === 'kitchen' && depth > 30 && h > 0.9) mat = 4;
      grid.materials[idx] = mat;
    }
  }

  const surfaceAt = (x: number): number => surface[clamp(Math.floor(x), 0, W - 1)];

  // ---- Caves / tunnels through hills ----
  if (cfg.tunnel) {
    carveHillTunnel(grid, surface, rng, theme);
  }

  // ---- Collapsible bridges over gaps / valleys ----
  const addBridges = (): void => {
    // Garden root bridge across the central valley
    if (theme === 'garden' && gaps.length > 0) {
      const g = gaps[0];
      addBridge(grid, surface, g.x - g.half * 1.6 - 4, g.x + g.half * 1.6 + 4, 12, 5, 14);
    }
    if (cfg.bridgePlan.length > 0 && gaps.length >= 2) {
      gaps.slice(0, 2).forEach((g, i) => {
        const plan = cfg.bridgePlan[i];
        if (plan === 'none') return;
        const material = plan === 'wood' ? 5 : plan === 'metal' ? 6 : plan === 'ice' ? 4 : 3;
        const thickness = plan === 'metal' ? 9 : plan === 'rock' ? 12 : 10;
        const arch = plan === 'wood' ? 10 : plan === 'rock' ? 16 : 8;
        addBridge(grid, surface, g.x - g.half * 1.6 - 4, g.x + g.half * 1.6 + 4, thickness, material, arch);
      });
    }
  };
  addBridges();

  // ---- Small anchored platforms (collapsible) cantilevered over gaps/valleys ----
  const addBankPlatforms = (): void => {
    const gapCenters: Array<{ leftAnchor: number; rightAnchor: number }> = [];
    if (theme === 'garden' && gaps.length > 0) {
      const g = gaps[0];
      gapCenters.push({ rightAnchor: g.x + g.half * 1.6 + 8, leftAnchor: g.x - g.half * 1.6 - 8 });
    }
    if (cfg.gapCount === 2 && gaps.length >= 2) {
      gaps.slice(0, 2).forEach((g) => {
        gapCenters.push({ rightAnchor: g.x + g.half * 1.6 + 8, leftAnchor: g.x - g.half * 1.6 - 8 });
      });
    }
    if (gapCenters.length === 0) return;
    const matFor = (): number => (theme === 'junkyard' ? 6 : theme === 'arctic' ? 4 : theme === 'kitchen' ? 5 : theme === 'volcano' ? 3 : 5);
    // Platform over the first gap, anchored to its right bank extending left (or left bank extending right on garden).
    const first = gapCenters[0];
    addBankPlatform(grid, surface, Math.round(first.rightAnchor), -1, matFor(), 58, 42);
    if (gapCenters.length > 1) {
      const second = gapCenters[1];
      addBankPlatform(grid, surface, Math.round(second.leftAnchor), 1, matFor(), 58, 42);
    }
  };
  addBankPlatforms();

  // ---- Floating islands (stable, not collapsible) ----
  if (cfg.floats.length > 0) {
    const centers = shuffle(rng, [330, 640, 950]);
    let count = 0;
    for (const f of cfg.floats) {
      for (let i = 0; i < f.count; i++) {
        const cx = centers[count % centers.length] + randRange(rng, -36, 36);
        const cy = randRange(rng, 236, 312);
        const rx = randRange(rng, 58, 88);
        const ry = randRange(rng, 14, 20);
        grid.fillEllipse(cx, cy, rx, ry, true, f.material, false);
        grid.fillEllipse(cx - rx * 0.28, cy + ry + 4, 8, 6, true, f.material, false);
        grid.fillEllipse(cx + rx * 0.32, cy + ry + 6, 7, 5, true, f.material, false);
        count++;
      }
    }
  }

  // Design surface for spawns/decorations (gaps marked invalid when submerged)
  const mainSurface = new Int16Array(W);
  for (let x = 0; x < W; x++) {
    mainSurface[x] = surface[x] <= WATER_Y - 26 ? surface[x] : -1;
  }
  grid.mainSurface = mainSurface;

  return { terrain: grid, seed, theme, profile };
}

function carveAirEllipse(terrain: TerrainGrid, cx: number, cy: number, rx: number, ry: number): void {
  const W = terrain.width;
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(terrain.height - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        const idx = y * W + x;
        terrain.data[idx] = 0;
        terrain.materials[idx] = 0;
        terrain.collapsible[idx] = 0;
      }
    }
  }
}

function carveAirCircle(terrain: TerrainGrid, cx: number, cy: number, r: number): void {
  const W = terrain.width;
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(terrain.height - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        const idx = y * W + x;
        terrain.data[idx] = 0;
        terrain.materials[idx] = 0;
        terrain.collapsible[idx] = 0;
      }
    }
  }
}

function carveHillTunnel(terrain: TerrainGrid, surface: Int16Array, rng: ReturnType<typeof mulberry32>, theme: ThemeId): void {
  const W = terrain.width;
  const radius = theme === 'arctic' ? 17 : theme === 'volcano' ? 19 : 17;
  // Tunnel mouths stay in the map-edge safe zones, clear of every possible spawn cluster band.
  const candidates = shuffle(rng, [98, 1182]);
  let carvedTunnel = false;
  for (const cx of candidates) {
    const x0 = Math.round(cx - 78);
    const x1 = Math.round(cx + 78);
    if (x0 < 12 || x1 > W - 12) continue;
    let peak = 9999;
    for (let x = x0; x <= x1; x++) peak = Math.min(peak, surface[x]);
    const avgSide = (surface[x0] + surface[x1]) / 2;
    if (avgSide - peak < 34) continue;
    const y0 = surface[x0] + 6;
    const y1 = surface[x1] + 6;
    const yMid = peak + radius + 22;
    let blocked = false;
    for (let x = x0; x <= x1; x += 6) {
      const t = (x - x0) / (x1 - x0);
      const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yMid + t * t * y1;
      if (x > x0 + 24 && x < x1 - 24 && y - radius < peak + 8) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (let x = x0; x <= x1; x += 3) {
      const t = (x - x0) / (x1 - x0);
      const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yMid + t * t * y1;
      carveAirCircle(terrain, x, y, radius);
    }
    carveAirCircle(terrain, x0, y0, radius + 3);
    carveAirCircle(terrain, x1, y1, radius + 3);
    carvedTunnel = true;
    break;
  }
  void carvedTunnel;

  // Enclosed underground cave pockets (never touch the designed surface or spawn pads).
  const pockets = shuffle(rng, [360, 640, 920]);
  let placed = 0;
  for (const cx of pockets) {
    if (placed >= 2) break;
    const top = surface[cx];
    if (top > 600) continue;
    const cy = top + 72;
    const rx = 42 + randRange(rng, 0, 14);
    const ry = 15 + randRange(rng, 0, 5);
    if (cy - ry < top + 30) continue;
    if (terrain.get(cx, cy) !== 1 || terrain.get(cx, top + 28) !== 1) continue;
    carveAirEllipse(terrain, cx, cy, rx, ry);
    placed++;
  }
}

function addBridge(terrain: TerrainGrid, surface: Int16Array, x0: number, x1: number, thickness: number, material: number, archHeight: number): void {
  const W = terrain.width;
  const sx0 = Math.round(clamp(x0, 20, W - 21));
  const sx1 = Math.round(clamp(x1, 20, W - 21));
  if (sx1 - sx0 < 30) return;
  const yLeft = surface[sx0];
  const yRight = surface[sx1];
  const baseY = Math.min(yLeft, yRight) - 3;
  for (let x = sx0; x <= sx1; x++) {
    const t = (x - sx0) / (sx1 - sx0);
    const arch = archHeight * Math.sin(Math.PI * t);
    const yTop = Math.round(baseY - arch);
    for (let dy = 0; dy < thickness; dy++) {
      const py = yTop + dy;
      if (py < 0 || py >= terrain.height - 1) continue;
      terrain.set(x, py, true, material, true);
    }
  }
}

function addBankPlatform(terrain: TerrainGrid, surface: Int16Array, anchorX: number, dir: -1 | 1, material: number, width: number, lift: number): void {
  const W = terrain.width;
  const ax = Math.round(clamp(anchorX, 16, W - 17));
  const surf = surface[ax];
  if (surf >= 660 || surf < 140) return;
  const baseY = surf - lift;
  if (baseY < 60) return;
  const sx0 = dir === -1 ? Math.max(4, ax - width) : ax;
  const sx1 = dir === -1 ? ax : Math.min(W - 5, ax + width);
  for (let x = sx0; x <= sx1; x++) {
    for (let dy = 0; dy < 8; dy++) {
      terrain.set(x, baseY + dy, true, material, true);
    }
  }
  // Support post at the anchored end drops until it meets existing (non-collapsible) terrain.
  const postX0 = dir === -1 ? ax - 5 : ax;
  for (let x = postX0; x < postX0 + 6; x++) {
    for (let y = baseY + 8; y < terrain.height - 1; y++) {
      if (terrain.get(x, y) === 1) break;
      terrain.set(x, y, true, material, true);
    }
  }
}

// ---------------------------------------------------------------------------
// Spawns & decorations
// ---------------------------------------------------------------------------

export interface SpawnSlot {
  x: number;
  y: number;
  facing: number;
}

function footprintBlocked(terrain: TerrainGrid, x: number, y: number): boolean {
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

export function computeSpawns(terrain: TerrainGrid, teamCount: number, _seed = 0): SpawnSlot[][] {
  const W = terrain.width;
  const teams = clamp(Math.floor(teamCount), 1, 4);
  const centerTable: Record<number, number[]> = {
    1: [W / 2],
    2: [272, 1008],
    3: [272, 640, 1008],
    4: [272, 577, 703, 1008],
  };
  const centers = centerTable[teams] ?? centerTable[2];
  const result: SpawnSlot[][] = [];
  const allPlaced: SpawnSlot[] = [];

  for (let t = 0; t < teams; t++) {
    const center = centers[t];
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
  const left = Math.floor(x - 8 + 0.001);
  const right = Math.floor(x + 8 - 0.001);
  let highestSurface = Infinity;
  let lowestSurface = -Infinity;
  for (let px = left; px <= right; px++) {
    const top = terrainSurfaceY(terrain, px);
    if (top < 60 || top > WATER_Y - 34) return null;
    if (terrain.get(px, top) !== 1) return null;
    if (top < highestSurface) highestSurface = top;
    if (top > lowestSurface) lowestSurface = top;
  }
  if (lowestSurface - highestSurface > 22) return null;
  if (footprintBlocked(terrain, x, highestSurface)) return null;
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
  slots.sort((a, b) => a.x - b.x);
  return slots;
}

export interface TerrainDecoration {
  kind: 'tree' | 'cactus' | 'pine' | 'rock' | 'flower' | 'root' | 'scrap' | 'lavaRock' | 'utensil';
  x: number;
  y: number;
  scale: number;
  variant: number;
}

export function computeDecorations(terrain: TerrainGrid, seed: number, theme: ThemeId): TerrainDecoration[] {
  const rng = mulberry32((seed ^ 0x7ea5e5) >>> 0);
  const out: TerrainDecoration[] = [];
  const step = 62;
  for (let x = 40; x < terrain.width - 40; x += step) {
    const jitter = Math.floor(randRange(rng, -20, 20));
    const px = x + jitter;
    const top = terrainSurfaceY(terrain, px);
    if (top < 40 || top > WATER_Y - 24) continue;
    // Do not bury decorations inside overhead structures
    if (terrain.isSolid(px, top - 2)) continue;
    const roll = rng();
    const r = rng();
    if (theme === 'garden') {
      if (roll < 0.36) out.push({ kind: 'tree', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 3) });
      else if (roll < 0.56) out.push({ kind: 'rock', x: px, y: top, scale: 0.7 + r * 0.6, variant: Math.floor(r * 4) });
      else if (roll < 0.86) out.push({ kind: 'flower', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 4) });
    } else if (theme === 'junkyard') {
      if (roll < 0.32) out.push({ kind: 'scrap', x: px, y: top, scale: 0.8 + r * 0.6, variant: Math.floor(r * 4) });
      else if (roll < 0.58) out.push({ kind: 'rock', x: px, y: top, scale: 0.7 + r * 0.6, variant: Math.floor(r * 4) });
      else if (roll < 0.74) out.push({ kind: 'cactus', x: px, y: top, scale: 0.6 + r * 0.3, variant: 99 });
    } else if (theme === 'arctic') {
      if (roll < 0.46) out.push({ kind: 'pine', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 3) });
      else if (roll < 0.7) out.push({ kind: 'rock', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 4) });
    } else if (theme === 'volcano') {
      if (roll < 0.4) out.push({ kind: 'lavaRock', x: px, y: top, scale: 0.8 + r * 0.6, variant: Math.floor(r * 4) });
      else if (roll < 0.58) out.push({ kind: 'root', x: px, y: top, scale: 0.7 + r * 0.5, variant: Math.floor(r * 3) });
    } else if (theme === 'kitchen') {
      if (roll < 0.32) out.push({ kind: 'utensil', x: px, y: top, scale: 0.8 + r * 0.5, variant: Math.floor(r * 4) });
      else if (roll < 0.56) out.push({ kind: 'flower', x: px, y: top, scale: 0.9 + r * 0.6, variant: Math.floor(r * 4) });
      else if (roll < 0.72) out.push({ kind: 'rock', x: px, y: top, scale: 0.6 + r * 0.4, variant: Math.floor(r * 4) });
    }
  }
  return out;
}

export function nearestSurfacePoint(terrain: TerrainGrid, x: number, y: number): Vec2 {
  const px = clamp(Math.floor(x), 0, terrain.width - 1);
  let py = Math.max(0, Math.floor(y));
  while (py < terrain.height) {
    if (terrain.get(px, py) === 1) return { x: px, y: py };
    py++;
  }
  return { x: px, y: terrain.height - 1 };
}
