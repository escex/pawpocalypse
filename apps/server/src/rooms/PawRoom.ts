import { randomInt } from 'node:crypto';
import { Room, type AuthContext, type Client } from 'colyseus';
import {
  CAT_HEIGHT,
  CAT_MAX_HP,
  CATS_PER_TEAM,
  CLOUD_DRIFT_PER_WIND,
  GRAPPLE_MAX_TIME,
  HAZARD_TICK_SECONDS,
  INITIAL_AMMO,
  JUMP_BUFFER_TIME,
  JUMP_COYOTE_TIME,
  JUMP_DIRECTION_FUEL_COST,
  MAX_PLAYERS,
  MOVE_SECONDS,
  MSG,
  RECONNECT_SECONDS,
  RESOLVE_GRACE_MS,
  TEAM_COLORS,
  THEME_IDS,
  TURN_SECONDS,
  WEAPON_IDS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  CatState,
  HazardState,
  PlayerState,
  PropState,
  RoomState,
  type AimPayload,
  type CarveOp,
  type CatEventMessage,
  type CatFinal,
  type CollapseRun,
  type ExplosionEvent,
  type FirePayload,
  type GameOverMessage,
  type GrappleResult,
  type LobbyUpdatePayload,
  type MatchStartMessage,
  type MovePayload,
  type OutcomeWeaponId,
  type RoundAdvanceMessage,
  type ScheduledTurn,
  type SelectCatPayload,
  type ShotMessage,
  type ShotOutcome,
  type SimCat,
  type SimMine,
  type SimProp,
  type TerrainGrid,
  type TerrainSyncMessage,
  type TerrainUpdateMessage,
  type ThemeId,
  type ToastMessage,
  type TurnStartMessage,
  type WeaponId,
  WEAPONS,
  aliveRefsFromTeams,
  applyAirControl,
  applyCarveOps,
  applyCollapseRuns,
  assignHost,
  buildActivationCycle,
  carveCircle,
  catDisplayName,
  catGroundMaterial,
  checkWinner,
  clamp,
  clampFuseFor,
  collapseUnsupported,
  computeSpawns,
  generateMap,
  generateProps,
  getMuzzle,
  getNextUnlockRound,
  getWeapon,
  getWeaponsUnlockedAtRound,
  hasAliveCats,
  isRoundComplete,
  isThemeId,
  isWeaponId,
  isWeaponUnlocked,
  mineBlastSpec,
  mulberry32,
  nextAliveActivation,
  resolveGrapple,
  resolveShot,
  resolveWorldBlast,
  rollWind,
  sanitizeAngle,
  sanitizeColorIndex,
  sanitizeFuse,
  sanitizeName,
  sanitizePower,
  sanitizeSkins,
  sanitizeTargetX,
  sanitizeTargetY,
  sanitizeTeamName,
  sanitizeThemeChoice,
  slideCatOnIce,
  stepCatPhysics,
  stepGrappleCat,
  tryJump,
  walkCat,
  weaponIndex,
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

interface WorldHazardLocal {
  id: number;
  kind: 'mine' | 'cloud' | 'fire';
  x: number;
  y: number;
  radius: number;
  ownerId: string;
  colorIndex: number;
  turnsLeft: number;
  damage: number;
  bornTurn: number;
}

interface PendingResolution {
  outcome: ShotOutcome;
  shooterId: string;
  catIndex: number;
  weaponId: string;
  kind: 'shot' | 'world';
  ownerId?: string;
  resolveInMs: number;
}

interface ActiveGrapple {
  ref: string;
  playerId: string;
  catIndex: number;
  anchorX: number;
  anchorY: number;
  ropeLength: number;
  elapsed: number;
}

interface JumpMeta {
  coyote: number;
  buffer: number;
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
  private carves: CarveOp[] = [];
  private collapseHistory: CollapseRun[] = [];
  private activationOrder: ScheduledTurn[] = [];
  private activationIndex = -1;
  private catLocal = new Map<string, LocalCat>();
  private propsLocal: SimProp[] = [];
  private hazardsLocal: WorldHazardLocal[] = [];
  private nextHazardId = 1;
  private pendingResolution: PendingResolution | null = null;
  private resolveTimer: { clear(): void } | null = null;
  private turnDeadline = 0;
  private moveFuelFloat = 100;
  private moveInput = { left: false, right: false };
  private jumpQueued = false;
  private jumpMeta: JumpMeta = { coyote: 0, buffer: 0 };
  private grapple: ActiveGrapple | null = null;
  private nextOrder = 0;
  private turnSeconds = TURN_SECONDS;
  /** Refs alive at the start of the current progression round + refs that already acted/died. */
  private roundParticipants = new Set<string>();
  private actedRefs = new Set<string>();
  private hazardTickAccum = 0;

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
    this.maxMessagesPerSecond = 120;
    this.patchRate = 50;
    this.autoDispose = true;
    try {
      await this.setMatchmaking({ private: true, unlisted: true, metadata: { code: this.roomId, game: 'pawpocalypse', v: 3 } });
    } catch {
      // Non-fatal: custom room codes still work without matchmaking metadata.
    }
    this.state.progressionRound = 1;
    this.preparePreview('random');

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

  private preparePreview(choice: string): void {
    const seed = randomInt(1, 0x7fffffff);
    let theme: ThemeId;
    if (choice === 'random' || !isThemeId(choice)) {
      theme = THEME_IDS[randomInt(0, THEME_IDS.length)];
    } else {
      theme = choice;
    }
    this.state.previewSeed = seed;
    this.state.previewTheme = theme;
    if (this.state.phase === 'lobby') {
      this.state.theme = theme;
      this.state.seed = seed;
    }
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
      for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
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
      fuse: 2,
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
    if (this.grapple && this.grapple.playerId === client.sessionId) {
      this.cancelGrapple();
    }
    this.state.players.delete(client.sessionId);
    if (this.state.players.size === 0) {
      this.nextOrder = 0;
      return;
    }
    this.state.hostId = assignHost(this.state.players.values(), this.state.hostId);

    if (this.state.phase === 'lobby' || this.state.phase === 'gameover') {
      return;
    }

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

    if (body.name !== undefined) player.name = sanitizeName(body.name, player.name);
    if (body.teamName !== undefined) player.teamName = sanitizeTeamName(body.teamName, player.teamName);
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
      if (taken) this.sendToast(client, 'error', 'That team colour is already taken.');
      else player.colorIndex = wanted;
    }
    if (body.themeChoice !== undefined && player.isHost) {
      const choice = sanitizeThemeChoice(body.themeChoice);
      this.state.themeChoice = choice;
      this.preparePreview(choice);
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
    this.preparePreview(this.state.themeChoice);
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

  private clearWorldObjects(): void {
    this.propsLocal = [];
    this.hazardsLocal = [];
    this.nextHazardId = 1;
    this.collapseHistory = [];
    this.carves = [];
    this.grapple = null;
    this.roundParticipants.clear();
    this.actedRefs.clear();
    this.hazardTickAccum = 0;
    this.jumpMeta = { coyote: 0, buffer: 0 };
    this.jumpQueued = false;
    this.state.grappleCatRef = '';
    this.state.grappleAnchorX = 0;
    this.state.grappleAnchorY = 0;
    this.syncPropsToState();
    this.syncHazardsToState();
  }

  private resetToLobby(): void {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;
    this.activationOrder = [];
    this.activationIndex = -1;
    this.catLocal.clear();
    this.clearWorldObjects();
    this.state.progressionRound = 1;
    this.state.phase = 'lobby';
    this.state.winnerId = '';
    this.state.turn = 0;
    this.state.activePlayerId = '';
    this.state.activeCatIndex = 0;
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.wind = 0;
    this.moveInput = { left: false, right: false };
    this.moveFuelFloat = 100;
    this.preparePreview(this.state.themeChoice);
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
      p.fuse = 2;
      for (const cat of p.cats) {
        cat.hp = CAT_MAX_HP;
        cat.alive = true;
        cat.x = 0;
        cat.y = 0;
        cat.facing = 1;
      }
      for (let i = 0; i < WEAPON_IDS.length; i++) p.ammo[i] = INITIAL_AMMO[i];
    }
  }

  // ---------------------------------------------------------------------------
  // Match start
  // ---------------------------------------------------------------------------

  private startMatch(): void {
    this.resolveTimer?.clear();
    this.resolveTimer = null;
    this.pendingResolution = null;

    const seed = this.state.previewSeed > 0 ? this.state.previewSeed : randomInt(1, 0x7fffffff);
    const previewTheme: ThemeId = isThemeId(this.state.previewTheme) ? this.state.previewTheme : 'garden';
    this.state.seed = seed;
    this.state.theme = previewTheme;
    const theme: ThemeId = previewTheme;

    const map = generateMap(seed, theme);
    this.terrain = map.terrain;
    this.carves = [];
    this.collapseHistory = [];
    this.propsLocal = [];
    this.hazardsLocal = [];
    this.nextHazardId = 1;
    this.grapple = null;
    this.hazardTickAccum = 0;
    this.state.grappleCatRef = '';
    this.state.grappleAnchorX = 0;
    this.state.grappleAnchorY = 0;

    this.state.round = Math.min(65535, this.state.round + 1);
    this.state.progressionRound = 1;

    const sortedPlayers = Array.from(this.state.players.values()).sort((a, b) => a.order - b.order);
    const spawns = computeSpawns(this.terrain, sortedPlayers.length, seed);
    const spawnSlotsFlat = spawns.flat();
    this.activationOrder = buildActivationCycle(sortedPlayers.map((p) => p.id));
    this.activationIndex = -1;

    // Destructible props generated deterministically from the same seed, avoiding individual spawns.
    this.propsLocal = generateProps(this.terrain, seed, theme, spawnSlotsFlat);
    this.syncPropsToState();
    this.syncHazardsToState();

    this.catLocal.clear();
    sortedPlayers.forEach((p, teamIndex) => {
      const teamSpawns = spawns[teamIndex] ?? [];
      for (let k = 0; k < CATS_PER_TEAM; k++) {
        const cat = p.cats[k];
        const slot = teamSpawns[k] ?? { x: 230 + teamIndex * 240, y: 420, facing: 1 };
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
      p.fuse = 2;
      const firstCat = this.catLocal.get(refOf(p.id, 0));
      const facing0 = p.cats[0]?.facing ?? 1;
      p.targetX = clamp((firstCat?.x ?? WORLD_WIDTH / 2) + (facing0 === -1 ? -320 : 320), 40, WORLD_WIDTH - 40);
      p.targetY = clamp((firstCat?.y ?? 500) - 140, 60, WORLD_HEIGHT - 140);
      p.damageDealt = 0;
      p.kills = 0;
      for (let i = 0; i < WEAPON_IDS.length; i++) p.ammo[i] = INITIAL_AMMO[i];
    });

    // Round progression participants are snapshotted independently from the activation cycle.
    this.roundParticipants = aliveRefsFromTeams(sortedPlayers);
    this.actedRefs.clear();

    const firstActivation = nextAliveActivation(this.activationOrder, -1, (pid, catIdx) => this.isCatAlive(pid, catIdx));
    const firstSlot = firstActivation?.slot ?? this.activationOrder[0] ?? { playerId: '', catIndex: 0, ref: '' };
    this.activationIndex = firstActivation?.index ?? 0;
    const firstPlayer = this.state.players.get(firstSlot.playerId);
    if (firstPlayer) firstPlayer.selectedCatIndex = firstSlot.catIndex;

    this.state.winnerId = '';
    this.state.turn = 1;
    this.state.activePlayerId = firstSlot.playerId;
    this.state.activeCatIndex = firstSlot.catIndex;
    this.state.wind = windForTurn(1, seed);
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.phase = 'playing';

    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.jumpMeta = { coyote: JUMP_COYOTE_TIME, buffer: 0 };
    this.moveFuelFloat = 100;
    this.turnDeadline = Date.now() + this.turnSeconds * 1000;

    const matchMsg: MatchStartMessage = { seed, theme, turn: 1, activePlayerId: firstSlot.playerId, progressionRound: 1 };
    this.broadcast(MSG.MATCH_START, matchMsg);
    const turnMsg: TurnStartMessage = {
      activePlayerId: firstSlot.playerId,
      activeCatIndex: firstSlot.catIndex,
      wind: this.state.wind,
      turn: 1,
      reason: 'start',
    };
    this.broadcast(MSG.TURN_START, turnMsg);
  }

  private isCatAlive(playerId: string, catIndex: number): boolean {
    const player = this.state.players.get(playerId);
    const cat = player?.cats[catIndex];
    if (!player || !cat || !cat.alive || cat.hp <= 0) return false;
    const local = this.catLocal.get(refOf(playerId, catIndex));
    return local ? local.alive && local.hp > 0 : true;
  }

  private isRefAlive(ref: string): boolean {
    const { playerId, catIndex } = parseRef(ref);
    return this.isCatAlive(playerId, catIndex);
  }

  // ---------------------------------------------------------------------------
  // In-game actions
  // ---------------------------------------------------------------------------

  private getActiveContext(client: Client): { player: PlayerState; cat: LocalCat } | null {
    if (this.state.phase !== 'playing') return null;
    if (this.grapple) return null;
    const player = this.state.players.get(client.sessionId);
    if (!player) return null;
    if (this.state.activePlayerId !== client.sessionId) return null;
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
    if (this.grapple) {
      if (noisy) this.sendToast(client, 'error', 'Yarn Grapple is still pulling your cat!');
      return null;
    }
    const ctx = this.getActiveContext(client);
    if (!ctx) {
      if (noisy) this.sendToast(client, 'error', 'Select a living cat first.');
    }
    return ctx;
  }

  private handleSelectCat(client: Client, payload: Record<string, unknown>): void {
    void payload;
    if (!this.requireActive(client, true)) return;
    this.sendToast(client, 'error', 'Cat turns are fixed by the activation order.');
  }

  private applyAimFields(player: PlayerState, body: Partial<AimPayload>, client?: Client): void {
    if (typeof body.weapon === 'string') {
      if (!isWeaponId(body.weapon)) {
        if (client) this.sendToast(client, 'error', 'Unknown weapon.');
      } else {
        const def = WEAPONS[body.weapon];
        const idx = weaponIndex(body.weapon);
        const ammo = player.ammo[idx] ?? 0;
        if (!isWeaponUnlocked(body.weapon, this.state.progressionRound)) {
          if (client) this.sendToast(client, 'error', `${def.name} is locked until round ${def.unlockRound}!`);
        } else if (ammo === 0) {
          if (client) this.sendToast(client, 'error', 'Out of ammo for that weapon.');
        } else {
          player.selectedWeapon = body.weapon;
          if (def.fuseConfig) player.fuse = clampFuseFor(def, body.fuse ?? player.fuse);
          else if (def.fuse > 0) player.fuse = def.fuse;
        }
      }
    }
    if (body.angle !== undefined) player.aimAngle = sanitizeAngle(body.angle, player.aimAngle);
    if (body.power !== undefined) player.power = sanitizePower(body.power, player.power);
    if (body.targetX !== undefined) player.targetX = sanitizeTargetX(body.targetX, player.targetX);
    if (body.targetY !== undefined) player.targetY = sanitizeTargetY(body.targetY, player.targetY);
    if (body.fuse !== undefined) {
      const current = isWeaponId(player.selectedWeapon) ? WEAPONS[player.selectedWeapon] : WEAPONS.zooka;
      if (current.fuseConfig) {
        player.fuse = sanitizeFuse(body.fuse, player.fuse, current.id);
      }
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
    this.cancelGrapple();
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
    const def = getWeapon(weaponId);
    if (!isWeaponUnlocked(weaponId, this.state.progressionRound)) {
      this.sendToast(client, 'error', `${def.name} is locked until round ${def.unlockRound}!`);
      return;
    }
    const idx = weaponIndex(weaponId);
    const ammo = player.ammo[idx] ?? 0;
    if (ammo === 0) {
      this.sendToast(client, 'error', 'Out of ammo for that weapon.');
      return;
    }
    if (!this.terrain) return;

    if (def.utility === 'grapple') {
      this.handleGrappleUse(client, player, cat, idx);
      return;
    }

    const shooterRef = refOf(player.id, cat.catIndex);
    const simCats: SimCat[] = Array.from(this.catLocal.values()).map((c) => ({ ...c }));
    const simProps: SimProp[] = this.propsLocal.map((p) => ({ ...p }));
    const simMines: SimMine[] = this.hazardsLocal
      .filter((h) => h.kind === 'mine')
      .map((h) => ({ id: h.id, x: h.x, y: h.y, ownerId: h.ownerId }));
    const rngSeed = (this.state.seed ^ Math.imul(this.state.turn, 0x9e3779b1) ^ 0x51ed270b ^ Math.imul(this.state.progressionRound, 0x45d9f3b)) >>> 0;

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
      props: simProps,
      mines: simMines,
      fuse: def.fuseConfig ? clampFuseFor(def, player.fuse) : undefined,
      shooterColorIndex: player.colorIndex,
    });
    this.recordTerrainOutcome(outcome);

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
    this.pendingResolution = { outcome, shooterId: player.id, catIndex: cat.catIndex, weaponId, kind: 'shot', resolveInMs };

    const shotMsg: ShotMessage = { outcome, shooterId: player.id, catIndex: cat.catIndex, weaponId, resolveInMs };
    this.broadcast(MSG.SHOT, shotMsg);

    this.resolveTimer = this.clock.setTimeout(() => {
      this.resolveTimer = null;
      this.finishResolution();
    }, resolveInMs);
  }

  private handleGrappleUse(client: Client, player: PlayerState, cat: LocalCat, idx: number): void {
    if (!this.terrain) return;
    const ammo = player.ammo[idx] ?? 0;
    if (ammo === 0) {
      this.sendToast(client, 'error', 'Out of ammo for that weapon.');
      return;
    }
    if (ammo > 0) player.ammo[idx] = ammo - 1;
    const angle = player.aimAngle;
    const muzzle = getMuzzle(cat.x, cat.y, angle);
    const res: GrappleResult = resolveGrapple(this.terrain, muzzle.x, muzzle.y, angle);
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;

    if (!res.hit) {
      this.sendToast(client, 'info', 'Yarn Grapple missed!');
      if (player.ammo[idx] === 0 && player.selectedWeapon === 'grapple') player.selectedWeapon = 'zooka';
      return;
    }

    const ref = refOf(player.id, cat.catIndex);
    const cx = cat.x;
    const cy = cat.y - CAT_HEIGHT / 2;
    this.grapple = {
      ref,
      playerId: player.id,
      catIndex: cat.catIndex,
      anchorX: res.x,
      anchorY: res.y,
      ropeLength: Math.hypot(res.x - cx, res.y - cy),
      elapsed: 0,
    };
    cat.grounded = false;
    cat.fallStartY = cat.y;
    this.state.grappleCatRef = ref;
    this.state.grappleAnchorX = round2(res.x);
    this.state.grappleAnchorY = round2(res.y);
    if (player.ammo[idx] === 0) player.selectedWeapon = 'zooka';
  }

  private cancelGrapple(): void {
    this.grapple = null;
    this.state.grappleCatRef = '';
    this.state.grappleAnchorX = 0;
    this.state.grappleAnchorY = 0;
  }

  private finishGrapple(drop: boolean): void {
    if (!this.grapple) return;
    const g = this.grapple;
    const local = this.catLocal.get(g.ref);
    if (local && drop) {
      local.grounded = false;
      local.fallStartY = local.y;
      local.vy = 0;
      local.vx = 0;
    }
    this.cancelGrapple();
    this.jumpMeta = { coyote: 0, buffer: 0 };
  }

  private recordTerrainOutcome(outcome: ShotOutcome): void {
    for (const op of outcome.carves) this.carves.push(op);
    for (const ce of outcome.collapses) {
      for (const run of ce.runs) this.collapseHistory.push(run);
    }
  }

  private finishResolution(): void {
    const pending = this.pendingResolution;
    if (!pending) return;
    this.pendingResolution = null;
    const outcome = pending.outcome;

    for (const fc of outcome.finalCats) this.applyFinalCat(fc);

    // Props: apply hp/alive updates and prune destroyed ones
    if (outcome.propUpdates.length > 0) {
      const updates = new Map(outcome.propUpdates.map((u) => [u.id, u]));
      for (const p of this.propsLocal) {
        const u = updates.get(p.id);
        if (u) {
          p.hp = u.hp;
          p.alive = u.alive;
        }
      }
      this.propsLocal = this.propsLocal.filter((p) => p.alive);
      this.syncPropsToState();
    }

    // Hazards: remove triggered/expired mines, append newly placed clouds/fires/mines
    if (outcome.hazardRemoves.length > 0) {
      const removed = new Set(outcome.hazardRemoves);
      this.hazardsLocal = this.hazardsLocal.filter((h) => !removed.has(h.id));
    }
    for (const add of outcome.hazardAdds) {
      const id = this.nextHazardId++;
      this.hazardsLocal.push({
        id,
        kind: add.kind,
        x: add.x,
        y: add.y,
        radius: add.radius,
        ownerId: add.ownerId,
        colorIndex: add.colorIndex,
        turnsLeft: add.turnsLeft,
        damage: add.damage,
        bornTurn: this.state.turn,
      });
    }
    this.syncHazardsToState();

    // Stats credit (shooter for shots, mine owner for world blasts)
    const creditId = pending.kind === 'world' ? (pending.ownerId ?? '') : pending.shooterId;
    const credit = creditId ? this.state.players.get(creditId) : undefined;
    if (credit) {
      for (const hit of outcome.hits) {
        if (hit.kind !== 'explosion' && hit.kind !== 'direct') continue;
        const victimPid = parseRef(hit.catRef).playerId;
        if (victimPid === credit.id) continue;
        if (hit.amount > 0) credit.damageDealt = Math.min(65535, credit.damageDealt + hit.amount);
        if (hit.killed) credit.kills = Math.min(255, credit.kills + 1);
      }
    }

    const winner = checkWinner(this.state.players.values());
    if (winner.over) {
      this.endGame(winner.winnerId);
      return;
    }

    if (pending.kind === 'world') {
      const activeLocal = this.catLocal.get(refOf(this.state.activePlayerId, this.state.activeCatIndex));
      if (!activeLocal || !activeLocal.alive || !this.state.players.has(this.state.activePlayerId)) {
        this.advanceTurn('eliminated');
        return;
      }
      // Resume the same turn after the explosion playback, compensating the turn timer.
      this.state.phase = 'playing';
      this.turnDeadline += pending.resolveInMs;
      const remaining = Math.max(1, Math.min(this.turnSeconds, Math.ceil((this.turnDeadline - Date.now()) / 1000)));
      this.state.turnRemaining = remaining;
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
      this.jumpMeta = { coyote: JUMP_COYOTE_TIME, buffer: 0 };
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
    this.finishGrapple(false);
    this.cancelGrapple();
    this.state.phase = 'gameover';
    this.state.winnerId = winnerId;
    this.state.activePlayerId = '';
    this.state.moveFuel = 0;
    this.state.turnRemaining = 0;
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    const winner = winnerId ? this.state.players.get(winnerId) : undefined;
    const msg: GameOverMessage = { winnerId, winnerName: winner ? winner.teamName : '' };
    this.broadcast(MSG.GAME_OVER, msg);
  }

  /**
   * Progression round: advances only after every cat alive at round start has acted, died or left.
   * Separate from the activation cycle (which schedules one cat at a time) and weapon unlocks.
   */
  private checkRoundProgress(): void {
    if (this.roundParticipants.size === 0) return;
    if (!isRoundComplete(this.roundParticipants, this.actedRefs, (ref) => this.isRefAlive(ref))) return;
    const alivePlayers = Array.from(this.state.players.values())
      .filter((p) => hasAliveCats(p))
      .sort((a, b) => a.order - b.order);
    this.roundParticipants = aliveRefsFromTeams(alivePlayers);
    this.actedRefs.clear();
    if (alivePlayers.length <= 1) return;
    this.state.progressionRound = Math.min(65535, this.state.progressionRound + 1);
    const unlocked = getWeaponsUnlockedAtRound(this.state.progressionRound);
    const msg: RoundAdvanceMessage = {
      round: this.state.progressionRound,
      unlocked,
      nextRound: getNextUnlockRound(this.state.progressionRound),
    };
    this.broadcast(MSG.ROUND_ADVANCE, msg);
  }

  private advanceTurn(reason: TurnStartMessage['reason']): void {
    if (this.state.phase === 'gameover') return;
    this.cancelGrapple();
    const previousId = this.state.activePlayerId;
    const previousCat = this.state.activeCatIndex;
    if (previousId) this.actedRefs.add(refOf(previousId, previousCat));

    // Persistent hazards lose one activation of lifetime at the end of each turn (new ones skipped).
    let hazardsChanged = false;
    for (const h of this.hazardsLocal) {
      if ((h.kind === 'cloud' || h.kind === 'fire') && h.bornTurn < this.state.turn) {
        h.turnsLeft = Math.max(0, h.turnsLeft - 1);
        hazardsChanged = true;
      }
    }
    if (hazardsChanged) {
      const before = this.hazardsLocal.length;
      this.hazardsLocal = this.hazardsLocal.filter((h) => (h.kind !== 'cloud' && h.kind !== 'fire' ? true : h.turnsLeft > 0));
      if (this.hazardsLocal.length !== before) hazardsChanged = true;
      this.syncHazardsToState();
    }

    this.checkRoundProgress();

    const next = nextAliveActivation(this.activationOrder, this.activationIndex, (pid, catIdx) => this.isCatAlive(pid, catIdx));
    if (!next) {
      this.endGame('');
      return;
    }
    const nextPlayer = this.state.players.get(next.slot.playerId);
    if (!nextPlayer) {
      this.endGame('');
      return;
    }
    this.activationIndex = next.index;
    const catIndex = next.slot.catIndex;
    this.state.turn = Math.min(65535, this.state.turn + 1);
    this.state.activePlayerId = next.slot.playerId;
    this.state.activeCatIndex = catIndex;
    nextPlayer.selectedCatIndex = catIndex;
    this.state.wind = windForTurn(this.state.turn, this.state.seed);
    this.state.turnRemaining = this.turnSeconds;
    this.state.moveFuel = 100;
    this.state.phase = 'playing';
    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.jumpMeta = { coyote: JUMP_COYOTE_TIME, buffer: 0 };
    this.moveFuelFloat = 100;
    this.turnDeadline = Date.now() + this.turnSeconds * 1000;

    const msg: TurnStartMessage = {
      activePlayerId: next.slot.playerId,
      activeCatIndex: catIndex,
      wind: this.state.wind,
      turn: this.state.turn,
      reason,
    };
    this.broadcast(MSG.TURN_START, msg);
  }

  // ---------------------------------------------------------------------------
  // Simulation tick (movement, grapple, hazards, turn timer)
  // ---------------------------------------------------------------------------

  private tick(deltaMs: number): void {
    if (this.state.phase !== 'playing') return;

    const now = Date.now();
    const remainingMs = this.turnDeadline - now;
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
    if (remainingSec !== this.state.turnRemaining) this.state.turnRemaining = remainingSec;
    if (remainingMs <= 0) {
      this.cancelGrapple();
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
      const winner = checkWinner(this.state.players.values());
      if (winner.over) this.endGame(winner.winnerId);
      else this.advanceTurn('timeout');
      return;
    }

    const player = this.state.players.get(this.state.activePlayerId);
    if (!player) {
      this.advanceTurn('eliminated');
      return;
    }
    const catIndex = this.state.activeCatIndex;
    const local = this.catLocal.get(refOf(player.id, catIndex));
    if (!local || !local.alive) {
      this.advanceTurn('eliminated');
      return;
    }

    const dt = clamp(deltaMs / 1000, 0, 0.05);
    if (dt <= 0 || !this.terrain) return;

    // --- Yarn Grapple tick ---
    if (this.grapple) {
      if (this.grapple.ref !== refOf(player.id, catIndex)) {
        this.cancelGrapple();
      } else {
        const gs = {
          anchorX: this.grapple.anchorX,
          anchorY: this.grapple.anchorY,
          ropeLength: this.grapple.ropeLength,
          elapsed: this.grapple.elapsed,
        };
        const res = stepGrappleCat(this.terrain, local, gs, dt);
        this.grapple.ropeLength = gs.ropeLength;
        this.grapple.elapsed = gs.elapsed;
        const catSchema = player.cats[catIndex];
        if (catSchema) {
          catSchema.x = round2(local.x);
          catSchema.y = round2(local.y);
          catSchema.hp = local.hp;
          catSchema.alive = local.alive;
          catSchema.facing = local.facing;
        }
        let activeDied = !local.alive;
        for (const ev of res.events) {
          if (ev.type === 'fallDamage' || ev.type === 'water' || ev.type === 'impact') {
            const catEvent: CatEventMessage = {
              kind: ev.type === 'water' ? 'water' : ev.type === 'impact' ? 'impact' : 'fall',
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
        if (res.done) {
          this.finishGrapple(true);
        }
        if (activeDied) {
          this.cancelGrapple();
          this.moveInput = { left: false, right: false };
          this.jumpQueued = false;
          const winner = checkWinner(this.state.players.values());
          if (winner.over) this.endGame(winner.winnerId);
          else this.advanceTurn('eliminated');
        }
        return;
      }
    }

    // --- Normal movement: directional jumps, coyote/buffer, walking, ice sliding, air control ---
    const dir: -1 | 0 | 1 = this.moveInput.right && !this.moveInput.left ? 1 : this.moveInput.left && !this.moveInput.right ? -1 : 0;
    if (local.grounded) this.jumpMeta.coyote = JUMP_COYOTE_TIME;
    else this.jumpMeta.coyote = Math.max(0, this.jumpMeta.coyote - dt);
    if (this.jumpQueued) {
      this.jumpQueued = false;
      this.jumpMeta.buffer = JUMP_BUFFER_TIME;
    }
    let jumpedThisTick = false;
    const canJump = local.grounded || this.jumpMeta.coyote > 0;
    if (this.jumpMeta.buffer > 0 && canJump) {
      let jumpDir: -1 | 0 | 1 = dir;
      if (jumpDir !== 0) {
        if (this.moveFuelFloat >= 1) {
          this.moveFuelFloat = Math.max(0, this.moveFuelFloat - JUMP_DIRECTION_FUEL_COST);
          this.state.moveFuel = Math.ceil(this.moveFuelFloat);
        } else {
          jumpDir = 0;
        }
      }
      if (tryJump(local, jumpDir)) {
        jumpedThisTick = true;
        this.jumpMeta.buffer = 0;
        this.jumpMeta.coyote = 0;
      }
    } else if (this.jumpMeta.buffer > 0) {
      this.jumpMeta.buffer = Math.max(0, this.jumpMeta.buffer - dt);
    }

    if (!jumpedThisTick) {
      const onIce = local.grounded && catGroundMaterial(this.terrain, local.x, local.y) === 4;
      if (onIce) {
        const slideDir: -1 | 0 | 1 = this.moveFuelFloat > 0 ? dir : 0;
        slideCatOnIce(this.terrain, local, slideDir, dt);
        if (slideDir !== 0 && Math.abs(local.vx) > 5) {
          this.moveFuelFloat = Math.max(0, this.moveFuelFloat - (dt / MOVE_SECONDS) * 100);
          this.state.moveFuel = Math.ceil(this.moveFuelFloat);
        }
      } else if (local.grounded) {
        const walkDir = this.moveFuelFloat > 0 ? dir : 0;
        if (walkDir !== 0) {
          const moved = walkCat(this.terrain, local, walkDir, dt);
          if (moved) {
            this.moveFuelFloat = Math.max(0, this.moveFuelFloat - (dt / MOVE_SECONDS) * 100);
            this.state.moveFuel = Math.ceil(this.moveFuelFloat);
            local.facing = walkDir;
          }
        }
      } else if (dir !== 0 && this.moveFuelFloat > 0) {
        // Air control consumes movement fuel so jumping cannot bypass movement restrictions.
        applyAirControl(local, dir, dt);
        this.moveFuelFloat = Math.max(0, this.moveFuelFloat - (dt / MOVE_SECONDS) * 100);
        this.state.moveFuel = Math.ceil(this.moveFuelFloat);
      }
    }

    const events = stepCatPhysics(this.terrain, local, dt);
    if (local.grounded) this.jumpMeta.coyote = JUMP_COYOTE_TIME;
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
      if (ev.type === 'fallDamage' || ev.type === 'water' || ev.type === 'impact') {
        const catEvent: CatEventMessage = {
          kind: ev.type === 'water' ? 'water' : ev.type === 'impact' ? 'impact' : 'fall',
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
      if (winner.over) this.endGame(winner.winnerId);
      else this.advanceTurn('eliminated');
      return;
    }

    // --- Persistent hazards: cloud drift, periodic damage/fire terrain interaction, mine triggers ---
    this.tickHazards(dt, player, catIndex);
  }

  private tickHazards(dt: number, activePlayer: PlayerState, activeCatIndex: number): void {
    if (!this.terrain) return;

    // Clouds drift with the wind continuously
    let drifted = false;
    for (const h of this.hazardsLocal) {
      if (h.kind !== 'cloud') continue;
      const nx = clamp(h.x + this.state.wind * CLOUD_DRIFT_PER_WIND * dt, h.radius, WORLD_WIDTH - h.radius);
      if (Math.abs(nx - h.x) > 0.01) {
        h.x = nx;
        drifted = true;
      }
    }
    if (drifted) this.syncHazardPositions();

    // Proximity mines triggered by enemies walking into range
    for (const h of this.hazardsLocal) {
      if (h.kind !== 'mine') continue;
      let triggered = false;
      for (const cat of this.catLocal.values()) {
        if (!cat.alive || cat.playerId === h.ownerId) continue;
        const cx = cat.x;
        const cy = cat.y - CAT_HEIGHT / 2;
        if (Math.hypot(cx - h.x, cy - h.y) <= h.radius) {
          triggered = true;
          break;
        }
      }
      if (triggered) {
        this.triggerWorldMine(h, activeCatIndex);
        return;
      }
    }

    // Periodic hazard damage / terrain interaction
    this.hazardTickAccum += dt;
    if (this.hazardTickAccum < HAZARD_TICK_SECONDS) return;
    this.hazardTickAccum = 0;
    if (this.hazardsLocal.length === 0) return;

    const tickEvents: CatEventMessage[] = [];
    let anyDeath = false;
    const activeRef = refOf(activePlayer.id, activeCatIndex);
    let activeDied = false;

    for (const h of this.hazardsLocal) {
      if (h.kind !== 'cloud' && h.kind !== 'fire') continue;
      const damage = h.damage > 0 ? h.damage : 0;
      for (const [ref, cat] of this.catLocal) {
        if (!cat.alive) continue;
        const cx = cat.x;
        const cy = cat.y - CAT_HEIGHT / 2;
        if (Math.hypot(cx - h.x, cy - h.y) > h.radius) continue;
        cat.hp = Math.max(0, cat.hp - damage);
        const killed = cat.hp <= 0;
        if (killed) {
          cat.alive = false;
          anyDeath = true;
          if (ref === activeRef) activeDied = true;
        }
        const p = this.state.players.get(cat.playerId);
        const c = p?.cats[cat.catIndex];
        if (c) {
          c.hp = cat.hp;
          c.alive = cat.alive;
        }
        if (h.ownerId && h.ownerId !== cat.playerId) {
          const owner = this.state.players.get(h.ownerId);
          if (owner) {
            if (damage > 0) owner.damageDealt = Math.min(65535, owner.damageDealt + damage);
            if (killed) owner.kills = Math.min(255, owner.kills + 1);
          }
        }
        tickEvents.push({
          kind: h.kind === 'fire' ? 'fire' : 'cloud',
          catRef: ref,
          amount: damage,
          x: cx,
          y: cy,
          killed,
        });
      }
    }

    // Fire melts ice / burns wood terrain (real collision changes + delta broadcast)
    let carvedByFire = false;
    const ops: CarveOp[] = [];
    for (const h of this.hazardsLocal) {
      if (h.kind !== 'fire') continue;
      const target = this.findBurnablePixel(h.x, h.y, h.radius);
      if (!target) continue;
      const op = carveCircle(this.terrain, target.x, target.y, target.material === 5 ? 9 : 6, 1.2, 0.08);
      ops.push(op);
      this.carves.push(op);
      carvedByFire = true;
    }
    let collapseRuns: CollapseRun[] = [];
    if (carvedByFire) {
      const runs = collapseUnsupported(this.terrain);
      if (runs.length > 0) {
        collapseRuns = runs;
        for (const r of runs) this.collapseHistory.push(r);
      }
      const msg: TerrainUpdateMessage = { carves: ops, collapses: runs };
      this.broadcast(MSG.TERRAIN_UPDATE, msg);
    }

    for (const ev of tickEvents) this.broadcast(MSG.CAT_EVENT, ev);

    if (anyDeath || carvedByFire) {
      // Settle all cats (the active one and anyone standing on newly carved/burning terrain)
      const settleResult = this.settleAllCats();
      if (settleResult) {
        activeDied = true;
      }
      if (collapseRuns.length > 0) {
        // A visual-only collapse is never allowed: positions settle through settleAllCats above.
      }
    }

    const winner = checkWinner(this.state.players.values());
    if (winner.over) {
      this.endGame(winner.winnerId);
      return;
    }
    if (activeDied) {
      this.moveInput = { left: false, right: false };
      this.jumpQueued = false;
      this.cancelGrapple();
      this.advanceTurn('eliminated');
    }
  }

  private findBurnablePixel(cx: number, cy: number, radius: number): { x: number; y: number; material: number } | null {
    if (!this.terrain) return null;
    const r = Math.max(10, radius * 0.85);
    let best: { x: number; y: number; material: number; d2: number } | null = null;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.terrain.width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.terrain.height - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        if (this.terrain.get(x, y) !== 1) continue;
        const mat = this.terrain.getMaterial(x, y);
        if (mat !== 4 && mat !== 5) continue;
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 <= r * r && (!best || d2 < best.d2)) best = { x, y, material: mat, d2 };
      }
    }
    return best ? { x: best.x, y: best.y, material: best.material } : null;
  }

  /** Steps every living cat to rest after live terrain changes. Returns true if the active cat died. */
  private settleAllCats(): boolean {
    if (!this.terrain) return false;
    let activeDied = false;
    const activeRef = refOf(this.state.activePlayerId, this.state.activeCatIndex);
    for (const [ref, cat] of this.catLocal) {
      if (!cat.alive) continue;
      const player = this.state.players.get(cat.playerId);
      if (!player) continue;
      for (let step = 0; step < 240; step++) {
        const evs = stepCatPhysics(this.terrain, cat, 1 / 60);
        for (const ev of evs) {
          if (ev.type === 'fallDamage' || ev.type === 'water' || ev.type === 'impact') {
            const catEvent: CatEventMessage = {
              kind: ev.type === 'water' ? 'water' : ev.type === 'impact' ? 'impact' : 'fall',
              catRef: ref,
              amount: ev.amount,
              x: cat.x,
              y: cat.y,
              killed: ev.killed || !cat.alive,
            };
            this.broadcast(MSG.CAT_EVENT, catEvent);
            if (catEvent.killed && ref === activeRef) activeDied = true;
          }
        }
        if (cat.grounded || !cat.alive) break;
      }
      cat.vx = 0;
      cat.vy = 0;
      if (cat.alive) {
        cat.grounded = true;
        cat.fallStartY = cat.y;
      }
      const schemaCat = player.cats[cat.catIndex];
      if (schemaCat) {
        schemaCat.x = round2(cat.x);
        schemaCat.y = round2(cat.y);
        schemaCat.hp = cat.hp;
        schemaCat.alive = cat.alive;
        schemaCat.facing = cat.facing;
      }
      if (!cat.alive && ref === activeRef) activeDied = true;
    }
    return activeDied;
  }

  private triggerWorldMine(mine: WorldHazardLocal, activeCatIndex: number): void {
    if (!this.terrain) return;
    const activeLocal = this.catLocal.get(refOf(this.state.activePlayerId, activeCatIndex));
    const simCats: SimCat[] = Array.from(this.catLocal.values()).map((c) => ({ ...c }));
    const simProps: SimProp[] = this.propsLocal.map((p) => ({ ...p }));
    const simMines: SimMine[] = this.hazardsLocal
      .filter((h) => h.kind === 'mine' && h.id !== mine.id)
      .map((h) => ({ id: h.id, x: h.x, y: h.y, ownerId: h.ownerId }));
    const rngSeed = (this.state.seed ^ Math.imul(this.state.turn, 0x9e3779b1) ^ Math.imul(mine.id, 0x85ebca6b)) >>> 0;
    const outcome = resolveWorldBlast({
      terrain: this.terrain,
      cats: simCats,
      wind: this.state.wind,
      props: simProps,
      mines: simMines,
      blast: mineBlastSpec(mine.x, mine.y),
      rngSeed,
    });
    outcome.hazardRemoves.push(mine.id);
    this.recordTerrainOutcome(outcome);

    this.moveInput = { left: false, right: false };
    this.jumpQueued = false;
    this.cancelGrapple();
    this.state.phase = 'resolving';
    const resolveInMs = outcome.durationMs + RESOLVE_GRACE_MS;
    this.pendingResolution = {
      outcome,
      shooterId: '',
      catIndex: activeLocal ? activeLocal.catIndex : activeCatIndex,
      weaponId: 'mine',
      kind: 'world',
      ownerId: mine.ownerId,
      resolveInMs,
    };
    const shotMsg: ShotMessage = {
      outcome,
      shooterId: mine.ownerId,
      catIndex: activeLocal ? activeLocal.catIndex : activeCatIndex,
      weaponId: 'mine',
      resolveInMs,
    };
    this.broadcast(MSG.SHOT, shotMsg);
    this.resolveTimer = this.clock.setTimeout(() => {
      this.resolveTimer = null;
      this.finishResolution();
    }, resolveInMs);
  }

  // ---------------------------------------------------------------------------
  // Schema sync helpers
  // ---------------------------------------------------------------------------

  private syncPropsToState(): void {
    this.state.props.clear();
    for (const p of this.propsLocal) {
      this.state.props.push(new PropState({ id: p.id, kind: p.kind, x: round2(p.x), y: round2(p.y), hp: Math.max(0, Math.round(p.hp)) }));
    }
  }

  private syncHazardsToState(): void {
    this.state.hazards.clear();
    for (const h of this.hazardsLocal) {
      this.state.hazards.push(
        new HazardState({
          id: h.id,
          kind: h.kind,
          x: round2(h.x),
          y: round2(h.y),
          radius: h.radius,
          ownerId: h.ownerId,
          colorIndex: h.colorIndex,
          turnsLeft: h.turnsLeft,
          damage: h.damage,
        }),
      );
    }
  }

  private syncHazardPositions(): void {
    const byId = new Map<number, HazardState>();
    this.state.hazards.forEach((h) => byId.set(h.id, h));
    for (const h of this.hazardsLocal) {
      const hs = byId.get(h.id);
      if (!hs) continue;
      const nx = round2(h.x);
      if (hs.x !== nx) hs.x = nx;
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
      collapses: this.collapseHistory.slice(),
    };
    client.send(MSG.TERRAIN_SYNC, msg);
  }
}
