import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import {
  MSG,
  ROOM_NAME,
  type JoinOptions,
  type ShotMessage,
  type TerrainSyncMessage,
  type ToastMessage,
  type TurnStartMessage,
} from '@pawpocalypse/shared';
import { createPawServer } from '../src/server';

let server: ReturnType<typeof createPawServer>;
let endpoint = '';
let port = 0;
const clients: Client[] = [];

function newClient(): Client {
  const c = new Client(endpoint);
  clients.push(c);
  return c;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(check: () => T | undefined | false | null, timeoutMs = 6000, label = 'condition'): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await wait(15);
  }
}

function nextMessage<T = any>(room: Room | any, type: string, timeoutMs = 6000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`Timed out waiting for message ${type}`));
    }, timeoutMs);
    const off = room.onMessage(type, (payload: T) => {
      clearTimeout(timer);
      off?.();
      resolve(payload);
    });
  });
}

function playerList(room: any): any[] {
  const out: any[] = [];
  room.state.players.forEach((p: any) => out.push(p));
  return out;
}

function playerById(room: any, id: string): any {
  return room.state.players.get(id);
}

function defaultJoin(name: string, extra: Partial<JoinOptions> = {}): JoinOptions {
  return { name, ...extra };
}

async function makeLobby(names: string[]): Promise<{ host: Room; rooms: Room[]; client: Client }> {
  const client = newClient();
  const host = await client.create(ROOM_NAME, defaultJoin(names[0]));
  const rooms: Room[] = [host];
  for (let i = 1; i < names.length; i++) {
    const r = await client.joinById(host.roomId, defaultJoin(names[i]));
    rooms.push(r);
  }
  await waitFor(() => rooms.every((r: any) => r.state.players.size === names.length), 4000, 'all players in lobby');
  return { host, rooms, client };
}

async function readyAndStart(rooms: Room[]): Promise<void> {
  for (const r of rooms) r.send(MSG.LOBBY_UPDATE, { ready: true });
  await waitFor(() => rooms.every((r: any) => playerList(r).every((p: any) => p.ready)), 4000, 'everyone ready');
  rooms[0].send(MSG.LOBBY_START);
  await waitFor(() => rooms.every((r: any) => r.state.phase === 'playing' && r.state.turn === 1), 5000, 'match start');
  await waitFor(() => rooms.every((r: any) => playerList(r).every((p: any) => p.cats.length === 3 && p.cats[0].x > 0)), 5000, 'cats spawned');
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.TURN_SECONDS = '30';
  server = createPawServer();
  await server.listen(0);
  const addr = (server.transport as unknown as { server?: { address(): { port: number } } }).server?.address();
  port = typeof addr === 'object' && addr ? addr.port : 0;
  if (!port) throw new Error('Server did not bind a port');
  endpoint = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  for (const c of clients) {
    try {
      (c as any).close?.();
    } catch {
      // ignore
    }
  }
  try {
    (server.transport as unknown as { server?: { close(): void } }).server?.close();
  } catch {
    // ignore
  }
});

