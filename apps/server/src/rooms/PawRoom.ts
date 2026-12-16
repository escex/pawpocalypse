import { randomInt } from 'node:crypto';
import { Room, type AuthContext, type Client } from 'colyseus';
import {
  CAT_MAX_HP,
  CATS_PER_TEAM,
  INITIAL_AMMO,
  MAX_PLAYERS,
  MOVE_SECONDS,
  MSG,
  RECONNECT_SECONDS,
  RESOLVE_GRACE_MS,
  TEAM_COLORS,
  THEME_IDS,
  TURN_SECONDS,
  WEAPON_IDS,
  CatState,
  PlayerState,
  RoomState,
  type AimPayload,
  type CatEventMessage,
  type CatFinal,
  type FirePayload,
  type GameOverMessage,
  type LobbyUpdatePayload,
  type MatchStartMessage,
  type MovePayload,
  type SelectCatPayload,
  type ShotMessage,
  type ShotOutcome,
  type TerrainGrid,
  type TerrainSyncMessage,
  type ThemeId,
  type ToastMessage,
  type TurnStartMessage,
  type WeaponId,
  assignHost,
  catDisplayName,
  checkWinner,
  clamp,
  computeSpawns,
  firstAliveCat,
  generateMap,
  isWeaponId,
  mulberry32,
  nextAlivePlayerId,
  resolveShot,
  rollWind,
  sanitizeAngle,
  sanitizeColorIndex,
  sanitizeName,
  sanitizePower,
  sanitizeSkins,
  sanitizeTargetX,
  sanitizeTargetY,
  sanitizeTeamName,
  sanitizeThemeChoice,
  shuffle,
  stepCatPhysics,
  tryJump,
  walkCat,
  weaponIndex,
  type SimCat,
} from '@pawpocalypse/shared';

const LOBBY_CHANNEL = '$pawpocalypse_rooms';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

interface LocalCat {
  ref: string;
  playerId: string;
  playerOrder: number;
  catIndex: number;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  facing: number;
  vx: number;
  vy: number;
  grounded: boolean;
  fallStartY: number;
}

interface PendingResolution {
  outcome: ShotOutcome;
  shooterId: string;
  catIndex: number;
  weaponId: WeaponId;
}

function refOf(playerId: string, catIndex: number): string {
  return `${playerId}#${catIndex}`;
}

