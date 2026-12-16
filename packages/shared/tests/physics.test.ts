import { describe, expect, it } from 'vitest';
import {
  CAT_HEIGHT,
  CAT_JUMP_SPEED,
  CAT_SKINS,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WEAPON_IDS,
  catCollides,
  generateTerrain,
  getMuzzle,
  mulberry32,
  rollWind,
  speedForPower,
  stepCatPhysics,
  tryJump,
  walkCat,
  WEAPONS,
  type PhysicsCat,
  type TerrainGrid,
} from '../src/index';

function flatTerrain(groundY: number, height = WORLD_HEIGHT): TerrainGrid {
  const t = generateTerrain(1, 'grassland').clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, height, true);
  return t;
}

function makeCat(x: number, y: number): PhysicsCat {
  return { x, y, hp: 100, alive: true, facing: 1, vx: 0, vy: 0, grounded: true, fallStartY: y };
}

describe('cat pixel sprites', () => {
  it('all six skins are 16x16 with valid tokens', () => {
    const allowed = new Set(['.', 'O', 'D', 'L', 'E', 'K', 'N', 'M', 'B', 'S', 'W', 'P', 'R', 'C', 'G']);
    expect(CAT_SKINS.length).toBe(6);
    const ids = new Set<string>();
    for (const skin of CAT_SKINS) {
      expect(ids.has(skin.id)).toBe(false);
      ids.add(skin.id);
      expect(skin.grid.length).toBe(16);
      for (const row of skin.grid) {
        expect(row.length).toBe(16);
        for (const ch of row) {
          expect(allowed.has(ch)).toBe(true);
          if (ch !== '.' && ch !== 'C') expect(skin.colors[ch]).toBeTruthy();
        }
      }
    }
  });
});

describe('weapon definitions', () => {
  it('defines the five required weapons with distinct roles', () => {
    expect(WEAPON_IDS).toEqual(['zooka', 'yarn', 'hairball', 'laser', 'catnip']);
    expect(WEAPONS.zooka.aimMode).toBe('angle');
    expect(WEAPONS.catnip.aimMode).toBe('target');
    expect(WEAPONS.hairball.splitCount).toBe(5);
    expect(WEAPONS.catnip.strikeCount).toBe(5);
    expect(WEAPONS.zooka.ammo).toBe(-1);
    expect(WEAPONS.catnip.ammo).toBe(1);
    const low = speedForPower(WEAPONS.zooka, 5);
    const high = speedForPower(WEAPONS.zooka, 100);
    expect(high).toBeGreaterThan(low);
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

    // wall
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
    // Build a gentle 3px stair slope from x=260 to 340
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
    expect(tryJump(cat)).toBe(true);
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

  it('drowns in water when falling off the map edge', () => {
    const terrain = generateTerrain(5, 'grassland').clone();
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
    terrain.fillRect(280, 490, 320, 520, false);
    stepCatPhysics(terrain, cat, 1 / 60);
    expect(cat.grounded).toBe(false);
    for (let i = 0; i < 60; i++) stepCatPhysics(terrain, cat, 1 / 60);
    expect(cat.y).toBeGreaterThan(500);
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
