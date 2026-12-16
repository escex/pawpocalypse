import { describe, expect, it } from 'vitest';
import {
  CAT_HEIGHT,
  HAZARD_DEFS,
  SIM_DT,
  THEME_IDS,
  WATER_Y,
  WEAPON_IDS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  generateTerrain,
  getMuzzle,
  mineBlastSpec,
  previewTrajectory,
  resolveShot,
  resolveWorldBlast,
  type ShotParams,
  type SimCat,
  type SimMine,
  type SimProp,
  type TerrainGrid,
  type WeaponId,
} from '../src/index';

function flatTerrain(groundY: number, material = 1): TerrainGrid {
  const t = generateTerrain(1, 'garden').clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, groundY + 500, true, material);
  t.mainSurface = undefined;
  return t;
}

function makeCat(ref: string, x: number, y: number, order = 0, catIndex = 0): SimCat {
  return {
    ref,
    playerId: ref.split('#')[0],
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
  props?: SimProp[];
  mines?: SimMine[];
  fuse?: number;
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
    props: opts.props,
    mines: opts.mines,
    fuse: opts.fuse,
    shooterColorIndex: 0,
  };
  const outcome = resolveShot(params);
  return { outcome, terrain, cats };
}

function countRemoved(terrain: TerrainGrid, groundY = 600): number {
  let n = 0;
  for (let y = groundY; y < WORLD_HEIGHT; y++) {
    for (let x = 0; x < WORLD_WIDTH; x++) {
      if (!terrain.isSolid(x, y)) n++;
    }
  }
  return n;
}

describe('V1 shot resolution regressions', () => {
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
    const ex = outcome.explosions[0];
    expect(terrain.isSolid(ex.x, ex.y)).toBe(false);
    expect(terrain.data).not.toEqual(before);
    const farX = ex.x > 200 ? 50 : 1200;
    expect(terrain.isSolid(farX, 650)).toBe(true);
  });

  it('wind pushes rockets downwind', () => {
    const left = runShot({ weaponId: 'zooka', angleDeg: 55, power: 45, wind: -10 }).outcome;
    const right = runShot({ weaponId: 'zooka', angleDeg: 55, power: 45, wind: 10 }).outcome;
    expect(right.explosions[0].x).toBeGreaterThan(left.explosions[0].x + 60);
  });

  it('explosions damage nearby cats, knock them back, emit ragdolls on kills and leave far cats alone', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0, 0);
    const victim = makeCat('p2:0', 360, 600, 1, 0);
    const far = makeCat('p3:0', 1000, 600, 2, 0);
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
    expect(Math.abs(v.x - 360)).toBeGreaterThan(5);
    expect(outcome.catTracks.some((tr) => tr.catRef === 'p2:0')).toBe(true);
    expect(outcome.ragdolls.length).toBe(0);
  });

  it('direct explosion damage kills a weakened cat, records the death and emits a ragdoll event', () => {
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
    expect(outcome.ragdolls.length).toBe(1);
    const rd = outcome.ragdolls[0];
    expect(rd.catRef).toBe('p2:0');
    expect(Math.hypot(rd.vx, rd.vy)).toBeGreaterThan(50);
    expect(Number.isFinite(rd.spin)).toBe(true);
    expect(Number.isInteger(rd.seed)).toBe(true);
    // deterministic ragdoll impulse/seed for the same input
    const again = runShot({ terrain: flatTerrain(600), cats: [makeCat('p1:0', 200, 600, 0, 0), Object.assign(makeCat('p2:0', 360, 600, 1, 0), { hp: 15 })], weaponId: 'zooka', angleDeg: 0, power: 60 }).outcome;
    expect(again.ragdolls[0]).toEqual(rd);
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
    const xs = clusterletTracks.map((t) => t.points[Math.min(4, t.points.length - 1)].x);
    expect(new Set(xs.map((x) => Math.round(x))).size).toBeGreaterThan(1);
  });

  it('Laser Pointer is unaffected by wind and gravity and hits fast', () => {
    const a = runShot({ weaponId: 'laser', angleDeg: -20, power: 50, wind: -10 }).outcome;
    const b = runShot({ weaponId: 'laser', angleDeg: -20, power: 50, wind: 10 }).outcome;
    expect(a.projectiles[0].kind).toBe('laser');
    expect(a.explosions[0].x).toBeCloseTo(b.explosions[0].x, 1);
    expect(a.explosions[0].y).toBeCloseTo(b.explosions[0].y, 1);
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
    const { outcome } = runShot({ weaponId: 'catnip', targetX: 640, targetY: 400 });
    const strikes = outcome.projectiles.filter((p) => p.kind === 'strike');
    expect(strikes.length).toBe(5);
    expect(outcome.explosions.length).toBe(5);
    expect(outcome.carves.length).toBe(5);
    for (const ex of outcome.explosions) {
      expect(Math.abs(ex.x - 640)).toBeLessThan(110);
      expect(ex.y).toBeGreaterThan(590);
      expect(ex.y).toBeLessThan(664);
    }
    const times = outcome.explosions.map((e) => e.t);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(0.2);
  });

  it('projectiles vanish with a splash when they hit water', () => {
    const terrain = flatTerrain(600);
    terrain.fillRect(0, 600, WORLD_WIDTH, WORLD_HEIGHT, false);
    const outcome = resolveShot({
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
    });
    expect(outcome.splashes.length).toBeGreaterThanOrEqual(1);
    expect(outcome.explosions.length).toBe(0);
    expect(outcome.carves.length).toBe(0);
  });

  it('cats falling into new craters can drown or take fall damage', () => {
    const terrain = flatTerrain(600);
    terrain.fillRect(0, 600, WORLD_WIDTH, 700, false);
    terrain.fillRect(0, 600, 420, 700, true);
    terrain.fillRect(370, 560, 400, 600, true);
    const shooter = makeCat('p1:0', 150, 600, 0);
    const victim = makeCat('p2:0', 385, 560, 1);
    const { outcome, cats } = runShot({ terrain, cats: [shooter, victim], weaponId: 'zooka', angleDeg: 5, power: 60 });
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
    expect(previewTrajectory({ terrain, wind: 0, weaponId: 'barrage', originX: 200, originY: 570, angleDeg: 45, power: 50 })).toEqual([]);
    const grapple = previewTrajectory({ terrain, wind: 0, weaponId: 'grapple', originX: 200, originY: 570, angleDeg: 90, power: 50 });
    expect(grapple.length).toBeGreaterThan(5);
    expect(grapple[grapple.length - 1].y).toBeLessThan(300);
  });
});

