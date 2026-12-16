import { describe, expect, it } from 'vitest';
import {
  CatState,
  PlayerState,
  RoomState,
  assignHost,
  checkWinner,
  firstAliveCat,
  hasAliveCats,
  nextAlivePlayerId,
  sanitizeAngle,
  sanitizeColorIndex,
  sanitizeName,
  sanitizePower,
  sanitizeSkins,
  sanitizeThemeChoice,
  sanitizeFuse,
  HazardState,
  PropState,
  WEAPONS,
} from '../src/index';

function makePlayer(id: string, aliveFlags: boolean[], isHost = false) {
  const cats = aliveFlags.map((alive, index) => {
    const c = new CatState();
    c.index = index;
    c.alive = alive;
    c.hp = alive ? 100 : 0;
    return c;
  });
  return { id, isHost, cats };
}

describe('rules', () => {
  it('sanitizes player input', () => {
    expect(sanitizeName('  Mr   Whiskers\u0000  ', 'Anon')).toBe('Mr Whiskers');
    expect(sanitizeName('', 'Anon')).toBe('Anon');
    expect(sanitizeName(123 as unknown as string, 'Anon')).toBe('Anon');
    expect(sanitizeName('abcdefghijklmnopqrstuvwxyz', 'Anon').length).toBe(16);
    expect(sanitizeColorIndex(99)).toBe(3);
    expect(sanitizeColorIndex(-4)).toBe(0);
    expect(sanitizeColorIndex('x', 2)).toBe(2);
    expect(sanitizeThemeChoice('volcano')).toBe('volcano');
    expect(sanitizeThemeChoice('kitchen')).toBe('kitchen');
    expect(sanitizeThemeChoice('desert')).toBe('junkyard');
    expect(sanitizeThemeChoice('grassland')).toBe('garden');
    expect(sanitizeThemeChoice('snow')).toBe('arctic');
    expect(sanitizeThemeChoice('lava')).toBe('random');
    expect(sanitizeFuse(2.3, 2, 'tunatin')).toBe(2.5);
    expect(sanitizeFuse(99, 2, 'tunatin')).toBe(4);
    expect(sanitizeFuse(-1, 2, 'tunatin')).toBe(1);
    expect(sanitizeFuse('bad', 2, 'tunatin')).toBe(2);
    expect(sanitizeFuse(3, 2, 'zooka')).toBe(WEAPONS.zooka.fuse);
    expect(sanitizeAngle(270, 0)).toBe(-90);
    expect(sanitizeAngle(999, 0)).toBe(-81);
    expect(sanitizePower(500, 50)).toBe(100);
    expect(sanitizePower(-5, 50)).toBe(5);
    expect(sanitizePower(Number.NaN, 55)).toBe(55);
    expect(sanitizeSkins(['void', 'nope', 'cool'])).toEqual(['void', 'chonk', 'cool']);
    expect(sanitizeSkins(null)).toEqual(['orange', 'chonk', 'void']);
  });

  it('finds alive cats and picks the next living team', () => {
    const p1 = makePlayer('p1', [false, false, false]);
    const p2 = makePlayer('p2', [true, false, true]);
    const p3 = makePlayer('p3', [false, true, true]);
    const map = new Map([
      [p1.id, p1],
      [p2.id, p2],
      [p3.id, p3],
    ]);
    const order = ['p1', 'p2', 'p3'];
    expect(hasAliveCats(p1)).toBe(false);
    expect(firstAliveCat(p2, 2)).toBe(2);
    expect(firstAliveCat(p2, 1)).toBe(0);
    expect(firstAliveCat(p1)).toBe(-1);
    expect(nextAlivePlayerId(order, map, 'p1')).toBe('p2');
    expect(nextAlivePlayerId(order, map, 'p2')).toBe('p3');
    expect(nextAlivePlayerId(order, map, 'p3')).toBe('p2');
    p3.cats.forEach((c: { alive: boolean; hp: number }) => {
      c.alive = false;
      c.hp = 0;
    });
    expect(nextAlivePlayerId(order, map, 'p2')).toBe('p2');
  });

  it('detects winners and draws', () => {
    const a = makePlayer('a', [true, false, false]);
    const b = makePlayer('b', [false, false, false]);
    const c = makePlayer('c', [false, true, false]);
    expect(checkWinner([a, b, c])).toEqual({ over: false, winnerId: '' });
    b.cats.forEach((x: { alive: boolean; hp: number }) => {
      x.alive = false;
    });
    const c2 = makePlayer('c', [false, false, false]);
    expect(checkWinner([a, b, c2])).toEqual({ over: true, winnerId: 'a' });
    expect(checkWinner([makePlayer('x', [false, false, false])])).toEqual({ over: true, winnerId: '' });
  });

  it('reassigns host when needed', () => {
    const a = makePlayer('a', [true, true, true], true);
    const b = makePlayer('b', [true, true, true], false);
    const c = makePlayer('c', [true, true, true], false);
    expect(assignHost([a, b, c], 'a')).toBe('a');
    expect(a.isHost).toBe(true);
    expect(assignHost([b, c], 'a')).toBe('b');
    expect(b.isHost).toBe(true);
    expect(c.isHost).toBe(false);
  });
});

describe('room schema', () => {
  it('instantiates nested state with collections and defaults', () => {
    const state = new RoomState();
    expect(state.phase).toBe('lobby');
    expect(state.players.size).toBe(0);
    expect(state.progressionRound).toBe(1);
    expect(state.props.length).toBe(0);
    expect(state.hazards.length).toBe(0);
    expect(state.grappleCatRef).toBe('');
    const p = new PlayerState({ id: 'abc', name: 'Tester' });
    expect(p.ready).toBe(false);
    expect(p.ammo.length).toBe(0);
    expect(p.cats.length).toBe(0);
    expect(p.fuse).toBe(2);
    const cat = new CatState({ index: 0, name: 'Rusty', skin: 'orange' });
    p.cats.push(cat);
    p.ammo.push(-1, -1, 3, -1, 2);
    state.players.set('abc', p);
    const prop = new PropState({ id: 5, kind: 'barrel', x: 100, y: 200, hp: 26 });
    state.props.push(prop);
    const hazard = new HazardState({ id: 9, kind: 'cloud', x: 300, y: 250, radius: 68, ownerId: 'abc', colorIndex: 1, turnsLeft: 2, damage: 8 });
    state.hazards.push(hazard);
    expect(state.players.get('abc')?.cats[0].hp).toBe(100);
    expect(state.players.get('abc')?.ammo[2]).toBe(3);
    expect(state.props[0].kind).toBe('barrel');
    expect(state.hazards[0].radius).toBe(68);
    expect(state.hazards[0].ownerId).toBe('abc');
  });
});
