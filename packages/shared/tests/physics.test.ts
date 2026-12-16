import { describe, expect, it } from 'vitest';
import {
  AIR_CONTROL_MAX_SPEED,
  CAT_HEIGHT,
  CAT_JUMP_HORIZONTAL_SPEED,
  CAT_JUMP_SPEED,
  CAT_SKINS,
  GRAPPLE_MAX_TIME,
  GRAPPLE_RANGE,
  THEME_IDS,
  WATER_Y,
  WEAPON_IDS,
  WEAPONS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  applyAirControl,
  catCollides,
  clampFuseFor,
  generateTerrain,
  getMuzzle,
  getNextUnlockRound,
  getUnlockedWeaponIds,
  getWeaponsUnlockedAtRound,
  isWeaponUnlocked,
  mulberry32,
  resolveGrapple,
  rollWind,
  slideCatOnIce,
  speedForPower,
  stepCatPhysics,
  stepGrappleCat,
  tryJump,
  walkCat,
  type PhysicsCat,
  type TerrainGrid,
} from '../src/index';

function flatTerrain(groundY: number, height = WORLD_HEIGHT, material = 1): TerrainGrid {
  const t = generateTerrain(1, 'garden').clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, height, true, material);
  t.mainSurface = undefined;
  return t;
}

function makeCat(x: number, y: number): PhysicsCat {
  return { x, y, hp: 100, alive: true, facing: 1, vx: 0, vy: 0, grounded: true, fallStartY: y };
}

describe('V2 cat sprites', () => {
  it('defines six detailed 24x24 cats', () => {
    expect(CAT_SKINS.length).toBe(6);
    for (const skin of CAT_SKINS) {
      expect(skin.grid.length).toBe(24);
      expect(skin.colors.K).toBeTruthy();
      expect(skin.colors.P).toBeTruthy();
    }
  });
});

