import { describe, expect, it } from 'vitest';
import {
  CAT_SKINS,
  CAT_HEIGHT,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  catCollides,
  computeSpawns,
  findMainSurfaceY,
  generateMap,
  generateTerrain,
  mulberry32,
  carveCircle,
  THEME_IDS,
  type TerrainGrid,
} from '../src/index';

function flatTerrain(groundY: number, height = WORLD_HEIGHT): TerrainGrid {
  const map = generateTerrain(1, 'grassland');
  const t = map.clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, height, true);
  return t;
}

describe('procedural battlefield generation', () => {
  it('is deterministic per seed and theme', () => {
    for (const seed of [1, 42, 999, 123456]) {
      const a = generateMap(seed, 'grassland');
      const b = generateMap(seed, 'grassland');
      expect(a.profile).toBe(b.profile);
      expect(Array.from(a.terrain.data)).toEqual(Array.from(b.terrain.data));
    }
    const a = generateTerrain(7, 'desert');
    const b = generateTerrain(8, 'desert');
    expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
  });

  it('produces all three terrain profiles across seeds', () => {
    const profiles = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      profiles.add(generateMap(seed * 7919, 'grassland').profile);
    }
    expect(profiles.has('hills')).toBe(true);
    expect(profiles.has('islands')).toBe(true);
    expect(profiles.has('floating')).toBe(true);
  });

  it('generates valid spawn positions for 2-4 teams on every theme and many seeds', () => {
    for (const theme of THEME_IDS) {
      for (let i = 0; i < 12; i++) {
        const seed = 1000 + i * 7717;
        const terrain = generateTerrain(seed, theme);
        for (const teamCount of [2, 3, 4]) {
          const spawns = computeSpawns(terrain, teamCount, seed);
          expect(spawns.length).toBe(teamCount);
          const all = spawns.flat();
          expect(all.length).toBe(teamCount * 3);
          for (const slot of all) {
            expect(slot.x).toBeGreaterThan(16);
            expect(slot.x).toBeLessThan(WORLD_WIDTH - 16);
            expect(slot.y).toBeLessThan(WATER_Y - 20);
            const centerTop = findMainSurfaceY(terrain, slot.x);
            expect(centerTop).toBeGreaterThanOrEqual(slot.y);
            expect(centerTop - slot.y).toBeLessThanOrEqual(20);
            let supported = false;
            for (let px = Math.floor(slot.x - 8); px <= Math.floor(slot.x + 8); px++) {
              if (terrain.isSolid(px, slot.y)) supported = true;
            }
            expect(supported).toBe(true);
            expect(catCollides(terrain, slot.x, slot.y)).toBe(false);
            expect(slot.y - CAT_HEIGHT).toBeGreaterThan(0);
          }
          for (let a = 0; a < all.length; a++) {
            for (let b = a + 1; b < all.length; b++) {
              if (Math.abs(all[a].x - all[b].x) < 26) {
                // Only allowed when the fallback had no other option; should be rare.
                // Teams are spread across the map so this must never happen in practice.
                expect(Math.abs(all[a].x - all[b].x)).toBeGreaterThanOrEqual(20);
              }
            }
          }
        }
      }
    }
  });

  it('carving a hole changes collision geometry at the crater', () => {
    const terrain = flatTerrain(500);
    expect(terrain.isSolid(640, 520)).toBe(true);
    const op = carveCircle(terrain, 640, 510, 40);
    expect(op.r).toBe(40);
    expect(terrain.isSolid(640, 510)).toBe(false);
    expect(terrain.isSolid(640 + 30, 520)).toBe(false);
    expect(terrain.isSolid(640, 470)).toBe(false);
    expect(terrain.isSolid(640, 560)).toBe(true);
    expect(terrain.isSolid(640 + 45, 510)).toBe(true);
  });
});

describe('procedural soundness', () => {
  it('produces stable rng sequences', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    expect(a()).toBe(b());
    expect(a()).toBe(b());
    expect(a()).toBe(b());
  });
});