describe('V2 destruction: materials, props, chains, collapse, world blasts', () => {
  it('weapon penetration and terrain materials change crater size in real shots', () => {
    const dirt = flatTerrain(600, 1);
    const rock = flatTerrain(600, 3);
    const shootDown = (terrain: TerrainGrid) => runShot({ terrain, weaponId: 'zooka', angleDeg: -80, power: 30 }).outcome;
    const od = shootDown(dirt);
    const or = shootDown(rock);
    expect(od.explosions.length).toBe(1);
    expect(or.explosions.length).toBe(1);
    expect(countRemoved(rock)).toBeLessThan(countRemoved(dirt) * 0.5);
    // crater op carries penetration/roughness metadata and survives replay
    const op = od.carves[0];
    expect(op.r).toBe(58);
    expect(typeof op.t).toBe('number');
  });

  it('explosive barrels chain-react deterministically and destroy props with real terrain damage', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600);
    const props: SimProp[] = [
      { id: 1, kind: 'barrel', x: 300, y: 600, hp: 26, alive: true },
      { id: 2, kind: 'barrel', x: 330, y: 600, hp: 26, alive: true },
      { id: 3, kind: 'crate', x: 460, y: 600, hp: 20, alive: true },
      { id: 4, kind: 'rock', x: 1000, y: 600, hp: 55, alive: true },
    ];
    const { outcome, terrain: after } = runShot({ terrain, cats: [shooter], weaponId: 'zooka', angleDeg: -10, power: 35, props });
    expect(outcome.propEvents.length).toBeGreaterThanOrEqual(2);
    const deadIds = outcome.propEvents.map((e) => e.id);
    expect(deadIds).toContain(1);
    expect(deadIds).toContain(2);
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(3);
    expect(outcome.explosions.some((e) => e.weaponId === 'barrel')).toBe(true);
    // chain times are staggered after the triggering explosion
    const barrelExplosions = outcome.explosions.filter((e) => e.weaponId === 'barrel');
    expect(barrelExplosions.every((e) => e.t >= outcome.explosions[0].t)).toBe(true);
    // rock far away survives and its hp is untouched
    const rockUpdate = outcome.propUpdates.find((u) => u.id === 4)!;
    expect(rockUpdate.alive).toBe(true);
    expect(rockUpdate.hp).toBe(55);
    // explosion truly carved the terrain
    expect(countRemoved(after)).toBeGreaterThan(5000);
    // determinism of the chain
    const again = runShot({ terrain: flatTerrain(600), cats: [makeCat('p1:0', 200, 600)], weaponId: 'zooka', angleDeg: -10, power: 35, props: props.map((p) => ({ ...p })) });
    expect(JSON.stringify(again.outcome.explosions)).toBe(JSON.stringify(outcome.explosions));
    expect(JSON.stringify(again.outcome.propEvents)).toBe(JSON.stringify(outcome.propEvents));
  });

  it('Scratch Mine projectile places a persistent mine hazard instead of exploding', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600);
    const { outcome } = runShot({ terrain, cats: [shooter], weaponId: 'mine', angleDeg: 45, power: 30 });
    expect(outcome.explosions.length).toBe(0);
    expect(outcome.carves.length).toBe(0);
    const mines = outcome.hazardAdds.filter((h) => h.kind === 'mine');
    expect(mines.length).toBe(1);
    expect(mines[0].ownerId).toBe('p1:0');
    expect(mines[0].radius).toBe(HAZARD_DEFS.triggerRadius);
    expect(mines[0].x).toBeGreaterThan(220);
    expect(mines[0].y).toBeLessThan(600);
  });

  it('projectiles trigger placed mines and mines chain-react in world blasts', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600);
    const mines: SimMine[] = [{ id: 7, x: 290, y: 586, ownerId: 'p2' }];
    const shot = runShot({ terrain, cats: [shooter], weaponId: 'zooka', angleDeg: 0, power: 50, mines });
    expect(shot.outcome.hazardRemoves).toContain(7);
    expect(shot.outcome.explosions.length).toBeGreaterThanOrEqual(1);
    expect(shot.outcome.explosions[0].weaponId).toBe('mine');

    // world blast: mine + adjacent barrel + adjacent mine chain
    const terrain2 = flatTerrain(600);
    const cats = [makeCat('p1:0', 520, 600, 0), makeCat('p2:0', 1100, 600, 1)];
    const props: SimProp[] = [{ id: 9, kind: 'barrel', x: 420, y: 600, hp: 26, alive: true }];
    const chainMines: SimMine[] = [{ id: 12, x: 440, y: 590, ownerId: 'p1' }];
    const world = resolveWorldBlast({
      terrain: terrain2,
      cats,
      wind: 0,
      props,
      mines: chainMines,
      blast: mineBlastSpec(480, 590),
      rngSeed: 99,
    });
    expect(world.weaponId).toBe('mine');
    expect(world.explosions.length).toBeGreaterThanOrEqual(3);
    expect(world.hazardRemoves).toContain(12);
    expect(world.propEvents.some((p) => p.id === 9)).toBe(true);
    expect(cats[0].hp).toBeLessThan(100);
    expect(cats[1].hp).toBe(100);
    expect(world.carves.length).toBeGreaterThanOrEqual(2);
    expect(world.ragdolls.length).toBe(0);
  });

  it('collapsing a cantilevered structure removes collision and drops a cat standing on it', () => {
    const terrain = flatTerrain(600);
    // shooter on the ground
    const shooter = makeCat('p1:0', 300, 600, 0);
    // non-collapsible pillar at x=440..462 rows 400..600; collapsible wood beam on top from x=458..620 at rows 440..448
    terrain.fillRect(440, 400, 462, 600, true, 3, false);
    terrain.fillRect(458, 440, 620, 448, true, 5, true);
    const beamCat = makeCat('p2:0', 560, 440, 1);
    beamCat.grounded = true;
    beamCat.fallStartY = 440;
    const { outcome, cats, terrain: after } = runShot({
      terrain,
      cats: [shooter, beamCat],
      weaponId: 'zooka',
      angleDeg: 43,
      power: 95,
      wind: 0,
    });
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(1);
    expect(outcome.collapses.length).toBeGreaterThan(0);
    const runs = outcome.collapses.flatMap((c) => c.runs);
    expect(runs.some((r) => r.x1 >= 580)).toBe(true);
    // collision geometry really changed: the far end of the beam is gone
    expect(after.isSolid(590, 444)).toBe(false);
    expect(after.isSolid(600, 442)).toBe(false);
    // the cat standing on the beam fell (or took fall damage from the collapse)
    const fell = cats.find((c) => c.ref === 'p2:0')!;
    expect(fell.y > 445 || fell.hp < 100 || !fell.alive).toBe(true);
  });
});