describe('V2 weapon arsenal & progression', () => {
  it('defines 16 distinct weapons including all V1 weapons and 11 new ones', () => {
    expect(WEAPON_IDS).toEqual([
      'zooka',
      'yarn',
      'laser',
      'clawshot',
      'tunatin',
      'mine',
      'merang',
      'hairball',
      'drill',
      'grapple',
      'cloud',
      'catnip',
      'barrage',
      'napalm',
      'vortex',
      'cannon',
    ]);
    for (const v1 of ['zooka', 'yarn', 'hairball', 'laser', 'catnip']) expect(WEAPON_IDS).toContain(v1);
    expect(WEAPONS.zooka.aimMode).toBe('angle');
    expect(WEAPONS.catnip.aimMode).toBe('target');
    expect(WEAPONS.barrage.aimMode).toBe('target');
    expect(WEAPONS.hairball.splitCount).toBe(5);
    expect(WEAPONS.catnip.strikeCount).toBe(5);
    expect(WEAPONS.barrage.strikeCount).toBe(8);
    expect(WEAPONS.clawshot.spreadCount).toBe(5);
    expect(WEAPONS.grapple.utility).toBe('grapple');
    expect(WEAPONS.tunatin.fuseConfig?.min).toBe(1);
    expect(WEAPONS.tunatin.fuseConfig?.max).toBe(4);
    expect(WEAPONS.zooka.ammo).toBe(-1);
    expect(WEAPONS.catnip.ammo).toBe(1);
    expect(WEAPONS.cannon.ammo).toBe(1);
    expect(WEAPONS.vortex.ammo).toBe(1);
    expect(WEAPONS.mine.ammo).toBe(2);
    expect(WEAPONS.barrage.ammo).toBe(1);
    expect(WEAPONS.napalm.ammo).toBe(1);
    const low = speedForPower(WEAPONS.zooka, 5);
    const high = speedForPower(WEAPONS.zooka, 100);
    expect(high).toBeGreaterThan(low);
  });

  it('encodes the progressive unlock schedule as data', () => {
    expect(getUnlockedWeaponIds(1).sort()).toEqual(['clawshot', 'laser', 'yarn', 'zooka'].sort());
    expect(getUnlockedWeaponIds(2).sort()).toEqual(['clawshot', 'laser', 'merang', 'mine', 'tunatin', 'yarn', 'zooka'].sort());
    expect(getWeaponsUnlockedAtRound(3).sort()).toEqual(['cloud', 'drill', 'grapple', 'hairball'].sort());
    expect(getWeaponsUnlockedAtRound(4).sort()).toEqual(['barrage', 'catnip', 'napalm'].sort());
    expect(getWeaponsUnlockedAtRound(5)).toEqual([]);
    expect(getWeaponsUnlockedAtRound(6).sort()).toEqual(['cannon', 'vortex'].sort());
    expect(getUnlockedWeaponIds(6).length).toBe(16);
    expect(isWeaponUnlocked('catnip', 3)).toBe(false);
    expect(isWeaponUnlocked('catnip', 4)).toBe(true);
    expect(isWeaponUnlocked('cannon', 5)).toBe(false);
    expect(isWeaponUnlocked('zooka', 1)).toBe(true);
    expect(getNextUnlockRound(1)).toBe(2);
    expect(getNextUnlockRound(4)).toBe(6);
    expect(getNextUnlockRound(6)).toBeNull();
    // every weapon unlock round is defined and within schedule
    for (const id of WEAPON_IDS) expect([1, 2, 3, 4, 6]).toContain(WEAPONS[id].unlockRound);
    // fuse clamping for Tuna Tin
    expect(clampFuseFor(WEAPONS.tunatin, 99)).toBe(4);
    expect(clampFuseFor(WEAPONS.tunatin, -5)).toBe(1);
    expect(clampFuseFor(WEAPONS.tunatin, 2.3)).toBe(2.5);
    expect(clampFuseFor(WEAPONS.tunatin, 1.4)).toBe(1.5);
    expect(clampFuseFor(WEAPONS.zooka, 2)).toBe(-1);
  });

  it('getMuzzle points along the aim angle', () => {
    const right = getMuzzle(100, 500, 0);
    const up = getMuzzle(100, 500, 90);
    expect(right.x).toBeGreaterThanOrEqual(116);
    expect(right.y).toBeCloseTo(500 - CAT_HEIGHT / 2 - 2, 1);
    expect(up.y).toBeLessThan(500 - CAT_HEIGHT / 2 - 15);
  });
});

