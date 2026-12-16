import { describe, expect, it } from 'vitest';
import {
  aliveRefsFromTeams,
  buildActivationCycle,
  catRef,
  findActivationIndex,
  isRoundComplete,
  nextAliveActivation,
  parseCatRef,
  upcomingActivations,
} from '../src/index';

const teams = ['A', 'B', 'C', 'D'];

describe('V3 individual-cat turn scheduler', () => {
  it('builds the fixed cat-wave activation order for 2, 3 and 4 teams', () => {
    const cycle4 = buildActivationCycle(teams);
    expect(cycle4).toHaveLength(12);
    expect(cycle4.map((s) => `${s.playerId}:${s.catIndex}`)).toEqual([
      'A:0', 'B:0', 'C:0', 'D:0',
      'A:1', 'B:1', 'C:1', 'D:1',
      'A:2', 'B:2', 'C:2', 'D:2',
    ]);
    expect(buildActivationCycle(['A', 'B']).map((s) => `${s.playerId}:${s.catIndex}`)).toEqual([
      'A:0', 'B:0', 'A:1', 'B:1', 'A:2', 'B:2',
    ]);
    expect(buildActivationCycle(['A', 'B', 'C']).map((s) => `${s.playerId}:${s.catIndex}`)).toEqual([
      'A:0', 'B:0', 'C:0', 'A:1', 'B:1', 'C:1', 'A:2', 'B:2', 'C:2',
    ]);
  });

  it('advances deterministically through the cycle and skips dead cats', () => {
    const cycle = buildActivationCycle(teams);
    const alive = new Set(cycle.map((s) => s.ref));
    let aliveCheck = (playerId: string, catIndex: number) => alive.has(catRef(playerId, catIndex));
    let next = nextAliveActivation(cycle, -1, aliveCheck)!;
    expect(next.index).toBe(0);
    expect(next.slot.ref).toBe('A#0');
    const seen: string[] = [];
    let idx = next.index;
    for (let i = 0; i < 12; i++) {
      const act = nextAliveActivation(cycle, idx, aliveCheck)!;
      seen.push(`${act.slot.playerId}:${act.slot.catIndex}`);
      idx = act.index;
    }
    expect(seen).toEqual([
      'B:0', 'C:0', 'D:0', 'A:1', 'B:1', 'C:1', 'D:1', 'A:2', 'B:2', 'C:2', 'D:2', 'A:0',
    ]);
    // kill B:1 and C:2 -> they are skipped and cycle completes without stalling
    aliveCheck = (playerId, catIndex) => alive.has(catRef(playerId, catIndex)) && !(playerId === 'B' && catIndex === 1) && !(playerId === 'C' && catIndex === 2);
    const skipped: string[] = [];
    let cursor = 0;
    for (let i = 0; i < 10; i++) {
      const act = nextAliveActivation(cycle, cursor, aliveCheck)!;
      skipped.push(`${act.slot.playerId}:${act.slot.catIndex}`);
      cursor = act.index;
    }
    expect(skipped).not.toContain('B:1');
    expect(skipped).not.toContain('C:2');
    expect(new Set(skipped).size).toBe(10);
  });

  it('skips eliminated teams and returns null only when no cats remain alive', () => {
    const cycle = buildActivationCycle(teams);
    // teams C and D eliminated; team A only cat 2 alive; team B all alive
    const aliveCheck = (p: string, c: number) => (p === 'A' ? c === 2 : p === 'B');
    const order: string[] = [];
    let index = -1;
    for (let i = 0; i < 12; i++) {
      const act = nextAliveActivation(cycle, index, aliveCheck);
      if (!act) break;
      order.push(`${act.slot.playerId}:${act.slot.catIndex}`);
      index = act.index;
    }
    expect(order).toEqual([
      'B:0', 'B:1', 'A:2', 'B:2', 'B:0', 'B:1', 'A:2', 'B:2', 'B:0', 'B:1', 'A:2', 'B:2',
    ]);
    expect(nextAliveActivation(cycle, 5, () => false)).toBeNull();
  });

  it('handles single surviving cat and upcoming activation previews', () => {
    const cycle = buildActivationCycle(teams);
    const only = (p: string, c: number) => p === 'D' && c === 2;
    const first = nextAliveActivation(cycle, -1, only)!;
    expect(first.slot.ref).toBe('D#2');
    const second = nextAliveActivation(cycle, first.index, only)!;
    expect(second.slot.ref).toBe('D#2');
    expect(second.index).toBe(first.index);

    const allAlive = () => true;
    expect(upcomingActivations(cycle, 0, allAlive, 5).map((s) => s.ref)).toEqual(['B#0', 'C#0', 'D#0', 'A#1', 'B#1']);
    const someDead = (p: string, c: number) => !(p === 'B' && c === 0) && !(p === 'C' && c === 0);
    expect(upcomingActivations(cycle, 0, someDead, 3).map((s) => s.ref)).toEqual(['D#0', 'A#1', 'B#1']);
    expect(findActivationIndex(cycle, 'C', 1)).toBe(6);
    expect(parseCatRef('player#2')).toEqual({ playerId: 'player', catIndex: 2 });
  });

  it('tracks round completion independently from the scheduler', () => {
    const teamsState = [
      { id: 'A', cats: [{ alive: true, hp: 100 }, { alive: true, hp: 100 }, { alive: true, hp: 100 }] },
      { id: 'B', cats: [{ alive: true, hp: 100 }, { alive: false, hp: 0 }, { alive: true, hp: 100 }] },
    ];
    const refs = aliveRefsFromTeams(teamsState);
    expect(refs.size).toBe(5);
    expect(refs.has('B#1')).toBe(false);
    const aliveNow = (ref: string) => {
      const [pid, c] = ref.split('#');
      const cat = teamsState.find((t) => t.id === pid)?.cats[Number(c)];
      return !!cat && cat.alive && cat.hp > 0;
    };
    const acted = new Set<string>();
    expect(isRoundComplete(refs, acted, aliveNow)).toBe(false);
    for (const ref of Array.from(refs).slice(0, 4)) acted.add(ref);
    expect(isRoundComplete(refs, acted, aliveNow)).toBe(false);
    // last participant dies instead of acting: round completes
    teamsState[1].cats[2].alive = false;
    teamsState[1].cats[2].hp = 0;
    expect(isRoundComplete(refs, acted, aliveNow)).toBe(true);
    // participants no longer in the room also count as resolved
    const missing = new Set(['X#0', 'Y#1']);
    expect(isRoundComplete(missing, acted, aliveNow)).toBe(true);
  });
});
