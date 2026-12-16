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
  mountainHeight: [number, number];
  platforms: number;
}

const ENV_CONFIG: Record<ThemeId, EnvConfig> = {
  garden: {
    base: 760,
    amp: 78,
    profiles: ['hills'],
    gapCount: 2,
    gapDepth: [195, 285],
    quantize: 0,
    bridgePlan: ['wood', 'none'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 9,
    secondDepth: 78,
    thirdDepth: 160,
    floats: [{ material: 1, count: 2 }],
    tunnel: true,
    cone: false,
    mountainHeight: [170, 300],
    platforms: 2,
  },
  junkyard: {
    base: 790,
    amp: 62,
    profiles: ['islands'],
    gapCount: 2,
    gapDepth: [260, 330],
    quantize: 12,
    bridgePlan: ['metal', 'none'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 6,
    layerDeep: 3,
    topDepth: 8,
    secondDepth: 66,
    thirdDepth: 140,
    floats: [{ material: 6, count: 2 }],
    tunnel: true,
    cone: false,
    mountainHeight: [150, 270],
    platforms: 2,
  },
  arctic: {
    base: 775,
    amp: 72,
    profiles: ['hills'],
    gapCount: 2,
    gapDepth: [270, 335],
    quantize: 0,
    bridgePlan: ['ice', 'ice'],
    layerTop: 4,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 12,
    secondDepth: 62,
    thirdDepth: 150,
    floats: [{ material: 4, count: 3 }],
    tunnel: true,
    cone: false,
    mountainHeight: [190, 320],
    platforms: 2,
  },
  volcano: {
    base: 800,
    amp: 66,
    profiles: ['islands'],
    gapCount: 2,
    gapDepth: [280, 345],
    quantize: 0,
    bridgePlan: ['rock', 'none'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 8,
    secondDepth: 48,
    thirdDepth: 100,
    floats: [{ material: 3, count: 2 }],
    tunnel: true,
    cone: true,
    mountainHeight: [190, 310],
    platforms: 2,
  },
  kitchen: {
    base: 785,
    amp: 56,
    profiles: ['terraces'],
    gapCount: 2,
    gapDepth: [270, 335],
    quantize: 16,
    bridgePlan: ['wood', 'wood'],
    layerTop: 1,
    layerSecond: 2,
    layerThird: 3,
    layerDeep: 3,
    topDepth: 9,
    secondDepth: 72,
    thirdDepth: 150,
    floats: [{ material: 5, count: 2 }],
    tunnel: false,
    cone: false,
    mountainHeight: [130, 230],
    platforms: 2,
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

  // ---- Primary terrain features: chasms/trenches + mountain massifs ----
  const gaps: Gap[] = [];
  if (theme === 'garden') {
    // Non-lethal central valley spanned by a wooden root bridge, plus one dangerous side chasm.
    gaps.push({ x: 0.5 * W + randRange(rng, -45, 45), half: randRange(rng, 86, 112), depth: randRange(rng, 160, 215) });
    gaps.push({ x: 0.2 * W + randRange(rng, -70, 70), half: randRange(rng, 58, 80), depth: randRange(rng, 260, 330) });
  } else {
    const centers = [0.31, 0.69];
    for (let i = 0; i < cfg.gapCount && i < centers.length; i++) {
      gaps.push({
        x: centers[i] * W + randRange(rng, -60, 60),
        half: randRange(rng, 70, 102),
        depth: randRange(rng, cfg.gapDepth[0], cfg.gapDepth[1]),
      });
    }
  }

  interface Peak {
    x: number;
    height: number;
    width: number;
  }
  const peaks: Peak[] = [];
  if (cfg.cone) {
    peaks.push({ x: 0.52 * W + randRange(rng, -110, 110), height: randRange(rng, 240, 310), width: randRange(rng, 240, 340) });
  }
  const peakSlots = shuffle(rng, [0.14, 0.37, 0.66, 0.87]);
  const peakCount = cfg.cone ? 2 : 3;
  for (let i = 0; i < peakCount; i++) {
    peaks.push({
      x: peakSlots[i] * W + randRange(rng, -80, 80),
      height: randRange(rng, cfg.mountainHeight[0], cfg.mountainHeight[1]),
      width: randRange(rng, 150, 270),
    });
  }

  const seedB = (seed ^ 0x5bd1e995) >>> 0;
  const seedC = (seed ^ 0x27d4eb2f) >>> 0;
  const surface = new Int16Array(W);
  for (let x = 0; x < W; x++) {
    let s =
      cfg.base +
      cfg.amp * valueNoise1D(seed, x * 0.0018) +
      cfg.amp * 0.44 * valueNoise1D(seedB, x * 0.0048 + 31) +
      13 * valueNoise1D(seedC, x * 0.013 + 7);
    for (const gap of gaps) {
      const dx = Math.abs(x - gap.x);
      const q = clamp((gap.half * 1.68 - dx) / (gap.half * 0.68), 0, 1);
      const smooth = q * q * (3 - 2 * q);
      s += gap.depth * smooth;
    }
    for (const peak of peaks) {
      const dx = (x - peak.x) / peak.width;
      s -= peak.height * Math.exp(-dx * dx);
    }
    s = clamp(s, 100, H - 12);
    if (cfg.quantize > 0) {
      s = Math.round(s / cfg.quantize) * cfg.quantize;
      s = clamp(s, 100, H - 12);
    }
    surface[x] = Math.round(s);
  }

  const grid = new TerrainGrid(W, H, new Uint8Array(W * H), new Uint8Array(W * H), new Uint8Array(W * H));
  // Fill base ground and material layers together for speed on the large world.
  const matSalt = (seed ^ 0x3c6ef372) >>> 0;
  for (let x = 0; x < W; x++) {
    const top = surface[x];
    for (let y = top; y < H; y++) {
      const idx = y * W + x;
      grid.data[idx] = 1;
      const depth = y - top + 1;
      let mat: number;
      if (depth <= cfg.topDepth) mat = cfg.layerTop;
      else if (depth <= cfg.secondDepth) mat = cfg.layerSecond;
      else if (depth <= cfg.thirdDepth) mat = cfg.layerThird;
      else mat = cfg.layerDeep;
      let hsh = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ matSalt) >>> 0;
      hsh = Math.imul(hsh ^ (hsh >>> 13), 1274126177) >>> 0;
      const h = ((hsh ^ (hsh >>> 16)) >>> 0) / 4294967296;
      if (depth > 30 && depth <= cfg.secondDepth + 14 && h > 0.87) mat = 3;
      if (theme === 'volcano' && depth > 14 && h > 0.8) mat = 3;
      if (theme === 'junkyard' && depth > 24 && h > 0.93) mat = 6;
      if (theme === 'kitchen' && depth > 34 && h > 0.9) mat = 4;
      grid.materials[idx] = mat;
    }
  }

  // ---- Caves, tunnels, pockets and vertical shafts ----
  if (cfg.tunnel) {
    carveHillTunnel(grid, surface, rng, theme);
  }

  // ---- Collapsible bridges across chasms / valleys ----
  const bridgeMat = (plan: 'none' | 'wood' | 'metal' | 'ice' | 'rock', fallback: number): number =>
    plan === 'wood' ? 5 : plan === 'metal' ? 6 : plan === 'ice' ? 4 : plan === 'rock' ? 3 : fallback;
  gaps.slice(0, 2).forEach((g, i) => {
    const plan = cfg.bridgePlan[i] ?? 'none';
    if (plan === 'none') return;
    const material = bridgeMat(plan, theme === 'garden' ? 5 : 3);
    const thickness = plan === 'metal' ? 10 : plan === 'rock' ? 13 : 11;
    const arch = plan === 'wood' ? 16 : plan === 'rock' ? 24 : 12;
    addBridge(grid, surface, g.x - g.half * 1.66 - 8, g.x + g.half * 1.66 + 8, thickness, material, arch);
  });

  // ---- Cantilevered bank platforms over the gaps ----
  const themeMat = (): number => (theme === 'junkyard' ? 6 : theme === 'arctic' ? 4 : theme === 'kitchen' ? 5 : theme === 'volcano' ? 3 : 5);
  gaps.slice(0, 2).forEach((g, i) => {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const anchorX = Math.round(i % 2 === 0 ? g.x + g.half * 1.66 + 12 : g.x - g.half * 1.66 - 12);
    addBankPlatform(grid, surface, anchorX, dir, themeMat(), 76 + (i % 2) * 18, 44 + (i % 3) * 10);
  });

  // ---- Elevated tower platforms (collapsible) with support columns ----
  const platformSlots = shuffle(rng, [0.15, 0.28, 0.42, 0.58, 0.73, 0.86]);
  let builtPlatforms = 0;
  for (const frac of platformSlots) {
    if (builtPlatforms >= cfg.platforms) break;
    const cx = Math.round(frac * W + randRange(rng, -50, 50));
    const halfW = Math.round(randRange(rng, 42, 62));
    if (cx - halfW < 40 || cx + halfW > W - 40) continue;
    // Skip chasms/low ground.
    const centerSurf = surface[clamp(cx, 0, W - 1)];
    if (centerSurf > WATER_Y - 110 || centerSurf < 320) continue;
    if (gaps.some((g) => Math.abs(cx - g.x) < g.half * 1.9 + halfW)) continue;
    const lift = Math.round(randRange(rng, 76, 132));
    if (addTowerPlatform(grid, surface, cx, halfW, lift, themeMat())) builtPlatforms++;
  }

  // ---- Floating islands / shelves (stable, non-collapsible) ----
  if (cfg.floats.length > 0) {
    const centers = shuffle(rng, [0.16, 0.37, 0.6, 0.84]);
    let count = 0;
    for (const f of cfg.floats) {
      for (let i = 0; i < f.count; i++) {
        const cx = centers[count % centers.length] * W + randRange(rng, -70, 70);
        const cy = randRange(rng, 240, 470);
        const rx = randRange(rng, 76, 132);
        const ry = randRange(rng, 16, 25);
        const slot = count % 4;
        // Avoid planting a floating island inside a mountain peak.
        const localTop = surface[clamp(Math.round(cx), 0, W - 1)];
        if (cy + ry > localTop - 80) {
          count++;
          void slot;
          continue;
        }
        grid.fillEllipse(cx, cy, rx, ry, true, f.material, false);
        grid.fillEllipse(cx - rx * 0.28, cy + ry + 5, 12, 8, true, f.material, false);
        grid.fillEllipse(cx + rx * 0.3, cy + ry + 8, 10, 6, true, f.material, false);
        // Small rock outcrops on top for cover / silhouette variety.
        grid.fillEllipse(cx - rx * 0.35, cy - ry + 2, 11, 8, true, Math.max(2, f.material === 1 ? 2 : f.material), false);
        grid.fillEllipse(cx + rx * 0.38, cy - ry + 3, 9, 6, true, Math.max(2, f.material === 1 ? 2 : f.material), false);
        count++;
      }
    }
  }

  // Design surface for decorations/props (submerged designed gaps marked invalid)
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
  const radius = theme === 'arctic' || theme === 'volcano' ? 20 : 18;

  // Horizontal tunnels through mountain massifs, opening on both slopes.
  const tunnelSlots = shuffle(rng, [0.14, 0.34, 0.66, 0.86]);
  let tunnels = 0;
  for (const frac of tunnelSlots) {
    if (tunnels >= 2) break;
    const cx = Math.round(frac * W + randRange(rng, -60, 60));
    const halfSpan = Math.round(randRange(rng, 95, 155));
    const x0 = Math.round(cx - halfSpan);
    const x1 = Math.round(cx + halfSpan);
    if (x0 < 24 || x1 > W - 24) continue;
    let peak = 9999;
    for (let x = x0; x <= x1; x++) peak = Math.min(peak, surface[x]);
    const avgSide = (surface[x0] + surface[x1]) / 2;
    if (avgSide - peak < 42) continue;
    if (surface[x0] > WATER_Y - 60 || surface[x1] > WATER_Y - 60) continue;
    const y0 = surface[x0] + 8;
    const y1 = surface[x1] + 8;
    const yMid = peak + radius + 38;
    if (yMid + radius > WATER_Y - 30) continue;
    const curveY = (x: number): number => {
      const t = (x - x0) / (x1 - x0);
      return (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yMid + t * t * y1;
    };
    let blocked = false;
    for (let x = Math.round(x0 + radius * 1.5); x <= Math.round(x1 - radius * 1.5); x += 8) {
      const y = curveY(x);
      if (y - radius < surface[x] + 10) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (let x = x0; x <= x1; x += 3) carveAirCircle(terrain, x, curveY(x), radius);
    carveAirCircle(terrain, x0, y0, radius + 3);
    carveAirCircle(terrain, x1, y1, radius + 3);
    tunnels++;
  }

  // Underground cave pockets + a few vertical shafts opening to the surface.
  const caveSlots = shuffle(rng, [0.12, 0.3, 0.52, 0.72, 0.88]);
  let pockets = 0;
  let shafts = 0;
  for (const frac of caveSlots) {
    if (pockets >= 3) break;
    const cx = Math.round(frac * W + randRange(rng, -68, 68));
    if (cx < 90 || cx > W - 90) continue;
    const top = surface[cx];
    if (top > WATER_Y - 150 || top < 220) continue;
    const rx = Math.round(randRange(rng, 56, 96));
    const ry = Math.round(randRange(rng, 23, 35));
    const cy = Math.round(top + randRange(rng, 88, 155));
    if (cy - ry < top + 44 || cy + ry > WATER_Y - 24) continue;
    if (terrain.get(cx, cy) !== 1 || terrain.get(cx, top + 32) !== 1) continue;
    carveAirEllipse(terrain, cx, cy, rx, ry);
    pockets++;
    if (shafts < 1) {
      const sx = Math.round(clamp(cx + randRange(rng, -rx * 0.35, rx * 0.35), 30, W - 30));
      if (terrain.get(sx, surface[sx]) === 1) {
        const shaftR = 8;
        for (let y = surface[sx] - 2; y <= cy - shaftR; y += 4) carveAirCircle(terrain, sx, y, shaftR);
        shafts++;
      }
    }
  }
}

function addBridge(terrain: TerrainGrid, surface: Int16Array, x0: number, x1: number, thickness: number, material: number, archHeight: number): void {
  const W = terrain.width;
  const sx0 = Math.round(clamp(x0, 20, W - 21));
  const sx1 = Math.round(clamp(x1, 20, W - 21));
  if (sx1 - sx0 < 30) return;
  const yLeft = surface[sx0];
  const yRight = surface[sx1];
  if (yLeft > WATER_Y - 30 || yRight > WATER_Y - 30) return;
  for (let x = sx0; x <= sx1; x++) {
    const t = (x - sx0) / (sx1 - sx0);
    const baseY = yLeft * (1 - t) + yRight * t - 3;
    const arch = archHeight * Math.sin(Math.PI * t);
    const yTop = Math.round(baseY - arch);
    for (let dy = 0; dy < thickness; dy++) {
      const py = yTop + dy;
      if (py < 0 || py >= terrain.height - 1) continue;
      // Preserve native ground pixels at the bridge anchors; only constructed spans are collapsible.
      if (terrain.get(x, py) === 1) continue;
      terrain.set(x, py, true, material, true);
    }
  }
}

function addBankPlatform(terrain: TerrainGrid, surface: Int16Array, anchorX: number, dir: -1 | 1, material: number, width: number, lift: number): void {
  const W = terrain.width;
  const ax = Math.round(clamp(anchorX, 16, W - 17));
  const surf = surface[ax];
  if (surf >= WATER_Y - 20 || surf < 150) return;
  const baseY = surf - lift;
  if (baseY < 60) return;
  const sx0 = dir === -1 ? Math.max(4, ax - width) : ax;
  const sx1 = dir === -1 ? ax : Math.min(W - 5, ax + width);
  for (let x = sx0; x <= sx1; x++) {
    for (let dy = 0; dy < 8; dy++) {
      if (terrain.get(x, baseY + dy) === 1) continue;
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

/** Builds a raised collapsible platform on two support columns that reach real ground. */
function addTowerPlatform(
  terrain: TerrainGrid,
  surface: Int16Array,
  cx: number,
  halfW: number,
  lift: number,
  material: number,
): boolean {
  const W = terrain.width;
  const sx0 = Math.max(12, cx - halfW);
  const sx1 = Math.min(W - 13, cx + halfW);
  if (sx1 - sx0 < 40) return false;
  const surf = surface[clamp(cx, 0, W - 1)];
  const top = surf - lift;
  if (top < 90 || top >= WATER_Y - 40) return false;
  // The span and support columns must not be buried in existing terrain.
  for (let x = sx0; x <= sx1; x++) {
    for (let dy = 0; dy < 8; dy++) {
      if (terrain.get(x, top + dy) === 1) return false;
    }
  }
  const posts = [sx0 + 3, sx1 - 3];
  const groundYs: number[] = [];
  for (const px of posts) {
    let gy = -1;
    for (let y = top + 8; y < WATER_Y - 2; y++) {
      if (terrain.get(px, y) === 1) {
        gy = y;
        break;
      }
    }
    if (gy < 0) return false;
    groundYs.push(gy);
  }
  for (let x = sx0; x <= sx1; x++) {
    for (let dy = 0; dy < 8; dy++) terrain.set(x, top + dy, true, material, true);
  }
  for (let p = 0; p < posts.length; p++) {
    const px = posts[p];
    for (let y = top + 8; y < groundYs[p]; y++) {
      if (terrain.get(px, y) === 0) terrain.set(px, y, true, material, true);
    }
  }
  return true;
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

/** Validates a real, stable, open-sky standing location around a top solid pixel. */
function makeSpawnSlotAt(terrain: TerrainGrid, x: number, topSolidY: number): SpawnSlot | null {
  const W = terrain.width;
  if (x < 64 || x > W - 64) return null;
  const left = Math.floor(x - 8 + 0.001);
  const right = Math.floor(x + 8 - 0.001);
  const tops: number[] = [];
  let highest = Infinity;
  let lowest = -Infinity;
  for (let px = left; px <= right; px++) {
    let colTop = -1;
    for (let py = Math.max(0, topSolidY - 34); py <= Math.min(terrain.height - 1, topSolidY + 34); py++) {
      if (terrain.get(px, py) === 1) {
        colTop = py;
        break;
      }
    }
    if (colTop < 0) return null;
    // Never spawn on bridges/platforms/other constructed collapsible terrain.
    if (terrain.collapsible[colTop * W + px] === 1) return null;
    tops.push(colTop);
    if (colTop < highest) highest = colTop;
    if (colTop > lowest) lowest = colTop;
  }
  if (lowest - highest > 24) return null;
  const y = highest;
  if (y < 120 || y > WATER_Y - 70) return null;
  // Must have a solid foothold somewhere under the footprint on the standing row.
  let solidOnRow = 0;
  for (let px = left; px <= right; px++) {
    if (terrain.get(px, y) === 1 && terrain.collapsible[y * W + px] === 0) solidOnRow++;
  }
  if (solidOnRow < 1) return null;
  if (footprintBlocked(terrain, x, y)) return null;
  // Open-sky clearance rejects caves, under overhangs and narrow shaft bottoms.
  const clearTop = Math.max(0, y - 24 - 96);
  for (let px = left; px <= right; px++) {
    for (let py = clearTop; py < y - 24; py++) {
      if (terrain.get(px, py) === 1) return null;
    }
  }
  return { x, y, facing: x < W / 2 ? 1 : -1 };
}

export function collectSpawnCandidates(terrain: TerrainGrid): SpawnSlot[] {
  const out: SpawnSlot[] = [];
  const W = terrain.width;
  const maxY = Math.min(terrain.height - 1, WATER_Y - 70);
  for (let x = 64; x <= W - 64; x += 10) {
    let y = 40;
    while (y < maxY) {
      while (y < maxY && terrain.get(x, y) === 0) y++;
      if (y >= maxY) break;
      const slot = makeSpawnSlotAt(terrain, x, y);
      if (slot) out.push(slot);
      while (y < maxY && terrain.get(x, y) === 1) y++;
    }
  }
  return out;
}

/**
 * V3 individual-cat spawn allocation: selects well-separated, topology-valid locations across the
 * map (main ground, ridges, floating islands), then snake-drafts each x-third across teams so
 * every team gets a spread of regions and elevations. Deterministic for (terrain, teamCount, seed).
 */
export function computeSpawns(terrain: TerrainGrid, teamCount: number, seed = 0): SpawnSlot[][] {
  const teams = clamp(Math.floor(teamCount), 1, 4);
  const needed = teams * CATS_PER_TEAM;
  const rng = mulberry32((seed ^ 0x5eed5a17) >>> 0);
  let pool = collectSpawnCandidates(terrain);
  if (pool.length === 0) {
    // Degenerate terrain fallback: scan main surface for any usable spot.
    const W = terrain.width;
    for (let x = 64; x <= W - 64; x += 40) {
      const y = terrainSurfaceY(terrain, x);
      if (y > 100 && y < WATER_Y - 60) pool.push({ x, y, facing: x < W / 2 ? 1 : -1 });
    }
  }
  if (pool.length < needed) {
    // Secondary fallback for tiny/custom test maps.
    const W = terrain.width;
    for (let x = 32; x <= W - 32 && pool.length < needed * 2; x += 24) {
      const y = Math.min(WATER_Y - 80, 200 + Math.floor(x / 8) % 200);
      if (terrain.get(x, y) === 1) pool.push({ x, y, facing: x < W / 2 ? 1 : -1 });
    }
  }

  const W = terrain.width;
  const thirds: SpawnSlot[][] = [[], [], []];
  const used = new Set<SpawnSlot>();
  const allChosen: SpawnSlot[] = [];
  const thirdOf = (x: number): number => Math.min(2, Math.max(0, Math.floor((x / W) * 3)));
  const byThird: SpawnSlot[][] = [[], [], []];
  for (const c of pool) byThird[thirdOf(c.x)].push(c);

  const pickFarthest = (candidates: SpawnSlot[], count: number, existing: SpawnSlot[]): SpawnSlot[] => {
    const picked: SpawnSlot[] = [];
    if (candidates.length === 0 || count <= 0) return picked;
    let firstIdx: number;
    if (existing.length > 0) {
      // Start each later third as far as possible from already-selected points so boundary
      // candidates never stack up across third borders.
      firstIdx = 0;
      let best = -1;
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        let minD = Infinity;
        for (const s of existing) {
          const d = Math.hypot(s.x - c.x, (s.y - c.y) * 1.3);
          if (d < minD) minD = d;
        }
        if (minD > best) {
          best = minD;
          firstIdx = i;
        }
      }
    } else {
      firstIdx = Math.min(candidates.length - 1, Math.floor(rng() * candidates.length));
    }
    picked.push(candidates[firstIdx]);
    const localUsed = new Set<number>([firstIdx]);
    while (picked.length < count && picked.length < candidates.length) {
      let bestIdx = -1;
      let bestDist = -1;
      const reference = existing.concat(picked);
      for (let i = 0; i < candidates.length; i++) {
        if (localUsed.has(i)) continue;
        const c = candidates[i];
        let minD = Infinity;
        for (const s of reference) {
          const d = Math.hypot(s.x - c.x, (s.y - c.y) * 1.3);
          if (d < minD) minD = d;
        }
        const jitter = (mulberry32((seed ^ 0x9e3779b9 ^ (i * 2654435761)) >>> 0)() - 0.5) * 0.01;
        const score = minD + jitter;
        if (score > bestDist) {
          bestDist = score;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      localUsed.add(bestIdx);
      picked.push(candidates[bestIdx]);
    }
    return picked;
  };

  // Select `teams` spread-out locations in each geographic map third so every team can receive
  // one cat in the left, middle and right regions of the battlefield.
  const fallbackPool = pool.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  for (let t = 0; t < 3; t++) {
    const picked = pickFarthest(byThird[t], teams, allChosen);
    for (const s of picked) {
      thirds[t].push(s);
      allChosen.push(s);
      used.add(s);
    }
    // If a third is sparse (custom maps), backfill from remaining candidates closest to this third.
    let guard = 0;
    while (thirds[t].length < teams && guard < fallbackPool.length) {
      const centerX = ((t + 0.5) / 3) * W;
      const remaining = fallbackPool.filter((s) => !used.has(s));
      if (remaining.length === 0) break;
      remaining.sort((a, b) => Math.abs(a.x - centerX) - Math.abs(b.x - centerX) || a.y - b.y);
      const pick = remaining[0];
      thirds[t].push(pick);
      allChosen.push(pick);
      used.add(pick);
      guard++;
    }
    // Degenerate fallback: synthesize a slot-like position if the map has almost no terrain.
    while (thirds[t].length < teams) {
      const x = Math.round(((t + 0.5) / 3) * W + (thirds[t].length - teams / 2) * 30);
      thirds[t].push({ x: clamp(x, 32, W - 32), y: Math.min(WATER_Y - 80, 320), facing: x < W / 2 ? 1 : -1 });
    }
  }

  const result: SpawnSlot[][] = Array.from({ length: teams }, () => []);
  for (let wave = 0; wave < CATS_PER_TEAM; wave++) {
    const slice = thirds[wave].slice(0, teams);
    // Sort each geographic third by elevation (high first), then snake-draft across teams.
    slice.sort((a, b) => a.y - b.y || a.x - b.x);
    const teamOrder: number[] = [];
    for (let p = 0; p < teams; p++) teamOrder.push(p);
    if (wave === 1) teamOrder.reverse();
    else if (wave === 2 && teams >= 4) {
      const first = teamOrder.shift();
      if (first !== undefined) teamOrder.push(first);
    }
    for (let i = 0; i < slice.length; i++) {
      const teamIdx = teamOrder[i] ?? i;
      result[teamIdx][wave] = { ...slice[i] };
    }
  }
  return result;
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
  const step = 84;
  for (let x = 48; x < terrain.width - 48; x += step) {
    const jitter = Math.floor(randRange(rng, -26, 26));
    const px = x + jitter;
    const top = terrainSurfaceY(terrain, px);
    if (top < 60 || top > WATER_Y - 24) continue;
    // Do not place decorations over carved openings or buried inside overhead structures.
    if (terrain.get(px, top) !== 1) continue;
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
