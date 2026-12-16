import { describe, expect, it } from 'vitest';
import {
  CAT_HEIGHT,
  SIM_DT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  generateTerrain,
  getMuzzle,
  previewTrajectory,
  resolveShot,
  type ShotParams,
  type SimCat,
  type TerrainGrid,
  type WeaponId,
} from '../src/index';

function flatTerrain(groundY: number): TerrainGrid {
  const t = generateTerrain(1, 'grassland').clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, groundY + 500, true);
  return t;
}

function makeCat(ref: string, x: number, y: number, order = 0, catIndex = 0): SimCat {
  return {
    ref,
    playerId: ref.split(':')[0],
    playerOrder: order,
    catIndex,
    x,
    y,
    hp: 100,
    alive: true,
    facing: 1,
    vx: 0,
    vy: 0,
    grounded: true,
    fallStartY: y,
  };
}

function runShot(opts: {
  terrain?: TerrainGrid;
  cats?: SimCat[];
  weaponId: WeaponId;
  angleDeg?: number;
  power?: number;
  wind?: number;
  targetX?: number;
  targetY?: number;
  shooterRef?: string;
}) {
  const terrain = opts.terrain ?? flatTerrain(600);
  const cats = opts.cats ?? [makeCat('p1:0', 200, 600)];
  const params: ShotParams = {
    terrain,
    cats,
    wind: opts.wind ?? 0,
    shooterRef: opts.shooterRef ?? cats[0].ref,
    weaponId: opts.weaponId,
    power: opts.power ?? 100,
    angleDeg: opts.angleDeg ?? 45,
    targetX: opts.targetX ?? 640,
    targetY: opts.targetY ?? 300,
    rngSeed: 12345,
  };
  const outcome = resolveShot(params);
  return { outcome, terrain, cats };
}

function trackTimePoint(outcome: ReturnType<typeof resolveShot>, trackIndex: number, t: number) {
  const tr = outcome.projectiles[trackIndex];
  const i = Math.max(0, Math.min(tr.points.length - 1, Math.floor((t - tr.t0) / SIM_DT)));
  return tr.points[i];
}