describe('cat physics', () => {
  it('walks along flat ground and is blocked by walls', () => {
    const terrain = flatTerrain(500);
    const cat = makeCat(200, 500);
    for (let i = 0; i < 60; i++) {
      walkCat(terrain, cat, 1, 1 / 60);
      stepCatPhysics(terrain, cat, 1 / 60);
    }
    expect(cat.x).toBeGreaterThan(280);
    expect(cat.y).toBe(500);
    expect(cat.grounded).toBe(true);
    expect(cat.facing).toBe(1);

    terrain.fillRect(400, 300, 420, 500, true);
    const before = cat.x;
    for (let i = 0; i < 240; i++) {
      walkCat(terrain, cat, 1, 1 / 60);
      stepCatPhysics(terrain, cat, 1 / 60);
    }
    expect(cat.x).toBeGreaterThan(before);
    expect(cat.x).toBeLessThanOrEqual(392.5);
    expect(catCollides(terrain, cat.x, cat.y)).toBe(false);
  });

  it('climbs small slopes but cannot climb tall walls', () => {
    const terrain = flatTerrain(500);
    for (let x = 260; x < 360; x++) {
      const step = Math.min(12, Math.floor((x - 260) / 10) * 3);
      terrain.fillRect(x, 500 - step, x + 1, 500, true);
    }
    const cat = makeCat(230, 500);
    let minY = 500;
    for (let i = 0; i < 120; i++) {
      walkCat(terrain, cat, 1, 1 / 60);
      stepCatPhysics(terrain, cat, 1 / 60);
      minY = Math.min(minY, cat.y);
    }
    expect(cat.x).toBeGreaterThan(300);
    expect(minY).toBeLessThan(490);
    expect(catCollides(terrain, cat.x, cat.y)).toBe(false);

    const terrain2 = flatTerrain(500);
    terrain2.fillRect(300, 400, 330, 500, true);
    const cat2 = makeCat(250, 500);
    for (let i = 0; i < 180; i++) {
      walkCat(terrain2, cat2, 1, 1 / 60);
      stepCatPhysics(terrain2, cat2, 1 / 60);
    }
    expect(cat2.x).toBeLessThan(296);
    expect(catCollides(terrain2, cat2.x, cat2.y)).toBe(false);
  });

  it('jumps, lands and takes fall damage from high drops', () => {
    const terrain = flatTerrain(500);
    const cat = makeCat(200, 500);
    expect(tryJump(cat, 0)).toBe(true);
    expect(cat.vy).toBe(-CAT_JUMP_SPEED);
    let maxHeight = 0;
    let landed = false;
    for (let i = 0; i < 180; i++) {
      const evs = stepCatPhysics(terrain, cat, 1 / 60);
      maxHeight = Math.max(maxHeight, 500 - cat.y);
      if (evs.some((e) => e.type === 'land')) landed = true;
      if (cat.grounded) break;
    }
    expect(maxHeight).toBeGreaterThan(35);
    expect(landed).toBe(true);
    expect(cat.y).toBe(500);
    expect(cat.hp).toBe(100);

    const faller = makeCat(600, 120);
    faller.grounded = false;
    let fallEvent: { amount: number } | null = null;
    for (let i = 0; i < 300 && !faller.grounded; i++) {
      const evs = stepCatPhysics(terrain, faller, 1 / 60);
      for (const e of evs) if (e.type === 'fallDamage') fallEvent = e;
    }
    expect(faller.grounded).toBe(true);
    expect(fallEvent).not.toBeNull();
    expect(fallEvent!.amount).toBeGreaterThan(20);
    expect(faller.hp).toBeLessThan(100);
  });

  it('supports directional jumps (left, right, vertical), air control and no double jumps', () => {
    const terrain = flatTerrain(520);
    // vertical jump: no horizontal impulse
    const vertical = makeCat(300, 520);
    expect(tryJump(vertical, 0)).toBe(true);
    expect(vertical.vy).toBe(-CAT_JUMP_SPEED);
    expect(vertical.vx).toBe(0);
    expect(tryJump(vertical, 1)).toBe(false); // no double jump while airborne

    // diagonal right jump
    const right = makeCat(300, 520);
    expect(tryJump(right, 1)).toBe(true);
    expect(right.vx).toBe(CAT_JUMP_HORIZONTAL_SPEED);
    expect(right.facing).toBe(1);
    const x0 = right.x;
    for (let i = 0; i < 20; i++) stepCatPhysics(terrain, right, 1 / 60);
    expect(right.x).toBeGreaterThan(x0 + 15);
    expect(right.grounded).toBe(false);

    // diagonal left jump
    const left = makeCat(300, 520);
    expect(tryJump(left, -1)).toBe(true);
    expect(left.vx).toBe(-CAT_JUMP_HORIZONTAL_SPEED);
    expect(left.facing).toBe(-1);
    for (let i = 0; i < 20; i++) stepCatPhysics(terrain, left, 1 / 60);
    expect(left.x).toBeLessThan(300 - 15);

    // air control accelerates horizontally but is capped and cannot act on the ground
    const air = makeCat(300, 520);
    tryJump(air, 0);
    expect(applyAirControl(air, 1, 1 / 60)).toBe(true);
    for (let i = 0; i < 60; i++) applyAirControl(air, 1, 1 / 60);
    expect(air.vx).toBeLessThanOrEqual(AIR_CONTROL_MAX_SPEED + 0.001);
    expect(air.vx).toBeGreaterThan(100);
    const groundedCat = makeCat(300, 520);
    expect(applyAirControl(groundedCat, 1, 1 / 60)).toBe(false);
    expect(groundedCat.vx).toBe(0);
  });

  it('slides farther on ice and decelerates slowly when input stops', () => {
    const normal = flatTerrain(500);
    const ice = flatTerrain(500, WORLD_HEIGHT, 4);
    const a = makeCat(200, 500);
    const b = makeCat(200, 500);
    for (let i = 0; i < 40; i++) {
      slideCatOnIce(normal, a, 1, 1 / 60);
      slideCatOnIce(ice, b, 1, 1 / 60);
      stepCatPhysics(normal, a, 1 / 60);
      stepCatPhysics(ice, b, 1 / 60);
    }
    const normalX = a.x;
    const iceX = b.x;
    expect(iceX).toBeGreaterThan(normalX);
    expect(b.vx).toBeGreaterThan(80);
    // release input on ice: cat keeps sliding with residual velocity
    for (let i = 0; i < 30; i++) {
      slideCatOnIce(ice, b, 0, 1 / 60);
      stepCatPhysics(ice, b, 1 / 60);
    }
    expect(b.x).toBeGreaterThan(iceX + 8);
    expect(Math.abs(b.vx)).toBeLessThan(110);
    // normal terrain walk resets vx and stops quickly
    for (let i = 0; i < 3; i++) slideCatOnIce(normal, a, 0, 1 / 60);
    expect(Math.abs(a.vx)).toBeLessThan(40);
  });

  it('drowns in water when falling off the map edge', () => {
    const terrain = generateTerrain(5, 'garden').clone();
    terrain.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
    terrain.fillRect(0, 500, 400, WORLD_HEIGHT, true);
    const cat = makeCat(600, 300);
    cat.grounded = false;
    let drowned = false;
    for (let i = 0; i < 400 && cat.alive; i++) {
      const evs = stepCatPhysics(terrain, cat, 1 / 60);
      if (evs.some((e) => e.type === 'water')) drowned = true;
    }
    expect(drowned).toBe(true);
    expect(cat.alive).toBe(false);
    expect(cat.y).toBeGreaterThan(WATER_Y);
  });

  it('falls when the terrain beneath its feet is destroyed', () => {
    const terrain = flatTerrain(500);
    const cat = makeCat(300, 500);
    expect(stepCatPhysics(terrain, cat, 1 / 60)).toEqual([]);
    expect(cat.grounded).toBe(true);
    terrain.fillRect(280, 490, 320, 550, false);
    stepCatPhysics(terrain, cat, 1 / 60);
    expect(cat.grounded).toBe(false);
    for (let i = 0; i < 60; i++) stepCatPhysics(terrain, cat, 1 / 60);
    expect(cat.y).toBeGreaterThan(500);
  });

  it('yarn grapple ray hits terrain within range and misses open sky', () => {
    const terrain = flatTerrain(600);
    const hit = resolveGrapple(terrain, 200, 500, -45);
    expect(hit.hit).toBe(true);
    expect(hit.y).toBeGreaterThanOrEqual(600);
    expect(hit.dist).toBeLessThanOrEqual(GRAPPLE_RANGE);
    // wall to the right
    terrain.fillRect(340, 300, 360, 600, true);
    const hitWall = resolveGrapple(terrain, 200, 520, 0);
    expect(hitWall.hit).toBe(true);
    expect(hitWall.x).toBeGreaterThanOrEqual(340);
    expect(hitWall.x).toBeLessThanOrEqual(344);
    // straight up is open sky
    const miss = resolveGrapple(terrain, 200, 500, 90);
    expect(miss.hit).toBe(false);
    expect(miss.dist).toBe(GRAPPLE_RANGE);
  });

  it('grapple pull moves the cat toward the anchor, ends at the anchor, and does not cause fall damage', () => {
    const terrain = flatTerrain(600);
    const cat = makeCat(200, 600);
    cat.grounded = false;
    const startDist = Math.hypot(400 - cat.x, 300 - (cat.y - CAT_HEIGHT / 2));
    const gs = { anchorX: 400, anchorY: 300, ropeLength: startDist, elapsed: 0 };
    let done = false;
    let steps = 0;
    while (!done && steps < 200) {
      cat.grounded = false;
      const res = stepGrappleCat(terrain, cat, gs, 1 / 60);
      done = res.done;
      steps++;
      if (done) break;
    }
    expect(done).toBe(true);
    expect(gs.elapsed).toBeLessThanOrEqual(GRAPPLE_MAX_TIME + 0.02);
    const endDist = Math.hypot(400 - cat.x, 300 - (cat.y - CAT_HEIGHT / 2));
    expect(endDist).toBeLessThan(startDist - 120);
    expect(cat.x).toBeGreaterThan(230);
    expect(cat.y).toBeLessThan(600);
    expect(cat.hp).toBe(100);
  });

  it('wind rolls stay inside the allowed range', () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 200; i++) {
      const w = rollWind(rng);
      expect(w).toBeGreaterThanOrEqual(-10);
      expect(w).toBeLessThanOrEqual(10);
      expect(Number.isInteger(w)).toBe(true);
    }
  });
});

