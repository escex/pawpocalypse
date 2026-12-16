import { describe, expect, it } from 'vitest';
import {
  CAT_HEIGHT,
  CAT_SKINS,
  MATERIALS,
  THEME_IDS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  applyCarveOps,
  carveCircle,
  catCollides,
  collapseUnsupported,
  computeSpawns,
  findMainSurfaceY,
  generateMap,
  generateProps,
  generateTerrain,
  mulberry32,
  terrainSurfaceY,
  type TerrainGrid,
} from '../src/index';

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function flatTerrain(groundY: number, height = WORLD_HEIGHT, material = 1): TerrainGrid {
  const map = generateTerrain(1, 'garden');
  const t = map.clone();
  t.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT, false);
  t.fillRect(0, groundY, WORLD_WIDTH, height, true, material);
  t.mainSurface = undefined;
  return t;
}

describe('V2 cat sprites', () => {
  it('all six cats are 24x24 with valid tokens and 16-bit palettes', () => {
    const allowed = new Set(['.', 'O', 'D', 'S', 'L', 'K', 'E', 'P', 'W', 'N', 'M', 'B', 'C', 'G', 'H', 'Y']);
    expect(CAT_SKINS.length).toBe(6);
    const ids = new Set<string>();
    let totalCells = 0;
    for (const skin of CAT_SKINS) {
      expect(ids.has(skin.id)).toBe(false);
      ids.add(skin.id);
      expect(skin.grid.length).toBe(24);
      for (const row of skin.grid) {
        expect(row.length).toBe(24);
        for (const ch of row) {
          expect(allowed.has(ch)).toBe(true);
          if (ch !== '.' && ch !== 'C') {
            expect(skin.colors[ch]).toBeTruthy();
            totalCells++;
          }
        }
      }
    }
    // richer palette usage than V1 (6 colors per skin minimum)
    for (const skin of CAT_SKINS) expect(Object.keys(skin.colors).length).toBeGreaterThanOrEqual(12);
    expect(totalCells).toBeGreaterThan(6 * 250);
  });
});