describe('V2 weapon behaviours', () => {
  it('Clawshot fires five pellets in a spread: strong up close, weak at range', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0);
    const near = makeCat('p2:0', 330, 600, 1);
    const far = makeCat('p3:0', 760, 600, 2);
    const { outcome, cats } = runShot({ terrain, cats: [shooter, near, far], weaponId: 'clawshot', angleDeg: 0, power: 70 });
    const pellets = outcome.projectiles.filter((p) => p.kind === 'pellet');
    expect(pellets.length).toBe(5);
    expect(cats.find((c) => c.ref === 'p2:0')!.hp).toBeLessThan(90);
    expect(cats.find((c) => c.ref === 'p3:0')!.hp).toBe(100);
    // spread exists: pellet trajectories diverge
    const endYs = pellets.map((p) => p.points[p.points.length - 1].y);
    expect(Math.max(...endYs) - Math.min(...endYs)).toBeGreaterThan(10);
  });

  it('Tuna Tin uses an adjustable fuse and rolls downhill after landing', () => {
    const short = runShot({ weaponId: 'tunatin', angleDeg: 45, power: 40, fuse: 1.0 }).outcome;
    const long = runShot({ weaponId: 'tunatin', angleDeg: 45, power: 40, fuse: 3.0 }).outcome;
    expect(short.explosions.length).toBe(1);
    expect(long.explosions.length).toBe(1);
    expect(short.explosions[0].t).toBeGreaterThanOrEqual(0.9);
    expect(short.explosions[0].t).toBeLessThan(1.4);
    expect(long.explosions[0].t).toBeGreaterThan(2.8);
    expect(long.explosions[0].t - short.explosions[0].t).toBeGreaterThan(1.6);
    // clamp huge fuse to 4s
    const clamped = runShot({ weaponId: 'tunatin', angleDeg: 45, power: 40, fuse: 99 }).outcome;
    expect(clamped.explosions[0].t).toBeLessThanOrEqual(4.2);

    // rolling on a downslope
    const slope = flatTerrain(600);
    slope.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
    for (let x = 0; x < WORLD_WIDTH; x++) {
      const surf = x < 220 ? 500 : x < 460 ? Math.round(500 + (x - 220) * 0.35) : 584;
      slope.fillRect(x, surf, x + 1, WORLD_HEIGHT, true);
    }
    slope.mainSurface = undefined;
    const cat = makeCat('p1:0', 160, 500);
    const rolled = runShot({ terrain: slope, cats: [cat], weaponId: 'tunatin', angleDeg: 10, power: 25, fuse: 3.0 }).outcome;
    expect(rolled.explosions.length).toBe(1);
    const exX = rolled.explosions[0].x;
    const firstBounceX = rolled.bounces.length > 0 ? rolled.bounces[0].x : 0;
    // it bounces/lands then rolls downhill to the right before exploding
    expect(rolled.bounces.length).toBeGreaterThan(0);
    expect(exX).toBeGreaterThan(firstBounceX + 15);
  });

  it('Paw-Merang flies out, hits multiple cats, never hits its owner and returns home', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 200, 600, 0);
    const a = makeCat('p2:0', 340, 600, 1);
    const b = makeCat('p3:0', 470, 600, 2);
    const { outcome, cats } = runShot({ terrain, cats: [shooter, a, b], weaponId: 'merang', angleDeg: 3, power: 70 });
    const hitRefs = outcome.hits.filter((h) => h.kind === 'direct').map((h) => h.catRef);
    expect(hitRefs).toContain('p2:0');
    expect(hitRefs).not.toContain('p1:0');
    expect(new Set(hitRefs).size).toBe(hitRefs.length); // each cat hit at most once
    expect(new Set(hitRefs).size).toBeGreaterThanOrEqual(1);
    expect(cats.find((c) => c.ref === 'p2:0')!.hp).toBeLessThan(100);
    expect(cats.find((c) => c.ref === 'p1:0')!.hp).toBe(100);
    // track returns toward the owner before disappearing
    const track = outcome.projectiles[0];
    const last = track.points[track.points.length - 1];
    expect(Math.abs(last.x - 200)).toBeLessThan(180);
    expect(track.endT).toBeLessThan(3.3);
  });

  it('Litterbox Drill burrows through terrain, carves a tunnel and detonates at the end', () => {
    const terrain = flatTerrain(600);
    terrain.fillRect(390, 300, 430, 600, true, 3, false); // rock wall
    const shooter = makeCat('p1:0', 200, 600);
    const { outcome, terrain: after } = runShot({ terrain, cats: [shooter], weaponId: 'drill', angleDeg: 10, power: 60 });
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(1);
    const tunnelOps = outcome.carves.filter((c) => Math.abs(c.r - 15) < 0.01);
    expect(tunnelOps.length).toBeGreaterThan(8);
    // carves are time-stamped and ordered
    for (let i = 1; i < tunnelOps.length; i++) expect((tunnelOps[i].t ?? 0) >= (tunnelOps[i - 1].t ?? 0));
    // the wall has a real tunnel hole around the burrow line while rock above remains
    let holePixels = 0;
    for (let x = 395; x < 430; x++) {
      for (let y = 560; y < 600; y++) if (!after.isSolid(x, y)) holePixels++;
    }
    expect(holePixels).toBeGreaterThan(80);
    expect(after.isSolid(410, 350)).toBe(true);
    // final explosion happens beyond the wall
    expect(outcome.explosions[outcome.explosions.length - 1].x).toBeGreaterThan(500);
    expect(previewTrajectory({ terrain: flatTerrain(600), wind: 0, weaponId: 'drill', originX: 200, originY: 586, angleDeg: 10, power: 60 }).length).toBeGreaterThan(20);
  });

  it('Catnip Cloud creates a persistent gas cloud hazard without a blast', () => {
    const { outcome } = runShot({ weaponId: 'cloud', angleDeg: 45, power: 70 });
    expect(outcome.explosions.length).toBe(0);
    expect(outcome.carves.length).toBe(0);
    const clouds = outcome.hazardAdds.filter((h) => h.kind === 'cloud');
    expect(clouds.length).toBe(1);
    expect(clouds[0].radius).toBe(68);
    expect(clouds[0].turnsLeft).toBe(2);
    expect(clouds[0].damage).toBe(8);
    expect(clouds[0].ownerId).toBe('p1:0');
  });

  it('Napalm Tuna explodes and leaves a persistent fire hazard', () => {
    const { outcome } = runShot({ weaponId: 'napalm', angleDeg: 45, power: 70 });
    expect(outcome.explosions.length).toBe(1);
    expect(outcome.explosions[0].weaponId).toBe('napalm');
    expect(outcome.carves.length).toBe(1);
    const fires = outcome.hazardAdds.filter((h) => h.kind === 'fire');
    expect(fires.length).toBe(1);
    expect(fires[0].radius).toBe(58);
    expect(fires[0].turnsLeft).toBe(3);
    expect(fires[0].damage).toBe(12);
    expect(fires[0].t).toBe(outcome.explosions[0].t);
  });

  it('Whisker Barrage drops eight smaller bombs over a wider area than Catnip Strike', () => {
    const barrage = runShot({ weaponId: 'barrage', targetX: 640, targetY: 300 }).outcome;
    const catnip = runShot({ weaponId: 'catnip', targetX: 640, targetY: 300 }).outcome;
    expect(barrage.projectiles.filter((p) => p.kind === 'strike').length).toBe(8);
    expect(barrage.explosions.length).toBe(8);
    expect(barrage.carves.every((c) => c.r === 27)).toBe(true);
    expect(catnip.carves.every((c) => c.r === 37)).toBe(true);
    const spread = (o: typeof barrage) => Math.max(...o.explosions.map((e) => e.x)) - Math.min(...o.explosions.map((e) => e.x));
    expect(spread(barrage)).toBeGreaterThan(spread(catnip));
    // faster cadence: barrage finishes its drops earlier than catnip despite more bombs
    const firstT = (o: typeof barrage) => Math.min(...o.explosions.map((e) => e.t));
    const lastT = (o: typeof barrage) => Math.max(...o.explosions.map((e) => e.t));
    expect(lastT(barrage) - firstT(barrage)).toBeLessThan(lastT(catnip) - firstT(catnip));
  });

  it('Vacuum Vortex pulls cats toward its core, then explodes', () => {
    const terrain = flatTerrain(600);
    const shooter = makeCat('p1:0', 100, 600, 0);
    const near = makeCat('p2:0', 520, 600, 1);
    const far = makeCat('p3:0', 1050, 600, 2);
    const { outcome, cats } = runShot({ terrain, cats: [shooter, near, far], weaponId: 'vortex', angleDeg: 45, power: 70 });
    expect(outcome.vortexes.length).toBe(1);
    const v = outcome.vortexes[0];
    expect(v.radius).toBe(172);
    expect(v.tEnd - v.tStart).toBeCloseTo(1.3, 5);
    const finalBlast = outcome.explosions.find((e) => e.weaponId === 'vortex');
    expect(finalBlast).toBeTruthy();
    expect(finalBlast!.t).toBeCloseTo(v.tEnd, 4);
    expect(finalBlast!.radius).toBe(96);
    const n = cats.find((c) => c.ref === 'p2:0')!;
    const f = cats.find((c) => c.ref === 'p3:0')!;
    // pulled toward the vortex center during the suction window, then damaged by the final blast
    expect(n.hp).toBeLessThan(100);
    expect(f.hp).toBe(100);
    let pulledMinX = Infinity;
    for (const tr of outcome.catTracks) {
      if (tr.catRef !== 'p2:0') continue;
      for (let i = 0; i < tr.points.length; i++) {
        const tt = tr.t0 + i * SIM_DT;
        if (tt <= v.tEnd - 0.05) pulledMinX = Math.min(pulledMinX, tr.points[i].x);
      }
    }
    expect(pulledMinX).toBeLessThan(510);
    expect(cats.find((c) => c.ref === 'p2:0')!.x !== 520 || outcome.catTracks.some((tr) => tr.catRef === 'p2:0')).toBe(true);
  });

  it('PAW-CALYPSE CANNON creates a colossal crater and knockback', () => {
    const cannon = runShot({ weaponId: 'cannon', angleDeg: 45, power: 70 }).outcome;
    const zooka = runShot({ weaponId: 'zooka', angleDeg: 45, power: 70 }).outcome;
    const ex = cannon.explosions[0];
    expect(ex.radius).toBe(150);
    expect(cannon.carves[0].r).toBe(125);
    // huge terrain deformation compared to a zooka with identical aim
    const terrainC = flatTerrain(600);
    const terrainZ = flatTerrain(600);
    runShot({ terrain: terrainC, weaponId: 'cannon', angleDeg: 45, power: 70 });
    runShot({ terrain: terrainZ, weaponId: 'zooka', angleDeg: 45, power: 70 });
    expect(countRemoved(terrainC)).toBeGreaterThan(countRemoved(terrainZ) * 2.5);

    // massive damage + knockback near ground zero
    const terrain2 = flatTerrain(600);
    const targetX = ex.x;
    const shooter = makeCat('p1:0', 200, 600, 0);
    const victim = makeCat('p2:0', targetX, 600, 1);
    const { cats } = runShot({ terrain: terrain2, cats: [shooter, victim], weaponId: 'cannon', angleDeg: 45, power: 70 });
    const v = cats.find((c) => c.ref === 'p2:0')!;
    expect(v.hp).toBeLessThan(30);
  });
});

