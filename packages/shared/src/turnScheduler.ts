import { CATS_PER_TEAM } from './constants';

export interface ScheduledTurn {
  playerId: string;
  catIndex: number;
  ref: string;
}

export interface ActiveActivation {
  slot: ScheduledTurn;
  index: number;
}

export type AlivePredicate = (playerId: string, catIndex: number) => boolean;

export function catRef(playerId: string, catIndex: number): string {
  return `${playerId}#${catIndex}`;
}

export function parseCatRef(ref: string): { playerId: string; catIndex: number } {
  const idx = ref.lastIndexOf('#');
  if (idx < 0) return { playerId: ref, catIndex: 0 };
  return { playerId: ref.slice(0, idx), catIndex: Number(ref.slice(idx + 1)) || 0 };
}

/**
 * Fixed individual-cat activation order: every team's Cat 1, then every team's Cat 2, then every
 * team's Cat 3, using the stable team order passed in (players sorted by join order).
 */
export function buildActivationCycle(teamIds: string[]): ScheduledTurn[] {
  const cycle: ScheduledTurn[] = [];
  for (let catIndex = 0; catIndex < CATS_PER_TEAM; catIndex++) {
    for (const playerId of teamIds) {
      cycle.push({ playerId, catIndex, ref: catRef(playerId, catIndex) });
    }
  }
  return cycle;
}

export function findActivationIndex(cycle: ScheduledTurn[], playerId: string, catIndex: number): number {
  return cycle.findIndex((s) => s.playerId === playerId && s.catIndex === catIndex);
}

/**
 * Finds the first living activation strictly after `fromIndex` (wrapping around). Pass -1 to find
 * the first activation of the match. Returns null when no scheduled cat is alive.
 */
export function nextAliveActivation(cycle: ScheduledTurn[], fromIndex: number, isAlive: AlivePredicate): ActiveActivation | null {
  const n = cycle.length;
  if (n === 0) return null;
  const start = ((Math.floor(fromIndex) % n) + n) % n;
  for (let step = 1; step <= n; step++) {
    const index = (start + step) % n;
    const slot = cycle[index];
    if (isAlive(slot.playerId, slot.catIndex)) return { slot, index };
  }
  return null;
}

/** The next `count` living activations after `fromIndex` (deduplicated across one cycle). */
export function upcomingActivations(
  cycle: ScheduledTurn[],
  fromIndex: number,
  isAlive: AlivePredicate,
  count: number,
): ScheduledTurn[] {
  const n = cycle.length;
  const out: ScheduledTurn[] = [];
  if (n === 0 || count <= 0) return out;
  const start = ((Math.floor(fromIndex) % n) + n) % n;
  for (let step = 1; step <= n && out.length < count; step++) {
    const slot = cycle[(start + step) % n];
    if (isAlive(slot.playerId, slot.catIndex)) out.push(slot);
  }
  return out;
}

/** Schedules the activation cycle from player order plus snapshot of alive cats. */
export function aliveRefsFromTeams(teams: Array<{ id: string; cats: ArrayLike<{ alive: boolean; hp: number }> }>): Set<string> {
  const refs = new Set<string>();
  for (const team of teams) {
    for (let i = 0; i < team.cats.length; i++) {
      if (team.cats[i].alive && team.cats[i].hp > 0) refs.add(catRef(team.id, i));
    }
  }
  return refs;
}

/**
 * A progression round is complete when every cat that was alive at round start has acted, died,
 * or left the room. Dead/missing refs are considered resolved automatically.
 */
export function isRoundComplete(
  participants: Iterable<string>,
  acted: Set<string>,
  existsAndAlive: (ref: string) => boolean,
): boolean {
  for (const ref of participants) {
    if (acted.has(ref)) continue;
    if (!existsAndAlive(ref)) continue;
    return false;
  }
  return true;
}