describe('V2 procedural battlefield generation', () => {
  it('is deterministic per seed and environment', () => {
    for (const seed of [1, 42, 999, 123456]) {
      for (const env of THEME_IDS) {
        const a = generateMap(seed, env);
        const b = generateMap(seed, env);
        expect(a.profile).toBe(b.profile);
        expect(bytesEqual(a.terrain.data, b.terrain.data)).toBe(true);
        expect(bytesEqual(a.terrain.materials, b.terrain.materials)).toBe(true);
        expect(bytesEqual(a.terrain.collapsible, b.terrain.collapsible)).toBe(true);
      }
    }
    const a = generateTerrain(7, 'junkyard');
    const b = generateTerrain(8, 'junkyard');
    expect(bytesEqual(a.data, b.data)).toBe(false);
  });

  it('creates a large multi-level world with mountains, valleys, caves and multiple elevation bands', () => {
    expect(WORLD_WIDTH).toBeGreaterThanOrEqual(3200);
    expect(WORLD_HEIGHT).toBeGreaterThanOrEqual(1080);
    expect(WORLD_WIDTH).toBeGreaterThan(VIEW_WIDTH * 2);
    expect(WORLD_HEIGHT).toBeGreaterThan(VIEW_HEIGHT);
    for (const env of THEME_IDS) {
      const m = generateMap(4242, env);
      const t = m.terrain;
      const tops: number[] = [];
      let caveAir = 0;
      for (let x = 24; x < WORLD_WIDTH - 24; x += 16) {
        let top = -1;
        for (let y = 20; y < WATER_Y - 20; y++) {
          if (t.get(x, y) === 1) {
            top = y;
            break;
          }
        }
        if (top < 0) continue;
        tops.push(top);
        const designed = terrainSurfaceY(t, x);
        if (designed > 0) {
          for (let y = designed + 30; y < Math.min(WATER_Y - 10, designed + 190); y += 3) {
            if (t.get(x, y) === 0 && t.get(x, designed + 12) === 1 && t.get(x, y + 14) === 1) caveAir++;
          }
        }
      }
      expect(tops.length).toBeGreaterThan(100);
      const elevationRange = Math.max(...tops) - Math.min(...tops);
      expect(elevationRange).toBeGreaterThan(260);
      const bands = new Set(tops.map((y) => Math.floor(y / 90)));
      expect(bands.size).toBeGreaterThanOrEqual(4);
      // tunnel/cave pockets exist in this seed or nearby seeds for tunnelling envs
      if (env !== 'kitchen') {
        let foundCaves = caveAir > 10;
        for (let i = 0; i < 6 && !foundCaves; i++) {
          const mm = generateMap(300 + i * 131, env);
          for (let x = 40; x < WORLD_WIDTH - 40 && !foundCaves; x += 14) {
            const top = terrainSurfaceY(mm.terrain, x);
            if (top < 0) continue;
            for (let y = top + 34; y < Math.min(WORLD_HEIGHT - 24, top + 150); y += 4) {
              if (mm.terrain.get(x, y) === 0 && mm.terrain.get(x, top + 8) === 1 && mm.terrain.get(x, y + 20) === 1) {
                foundCaves = true;
                break;
              }
            }
          }
        }
        expect(foundCaves).toBe(true);
      }
    }
  });

  it('builds five distinct environments with distinct terrain data and materials', () => {
    const seed = 4242;
    const maps = THEME_IDS.map((env) => generateMap(seed, env));
    expect(maps.map((m) => m.profile)).toEqual(['hills', 'islands', 'hills', 'islands', 'terraces']);
    // Same seed + different env must produce clearly different masks and material layers
    const encodings = maps.map((m) => {
      let h = 0;
      for (let i = 0; i < m.terrain.data.length; i += 17) h = (h * 31 + m.terrain.data[i] + m.terrain.materials[i] * 7) | 0;
      return h;
    });
    expect(new Set(encodings).size).toBe(THEME_IDS.length);

    for (const map of maps) {
      const mats = new Set<number>();
      let collapsible = 0;
      let solids = 0;
      for (let i = 0; i < map.terrain.data.length; i++) {
        if (map.terrain.data[i] === 1) {
          solids++;
          mats.add(map.terrain.materials[i]);
          if (map.terrain.collapsible[i]) collapsible++;
        }
      }
      expect(solids).toBeGreaterThan(100000);
      // every environment has layered materials + constructed collapsible structures
      expect(mats.size).toBeGreaterThanOrEqual(3);
      expect(collapsible).toBeGreaterThan(200);
      expect(map.terrain.mainSurface).toBeTruthy();
    }
    // arctic uses ice, junkyard uses metal structures, kitchen has wooden boards
    const arctic = maps[2].terrain;
    let ice = 0;
    for (let i = 0; i < arctic.materials.length; i++) if (arctic.materials[i] === 4) ice++;
    expect(ice).toBeGreaterThan(10000);
    const junkyard = maps[1].terrain;
    let metal = 0;
    for (let i = 0; i < junkyard.materials.length; i++) if (junkyard.materials[i] === 6) metal++;
    expect(metal).toBeGreaterThan(1000);
  });

  it('never starts with unanchored collapsible structures (brooms stay up until damaged)', () => {
    for (const env of THEME_IDS) {
      for (let i = 0; i < 10; i++) {
        const m = generateMap(100 + i * 997, env);
        expect(collapseUnsupported(m.terrain.clone())).toEqual([]);
      }
    }
  });

  it('contains underground caves/tunnels or pockets in the tunnelling environments', () => {
    for (const env of ['garden', 'arctic', 'volcano', 'junkyard'] as const) {
      let found = false;
      for (let i = 0; i < 8 && !found; i++) {
        const m = generateMap(300 + i * 131, env);
        const t = m.terrain;
        // Look for air pixels that are below the designed main surface and enclosed by solid pixels above them.
        for (let x = 40; x < WORLD_WIDTH - 40 && !found; x += 12) {
          const top = terrainSurfaceY(t, x);
          if (top < 0) continue;
          for (let y = top + 34; y < Math.min(WORLD_HEIGHT - 24, top + 130); y += 4) {
            if (t.get(x, y) === 0 && t.get(x, top + 8) === 1 && t.get(x, y + 20) === 1) {
              found = true;
              break;
            }
          }
        }
      }
      expect(found).toBe(true);
    }
  });

  it('assigns every individual cat a distinct, valid, well-distributed spawn for 2-4 teams', () => {
    for (const env of THEME_IDS) {
      for (let i = 0; i < 8; i++) {
        const seed = 1000 + i * 7717;
        const terrain = generateTerrain(seed, env);
        for (const teamCount of [2, 3, 4]) {
          const spawns = computeSpawns(terrain, teamCount, seed);
          expect(spawns.length).toBe(teamCount);
          expect(spawns.flat().length).toBe(teamCount * 3);
          // deterministic seeded assignment
          expect(computeSpawns(terrain, teamCount, seed)).toEqual(spawns);
          const all = spawns.flat();
          for (const slot of all) {
            expect(slot.x).toBeGreaterThan(48);
            expect(slot.x).toBeLessThan(WORLD_WIDTH - 48);
            expect(slot.y).toBeGreaterThan(100);
            expect(slot.y).toBeLessThan(WATER_Y - 60);
            expect(slot.y - CAT_HEIGHT).toBeGreaterThan(0);
            // no terrain intersection, real ground support, stable (non-collapsible) footing
            expect(catCollides(terrain, slot.x, slot.y)).toBe(false);
            let grounded = false;
            for (let px = Math.floor(slot.x - 8 + 0.001); px <= Math.floor(slot.x + 8 - 0.001); px++) {
              const row = Math.floor(slot.y);
              if (terrain.get(px, row) === 1) {
                grounded = true;
                expect(terrain.collapsible[row * WORLD_WIDTH + px]).toBe(0);
              }
            }
            expect(grounded).toBe(true);
            // open-sky clearance (not buried in a cave / narrow shaft)
            for (let px = Math.floor(slot.x - 8 + 0.001); px <= Math.floor(slot.x + 8 - 0.001); px++) {
              expect(terrain.get(px, Math.floor(slot.y) - 40)).toBe(0);
            }
          }
          // every cat gets its own unique, well-separated location
          for (let a = 0; a < all.length; a++) {
            for (let b = a + 1; b < all.length; b++) {
              const d = Math.hypot(all[a].x - all[b].x, (all[a].y - all[b].y) * 1.3);
              expect(d).toBeGreaterThanOrEqual(110);
            }
          }
          // teams are distributed across regions and elevations, not clustered together
          const xs = all.map((s) => s.x);
          const ys = all.map((s) => s.y);
          expect((Math.max(...xs) - Math.min(...xs)) / WORLD_WIDTH).toBeGreaterThan(0.6);
          expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(120);
          expect(new Set(ys.map((y) => Math.floor(y / 120))).size).toBeGreaterThanOrEqual(2);
          for (const team of spawns) {
            expect(team.length).toBe(3);
            for (let a = 0; a < 3; a++) {
              for (let b = a + 1; b < 3; b++) {
                expect(Math.hypot(team[a].x - team[b].x, team[a].y - team[b].y)).toBeGreaterThanOrEqual(130);
              }
            }
            // every team gets cats in at least two different map thirds (movement/tactical spread)
            const thirds = new Set(team.map((s) => Math.min(2, Math.floor(s.x / (WORLD_WIDTH / 3)))));
            expect(thirds.size).toBeGreaterThanOrEqual(2);
            // reasonably comparable average elevation across teams
            const avgY = (team[0].y + team[1].y + team[2].y) / 3;
            expect(avgY).toBeGreaterThan(150);
            expect(avgY).toBeLessThan(WATER_Y - 80);
          }
          if (teamCount === 4) expect(all.length).toBeGreaterThanOrEqual(12);
        }
      }
    }
  });

  it('places deterministic destructible props on valid ground away from spawn clusters', () => {
    for (const env of THEME_IDS) {
      for (const seed of [11, 222, 3333]) {
        const m = generateMap(seed, env);
        const spawns = computeSpawns(m.terrain, 4, seed).flat();
        const props = generateProps(m.terrain, seed, env, spawns);
        const again = generateProps(m.terrain, seed, env, spawns);
        expect(props).toEqual(again);
        expect(props.length).toBeGreaterThanOrEqual(3);
        const kinds = new Set(props.map((p) => p.kind));
        expect(kinds.has('barrel')).toBe(true);
        for (const p of props) {
          expect(p.y).toBeGreaterThan(80);
          expect(p.y).toBeLessThan(WATER_Y - 30);
          expect(m.terrain.isSolid(p.x, p.y)).toBe(true);
          for (const s of spawns) expect(Math.abs(s.x - p.x)).toBeGreaterThanOrEqual(52);
          expect(p.hp).toBeGreaterThan(0);
          expect(p.alive).toBe(true);
        }
        for (let a = 0; a < props.length; a++) for (let b = a + 1; b < props.length; b++) expect(Math.abs(props[a].x - props[b].x)).toBeGreaterThanOrEqual(46);
      }
    }
  });

  it('carving defaults to a perfect circle, respects materials and roughness, and replays identically', () => {
    const terrain = flatTerrain(400);
    // default circle
    carveCircle(terrain, 640, 510, 40);
    expect(terrain.isSolid(640, 510)).toBe(false);
    expect(terrain.isSolid(640 + 30, 520)).toBe(false);
    expect(terrain.isSolid(640, 470)).toBe(false);
    expect(terrain.isSolid(640, 560)).toBe(true);
    expect(terrain.isSolid(640 + 45, 510)).toBe(true);

    // Materials: same explosion, different resistance => rock resists, wood/ice give way.
    const makeLayered = (material: number): TerrainGrid => {
      const t = flatTerrain(400);
      // cover the top 60px of ground with the test material
      t.fillRect(0, 400, WORLD_WIDTH, 460, true, material);
      return t;
    };
    const dirtT = makeLayered(1);
    const rockT = makeLayered(3);
    const woodT = makeLayered(5);
    const iceT = makeLayered(4);
    for (const t of [dirtT, rockT, woodT, iceT]) carveCircle(t, 300, 430, 30, 1, 0);
    const removedCount = (t: TerrainGrid): number => {
      let n = 0;
      for (let y = 400; y < 460; y++) for (let x = 0; x < WORLD_WIDTH; x++) if (t.get(x, y) === 0) n++;
      return n;
    };
    expect(removedCount(rockT)).toBeLessThan(removedCount(dirtT));
    expect(removedCount(woodT)).toBeGreaterThan(removedCount(dirtT) * 0.9);
    expect(removedCount(iceT)).toBeGreaterThan(removedCount(rockT));
    // stronger penetration breaks rock much more
    const rockProbe = makeLayered(3);
    carveCircle(rockProbe, 300, 430, 30, 2.4, 0);
    expect(removedCount(rockProbe)).toBeGreaterThan(removedCount(rockT) * 2);
    expect(MATERIALS[3].resistance).toBeGreaterThan(MATERIALS[1].resistance);

    // Roughness: deterministic, irregular, and replayable via CarveOp
    const a = flatTerrain(400);
    const b = flatTerrain(400);
    const op = carveCircle(a, 600, 430, 45, 1, 0.22);
    expect(op.roughness).toBe(0.22);
    const op2 = carveCircle(b, 600, 430, 45, 1, 0.22);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const c = flatTerrain(400);
    carveCircle(c, 600, 430, 45, 1, 0);
    expect(Array.from(a.data)).not.toEqual(Array.from(c.data));
    // replay of stored carve ops reproduces data + materials exactly
    const src = makeLayered(3);
    const ops = [carveCircle(src, 200, 430, 34, 1.4, 0.18), carveCircle(src, 260, 440, 22, 0.8, 0.05)];
    const clone = flatTerrain(400);
    clone.fillRect(0, 400, WORLD_WIDTH, 460, true, 3);
    applyCarveOps(clone, ops);
    expect(Array.from(clone.data)).toEqual(Array.from(src.data));
    expect(Array.from(clone.materials)).toEqual(Array.from(src.materials));
  });

  it('collapses unsupported collapsible structures and changes collision pixels', () => {
    const t = flatTerrain(600);
    // Non-collapsible cliff block on the left, collapsible wooden beam cantilevered to the right.
    t.fillRect(240, 400, 262, 600, true, 3, false);
    t.fillRect(258, 440, 400, 448, true, 5, true); // overlaps block columns 258..261 so it is anchored while intact
    expect(collapseUnsupported(t.clone())).toEqual([]);
    expect(t.isSolid(380, 444)).toBe(true);
    // Blast the anchor zone between the block and the beam.
    carveCircle(t, 262, 444, 16, 1, 0);
    expect(t.isSolid(300, 444)).toBe(true); // beam still present before collapse
    const runs = collapseUnsupported(t);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.some((r) => r.x1 >= 380)).toBe(true);
    // The unsupported beam is removed from the collision mask (no visual-only collapse).
    expect(t.isSolid(380, 444)).toBe(false);
    expect(t.isSolid(350, 442)).toBe(false);
    expect(t.isSolid(300, 444)).toBe(false);
    // Non-collapsible cliff remains where the explosion did not reach it
    expect(t.isSolid(245, 500)).toBe(true);
  });

  it('finds the designed ground surface helper and falls back to mask scanning', () => {
    const m = generateMap(55, 'garden');
    const x = 400;
    const y = terrainSurfaceY(m.terrain, x);
    expect(y).toBeGreaterThan(100);
    expect(y).toBeLessThan(WATER_Y);
    const flat = flatTerrain(500);
    expect(flat.mainSurface).toBeUndefined();
    expect(findMainSurfaceY(flat, 640)).toBe(500);
    expect(terrainSurfaceY(flat, 640)).toBe(500);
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