describe('V3 explosive chaos physics', () => {
  it('launches nearby cats much farther than V2 and keeps falloff distance-dependent', () => {
    const terrain = flatTerrain(600);
    const near = makeCat('p1:0', 800, 600, 0);
    const mid = makeCat('p2:0', 850, 600, 1);
    const far = makeCat('p3:0', 950, 600, 2);
    const outcome = resolveWorldBlast({
      terrain,
      cats: [near, mid, far],
      wind: 0,
      rngSeed: 1,
      blast: {
        x: 780,
        y: 590,
        damage: 30,
        radius: 90,
        carveRadius: 0,
        knockback: 360,
        penetration: 1,
        roughness: 0,
        weaponId: 'zooka',
        kind: 'rocket',
      },
    });
    const nearTrack = outcome.catTracks.find((t) => t.catRef === 'p1:0')!;
    const midTrack = outcome.catTracks.find((t) => t.catRef === 'p2:0')!;
    expect(nearTrack).toBeTruthy();
    expect(near.x - 800).toBeGreaterThan(150); // V2 center-ish rockets moved a fraction of this
    expect(mid.x - 850).toBeGreaterThan(50);
    expect(near.x - 800).toBeGreaterThan(mid.x - 850);
    expect(Math.min(...nearTrack.points.map((p) => p.y))).toBeLessThan(600 - 20);
    expect(Math.min(...midTrack.points.map((p) => p.y))).toBeLessThan(600);
    expect(far.hp).toBe(100);
    expect(outcome.hits.length).toBe(2);
  });

  it('gives heavy ordnance much stronger impulse identity and vertical launches', () => {
    const runBlast = (weaponId: 'zooka' | 'cannon') => {
      const terrain = flatTerrain(600);
      const cat = makeCat('p1:0', 800, 600, 0);
      const outcome = resolveWorldBlast({
        terrain,
        cats: [cat],
        wind: 0,
        rngSeed: 1,
        blast: {
          x: 800,
          y: 598,
          damage: 20,
          radius: weaponId === 'cannon' ? 160 : 90,
          carveRadius: 0,
          knockback: weaponId === 'cannon' ? 680 : 360,
          penetration: 1,
          roughness: 0,
          weaponId,
          kind: weaponId === 'cannon' ? 'cannon' : 'rocket',
        },
      });
      const track = outcome.catTracks.find((t) => t.catRef === 'p1:0')!;
      const maxDistance = Math.max(...track.points.map((p) => Math.hypot(p.x - 800, p.y - 600)));
      return {
        cat,
        minY: Math.min(...track.points.map((p) => p.y)),
        distance: maxDistance,
      };
    };
    const zooka = runBlast('zooka');
    const cannon = runBlast('cannon');
    expect(zooka.minY).toBeLessThan(600 - 150); // strong vertical launch
    expect(cannon.minY).toBeLessThan(zooka.minY - 60);
    expect(cannon.distance).toBeGreaterThan(zooka.distance * 1.6);
    expect(cannon.cat.hp).toBeLessThan(100);
  });

  it('includes impact hits from powerful collisions in the shot outcome', () => {
    const terrain = flatTerrain(600);
    terrain.fillRect(480, 300, 502, 600, true, 3);
    const cat = makeCat('p1:0', 450, 600, 0);
    const outcome = resolveWorldBlast({
      terrain,
      cats: [cat],
      wind: 0,
      rngSeed: 2,
      blast: {
        x: 400,
        y: 592,
        damage: 5,
        radius: 90,
        carveRadius: 0,
        knockback: 520,
        penetration: 1,
        roughness: 0,
        weaponId: 'zooka',
        kind: 'rocket',
      },
    });
    expect(outcome.hits.some((h) => h.kind === 'impact')).toBe(true);
    expect(cat.x).toBeLessThanOrEqual(472.5);
    expect(cat.hp).toBeLessThan(100);
  });

  it('chains multiple explosions and still ends with finite stable cat state', () => {
    const mines: SimMine[] = [
      { id: 1, x: 760, y: 590, ownerId: 'p2' },
      { id: 2, x: 820, y: 590, ownerId: 'p2' },
    ];
    const runChain = () => {
      const terrain = flatTerrain(600);
      const cat = makeCat('p1:0', 800, 600, 0);
      const outcome = resolveWorldBlast({
        terrain,
        cats: [cat],
        wind: 0,
        rngSeed: 1,
        mines,
        blast: {
          x: 800,
          y: 592,
          damage: 20,
          radius: 120,
          carveRadius: 0,
          knockback: 360,
          penetration: 1,
          roughness: 0,
          weaponId: 'zooka',
          kind: 'rocket',
        },
      });
      return { outcome, cat };
    };
    const first = runChain();
    const second = runChain();
    const outcome = first.outcome;
    const cat = first.cat;
    expect(outcome.explosions.length).toBeGreaterThanOrEqual(3);
    expect(Number.isFinite(cat.x) && Number.isFinite(cat.y)).toBe(true);
    expect(cat.alive === false || (cat.hp >= 0 && cat.hp <= 100)).toBe(true);
    const final = outcome.finalCats.find((c) => c.ref === 'p1:0')!;
    expect(Number.isFinite(final.x) && Number.isFinite(final.y)).toBe(true);
    expect(JSON.stringify(outcome)).toBe(JSON.stringify(second.outcome));
  });
});