function parseRef(ref: string): { playerId: string; catIndex: number } {
  const idx = ref.lastIndexOf('#');
  if (idx < 0) return { playerId: ref, catIndex: 0 };
  return { playerId: ref.slice(0, idx), catIndex: Number(ref.slice(idx + 1)) || 0 };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function windForTurn(turn: number, seed: number): number {
  const s = (seed ^ Math.imul(turn, 2654435761) ^ 0x1f123bb5) >>> 0;
  return rollWind(mulberry32(s));
}

export class PawRoom extends Room<{ state: RoomState }> {
  state = new RoomState();

  private terrain: TerrainGrid | null = null;
  private carves: TerrainSyncMessage['carves'] = [];
  private turnOrder: string[] = [];
  private catLocal = new Map<string, LocalCat>();
  private pendingResolution: PendingResolution | null = null;
  private resolveTimer: { clear(): void } | null = null;
  private turnDeadline = 0;
  private moveFuelFloat = 100;
  private moveInput = { left: false, right: false };
  private jumpQueued = false;
  private nextOrder = 0;
  private turnSeconds = TURN_SECONDS;

  async onAuth(_client: Client, _options: unknown, context: AuthContext): Promise<boolean> {
    const origin = context?.headers?.get?.('origin') ?? null;
    const allowed = (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (origin && allowed.length > 0 && !allowed.includes('*') && !allowed.includes(origin)) {
      throw new Error('Origin not allowed.');
    }
    if (this.state.phase !== 'lobby') {
      throw new Error('This match is already in progress. Ask for a rematch or a new room code.');
    }
    if (this.state.players.size >= MAX_PLAYERS) {
      throw new Error('This room is full (4 players max).');
    }
    return true;
  }

  async onCreate(_options: unknown): Promise<void> {
    const envTurn = Number.parseInt(process.env.TURN_SECONDS ?? '', 10);
    if (Number.isFinite(envTurn) && envTurn >= 1 && envTurn <= 300) this.turnSeconds = envTurn;
    this.roomId = await this.generateRoomCode();
    this.state.roomCode = this.roomId;
    this.maxClients = MAX_PLAYERS;
    this.maxMessagesPerSecond = 90;
    this.patchRate = 50;
    this.autoDispose = true;
    try {
      await this.setMatchmaking({ private: true, unlisted: true, metadata: { code: this.roomId, game: 'pawpocalypse' } });
    } catch {
      // Non-fatal: custom room codes still work without matchmaking metadata.
    }
    this.state.seed = randomInt(1, 0x7fffffff);
    this.state.theme = 'grassland';

    this.onMessage(MSG.LOBBY_UPDATE, (client, payload: unknown) => this.handleLobbyUpdate(client, asRecord(payload)));
    this.onMessage(MSG.LOBBY_START, (client) => this.handleStart(client));
    this.onMessage(MSG.LOBBY_REMATCH, (client) => this.handleRematch(client));
    this.onMessage(MSG.LOBBY_BACK, (client) => this.handleBackToLobby(client));
    this.onMessage(MSG.SELECT_CAT, (client, payload: unknown) => this.handleSelectCat(client, asRecord(payload)));
    this.onMessage(MSG.AIM, (client, payload: unknown) => this.handleAim(client, asRecord(payload)));
    this.onMessage(MSG.MOVE, (client, payload: unknown) => this.handleMove(client, asRecord(payload)));
    this.onMessage(MSG.JUMP, (client) => this.handleJump(client));
    this.onMessage(MSG.FIRE, (client, payload: unknown) => this.handleFire(client, asRecord(payload)));
    this.onMessage(MSG.SKIP, (client) => this.handleSkip(client));
    this.onMessage(MSG.REQUEST_TERRAIN, (client) => {
      if (this.state.phase !== 'lobby') this.sendTerrainSync(client);
    });
    this.onMessage('*', () => {
      // Ignore unknown message types instead of disconnecting the client.
    });

    this.setTimestep((deltaMs: number) => this.tick(deltaMs), 1000 / 60);
  }

  private async generateRoomCode(): Promise<string> {
    let code = '';
    for (let attempt = 0; attempt < 40; attempt++) {
      let candidate = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        candidate += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
      }
      try {
        const exists = await this.presence.sismember(LOBBY_CHANNEL, candidate);
        if (!exists) {
          await this.presence.sadd(LOBBY_CHANNEL, candidate);
          code = candidate;
          break;
        }
      } catch {
        code = candidate;
        break;
      }
    }
    if (!code) {
      code = '';
      for (let i = 0; i < 5; i++) code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
    }
    return code;
  }

  onJoin(client: Client, options: unknown): void {
    const opts = asRecord(options);
    const name = sanitizeName(opts.name, `Cat ${this.state.players.size + 1}`);
    const teamFallback = `${name}'s Crew`;
    const teamName = sanitizeTeamName(opts.teamName, teamFallback);
    const skins = sanitizeSkins(opts.skins);
    const preferredColor = opts.colorIndex === undefined ? undefined : sanitizeColorIndex(opts.colorIndex, 0);
    const colorIndex = this.pickFreeColor(preferredColor);
    const isHost = this.state.players.size === 0;
    const order = this.nextOrder++;

    const player = new PlayerState({
      id: client.sessionId,
      name,
      teamName,
      colorIndex,
      ready: false,
      connected: true,
      isHost,
      order,
      selectedWeapon: 'zooka',
      aimAngle: 45,
      power: 70,
      targetX: 640,
      targetY: 300,
      selectedCatIndex: 0,
    });
    for (let i = 0; i < CATS_PER_TEAM; i++) {
      const skinId = skins[i];
      player.cats.push(
        new CatState({
          index: i,
          name: catDisplayName(skinId, i),
          skin: skinId,
          hp: CAT_MAX_HP,
          alive: true,
          x: 0,
          y: 0,
          facing: 1,
        }),
      );
    }
    for (const ammo of INITIAL_AMMO) player.ammo.push(ammo);
    this.state.players.set(client.sessionId, player);
    if (isHost) this.state.hostId = client.sessionId;
  }

  onDrop(client: Client, _code?: number): void {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = false;
    // Hold the seat; onLeave fires if the player does not return in time.
    this.allowReconnection(client, RECONNECT_SECONDS);
  }

  onReconnect(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = true;
    this.sendTerrainSync(client);
    this.sendToast(client, 'info', 'Reconnected!');
  }

  onLeave(client: Client, _code?: number): void {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    this.state.players.delete(client.sessionId);
    this.turnOrder = this.turnOrder.filter((id) => id !== client.sessionId);
    if (this.state.players.size === 0) {
      this.nextOrder = 0;
      return;
    }
    this.state.hostId = assignHost(this.state.players.values(), this.state.hostId);

    if (this.state.phase === 'lobby' || this.state.phase === 'gameover') {
      return;
    }

    // Remove the leaving team's cats from local simulation state.
    for (let i = 0; i < CATS_PER_TEAM; i++) {
      this.catLocal.delete(refOf(client.sessionId, i));
    }

    if (this.state.phase === 'playing') {
      const winner = checkWinner(this.state.players.values());
      if (winner.over) {
        this.endGame(winner.winnerId);
      } else if (this.state.activePlayerId === client.sessionId) {
        this.advanceTurn('eliminated');
      }
    }
  }

  async onDispose(): Promise<void> {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;
    try {
      if (this.state.roomCode) await this.presence.srem(LOBBY_CHANNEL, this.state.roomCode);
    } catch {
      // ignore
    }
  }

  // ---------------------------------------------------------------------------
  // Lobby
  // ---------------------------------------------------------------------------

  private pickFreeColor(preferred?: number): number {
    const used = new Set<number>();
    for (const p of this.state.players.values()) used.add(p.colorIndex);
    if (preferred !== undefined && !used.has(preferred)) return preferred;
    for (let i = 0; i < TEAM_COLORS.length; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  private handleLobbyUpdate(client: Client, payload: Record<string, unknown>): void {
    if (this.state.phase !== 'lobby') return;
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    const body = payload as Partial<LobbyUpdatePayload>;
    const changedLoadout = body.skins !== undefined || body.teamName !== undefined || body.colorIndex !== undefined;

    if (body.name !== undefined) {
      player.name = sanitizeName(body.name, player.name);
    }
    if (body.teamName !== undefined) {
      player.teamName = sanitizeTeamName(body.teamName, player.teamName);
    }
    if (body.skins !== undefined) {
      const skins = sanitizeSkins(body.skins);
      for (let i = 0; i < CATS_PER_TEAM; i++) {
        const cat = player.cats[i];
        if (!cat) continue;
        cat.skin = skins[i];
        cat.name = catDisplayName(skins[i], i);
      }
    }
    if (body.colorIndex !== undefined) {
      const wanted = sanitizeColorIndex(body.colorIndex, player.colorIndex);
      let taken = false;
      for (const other of this.state.players.values()) {
        if (other.id !== player.id && other.colorIndex === wanted) {
          taken = true;
          break;
        }
      }
      if (taken) {
        this.sendToast(client, 'error', 'That team colour is already taken.');
      } else {
        player.colorIndex = wanted;
      }
    }
    if (body.themeChoice !== undefined) {
      if (player.isHost) {
        this.state.themeChoice = sanitizeThemeChoice(body.themeChoice);
      }
    }
    if (body.ready !== undefined) {
      if (typeof body.ready === 'boolean') player.ready = body.ready;
      else if (changedLoadout) player.ready = false;
    }
  }

  private handleStart(client: Client): void {
    if (this.state.phase !== 'lobby') return;
    const player = this.state.players.get(client.sessionId);
    if (!player?.isHost) {
      this.sendToast(client, 'error', 'Only the host can start the match.');
      return;
    }
    const players = Array.from(this.state.players.values());
    if (players.length < 2) {
      this.sendToast(client, 'error', 'You need at least 2 players to start.');
      return;
    }
    if (players.some((p) => !p.ready)) {
      this.sendToast(client, 'error', 'Everyone needs to ready up first.');
      return;
    }
    if (players.some((p) => !p.connected)) {
      this.sendToast(client, 'error', 'Waiting for a disconnected player to reconnect.');
      return;
    }
    this.startMatch();
  }

  private handleRematch(client: Client): void {
    if (this.state.phase !== 'gameover') return;
    const player = this.state.players.get(client.sessionId);
    if (!player?.isHost) {
      this.sendToast(client, 'error', 'Only the host can start a rematch.');
      return;
    }
    if (this.state.players.size < 2) {
      this.sendToast(client, 'error', 'A rematch needs at least 2 players. Return to the lobby and invite a friend!');
      return;
    }
    if (Array.from(this.state.players.values()).some((p) => !p.connected)) {
      this.sendToast(client, 'error', 'Waiting for a disconnected player to reconnect.');
      return;
    }
    this.startMatch();
  }

  private handleBackToLobby(client: Client): void {
    if (this.state.phase !== 'gameover') return;
    const player = this.state.players.get(client.sessionId);
    if (!player?.isHost) {
      this.sendToast(client, 'error', 'Only the host can return the room to the lobby.');
      return;
    }
    this.resetToLobby();
  }

  private resetToLobby(): void {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;
    this.carves = [];
    this.turnOrder = [];
    this.catLocal.clear();
    this.state.phase = 'lobby';
    this.state.winnerId = '';
    this.state.turn = 0;
    this.state.activePlayerId = '';
    this.state.activeCatIndex = 0;
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.wind = 0;
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.moveFuelFloat = 100;
    for (const p of this.state.players.values()) {
      p.ready = false;
      p.selectedCatIndex = 0;
      p.selectedWeapon = 'zooka';
      p.aimAngle = 45;
      p.power = 70;
      p.targetX = 640;
      p.targetY = 300;
      p.damageDealt = 0;
      p.kills = 0;
      for (let i = 0; i < p.cats.length; i++) {
        const cat = p.cats[i];
        cat.hp = CAT_MAX_HP;
        cat.alive = true;
        cat.x = 0;
        cat.y = 0;
        cat.facing = 1;
      }
      for (let i = 0; i < WEAPON_IDS.length; i++) {
        p.ammo[i] = INITIAL_AMMO[i];
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Match start
  // ---------------------------------------------------------------------------

  private startMatch(): void {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;

    const seed = randomInt(1, 0x7fffffff);
    this.state.seed = seed;
    const themeRng = mulberry32((seed ^ 0x7e3a11) >>> 0);
    const theme: ThemeId =
      this.state.themeChoice === 'grassland' || this.state.themeChoice === 'desert' || this.state.themeChoice === 'snow'
        ? this.state.themeChoice
        : THEME_IDS[Math.floor(themeRng() * THEME_IDS.length)];
    this.state.theme = theme;

    const map = generateMap(seed, theme);
    this.terrain = map.terrain;
    this.carves = [];

    this.state.round = Math.min(65535, this.state.round + 1);
    const roundRng = mulberry32((seed ^ Math.imul(this.state.round, 0x9e3779b1)) >>> 0);
    const playerIds = Array.from(this.state.players.keys());
    this.turnOrder = shuffle(roundRng, playerIds);

    const sortedPlayers = Array.from(this.state.players.values()).sort((a, b) => a.order - b.order);
    const spawns = computeSpawns(this.terrain, sortedPlayers.length, seed);

    this.catLocal.clear();
    sortedPlayers.forEach((p, teamIndex) => {
      const teamSpawns = spawns[teamIndex] ?? [];
      for (let k = 0; k < CATS_PER_TEAM; k++) {
        const cat = p.cats[k];
        const slot = teamSpawns[k] ?? { x: 160 + teamIndex * 180, y: 320, facing: 1 };
        cat.x = slot.x;
        cat.y = slot.y;
        cat.hp = CAT_MAX_HP;
        cat.alive = true;
        cat.facing = slot.facing;
        const ref = refOf(p.id, k);
        this.catLocal.set(ref, {
          ref,
          playerId: p.id,
          playerOrder: p.order,
          catIndex: k,
          x: slot.x,
          y: slot.y,
          hp: CAT_MAX_HP,
          alive: true,
          facing: slot.facing,
          vx: 0,
          vy: 0,
          grounded: true,
          fallStartY: slot.y,
        });
      }
      p.selectedCatIndex = 0;
      p.selectedWeapon = 'zooka';
      p.aimAngle = p.cats[0]?.facing === -1 ? 135 : 45;
      p.power = 70;
      const firstCat = this.catLocal.get(refOf(p.id, 0));
      p.targetX = clamp((firstCat?.x ?? 640) + (p.cats[0]?.facing === -1 ? -180 : 180), 20, 1260);
      p.targetY = clamp((firstCat?.y ?? 400) - 90, 40, 640);
      p.damageDealt = 0;
      p.kills = 0;
      for (let i = 0; i < WEAPON_IDS.length; i++) {
        p.ammo[i] = INITIAL_AMMO[i];
      }
    });

    const firstId = this.turnOrder[0] ?? '';
    this.state.winnerId = '';
    this.state.turn = 1;
    this.state.activePlayerId = firstId;
    this.state.activeCatIndex = 0;
    this.state.wind = windForTurn(1, seed);
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.phase = 'playing';

    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.moveFuelFloat = 100;
    this.turnDeadline = Date.now() + this.turnSeconds * 1000;

    const matchMsg: MatchStartMessage = { seed, theme, turn: 1, activePlayerId: firstId };
    this.broadcast(MSG.MATCH_START, matchMsg);
    const turnMsg: TurnStartMessage = {
      activePlayerId: firstId,
      activeCatIndex: 0,
      wind: this.state.wind,
      turn: 1,
      reason: 'start',
    };
    this.broadcast(MSG.TURN_START, turnMsg);
  }

  // ---------------------------------------------------------------------------
  // In-game actions
  // ---------------------------------------------------------------------------

  private getActiveContext(client: Client): { player: PlayerState; cat: LocalCat } | null {
    if (this.state.phase !== 'playing') return null;
    const player = this.state.players.get(client.sessionId);
    if (!player) return null;
    if (this.state.activePlayerId !== client.sessionId) {
      return null;
    }
    const cat = this.catLocal.get(refOf(player.id, this.state.activeCatIndex));
    if (!cat || !cat.alive) return null;
    return { player, cat };
  }

  private requireActive(client: Client, noisy: boolean): { player: PlayerState; cat: LocalCat } | null {
    if (this.state.phase === 'resolving') {
      if (noisy) this.sendToast(client, 'error', 'A shot is already in flight!');
      return null;
    }
    if (this.state.phase !== 'playing') {
      if (noisy) this.sendToast(client, 'error', 'The match is not in progress.');
      return null;
    }
    const player = this.state.players.get(client.sessionId);
    if (!player) return null;
    if (this.state.activePlayerId !== client.sessionId) {
      if (noisy) this.sendToast(client, 'error', 'It is not your turn.');
      return null;
    }
    const ctx = this.getActiveContext(client);
    if (!ctx) {
      if (noisy) this.sendToast(client, 'error', 'Select a living cat first.');
    }
    return ctx;
  }

  private handleSelectCat(client: Client, payload: Record<string, unknown>): void {
    const ctx = this.requireActive(client, true);
    if (!ctx) return;
    const body = payload as Partial<SelectCatPayload>;
    const catIndex = typeof body.catIndex === 'number' ? Math.floor(body.catIndex) : -1;
    if (catIndex < 0 || catIndex >= CATS_PER_TEAM) {
      this.sendToast(client, 'error', 'Invalid cat.');
      return;
    }
    const cat = ctx.player.cats[catIndex];
    if (!cat || !cat.alive) {
      this.sendToast(client, 'error', 'That cat has been eliminated.');
      return;
    }
    if (this.state.activeCatIndex !== catIndex) {
      this.state.activeCatIndex = catIndex;
      ctx.player.selectedCatIndex = catIndex;
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
    }
  }

  private applyAimFields(player: PlayerState, body: Partial<AimPayload>, client?: Client): void {
    if (typeof body.weapon === 'string') {
      if (!isWeaponId(body.weapon)) {
        if (client) this.sendToast(client, 'error', 'Unknown weapon.');
      } else {
        const idx = weaponIndex(body.weapon);
        const ammo = player.ammo[idx] ?? 0;
        if (ammo === 0) {
          if (client) this.sendToast(client, 'error', 'Out of ammo for that weapon.');
        } else {
          player.selectedWeapon = body.weapon;
        }
      }
    }
    if (body.angle !== undefined) {
      player.aimAngle = sanitizeAngle(body.angle, player.aimAngle);
    }
    if (body.power !== undefined) {
      player.power = sanitizePower(body.power, player.power);
    }
    if (body.targetX !== undefined) {
      player.targetX = sanitizeTargetX(body.targetX, player.targetX);
    }
    if (body.targetY !== undefined) {
      player.targetY = sanitizeTargetY(body.targetY, player.targetY);
    }
  }

  private handleAim(client: Client, payload: Record<string, unknown>): void {
    const ctx = this.getActiveContext(client);
    if (!ctx) return;
    this.applyAimFields(ctx.player, payload as Partial<AimPayload>, client);
  }

  private handleMove(client: Client, payload: Record<string, unknown>): void {
    if (!this.getActiveContext(client)) return;
    const body = payload as Partial<MovePayload>;
    this.moveInput.left = body.left === true;
    this.moveInput.right = body.right === true;
  }

  private handleJump(client: Client): void {
    if (!this.getActiveContext(client)) return;
    this.jumpQueued = true;
  }

  private handleSkip(client: Client): void {
    if (this.state.phase === 'resolving') {
      this.sendToast(client, 'error', 'A shot is already in flight!');
      return;
    }
    const ctx = this.requireActive(client, true);
    if (!ctx) return;
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    const winner = checkWinner(this.state.players.values());
    if (winner.over) {
      this.endGame(winner.winnerId);
      return;
    }
    this.advanceTurn('skip');
  }

  private handleFire(client: Client, payload: Record<string, unknown>): void {
    if (this.state.phase === 'resolving') {
      this.sendToast(client, 'error', 'A shot is already in flight!');
      return;
    }
    const ctx = this.requireActive(client, true);
    if (!ctx) return;
    const { player, cat } = ctx;

    this.applyAimFields(player, payload as Partial<FirePayload>, client);

    const weaponId = player.selectedWeapon;
    if (!isWeaponId(weaponId)) {
      this.sendToast(client, 'error', 'Unknown weapon.');
      return;
    }
    const idx = weaponIndex(weaponId);
    const ammo = player.ammo[idx] ?? 0;
    if (ammo === 0) {
      this.sendToast(client, 'error', 'Out of ammo for that weapon.');
      return;
    }
    if (!this.terrain) return;

    const shooterRef = refOf(player.id, cat.catIndex);
    const simCats: SimCat[] = [];
    for (const local of this.catLocal.values()) {
      simCats.push({ ...local });
    }
    const rngSeed = (this.state.seed ^ Math.imul(this.state.turn, 0x9e3779b1) ^ 0x51ed270b) >>> 0;

    const outcome = resolveShot({
      terrain: this.terrain,
      cats: simCats,
      wind: this.state.wind,
      shooterRef,
      weaponId,
      power: player.power,
      angleDeg: player.aimAngle,
      targetX: player.targetX,
      targetY: player.targetY,
      rngSeed,
    });
    this.carves.push(...outcome.carves);

    if (ammo > 0) {
      player.ammo[idx] = ammo - 1;
      if (player.ammo[idx] === 0 && weaponId !== 'zooka') {
        player.selectedWeapon = 'zooka';
      }
    }

    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.state.phase = 'resolving';
    const resolveInMs = outcome.durationMs + RESOLVE_GRACE_MS;
    this.pendingResolution = { outcome, shooterId: player.id, catIndex: cat.catIndex, weaponId };

    const shotMsg: ShotMessage = {
      outcome,
      shooterId: player.id,
      catIndex: cat.catIndex,
      weaponId,
      resolveInMs,
    };
    this.broadcast(MSG.SHOT, shotMsg);

    this.resolveTimer = this.clock.setTimeout(() => {
      this.resolveTimer = null;
      this.finishResolution();
    }, resolveInMs);
  }

  private finishResolution(): void {
    const pending = this.pendingResolution;
    if (!pending) return;
    this.pendingResolution = null;
    const outcome = pending.outcome;

    for (const fc of outcome.finalCats) {
      this.applyFinalCat(fc);
    }

    const shooter = this.state.players.get(pending.shooterId);
    if (shooter) {
      for (const hit of outcome.hits) {
        if (hit.kind !== 'explosion') continue;
        const victimPid = parseRef(hit.catRef).playerId;
        if (victimPid === shooter.id) continue;
        if (hit.amount > 0) shooter.damageDealt = Math.min(65535, shooter.damageDealt + hit.amount);
        if (hit.killed) shooter.kills = Math.min(255, shooter.kills + 1);
      }
    }

    const winner = checkWinner(this.state.players.values());
    if (winner.over) {
      this.endGame(winner.winnerId);
      return;
    }
    this.advanceTurn('shot');
  }

  private applyFinalCat(fc: CatFinal): void {
    const ref = fc.ref;
    const local = this.catLocal.get(ref);
    const { playerId, catIndex } = parseRef(ref);
    const player = this.state.players.get(playerId);
    const cat = player?.cats[catIndex];
    if (!local || !cat) return;
    local.x = fc.x;
    local.y = fc.y;
    local.hp = clamp(fc.hp, 0, CAT_MAX_HP);
    local.alive = fc.alive && local.hp > 0;
    local.facing = fc.facing;
    local.vx = 0;
    local.vy = 0;
    local.grounded = true;
    local.fallStartY = local.y;
    cat.x = round2(local.x);
    cat.y = round2(local.y);
    cat.hp = local.hp;
    cat.alive = local.alive;
    cat.facing = local.facing;
  }

  private endGame(winnerId: string): void {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;
    this.state.phase = 'gameover';
    this.state.winnerId = winnerId;
    this.state.activePlayerId = '';
    this.state.moveFuel = 0;
    this.state.turnRemaining = 0;
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    const winner = winnerId ? this.state.players.get(winnerId) : undefined;
    const msg: GameOverMessage = {
      winnerId,
      winnerName: winner ? winner.teamName : '',
    };
    this.broadcast(MSG.GAME_OVER, msg);
  }

  private advanceTurn(reason: TurnStartMessage['reason']): void {
    if (this.state.phase === 'gameover') return;
    const previousId = this.state.activePlayerId;
    const nextId = nextAlivePlayerId(this.turnOrder, this.state.players, previousId);
    if (!nextId) {
      this.endGame('');
      return;
    }
    const nextPlayer = this.state.players.get(nextId);
    if (!nextPlayer) {
      this.endGame('');
      return;
    }
    const catIndex = firstAliveCat(nextPlayer, nextPlayer.selectedCatIndex);
    if (catIndex < 0) {
      this.endGame('');
      return;
    }
    this.state.turn = Math.min(65535, this.state.turn + 1);
    this.state.activePlayerId = nextId;
    this.state.activeCatIndex = catIndex;
    nextPlayer.selectedCatIndex = catIndex;
    this.state.wind = windForTurn(this.state.turn, this.state.seed);
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.phase = 'playing';
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.moveFuelFloat = 100;
    this.turnDeadline = Date.now() + this.turnSeconds * 1000;

    const msg: TurnStartMessage = {
      activePlayerId: nextId,
      activeCatIndex: catIndex,
      wind: this.state.wind,
      turn: this.state.turn,
      reason,
    };
    this.broadcast(MSG.TURN_START, msg);
  }

  // ---------------------------------------------------------------------------
  // Simulation tick (movement + turn timer)
  // ---------------------------------------------------------------------------

  private tick(deltaMs: number): void {
    if (this.state.phase !== 'playing') return;

    const now = Date.now();
    const remainingMs = this.turnDeadline - now;
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
    if (remainingSec !== this.state.turnRemaining) {
      this.state.turnRemaining = remainingSec;
    }
    if (remainingMs <= 0) {
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
      const winner = checkWinner(this.state.players.values());
      if (winner.over) {
        this.endGame(winner.winnerId);
      } else {
        this.advanceTurn('timeout');
      }
      return;
    }

    const player = this.state.players.get(this.state.activePlayerId);
    if (!player) return;
    let catIndex = this.state.activeCatIndex;
    let local = this.catLocal.get(refOf(player.id, catIndex));
    if (!local || !local.alive) {
      catIndex = firstAliveCat(player, catIndex);
      if (catIndex < 0) {
        this.advanceTurn('eliminated');
        return;
      }
      this.state.activeCatIndex = catIndex;
      local = this.catLocal.get(refOf(player.id, catIndex));
      if (!local) return;
    }

    const dt = clamp(deltaMs / 1000, 0, 0.05);
    if (dt <= 0 || !this.terrain) return;

    if (this.jumpQueued) {
      this.jumpQueued = false;
      tryJump(local);
    }

    if (this.moveInput.left !== this.moveInput.right && this.moveFuelFloat > 0) {
      const dir: -1 | 1 = this.moveInput.right ? 1 : -1;
      if (local.grounded) {
        const moved = walkCat(this.terrain, local, dir, dt);
        if (moved) {
          this.moveFuelFloat = Math.max(0, this.moveFuelFloat - (dt / MOVE_SECONDS) * 100);
          this.state.moveFuel = Math.ceil(this.moveFuelFloat);
          local.facing = dir;
        }
      }
    }

    const events = stepCatPhysics(this.terrain, local, dt);
    const catSchema = player.cats[catIndex];
    if (catSchema) {
      catSchema.x = round2(local.x);
      catSchema.y = round2(local.y);
      catSchema.hp = local.hp;
      catSchema.alive = local.alive;
      catSchema.facing = local.facing;
    }

    let activeDied = !local.alive;
    for (const ev of events) {
      if (ev.type === 'fallDamage' || ev.type === 'water') {
        const catEvent: CatEventMessage = {
          kind: ev.type === 'water' ? 'water' : 'fall',
          catRef: refOf(player.id, catIndex),
          amount: ev.amount,
          x: local.x,
          y: local.y,
          killed: ev.killed || !local.alive,
        };
        this.broadcast(MSG.CAT_EVENT, catEvent);
        if (catEvent.killed) activeDied = true;
      }
    }

    if (activeDied) {
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
      const winner = checkWinner(this.state.players.values());
      if (winner.over) {
        this.endGame(winner.winnerId);
      } else {
        this.advanceTurn('eliminated');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private sendToast(client: Client, kind: ToastMessage['kind'], message: string): void {
    const toast: ToastMessage = { kind, message };
    client.send(MSG.TOAST, toast);
  }

  private sendTerrainSync(client: Client): void {
    if (!this.terrain) return;
    const msg: TerrainSyncMessage = {
      seed: this.state.seed,
      theme: this.state.theme as ThemeId,
      carves: this.carves.slice(),
    };
    client.send(MSG.TERRAIN_SYNC, msg);
  }
}