describe('shot resolution', () => {
  it('Purr-Zooka flies, explodes on terrain and destroys it', () => {
    const terrain = flatTerrain(600);
    const before = terrain.data.slice();
    const { outcome } = runShot({ terrain, weaponId: 'zooka', angleDeg: 45, power: 70 });
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(1);
    expect(outcome.carves.length).toBeGreaterThanOrEqual(1);
    expect(outcome.projectiles.length).toBe(1);
    expect(outcome.projectiles[0].kind).toBe('rocket');
    expect(outcome.projectiles[0].points.length).toBeGreaterThan(10);
    expect(outcome.durationMs).toBeGreaterThan(900);
    // terrain actually changed where the explosion happened
    const ex = outcome.explosions[0];
    expect(terrain.isSolid(ex.x, ex.y)).toBe(false);
    expect(terrain.data).not.toEqual(before);
    // everything below the crater outside it is still solid
    const farX = ex.x > 200 ? 50 : 1200;
    expect(terrain.isSolid(farX, 650)).toBe(true);
  });

  it('wind pushes rockets downwind', () => {
    const left = runShot({ weaponId: 'zooka', angleDeg: 55, power: 45, wind: -10 }).outcome;
    const right = runShot({ weaponId: 'zooka', angleDeg: 55, power: 45, wind: 10 }).outcome;
    expect(right.explosions[0].x).toBeGreaterThan(left.explosions[0].x + 60);
  });

  it('explosions damage nearby cats, knock them back and can kill them', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0, 0);
    const victim = makeCat('p2:0', 360, 600, 1, 0);
    const far = makeCat('p3:0', 1000, 600, 2, 0);
    // aim horizontally to the right so the rocket hits the victim directly
    const { outcome, cats } = runShot({ terrain, cats: [shooter, victim, far], weaponId: 'zooka', angleDeg: 0, power: 60 });
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(1);
    const v = cats.find((c) => c.ref === 'p2:0')!;
    const f = cats.find((c) => c.ref === 'p3:0')!;
    const s = cats.find((c) => c.ref === 'p1:0')!;
    expect(v.hp).toBeLessThan(100);
    expect(v.hp).toBeGreaterThan(0);
    expect(f.hp).toBe(100);
    expect(s.hp).toBe(100);
    const hit = outcome.hits.find((h) => h.catRef === 'p2:0');
    expect(hit).toBeTruthy();
    expect(hit!.amount).toBeGreaterThan(0);
    // victim was knocked away
    expect(Math.abs(v.x - 360)).toBeGreaterThan(5);
    expect(outcome.catTracks.some((tr) => tr.catRef === 'p2:0')).toBe(true);
  });

  it('direct explosion damage can kill a weakened cat and record the death', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0, 0);
    const victim = makeCat('p2:0', 360, 600, 1, 0);
    victim.hp = 15;
    const { outcome, cats } = runShot({ terrain, cats: [shooter, victim], weaponId: 'zooka', angleDeg: 0, power: 60 });
    const v = cats.find((c) => c.ref === 'p2:0')!;
    expect(v.hp).toBe(0);
    expect(v.alive).toBe(false);
    const hit = outcome.hits.find((h) => h.catRef === 'p2:0' && h.killed);
    expect(hit).toBeTruthy();
    const final = outcome.finalCats.find((c) => c.ref === 'p2:0')!;
    expect(final.alive).toBe(false);
  });

  it('Yarn Bomb bounces before its fuse expires and carves a crater', () => {
    const { outcome } = runShot({ weaponId: 'yarn', angleDeg: 35, power: 70, wind: 0 });
    expect(outcome.projectiles[0].kind).toBe('yarn');
    expect(outcome.bounces.length).toBeGreaterThanOrEqual(1);
    expect(outcome.explosions.length).toBe(1);
    expect(outcome.explosions[0].t).toBeGreaterThan(1.6);
    expect(outcome.carves.length).toBe(1);
    const bounceT = outcome.bounces[0].t;
    expect(bounceT).toBeLessThan(outcome.explosions[0].t);
  });

  it('Yarn Bomb explodes when it directly hits a cat', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0, 0);
    const victim = makeCat('p2:0', 340, 600, 1, 0);
    const { outcome, cats } = runShot({ terrain, cats: [shooter, victim], weaponId: 'yarn', angleDeg: 0, power: 10 });
    expect(outcome.explosions.length).toBe(1);
    expect(cats.find((c) => c.ref === 'p2:0')!.hp).toBeLessThan(100);
  });

  it('Hairball Cluster splits into five smaller projectiles that explode', () => {
    const terrain = flatTerrain(600);
    const { outcome } = runShot({ terrain, weaponId: 'hairball', angleDeg: 60, power: 80 });
    expect(outcome.splits.length).toBe(1);
    const clusterletTracks = outcome.projectiles.filter((p) => p.kind === 'clusterlet');
    expect(clusterletTracks.length).toBe(5);
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(1);
    expect(outcome.explosions.every((e) => e.weaponId === 'hairball')).toBe(true);
    expect(outcome.carves.length).toBe(outcome.explosions.length);
    // clusterlets fan out in different directions
    const xs = clusterletTracks.map((t) => t.points[Math.min(4, t.points.length - 1)].x);
    expect(new Set(xs.map((x) => Math.round(x))).size).toBeGreaterThan(1);
  });

  it('Laser Pointer is unaffected by wind and gravity and hits fast', () => {
    const a = runShot({ weaponId: 'laser', angleDeg: -20, power: 50, wind: -10 }).outcome;
    const b = runShot({ weaponId: 'laser', angleDeg: -20, power: 50, wind: 10 }).outcome;
    expect(a.projectiles[0].kind).toBe('laser');
    expect(a.explosions[0].x).toBeCloseTo(b.explosions[0].x, 1);
    expect(a.explosions[0].y).toBeCloseTo(b.explosions[0].y, 1);
    // straight line: every point lies close to the firing line
    const tr = a.projectiles[0];
    const y0 = tr.points[0].y;
    const y1 = tr.points[tr.points.length - 1].y;
    const x0 = tr.points[0].x;
    const x1 = tr.points[tr.points.length - 1].x;
    for (const p of tr.points) {
      const lineY = y0 + ((p.x - x0) / (x1 - x0)) * (y1 - y0);
      expect(Math.abs(p.y - lineY)).toBeLessThan(1.5);
    }
    expect(a.explosions[0].t).toBeLessThan(0.6);
  });

  it('Catnip Strike drops five bombs on the target area', () => {
    const terrain = flatTerrain(600);
    const { outcome } = runShot({ terrain, weaponId: 'catnip', targetX: 640, targetY: 400 });
    const strikes = outcome.projectiles.filter((p) => p.kind === 'strike');
    expect(strikes.length).toBe(5);
    expect(outcome.explosions.length).toBe(5);
    expect(outcome.carves.length).toBe(5);
    for (const ex of outcome.explosions) {
      expect(Math.abs(ex.x - 640)).toBeLessThan(110);
      expect(ex.y).toBeGreaterThan(590);
      expect(ex.y).toBeLessThan(664);
    }
    // staggered drops
    const times = outcome.explosions.map((e) => e.t);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(0.2);
  });

  it('Catnip Strike hits cats near the target', () => {
    const terrain = flatTerrain(600);
    const cats = [makeCat('p1:0', 200, 600), makeCat('p2:0', 640, 600, 1)];
    const { cats: after } = runShot({ terrain, cats, weaponId: 'catnip', targetX: 640, targetY: 300 });
    expect(after[1].hp).toBeLessThan(100);
    expect(after[0].hp).toBe(100);
  });

  it('projectiles vanish with a splash when they hit water', () => {
    const terrain = flatTerrain(600);
    terrain.fillRect(0, 600, WORLD_WIDTH, 700, false);
    const params: ShotParams = {
      terrain,
      cats: [makeCat('p1:0', 200, 200)],
      wind: 0,
      shooterRef: 'p1:0',
      weaponId: 'zooka',
      power: 20,
      angleDeg: -30,
      targetX: 0,
      targetY: 0,
      rngSeed: 1,
    };
    const outcome = resolveShot(params);
    expect(outcome.splashes.length).toBeGreaterThanOrEqual(1);
    expect(outcome.explosions.length).toBe(0);
    expect(outcome.carves.length).toBe(0);
  });

  it('cats falling into new craters can drown or take fall damage', () => {
    const terrain = flatTerrain(600);
    // Narrow pillar of ground under the victim so the crater removes support and water is below
    terrain.fillRect(0, 600, WORLD_WIDTH, 700, false);
    terrain.fillRect(0, 600, 420, 700, true);
    terrain.fillRect(370, 560, 400, 600, true);
    const terrain2 = terrain.clone();
    const shooter = makeCat('p1:0', 150, 600, 0);
    const victim = makeCat('p2:0', 385, 560, 1);
    const { outcome, cats } = runShot({ terrain: terrain2, cats: [shooter, victim], weaponId: 'zooka', angleDeg: 5, power: 60 });
    const v = cats.find((c) => c.ref === 'p2:0')!;
    expect(outcome.hits.some((h) => h.catRef === 'p2:0')).toBe(true);
    expect(v.alive === false || v.hp < 100).toBe(true);
  });

  it('is deterministic for the same input', () => {
    const a = runShot({ weaponId: 'hairball', angleDeg: 52, power: 77, wind: -4 });
    const b = runShot({ weaponId: 'hairball', angleDeg: 52, power: 77, wind: -4 });
    expect(JSON.stringify(a.outcome)).toBe(JSON.stringify(b.outcome));
  });

  it('previews trajectories for angle weapons without mutating terrain', () => {
    const terrain = flatTerrain(600);
    const before = terrain.data.slice();
    const points = previewTrajectory({ terrain, wind: 3, weaponId: 'zooka', originX: 200, originY: 570, angleDeg: 45, power: 70 });
    expect(points.length).toBeGreaterThan(8);
    expect(terrain.data).toEqual(before);
    const yarn = previewTrajectory({ terrain, wind: 0, weaponId: 'yarn', originX: 200, originY: 570, angleDeg: 45, power: 50 });
    expect(yarn.length).toBeGreaterThan(10);
    expect(previewTrajectory({ terrain, wind: 0, weaponId: 'catnip', originX: 200, originY: 570, angleDeg: 45, power: 50 })).toEqual([]);
  });
});