describe('health endpoint', () => {
  it('responds with ok', async () => {
    const res = await fetch(`${endpoint}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('pawpocalypse');
  });
});

describe('lobby and room lifecycle', () => {
  it('creates a room with a short room code, joins by code and rejects unknown codes', async () => {
    const client = newClient();
    const host = await client.create(ROOM_NAME, defaultJoin('HostCat'));
    expect(host.roomId).toMatch(/^[A-Z2-9]{4}$/);
    await waitFor(() => host.state.roomCode === host.roomId, 2000, 'room code in state');

    const guest = await client.joinById(host.roomId, defaultJoin('GuestCat'));
    await waitFor(() => host.state.players.size === 2, 2000, 'guest joined');
    const hostPlayer = playerById(host, host.sessionId);
    const guestPlayer = playerById(host, guest.sessionId);
    expect(hostPlayer.isHost).toBe(true);
    expect(hostPlayer.name).toBe('HostCat');
    expect(guestPlayer.isHost).toBe(false);
    expect(guestPlayer.colorIndex).not.toBe(hostPlayer.colorIndex);
    expect(guestPlayer.cats.length).toBe(3);
    // private room: joinOrCreate must not match it
    await expect(client.join(ROOM_NAME, defaultJoin('Sneak'))).rejects.toThrow();

    await expect(client.joinById('ZZZZ', defaultJoin('Loser'))).rejects.toThrow();
    await host.leave();
    await guest.leave();
  });

  it('validates lobby edits and start requirements', async () => {
    const client = newClient();
    const host = await client.create(ROOM_NAME, defaultJoin('Alpha', { skins: ['orange', 'chonk', 'void'] }));
    const guest = await client.joinById(host.roomId, defaultJoin('Beta', { colorIndex: 1 }));
    await waitFor(() => host.state.players.size === 2, 2000, 'two players');

    // team name + skins + ready
    host.send(MSG.LOBBY_UPDATE, { teamName: 'Claw Crew', skins: ['cool', 'wrinkles', 'marshmallow'] });
    await waitFor(() => playerById(host, host.sessionId).teamName === 'Claw Crew', 2000, 'team name');
    await waitFor(() => playerById(host, host.sessionId).cats[0].skin === 'cool', 2000, 'skin update');
    expect(playerById(host, host.sessionId).cats[1].skin).toBe('wrinkles');
    expect(playerById(host, host.sessionId).cats[2].skin).toBe('marshmallow');

    // non-host cannot start
    guest.send(MSG.LOBBY_START);
    const errToast = await nextMessage<ToastMessage>(guest, MSG.TOAST);
    expect(errToast.kind).toBe('error');
    expect(host.state.phase).toBe('lobby');

    // host cannot start when not everyone is ready
    host.send(MSG.LOBBY_START);
    const needReady = await nextMessage<ToastMessage>(host, MSG.TOAST);
    expect(needReady.message.toLowerCase()).toContain('ready');
    expect(host.state.phase).toBe('lobby');

    // color collision rejected
    const beforeColor = playerById(host, guest.sessionId).colorIndex;
    guest.send(MSG.LOBBY_UPDATE, { colorIndex: 0 });
    const colorToast = await nextMessage<ToastMessage>(guest, MSG.TOAST);
    expect(colorToast.message.toLowerCase()).toContain('colour');
    expect(playerById(host, guest.sessionId).colorIndex).toBe(beforeColor);

    // invalid skin values are sanitized to defaults
    guest.send(MSG.LOBBY_UPDATE, { skins: ['not-a-cat', 'void', 42] });
    await waitFor(() => playerById(host, guest.sessionId).cats[1].skin === 'void', 2000, 'sanitized skins');
    expect(['orange', 'chonk', 'void']).toContain(playerById(host, guest.sessionId).cats[0].skin);
    expect(playerById(host, guest.sessionId).cats[2].skin).toBe('void');

    // host theme choice
    host.send(MSG.LOBBY_UPDATE, { themeChoice: 'desert' });
    await waitFor(() => host.state.themeChoice === 'desert', 2000, 'theme choice');

    // ready up and start
    host.send(MSG.LOBBY_UPDATE, { ready: true });
    guest.send(MSG.LOBBY_UPDATE, { ready: true });
    await waitFor(() => host.state.players.get(host.sessionId).ready && host.state.players.get(guest.sessionId).ready, 2000, 'ready');
    host.send(MSG.LOBBY_START);
    await waitFor(() => host.state.phase === 'playing', 3000, 'playing');
    expect(host.state.theme).toBe('desert');
    expect(host.state.turn).toBe(1);
    expect(host.state.seed).toBeGreaterThan(0);
    expect(host.state.wind).toBeGreaterThanOrEqual(-10);
    expect(host.state.wind).toBeLessThanOrEqual(10);
    expect(Math.abs(host.state.turnRemaining - 30)).toBeLessThanOrEqual(1);

    const allCats = playerList(host).flatMap((p: any) => p.cats.map((c: any) => ({ x: c.x, y: c.y, hp: c.hp, alive: c.alive })));
    expect(allCats.length).toBe(6);
    for (const c of allCats) {
      expect(c.hp).toBe(100);
      expect(c.alive).toBe(true);
      expect(c.x).toBeGreaterThan(20);
      expect(c.y).toBeGreaterThan(100);
      expect(c.y).toBeLessThan(660);
    }
    // third player cannot join an in-progress match
    const late = newClient();
    await expect(late.joinById(host.roomId, defaultJoin('Late'))).rejects.toThrow();
    await host.leave();
    await guest.leave();
  });

  it('enforces the 4 player maximum', async () => {
    const client = newClient();
    const host = await client.create(ROOM_NAME, defaultJoin('P1'));
    const rooms: Room[] = [host];
    for (let i = 2; i <= 4; i++) {
      rooms.push(await client.joinById(host.roomId, defaultJoin(`P${i}`)));
    }
    await waitFor(() => host.state.players.size === 4, 3000, 'four players');
    const fifth = newClient();
    await expect(fifth.joinById(host.roomId, defaultJoin('P5'))).rejects.toThrow();
    for (const r of rooms) await r.leave();
  });
});

describe('authoritative online match', () => {
  it('runs a full turn, rejects invalid actions, syncs shots, supports reconnect and skips', async () => {
    const clientA = newClient();
    const clientB = newClient();
    const roomA: any = await clientA.create(ROOM_NAME, defaultJoin('Alice', { teamName: 'Alpha Paws' }));
    const roomB: any = await clientB.joinById(roomA.roomId, defaultJoin('Bob', { teamName: 'Beta Claws' }));
    await waitFor(() => roomA.state.players.size === 2, 3000, 'players');
    await readyAndStart([roomA, roomB]);

    const idA = roomA.sessionId as string;
    const idB = roomB.sessionId as string;
    expect(roomA.state.players.get(idA).cats.every((c: any) => c.alive)).toBe(true);
    expect(roomA.state.players.get(idB).cats.every((c: any) => c.alive)).toBe(true);
    expect(roomA.state.seed).toBe(roomB.state.seed);
    expect(roomA.state.theme).toBe(roomB.state.theme);

    const activeId: string = roomA.state.activePlayerId;
    expect([idA, idB]).toContain(activeId);
    const active: any = activeId === idA ? roomA : roomB;
    const other: any = activeId === idA ? roomB : roomA;

    // Non-active player cannot fire or skip
    const notTurnToast = nextMessage<ToastMessage>(other, MSG.TOAST);
    other.send(MSG.FIRE, { angle: 45, power: 70 });
    const toast = await notTurnToast;
    expect(toast.kind).toBe('error');
    expect(toast.message.toLowerCase()).toContain('not your turn');
    other.send(MSG.SKIP);
    expect(roomA.state.turn).toBe(1);
    expect(roomA.state.phase).toBe('playing');

    // Movement is server authoritative and only for the active player
    const activePlayerBefore = playerById(roomA, activeId);
    const catIdx = activePlayerBefore.selectedCatIndex;
    const startX = activePlayerBefore.cats[catIdx].x as number;
    active.send(MSG.MOVE, { right: true });
    await wait(400);
    active.send(MSG.MOVE, { right: false });
    await wait(80);
    const movedX = playerById(roomA, activeId).cats[catIdx].x as number;
    expect(Math.abs(movedX - startX)).toBeGreaterThan(10);
    await waitFor(() => roomA.state.moveFuel < 100, 2000, 'fuel consumed');
    // non-active move is ignored
    const otherStartX = playerById(roomA, other.sessionId).cats[0].x as number;
    other.send(MSG.MOVE, { left: true });
    await wait(200);
    other.send(MSG.MOVE, { left: false });
    expect(playerById(roomA, other.sessionId).cats[0].x).toBe(otherStartX);

    // Select Catnip Strike and aim at the other team's first cat
    active.send(MSG.AIM, { weapon: 'catnip', targetX: 640, targetY: 320, angle: 30, power: 65 });
    await waitFor(() => playerById(roomA, activeId).selectedWeapon === 'catnip', 2000, 'weapon selected');
    expect(playerById(roomA, activeId).targetX).toBe(640);
    expect(playerById(roomA, activeId).power).toBe(65);

    // Fire and verify both clients receive the identical authoritative shot
    const shotA = nextMessage<ShotMessage>(roomA, MSG.SHOT);
    const shotB = nextMessage<ShotMessage>(roomB, MSG.SHOT);
    active.send(MSG.FIRE, {});
    const [msgA, msgB] = await Promise.all([shotA, shotB]);
    expect(msgA.shooterId).toBe(activeId);
    expect(msgA.weaponId).toBe('catnip');
    expect(msgA.outcome.projectiles.filter((p) => p.kind === 'strike').length).toBe(5);
    expect(msgA.outcome.explosions.length).toBe(5);
    expect(msgB.outcome.durationMs).toBe(msgA.outcome.durationMs);
    expect(JSON.stringify(msgB.outcome.explosions)).toBe(JSON.stringify(msgA.outcome.explosions));

    // Turn resets movement input and is now resolving
    await waitFor(() => roomA.state.phase === 'resolving', 1000, 'resolving');
    const ammoAfterShot = playerById(roomA, activeId).ammo[4];
    expect(ammoAfterShot).toBe(0);
    expect(playerById(roomA, activeId).selectedWeapon).toBe('zooka');

    // Repeated fire during resolution is rejected
    const inFlightToast = nextMessage<ToastMessage>(active, MSG.TOAST);
    active.send(MSG.FIRE, {});
    const inFlight = await inFlightToast;
    expect(inFlight.message.toLowerCase()).toContain('already in flight');

    // Wait for the resolution to apply and the turn to advance
    await waitFor(() => roomA.state.phase === 'playing' && roomA.state.turn === 2, 6000, 'turn 2');
    expect(roomA.state.activePlayerId).toBe(other.sessionId);
    expect(roomB.state.activePlayerId).toBe(other.sessionId);
    expect(roomA.state.moveFuel).toBe(100);
    expect(playerById(roomA, activeId).ammo[4]).toBe(0);

    // The new active player skips their turn -> returns to the first player
    other.send(MSG.SKIP);
    await waitFor(() => roomA.state.turn === 3 && roomA.state.phase === 'playing', 3000, 'turn 3');
    expect(roomA.state.activePlayerId).toBe(activeId);

    // Reconnect flow: drop the other client unconsented, then resume with the token
    const otherClient = other === roomA ? clientA : clientB;
    const remaining: any = other === roomA ? roomB : roomA;
    const token: string = other.reconnectionToken;
    const otherSession = other.sessionId;
    other.reconnection.enabled = false;
    await other.leave(false);
    await waitFor(() => remaining.state.players.get(otherSession)?.connected === false, 3000, 'disconnected flag');
    const resumed: any = await otherClient.reconnect(token);
    const syncMsg = nextMessage<TerrainSyncMessage>(resumed, MSG.TERRAIN_SYNC, 3000);
    resumed.send(MSG.REQUEST_TERRAIN);
    const sync = await syncMsg;
    expect(sync.seed).toBe(remaining.state.seed);
    expect(sync.theme).toBe(remaining.state.theme);
    expect(Array.isArray(sync.carves)).toBe(true);
    expect(sync.carves.length).toBe(msgA.outcome.carves.length);
    await waitFor(() => remaining.state.players.get(otherSession)?.connected === true, 2000, 'reconnected flag');
    expect(resumed.state.phase).toBe(remaining.state.phase);
    expect(resumed.state.turn).toBe(remaining.state.turn);
    expect(resumed.state.winnerId).toBe(remaining.state.winnerId);
    expect(resumed.state.players.get(activeId).cats[0].x).toBe(remaining.state.players.get(activeId).cats[0].x);

    // After reconnect, the active player can still act (fire a zooka)
    const shotRemaining = nextMessage<ShotMessage>(remaining, MSG.SHOT);
    const shotResumed = nextMessage<ShotMessage>(resumed, MSG.SHOT);
    active.send(MSG.FIRE, { angle: 50, power: 55 });
    const [m2a, m2b] = await Promise.all([shotRemaining, shotResumed]);
    expect(m2a.weaponId).toBe('zooka');
    expect(m2a.outcome.projectiles.length).toBeGreaterThanOrEqual(1);
    expect(m2a.outcome.durationMs).toBeGreaterThan(0);
    expect(m2b.weaponId).toBe('zooka');
    await waitFor(() => remaining.state.turn === 4 || remaining.state.phase === 'gameover', 7000, 'turn 4 or gameover');

    await roomA.leave();
    await resumed.leave();
  });

  it('auto-advances the turn when the timer runs out', async () => {
    process.env.TURN_SECONDS = '1';
    try {
      const client = newClient();
      const host: any = await client.create(ROOM_NAME, defaultJoin('TimerHost'));
      const guest: any = await client.joinById(host.roomId, defaultJoin('TimerGuest'));
      await waitFor(() => host.state.players.size === 2, 2000, 'players');
      await readyAndStart([host, guest]);
      const firstActive = host.state.activePlayerId;
      const turnStart = nextMessage<TurnStartMessage>(host, MSG.TURN_START, 4000);
      const msg = await turnStart;
      expect(msg.reason).toBe('timeout');
      expect(msg.turn).toBe(2);
      await waitFor(() => host.state.turn === 2 && host.state.phase === 'playing', 2000, 'timeout applied to state');
      expect(host.state.activePlayerId).not.toBe(firstActive);
      expect(host.state.activePlayerId).toBe(msg.activePlayerId);
      await waitFor(() => host.state.turnRemaining <= 1, 2000, 'timer reset');
      expect(host.state.turnRemaining).toBeGreaterThanOrEqual(1);
      await host.leave();
      await guest.leave();
    } finally {
      process.env.TURN_SECONDS = '30';
    }
  });

  it('ends the game when a team is eliminated, supports rematch and return-to-lobby', async () => {
    // Room 1: leaving mid-match eliminates the team -> winner -> rematch
    {
      const client = newClient();
      const host: any = await client.create(ROOM_NAME, defaultJoin('Winner'));
      const guest: any = await client.joinById(host.roomId, defaultJoin('Quitter'));
      await waitFor(() => host.state.players.size === 2, 2000, 'players');
      await readyAndStart([host, guest]);
      const firstActive = host.state.activePlayerId;
      const other = firstActive === host.sessionId ? guest : host;
      const remaining = firstActive === host.sessionId ? host : guest;
      const gameOverP = nextMessage<{ winnerId: string; winnerName: string }>(remaining, MSG.GAME_OVER, 4000);
      await other.leave();
      const gameOver = await gameOverP;
      expect(gameOver.winnerId).toBe(firstActive);
      await waitFor(() => remaining.state.phase === 'gameover', 2000, 'gameover');
      expect(remaining.state.winnerId).toBe(firstActive);
      const oldSeed = remaining.state.seed;

      // Host is reassigned; a rematch needs at least two players, so it is refused with a toast
      await waitFor(() => playerList(remaining)[0].isHost === true, 2000, 'host reassigned');
      expect(remaining.state.seed).toBe(oldSeed);
      const rematchToastP = nextMessage<ToastMessage>(remaining, MSG.TOAST, 3000);
      remaining.send(MSG.LOBBY_REMATCH);
      const rematchToast = await rematchToastP;
      expect(rematchToast.kind).toBe('error');
      expect(rematchToast.message.toLowerCase()).toContain('at least 2 players');
      expect(remaining.state.phase).toBe('gameover');
      await remaining.leave();
    }

    // Room 2: gameover -> back to lobby resets room for new players
    {
      const client = newClient();
      const host: any = await client.create(ROOM_NAME, defaultJoin('Host2'));
      const guest: any = await client.joinById(host.roomId, defaultJoin('Guest2'));
      await waitFor(() => host.state.players.size === 2, 2000, 'players');
      await readyAndStart([host, guest]);
      const firstActive = host.state.activePlayerId;
      const other = firstActive === host.sessionId ? guest : host;
      const remaining = firstActive === host.sessionId ? host : guest;
      await other.leave();
      await waitFor(() => remaining.state.phase === 'gameover', 3000, 'gameover');
      await waitFor(() => playerList(remaining)[0].isHost === true, 2000, 'host');
      remaining.send(MSG.LOBBY_BACK);
      await waitFor(() => remaining.state.phase === 'lobby', 3000, 'lobby');
      expect(remaining.state.winnerId).toBe('');
      expect(remaining.state.ready).toBeUndefined();
      const p = playerList(remaining)[0];
      expect(p.ready).toBe(false);
      expect(p.cats.every((c: any) => c.alive && c.hp === 100)).toBe(true);
      expect(p.ammo[4]).toBe(1);
      // a new player can now join the lobby again
      const newcomer = await client.joinById(host.roomId, defaultJoin('Newcomer'));
      await waitFor(() => remaining.state.players.size === 2, 2000, 'newcomer joined');
      // host still cannot start alone/without ready
      remaining.send(MSG.LOBBY_START);
      const t = await nextMessage<ToastMessage>(remaining, MSG.TOAST);
      expect(t.kind).toBe('error');
      await remaining.leave();
      await newcomer.leave();
    }
  });

  it('rejects malformed payloads without crashing the room', async () => {
    const client = newClient();
    const host: any = await client.create(ROOM_NAME, defaultJoin('Robust'));
    const guest: any = await client.joinById(host.roomId, defaultJoin('Tester'));
    await waitFor(() => host.state.players.size === 2, 2000, 'players');
    guest.send(MSG.LOBBY_UPDATE, { ready: 'yes', colorIndex: 'red', skins: 'nope', teamName: 123 });
    await wait(100);
    expect(host.state.phase).toBe('lobby');
    expect(host.state.players.size).toBe(2);
    await readyAndStart([host, guest]);
    const activeId = host.state.activePlayerId;
    const active = activeId === host.sessionId ? host : guest;
    active.send(MSG.AIM, { angle: 'left', power: null, targetX: {}, weapon: 99 });
    active.send(MSG.MOVE, { left: 'yes', right: 1 });
    active.send(MSG.SELECT_CAT, { catIndex: 99 });
    active.send(MSG.FIRE, { angle: NaN, power: Infinity });
    await waitFor(() => host.state.phase === 'resolving' || host.state.turn === 2, 3000, 'shot still resolves with defaults');
    await waitFor(() => host.state.phase === 'playing' && host.state.turn === 2, 7000, 'turn 2');
    await host.leave();
    await guest.leave();
  });
});