describe('V2 environments sanity', () => {
  it('exposes five environment ids', () => {
    expect(THEME_IDS).toEqual(['garden', 'junkyard', 'arctic', 'volcano', 'kitchen']);
  });
});

describe('V3 collision impacts & velocity stability', () => {
  it('applies capped impact damage when a fast airborne cat slams into a wall', () => {
    const terrain = flatTerrain(500);
    terrain.fillRect(400, 300, 420, 500, true, 3);
    const cat = makeCat(360, 460);
    cat.grounded = false;
    cat.vx = 900;
    cat.vy = 0;
    let impact: { amount: number; killed: boolean } | null = null;
    for (let i = 0; i < 60 && !impact; i++) {
      const evs = stepCatPhysics(terrain, cat, 1 / 60);
      for (const e of evs) if (e.type === 'impact') impact = e;
      if (cat.grounded) break;
    }
    expect(impact).not.toBeNull();
    expect(impact!.amount).toBeGreaterThan(0);
    expect(impact!.amount).toBeLessThanOrEqual(26);
    expect(cat.hp).toBeLessThan(100);
    expect(cat.x).toBeLessThanOrEqual(392.5);
    expect(catCollides(terrain, cat.x, cat.y)).toBe(false);
  });

  it('emits impact damage on hard landings while keeping fall damage intact', () => {
    const terrain = flatTerrain(900);
    const cat = makeCat(200, 100);
    cat.grounded = false;
    cat.vy = 950;
    let impactDmg = 0;
    let fallDmg = 0;
    for (let i = 0; i < 120 && !cat.grounded; i++) {
      for (const ev of stepCatPhysics(terrain, cat, 1 / 60)) {
        if (ev.type === 'impact') impactDmg += ev.amount;
        if (ev.type === 'fallDamage') fallDmg += ev.amount;
      }
    }
    expect(cat.grounded).toBe(true);
    expect(fallDmg).toBeGreaterThan(40);
    expect(impactDmg).toBeGreaterThan(0);
    expect(cat.hp).toBe(Math.max(0, 100 - fallDmg - impactDmg));
    expect(cat.alive).toBe(cat.hp > 0);
  });

  it('caps runaway horizontal/vertical velocity before physics integration', () => {
    const terrain = flatTerrain(500);
    const cat = makeCat(300, 400);
    cat.grounded = false;
    cat.vx = 5000;
    cat.vy = -5000;
    for (let i = 0; i < 30; i++) {
      stepCatPhysics(terrain, cat, 1 / 60);
      expect(Math.hypot(cat.vx, cat.vy)).toBeLessThanOrEqual(1150.001);
      expect(Number.isFinite(cat.x) && Number.isFinite(cat.y)).toBe(true);
      expect(catCollides(terrain, cat.x, cat.y)).toBe(false);
    }
  });
});
