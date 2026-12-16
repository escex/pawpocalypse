import './style.css';
import Phaser from 'phaser';
import {
  CAT_SKIN_IDS,
  CAT_SKINS,
  POWER_MAX,
  POWER_MIN,
  TEAM_COLORS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WATER_Y,
  WEAPONS,
  WEAPON_IDS,
  WEAPON_LIST,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  applyCarveOps,
  applyCollapseRuns,
  buildActivationCycle,
  clamp,
  clampFuseFor,
  defaultFuseFor,
  findActivationIndex,
  generateTerrain,
  getNextUnlockRound,
  getTheme,
  getWeaponsUnlockedAtRound,
  isWeaponId,
  isWeaponUnlocked,
  minimapToWorld,
  normalizeAngle,
  sanitizeName,
  sanitizeSkins,
  teamColor,
  upcomingActivations,
  weaponIndex,
  worldToMinimap,
  type AimPayload,
  type CarveOp,
  type CatEventMessage,
  type CollapseRun,
  type FirePayload,
  type GameOverMessage,
  type MatchStartMessage,
  type PlayerState,
  type RoomState,
  type RoundAdvanceMessage,
  type ShotMessage,
  type TerrainGrid,
  type TerrainSyncMessage,
  type TerrainUpdateMessage,
  type ThemeId,
  type TurnStartMessage,
  type WeaponId,
} from '@pawpocalypse/shared';
import { SoundManager } from './audio';
import { paintBackground } from './art/background';
import { paintTerrain } from './art/terrain';
import { drawCatToCanvas, drawWeaponIcon } from './art/textures';
import { BattleScene } from './game/BattleScene';
import { setBattleSession, type AimPreviewData, type GameSession } from './game/session';
import { NetClient, resolveServerUrl, type NetStatus } from './net';
import { clearStoredSession, loadSettings, loadStoredSession, randomFunName, saveSettings, type AppSettings } from './settings';

type ScreenName = 'menu' | 'lobby' | 'game';

interface LocalAim {
  angleDeg: number;
  power: number;
  weapon: WeaponId;
  targetX: number;
  targetY: number;
  fuse: number;
}

const ENV_TAGS: Record<ThemeId, string[]> = {
  garden: ['Rolling hills', 'Root bridge', 'Caves & tunnels'],
  junkyard: ['Scrap islands', 'Metal bridges', 'Explosive barrels'],
  arctic: ['Ice bridges', 'Slippery slopes', 'Ice shelves'],
  volcano: ['Lava basin', 'Rock arch', 'Floating rock'],
  kitchen: ['Tiered counters', 'Wood bridges', 'Sink gaps'],
};

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function friendlyError(err: unknown, mode: 'create' | 'join' | 'reconnect'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const m = raw.toLowerCase();
  if (m.includes('not found') || m.includes('404') || m.includes('no rooms')) return 'Room not found. Check the code and try again.';
  if (m.includes('full')) return 'That room is full (4 players max).';
  if (m.includes('progress') || m.includes('locked')) return 'That match is already in progress. Ask your friend for a new room code.';
  if (m.includes('origin')) return 'This server is not accepting connections from this website.';
  if (m.includes('valid') || m.includes('schema') || m.includes('mismatch')) return 'Could not connect: server version mismatch. Try refreshing.';
  if (m.includes('fetch') || m.includes('network') || m.includes('websocket') || m.includes('failed to connect') || m.includes('econnrefused')) {
    return 'Could not reach the game server. Check your connection and try again.';
  }
  if (mode === 'create') return 'Could not create a room. Please try again.';
  return 'Could not join the room. Please try again.';
}

function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

class App implements GameSession {
  readonly sound: SoundManager;
  private settings: AppSettings;
  private net: NetClient;

  private screen: ScreenName = 'menu';
  private roomState: RoomState | null = null;
  private localSessionId = '';
  private menuBusy = false;
  private leavingIntentionally = false;
  private inviteCode = '';

  // Terrain / Phaser
  private phaserGame: Phaser.Game | null = null;
  private scene: BattleScene | null = null;
  private localTerrain: TerrainGrid | null = null;
  private terrainSeed = 0;
  private terrainTheme: ThemeId = 'garden';
  private terrainKey = '';
  private terrainAppliedKey = '';
  private lastTerrainRequest = 0;

  // Local aim & input
  private localAim: LocalAim = { angleDeg: 45, power: 70, weapon: 'zooka', targetX: WORLD_WIDTH / 2, targetY: WORLD_HEIGHT * 0.3, fuse: 2 };
  private localTurnKey = '';
  private keys = new Set<string>();
  private moveState = { left: false, right: false };
  private firePending = false;
  private skipPending = false;
  private pendingAim: AimPayload | null = null;
  private aimTimer: number | null = null;
  private lastAimSent = 0;
  private actionSafetyTimer: number | null = null;

  // UI caches
  private lobbySig = '';
  private lobbyPreviewKey = '';
  private lobbyTeamTimer: number | null = null;
  private weaponsSig = '';
  private hazardsSig = '';
  private catSelectSig = '';
  private rosterSig = '';
  private turnOrderSig = '';
  private minimapRaf: number | null = null;
  private minimapLastPaint = 0;
  private portraitKey = '';
  private gameOverSig = '';
  private gameOverSoundKey = '';
  private bannerTimer: number | null = null;
  private bannerHideTimer: number | null = null;
  private roundBannerTimer: number | null = null;
  private roundBannerHideTimer: number | null = null;
  private toastCount = 0;

  // Character modal
  private charEditSkins: string[] = ['orange', 'chonk', 'void'];
  private charActiveSlot = 0;

  // Confirm modal
  private confirmAction: (() => void) | null = null;

  constructor() {
    this.settings = loadSettings();
    this.sound = new SoundManager(this.settings.sfx, this.settings.music);
    this.net = new NetClient(resolveServerUrl(), {
      onStatus: (s) => this.handleNetStatus(s),
      onSessionChange: (sessionId) => {
        this.localSessionId = sessionId;
      },
      onStateChange: (state) => this.handleState(state),
      onToast: (msg) => this.showToast(msg.message, msg.kind),
      onShot: (msg) => this.handleShot(msg),
      onTerrainSync: (msg) => this.handleTerrainSync(msg),
      onTerrainUpdate: (msg) => this.handleTerrainUpdate(msg),
      onTurnStart: (msg) => this.handleTurnStart(msg),
      onMatchStart: (msg) => this.handleMatchStart(msg),
      onGameOver: (msg) => this.handleGameOver(msg),
      onCatEvent: (msg) => this.handleCatEvent(msg),
      onRoundAdvance: (msg) => this.handleRoundAdvance(msg),
      onDrop: () => this.handleDrop(),
      onReconnect: () => this.handleReconnect(),
      onLeave: (code, reason) => this.handleLeave(code, reason),
    });
  }

  // ---------------------------------------------------------------------------
  // GameSession (consumed by BattleScene)
  // ---------------------------------------------------------------------------

  getState(): RoomState | null {
    return this.roomState;
  }

  getTerrain(): TerrainGrid | null {
    return this.localTerrain;
  }

  getLocalSessionId(): string {
    return this.localSessionId;
  }

  isShakeEnabled(): boolean {
    return this.settings.shake;
  }

  getPreview(): AimPreviewData | null {
    const state = this.roomState;
    if (!state || state.phase !== 'playing') return null;
    const active = state.players.get(state.activePlayerId);
    if (!active) return null;
    const cat = active.cats[state.activeCatIndex];
    if (!cat || !cat.alive) return null;
    const eff = this.getEffectiveAim(state, active);
    if (!eff) return null;
    return {
      weaponId: eff.weapon,
      angleDeg: eff.angleDeg,
      power: eff.power,
      targetX: eff.targetX,
      targetY: eff.targetY,
      wind: state.wind,
      fuse: eff.fuse,
    };
  }

  private getEffectiveAim(state: RoomState, active?: PlayerState | null): LocalAim | null {
    const player = active ?? state.players.get(state.activePlayerId);
    if (!player) return null;
    if (state.activePlayerId === this.localSessionId) return this.localAim;
    const weapon: WeaponId = isWeaponId(player.selectedWeapon) ? player.selectedWeapon : 'zooka';
    return {
      angleDeg: player.aimAngle,
      power: player.power,
      weapon,
      targetX: player.targetX,
      targetY: player.targetY,
      fuse: player.fuse ?? 2,
    };
  }

  // ---------------------------------------------------------------------------
  // Boot & static bindings
  // ---------------------------------------------------------------------------

  boot(): void {
    this.initDecor();
    this.bindMenu();
    this.bindModals();
    this.bindLobby();
    this.bindGameButtons();
    this.bindKeyboard();
    this.applySettingsToUi();
    this.setScreen('menu');
    this.setupInviteAndReconnect();

    window.addEventListener('pointerdown', () => this.sound.unlock(), { passive: true });
    window.addEventListener('keydown', () => this.sound.unlock());
    document.addEventListener('click', (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('.btn') && !t.closest('.btn-fire')) this.sound.click();
    });
  }

  private initDecor(): void {
    const defs: Array<{ skin: string; team: number }> = [
      { skin: 'orange', team: 0 },
      { skin: 'marshmallow', team: 1 },
      { skin: 'void', team: 2 },
    ];
    document.querySelectorAll<HTMLElement>('.decor-cat').forEach((el, i) => {
      const d = defs[i] ?? defs[0];
      const canvas = document.createElement('canvas');
      drawCatToCanvas(canvas, d.skin, d.team, 8);
      el.appendChild(canvas);
    });
  }

  private setMenuBusy(busy: boolean): void {
    for (const id of ['btn-play-online', 'btn-create-game', 'btn-join-game', 'btn-panel-create', 'btn-panel-join', 'btn-invite-join']) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) btn.disabled = busy;
    }
  }

  private setMenuStatus(text: string, error = false): void {
    const el = byId('menu-status');
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  private showInvite(code: string): void {
    this.inviteCode = code;
    byId('invite-code').textContent = code;
    byId('invite-banner').classList.remove('hidden');
  }

  private hideInvite(): void {
    this.inviteCode = '';
    byId('invite-banner').classList.add('hidden');
  }

  private setupInviteAndReconnect(): void {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    const input = byId<HTMLInputElement>('input-room-code');
    input.value = code;
    const stored = loadStoredSession();
    if (stored && stored.roomId === code) {
      this.menuBusy = true;
      this.setMenuBusy(true);
      this.setMenuStatus(`Reconnecting to room ${code}...`);
      void this.net.reconnectStored().then((ok) => {
        this.menuBusy = false;
        this.setMenuBusy(false);
        if (!ok) {
          this.showInvite(code);
          this.setMenuStatus('Could not reconnect — the session may have expired. Join again below.', true);
        }
      });
    } else {
      this.showInvite(code);
    }
  }

  private bindMenu(): void {
    const nameInput = byId<HTMLInputElement>('input-nickname');
    nameInput.value = this.settings.name;
    nameInput.addEventListener('input', () => {
      const cleaned = nameInput.value.slice(0, 16);
      this.settings.name = cleaned;
      saveSettings(this.settings);
    });
    nameInput.addEventListener('blur', () => {
      if (nameInput.value.trim().length === 0) {
        nameInput.value = randomFunName();
        this.settings.name = nameInput.value;
        saveSettings(this.settings);
      }
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.menuBusy) {
        e.preventDefault();
        void this.handleCreate();
      }
    });

    const panel = byId('online-panel');
    byId('btn-play-online').addEventListener('click', () => {
      panel.classList.remove('hidden');
      byId<HTMLInputElement>('input-room-code').focus();
    });
    byId('btn-online-close').addEventListener('click', () => panel.classList.add('hidden'));
    byId('btn-create-game').addEventListener('click', () => void this.handleCreate());
    byId('btn-panel-create').addEventListener('click', () => void this.handleCreate());
    byId('btn-join-game').addEventListener('click', () => {
      panel.classList.remove('hidden');
      byId<HTMLInputElement>('input-room-code').focus();
    });
    byId('btn-panel-join').addEventListener('click', () => void this.handleJoin());
    byId('btn-invite-join').addEventListener('click', () => {
      const code = this.inviteCode || byId<HTMLInputElement>('input-room-code').value;
      if (code) {
        byId<HTMLInputElement>('input-room-code').value = code;
        void this.handleJoin(code);
      }
    });
    const codeInput = byId<HTMLInputElement>('input-room-code');
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.menuBusy) {
        e.preventDefault();
        void this.handleJoin();
      }
    });
    byId('btn-settings').addEventListener('click', () => this.openSettings());
    byId('btn-characters').addEventListener('click', () => this.openCharacters());
  }

  private prepareName(): string {
    const input = byId<HTMLInputElement>('input-nickname');
    const name = sanitizeName(input.value, this.settings.name || randomFunName(), 16);
    input.value = name;
    this.settings.name = name;
    saveSettings(this.settings);
    return name;
  }

  private async handleCreate(): Promise<void> {
    if (this.menuBusy) return;
    const name = this.prepareName();
    this.menuBusy = true;
    this.setMenuBusy(true);
    this.setMenuStatus('Creating private room...');
    try {
      await this.net.createRoom({ name, skins: sanitizeSkins(this.settings.skins) });
      this.setMenuStatus('');
    } catch (err) {
      this.setMenuStatus(friendlyError(err, 'create'), true);
    } finally {
      this.menuBusy = false;
      this.setMenuBusy(false);
    }
  }

  private async handleJoin(codeOverride?: string): Promise<void> {
    if (this.menuBusy) return;
    const input = byId<HTMLInputElement>('input-room-code');
    const code = (codeOverride ?? input.value).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this.setMenuStatus('Enter the 4-character room code.', true);
      input.focus();
      return;
    }
    const name = this.prepareName();
    this.menuBusy = true;
    this.setMenuBusy(true);
    this.setMenuStatus(`Joining room ${code}...`);
    try {
      await this.net.joinRoom(code, { name, skins: sanitizeSkins(this.settings.skins) });
      this.setMenuStatus('');
      byId('online-panel').classList.add('hidden');
    } catch (err) {
      this.setMenuStatus(friendlyError(err, 'join'), true);
    } finally {
      this.menuBusy = false;
      this.setMenuBusy(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Modals
  // ---------------------------------------------------------------------------

  private bindModals(): void {
    document.querySelectorAll<HTMLElement>('.modal').forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    });
    document.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.close;
        if (id) byId(id).classList.add('hidden');
      });
    });
    byId('btn-confirm-yes').addEventListener('click', () => {
      byId('modal-confirm').classList.add('hidden');
      const action = this.confirmAction;
      this.confirmAction = null;
      action?.();
    });
    byId('btn-confirm-no').addEventListener('click', () => {
      byId('modal-confirm').classList.add('hidden');
      this.confirmAction = null;
    });

    const sfx = byId<HTMLInputElement>('settings-sfx');
    const music = byId<HTMLInputElement>('settings-music');
    const shake = byId<HTMLInputElement>('settings-shake');
    sfx.addEventListener('input', () => {
      this.settings.sfx = clamp(Number(sfx.value) / 100, 0, 1);
      this.sound.setVolumes(this.settings.sfx, this.settings.music);
      byId('settings-sfx-value').textContent = `${Math.round(this.settings.sfx * 100)}%`;
      saveSettings(this.settings);
    });
    music.addEventListener('input', () => {
      this.settings.music = clamp(Number(music.value) / 100, 0, 1);
      this.sound.setVolumes(this.settings.sfx, this.settings.music);
      byId('settings-music-value').textContent = `${Math.round(this.settings.music * 100)}%`;
      saveSettings(this.settings);
    });
    shake.addEventListener('change', () => {
      this.settings.shake = shake.checked;
      saveSettings(this.settings);
    });
    byId('btn-characters-save').addEventListener('click', () => {
      this.settings.skins = sanitizeSkins(this.charEditSkins);
      saveSettings(this.settings);
      byId('modal-characters').classList.add('hidden');
    });
  }

  private applySettingsToUi(): void {
    const sfx = byId<HTMLInputElement>('settings-sfx');
    const music = byId<HTMLInputElement>('settings-music');
    const shake = byId<HTMLInputElement>('settings-shake');
    sfx.value = String(Math.round(this.settings.sfx * 100));
    music.value = String(Math.round(this.settings.music * 100));
    shake.checked = this.settings.shake;
    byId('settings-sfx-value').textContent = `${Math.round(this.settings.sfx * 100)}%`;
    byId('settings-music-value').textContent = `${Math.round(this.settings.music * 100)}%`;
  }

  private openSettings(): void {
    this.applySettingsToUi();
    byId('modal-settings').classList.remove('hidden');
  }

  private openCharacters(): void {
    this.charEditSkins = sanitizeSkins(this.settings.skins);
    this.charActiveSlot = 0;
    this.renderCharacterModal();
    byId('modal-characters').classList.remove('hidden');
  }

  private renderCharacterModal(): void {
    const slotsEl = byId('char-slots');
    slotsEl.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const skin = CAT_SKINS.find((s) => s.id === this.charEditSkins[i]) ?? CAT_SKINS[0];
      const btn = makeEl('button', `char-slot${i === this.charActiveSlot ? ' active' : ''}`) as HTMLButtonElement;
      btn.type = 'button';
      const canvas = makeEl('canvas');
      drawCatToCanvas(canvas, skin.id, 0, 4);
      btn.appendChild(canvas);
      const info = makeEl('div');
      info.appendChild(makeEl('strong', undefined, skin.name));
      info.appendChild(makeEl('small', undefined, `SLOT ${i + 1} • ${skin.title.toUpperCase()}`));
      btn.appendChild(info);
      btn.addEventListener('click', () => {
        this.charActiveSlot = i;
        this.sound.click();
        this.renderCharacterModal();
      });
      slotsEl.appendChild(btn);
    }

    const rosterEl = byId('char-roster');
    rosterEl.innerHTML = '';
    for (const skin of CAT_SKINS) {
      const card = makeEl('button', `char-card${this.charEditSkins.includes(skin.id) ? ' picked' : ''}`) as HTMLButtonElement;
      card.type = 'button';
      card.title = `Assign ${skin.name} to slot ${this.charActiveSlot + 1}`;
      const canvas = makeEl('canvas');
      drawCatToCanvas(canvas, skin.id, 0, 6);
      card.appendChild(canvas);
      card.appendChild(makeEl('strong', undefined, skin.name));
      card.appendChild(makeEl('em', undefined, skin.title.toUpperCase()));
      card.appendChild(makeEl('p', undefined, skin.blurb));
      card.addEventListener('click', () => {
        this.charEditSkins[this.charActiveSlot] = skin.id;
        this.charActiveSlot = (this.charActiveSlot + 1) % 3;
        this.sound.click();
        this.renderCharacterModal();
      });
      rosterEl.appendChild(card);
    }
  }

  private anyModalOpen(): boolean {
    return document.querySelector('.modal:not(.hidden)') !== null;
  }

  private closeTopModal(): void {
    const open = Array.from(document.querySelectorAll<HTMLElement>('.modal:not(.hidden)'));
    if (open.length > 0) {
      const top = open[open.length - 1];
      top.classList.add('hidden');
      if (top.id === 'modal-confirm') this.confirmAction = null;
    }
  }

  private openConfirm(title: string, text: string, yesLabel: string, action: () => void): void {
    byId('confirm-title').textContent = title;
    byId('confirm-text').textContent = text;
    byId('btn-confirm-yes').textContent = yesLabel;
    this.confirmAction = action;
    byId('modal-confirm').classList.remove('hidden');
  }

  // ---------------------------------------------------------------------------
  // Toasts, leave, reconnect UI
  // ---------------------------------------------------------------------------

  showToast(text: string, kind: 'error' | 'info' = 'info'): void {
    const container = byId('toasts');
    const toast = makeEl('div', `toast ${kind}`, text);
    container.appendChild(toast);
    this.toastCount++;
    while (container.children.length > 4) {
      container.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      toast.classList.add('out');
      window.setTimeout(() => {
        toast.remove();
        this.toastCount = Math.max(0, this.toastCount - 1);
      }, 280);
    }, 3200);
  }

  private handleNetStatus(status: NetStatus): void {
    const overlay = byId('reconnect-overlay');
    if (status === 'reconnecting' && this.screen !== 'menu') {
      overlay.classList.remove('hidden');
      byId('reconnect-text').textContent = 'CONNECTION LOST — RECONNECTING...';
    } else if (status === 'connected') {
      overlay.classList.add('hidden');
    }
  }

  private handleDrop(): void {
    if (this.screen === 'menu') return;
    byId('reconnect-overlay').classList.remove('hidden');
    byId('reconnect-text').textContent = 'CONNECTION LOST — RECONNECTING...';
  }

  private handleReconnect(): void {
    byId('reconnect-overlay').classList.add('hidden');
    this.showToast('Reconnected!', 'info');
    if (this.screen === 'game') {
      this.net.requestTerrain();
    }
  }

  private handleLeave(code: number, _reason?: string): void {
    byId('reconnect-overlay').classList.add('hidden');
    const intentional = this.leavingIntentionally || code === 4000;
    this.leavingIntentionally = false;
    if (!intentional && this.screen !== 'menu') {
      this.showToast(`Disconnected from the room (${code}).`, 'error');
    }
    this.returnToMenu();
  }

  private async leaveRoom(): Promise<void> {
    this.leavingIntentionally = true;
    await this.net.leave();
  }

  private returnToMenu(): void {
    this.clearActionSafety();
    this.cancelPendingAim();
    this.resetInput(false);
    this.destroyGame();
    this.roomState = null;
    this.localSessionId = '';
    this.localTerrain = null;
    this.terrainKey = '';
    this.terrainAppliedKey = '';
    this.localTurnKey = '';
    this.firePending = false;
    this.skipPending = false;
    this.lobbySig = '';
    this.lobbyPreviewKey = '';
    this.weaponsSig = '';
    this.hazardsSig = '';
    this.catSelectSig = '';
    this.rosterSig = '';
    this.turnOrderSig = '';
    this.gameOverSig = '';
    this.gameOverSoundKey = '';
    this.hideGameOverlay();
    this.hideBanner();
    this.hideRoundBanner();
    byId('reconnect-overlay').classList.add('hidden');
    this.clearUrlRoom();
    this.setScreen('menu');
    this.setMenuStatus('');
    byId('online-panel').classList.add('hidden');
  }

  private setScreen(name: ScreenName): void {
    this.screen = name;
    document.querySelectorAll<HTMLElement>('.screen').forEach((el) => {
      el.classList.toggle('active', el.id === `screen-${name}`);
    });
  }

  private setUrlRoom(code: string): void {
    if (!code) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('room') !== code) {
      url.searchParams.set('room', code);
      window.history.replaceState(null, '', url.toString());
    }
  }

  private clearUrlRoom(): void {
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url.toString());
    }
  }

  // ---------------------------------------------------------------------------
  // Networking callbacks
  // ---------------------------------------------------------------------------

  private handleState(state: RoomState): void {
    this.roomState = state;
    if (state.phase === 'lobby') {
      if (this.screen !== 'lobby') this.enterLobby(state);
      this.renderLobby(state);
    } else {
      if (this.screen !== 'game') this.enterGame(state);
      this.renderHud(state);
    }
  }

  private handleShot(msg: ShotMessage): void {
    this.firePending = true;
    this.skipPending = true;
    this.resetInput(false);
    this.cancelPendingAim();
    this.scene?.playShot(msg);
  }

  private handleCatEvent(msg: CatEventMessage): void {
    this.scene?.handleCatEvent(msg);
  }

  private handleRoundAdvance(msg: RoundAdvanceMessage): void {
    if (this.screen !== 'game') return;
    this.weaponsSig = '';
    if ((msg.unlocked ?? []).length > 0) {
      this.showRoundBanner(msg);
      this.sound.roundUp();
    }
    this.refreshHudNow();
  }

  private handleMatchStart(msg: MatchStartMessage): void {
    this.clearActionSafety();
    this.terrainKey = '';
    this.terrainAppliedKey = '';
    this.buildTerrain(msg.seed, getTheme(msg.theme).id, []);
    this.localTurnKey = '';
    this.firePending = false;
    this.skipPending = false;
    this.cancelPendingAim();
    this.resetInput(false);
    this.gameOverSoundKey = '';
    this.hideGameOverlay();
    this.hideBanner();
    this.hideRoundBanner();
    this.weaponsSig = '';
    this.hazardsSig = '';
    if (this.screen === 'game') this.applyTerrainNow();
  }

  private handleTerrainSync(msg: TerrainSyncMessage): void {
    const theme = getTheme(msg.theme).id;
    this.buildTerrain(msg.seed, theme, msg.carves ?? [], msg.collapses ?? []);
    if (this.screen === 'game') this.applyTerrainNow();
  }

  private handleTerrainUpdate(msg: TerrainUpdateMessage): void {
    if (!this.localTerrain) return;
    if (msg.carves && msg.carves.length > 0) applyCarveOps(this.localTerrain, msg.carves);
    if (msg.collapses && msg.collapses.length > 0) applyCollapseRuns(this.localTerrain, msg.collapses);
    this.scene?.refreshTerrain();
  }

  private clearActionSafety(): void {
    if (this.actionSafetyTimer !== null) {
      window.clearTimeout(this.actionSafetyTimer);
      this.actionSafetyTimer = null;
    }
  }

  private armActionSafety(ms = 1100): void {
    this.clearActionSafety();
    this.actionSafetyTimer = window.setTimeout(() => {
      this.actionSafetyTimer = null;
      const st = this.roomState;
      if (st && st.phase === 'playing' && st.activePlayerId === this.localSessionId) {
        this.firePending = false;
        this.skipPending = false;
        this.refreshHudNow();
      }
    }, ms);
  }

  private handleTurnStart(msg: TurnStartMessage): void {
    this.clearActionSafety();
    this.firePending = false;
    this.skipPending = false;
    this.localTurnKey = '';
    this.cancelPendingAim();
    this.resetInput(false);
    this.showTurnBanner(msg);
    this.sound.meowTurn();
  }

  private handleGameOver(msg: GameOverMessage): void {
    const round = this.roomState?.round ?? 0;
    const key = `${round}:${msg.winnerId}`;
    if (this.gameOverSoundKey === key) return;
    this.gameOverSoundKey = key;
    const localWon = msg.winnerId !== '' && msg.winnerId === this.localSessionId;
    if (localWon) this.sound.victory();
    else this.sound.defeat();
  }

  // ---------------------------------------------------------------------------
  // Lobby
  // ---------------------------------------------------------------------------

  private enterLobby(state: RoomState): void {
    this.cancelPendingAim();
    this.resetInput(false);
    this.destroyGame();
    this.localTerrain = null;
    this.terrainKey = '';
    this.terrainAppliedKey = '';
    this.lobbySig = '';
    this.lobbyPreviewKey = '';
    this.localTurnKey = '';
    this.firePending = false;
    this.skipPending = false;
    this.hideBanner();
    this.hideRoundBanner();
    this.hideGameOverlay();
    byId('reconnect-overlay').classList.add('hidden');
    this.hideInvite();
    this.setUrlRoom(state.roomCode || this.net.roomId);
    this.setScreen('lobby');
    this.renderLobby(state);
  }

  private bindLobby(): void {
    const teamInput = byId<HTMLInputElement>('lobby-team-name');
    teamInput.addEventListener('input', () => {
      if (this.screen !== 'lobby') return;
      if (this.lobbyTeamTimer !== null) window.clearTimeout(this.lobbyTeamTimer);
      const value = teamInput.value;
      this.lobbyTeamTimer = window.setTimeout(() => {
        this.lobbyTeamTimer = null;
        this.net.sendLobbyUpdate({ teamName: value });
      }, 220);
    });
    teamInput.addEventListener('blur', () => {
      if (teamInput.value.trim().length === 0) {
        teamInput.value = 'Cat Crew';
        this.net.sendLobbyUpdate({ teamName: 'Cat Crew' });
      }
    });
    byId<HTMLSelectElement>('lobby-theme').addEventListener('change', (e) => {
      const value = (e.target as HTMLSelectElement).value;
      this.net.sendLobbyUpdate({ themeChoice: value });
    });
    byId('btn-lobby-ready').addEventListener('click', () => {
      if (this.screen !== 'lobby' || !this.roomState) return;
      const self = this.roomState.players.get(this.localSessionId);
      if (!self) return;
      this.sound.unlock();
      this.net.sendLobbyUpdate({ ready: !self.ready });
    });
    byId('btn-lobby-start').addEventListener('click', () => {
      this.sound.click();
      this.net.startMatch();
    });
    byId('btn-lobby-leave').addEventListener('click', () => {
      this.openConfirm('Leave lobby?', 'You will leave this private room and return to the main menu.', 'Leave', () => void this.leaveRoom());
    });
    byId('btn-copy-code').addEventListener('click', () => {
      const code = this.roomState?.roomCode || this.net.roomId;
      void copyText(code).then((ok) => this.showToast(ok ? `Room code ${code} copied!` : `Room code: ${code}`, ok ? 'info' : 'error'));
    });
    byId('btn-copy-link').addEventListener('click', () => {
      const code = this.roomState?.roomCode || this.net.roomId;
      const link = `${window.location.origin}${window.location.pathname}?room=${code}`;
      void copyText(link).then((ok) => this.showToast(ok ? 'Invite link copied! Send it to your friends.' : `Invite link: ${link}`, ok ? 'info' : 'error'));
    });
  }

  private renderLobby(state: RoomState): void {
    const self = state.players.get(this.localSessionId);
    if (!self) return;
    const players: PlayerState[] = [];
    state.players.forEach((p) => players.push(p));
    players.sort((a, b) => a.order - b.order);
    const sig = [
      state.roomCode,
      state.hostId,
      state.themeChoice,
      state.previewTheme,
      state.previewSeed,
      this.localSessionId,
      players
        .map(
          (p) =>
            `${p.id}|${p.name}|${p.teamName}|${p.colorIndex}|${p.ready ? 1 : 0}|${p.connected ? 1 : 0}|${p.isHost ? 1 : 0}|${p.cats
              .map((c) => `${c.skin}:${c.name}`)
              .join(',')}`,
        )
        .join(';'),
    ].join('~');
    if (sig === this.lobbySig) return;
    this.lobbySig = sig;

    const code = state.roomCode || this.net.roomId;
    byId('lobby-room-code').textContent = code;

    // Player cards (4 slots)
    const grid = byId('lobby-players');
    grid.innerHTML = '';
    for (let slot = 0; slot < 4; slot++) {
      const p = players[slot];
      if (!p) {
        const empty = makeEl('div', 'player-card empty');
        empty.appendChild(makeEl('span', undefined, `OPEN SLOT ${slot + 1}\nSHARE THE ROOM CODE`));
        grid.appendChild(empty);
        continue;
      }
      const card = makeEl('div', `player-card${p.connected ? '' : ' offline'}`);
      card.style.setProperty('--team-color', teamColor(p.colorIndex).hex);
      const head = makeEl('div', 'player-card-head');
      head.appendChild(makeEl('div', 'player-card-name', p.name));
      const badges = makeEl('div', 'badges');
      if (p.isHost) badges.appendChild(makeEl('span', 'badge host', 'HOST'));
      if (p.id === this.localSessionId) badges.appendChild(makeEl('span', 'badge you', 'YOU'));
      if (!p.connected) badges.appendChild(makeEl('span', 'badge offline', 'OFFLINE'));
      badges.appendChild(makeEl('span', `badge${p.ready ? ' ready' : ''}`, p.ready ? 'READY' : 'NOT READY'));
      head.appendChild(badges);
      card.appendChild(head);
      card.appendChild(makeEl('div', 'player-card-team', p.teamName));
      const cats = makeEl('div', 'player-cats');
      for (let i = 0; i < p.cats.length; i++) {
        const cat = p.cats[i];
        const wrap = makeEl('div', 'player-cat');
        const canvas = makeEl('canvas');
        drawCatToCanvas(canvas, cat.skin, p.colorIndex, 4);
        wrap.appendChild(canvas);
        wrap.appendChild(makeEl('span', undefined, cat.name));
        cats.appendChild(wrap);
      }
      card.appendChild(cats);
      grid.appendChild(card);
    }

    // Self panel
    byId('lobby-you-name').textContent = self.name;
    const teamInput = byId<HTMLInputElement>('lobby-team-name');
    if (document.activeElement !== teamInput) teamInput.value = self.teamName;

    const colorsEl = byId('lobby-colors');
    colorsEl.innerHTML = '';
    const usedByOthers = new Set<number>();
    for (const p of players) {
      if (p.id !== self.id) usedByOthers.add(p.colorIndex);
    }
    for (let i = 0; i < TEAM_COLORS.length; i++) {
      const tc = TEAM_COLORS[i];
      const swatch = makeEl('button', `color-swatch${self.colorIndex === i ? ' selected' : ''}${usedByOthers.has(i) ? ' taken' : ''}`) as HTMLButtonElement;
      swatch.type = 'button';
      swatch.style.background = tc.hex;
      swatch.title = usedByOthers.has(i) ? `${tc.name} (taken)` : tc.name;
      swatch.appendChild(makeEl('span', 'swatch-label', tc.name.toUpperCase()));
      swatch.addEventListener('click', () => {
        if (usedByOthers.has(i)) return;
        this.sound.click();
        this.net.sendLobbyUpdate({ colorIndex: i });
      });
      colorsEl.appendChild(swatch);
    }

    const loadoutEl = byId('lobby-loadout');
    loadoutEl.innerHTML = '';
    const skinsNow = self.cats.map((c) => c.skin);
    for (let i = 0; i < 3; i++) {
      const skin = CAT_SKINS.find((s) => s.id === skinsNow[i]) ?? CAT_SKINS[0];
      const btn = makeEl('button', 'cat-slot-btn') as HTMLButtonElement;
      btn.type = 'button';
      btn.title = `Click to change ${skin.name}`;
      const canvas = makeEl('canvas');
      drawCatToCanvas(canvas, skin.id, self.colorIndex, 4);
      btn.appendChild(canvas);
      btn.appendChild(makeEl('span', 'slot-name', skin.name));
      const cycle = makeEl('span', 'slot-cycle');
      const prev = makeEl('span', undefined, '‹');
      const next = makeEl('span', undefined, '›');
      cycle.appendChild(prev);
      cycle.appendChild(next);
      btn.appendChild(cycle);
      const change = (dir: number) => {
        const idx = CAT_SKIN_IDS.indexOf(skin.id);
        const nextId = CAT_SKIN_IDS[(idx + dir + CAT_SKIN_IDS.length) % CAT_SKIN_IDS.length];
        const skins = skinsNow.slice();
        skins[i] = nextId;
        this.sound.click();
        this.net.sendLobbyUpdate({ skins });
      };
      prev.addEventListener('click', (e) => {
        e.stopPropagation();
        change(-1);
      });
      next.addEventListener('click', (e) => {
        e.stopPropagation();
        change(1);
      });
      btn.addEventListener('click', () => change(1));
      loadoutEl.appendChild(btn);
    }

    const readyBtn = byId<HTMLButtonElement>('btn-lobby-ready');
    readyBtn.textContent = self.ready ? 'Cancel Ready' : 'Ready Up';
    readyBtn.classList.toggle('is-ready', self.ready);
    byId('lobby-ready-hint').textContent = self.ready ? 'You are ready! Waiting for the others...' : 'Pick your team, then ready up.';

    // Host settings
    const hostCard = byId('lobby-host-card');
    const guestCard = byId('lobby-guest-card');
    hostCard.classList.toggle('hidden', !self.isHost);
    guestCard.classList.toggle('hidden', !!self.isHost);

    const themeSelect = byId<HTMLSelectElement>('lobby-theme');
    if (themeSelect.value !== state.themeChoice) themeSelect.value = state.themeChoice;
    const previewTheme = getTheme(state.previewTheme);
    byId('lobby-env-choice').textContent =
      state.themeChoice === 'random' ? `RANDOM → ${previewTheme.name.toUpperCase()}` : previewTheme.name.toUpperCase();
    byId('lobby-env-blurb').textContent = previewTheme.blurb;
    byId('lobby-theme-blurb').textContent =
      state.themeChoice === 'random'
        ? `A random environment is picked when the match starts. Preview: ${previewTheme.name}.`
        : `${previewTheme.name}: ${previewTheme.blurb}`;
    const tagsEl = byId('lobby-env-tags');
    tagsEl.innerHTML = '';
    for (const tag of ENV_TAGS[previewTheme.id] ?? []) {
      tagsEl.appendChild(makeEl('span', 'env-tag', tag));
    }
    const previewKey = `${state.previewSeed}:${previewTheme.id}`;
    if (previewKey !== this.lobbyPreviewKey) {
      this.lobbyPreviewKey = previewKey;
      this.drawLobbyPreview(state.previewSeed, previewTheme.id);
    }

    const allReady = players.length >= 2 && players.every((p) => p.ready && p.connected);
    const startBtn = byId<HTMLButtonElement>('btn-lobby-start');
    startBtn.disabled = !self.isHost || !allReady;
    let hint = '';
    if (players.length < 2) hint = 'Need at least 2 players to start.';
    else if (players.some((p) => !p.connected)) hint = 'Waiting for a disconnected player to reconnect...';
    else if (players.some((p) => !p.ready)) hint = 'Waiting for everyone to ready up...';
    else hint = "Everyone is ready. Let's go!";
    byId('lobby-start-hint').textContent = hint;
  }

  private drawLobbyPreview(seed: number, themeId: ThemeId): void {
    const canvas = byId<HTMLCanvasElement>('lobby-preview');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const theme = getTheme(themeId);
    const safeSeed = seed > 0 ? seed : 1;
    const terrain = generateTerrain(safeSeed, theme.id);

    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = WORLD_WIDTH;
    bgCanvas.height = WORLD_HEIGHT;
    const bgCtx = bgCanvas.getContext('2d');
    if (!bgCtx) return;
    paintBackground(bgCtx, null, theme, safeSeed, terrain);

    const terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = WORLD_WIDTH;
    terrainCanvas.height = WORLD_HEIGHT;
    const terrainCtx = terrainCanvas.getContext('2d');
    if (!terrainCtx) return;
    paintTerrain(terrainCtx, terrain, theme);

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bgCanvas, 0, 0, canvas.width, canvas.height);
    ctx.drawImage(terrainCanvas, 0, 0, canvas.width, canvas.height);

    const waterY = Math.round((WATER_Y / WORLD_HEIGHT) * canvas.height);
    const waterGrad = ctx.createLinearGradient(0, waterY, 0, canvas.height);
    waterGrad.addColorStop(0, theme.water);
    waterGrad.addColorStop(1, theme.waterDeep);
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, waterY, canvas.width, canvas.height - waterY);
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------------------
  // Game screen lifecycle
  // ---------------------------------------------------------------------------

  private enterGame(state: RoomState): void {
    this.hideInvite();
    this.setUrlRoom(state.roomCode || this.net.roomId);
    this.setScreen('game');
    this.lobbySig = '';
    this.lobbyPreviewKey = '';
    this.gameOverSig = '';
    this.weaponsSig = '';
    this.hazardsSig = '';
    this.catSelectSig = '';
    this.rosterSig = '';
    this.turnOrderSig = '';
    this.portraitKey = '';
    this.localTurnKey = '';
    this.firePending = false;
    this.skipPending = false;
    this.cancelPendingAim();
    this.resetInput(false);
    this.hideGameOverlay();
    this.hideBanner();
    this.hideRoundBanner();
    this.ensureGameScene();
    this.startMinimapLoop();
    if (this.localTerrain) {
      this.applyTerrainNow();
    } else {
      byId('game-loading').classList.remove('hidden');
      this.requestTerrainThrottled();
    }
    this.renderHud(state);
  }

  private createGameSession(): GameSession {
    return this;
  }

  private ensureGameScene(): void {
    if (this.phaserGame) return;
    this.terrainAppliedKey = '';
    setBattleSession(this.createGameSession());
    this.phaserGame = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game-canvas',
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      backgroundColor: '#0b0e1a',
      pixelArt: true,
      roundPixels: true,
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: VIEW_WIDTH,
        height: VIEW_HEIGHT,
      },
      render: {
        antialias: false,
        pixelArt: true,
        roundPixels: true,
      },
      audio: { noAudio: true },
      scene: [BattleScene],
    });
    const poll = () => {
      if (!this.phaserGame) return;
      const scene = this.phaserGame.scene.getScene('battle') as unknown as BattleScene | null;
      if (scene && scene.isBooted && scene.isBooted()) {
        this.scene = scene;
        this.applyTerrainNow();
        return;
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }

  private destroyGame(): void {
    if (this.phaserGame) {
      try {
        this.phaserGame.destroy(true);
      } catch {
        // ignore
      }
    }
    this.phaserGame = null;
    this.scene = null;
    this.terrainAppliedKey = '';
    this.stopMinimapLoop();
    setBattleSession(null);
  }

  private buildTerrain(seed: number, theme: ThemeId, carves: CarveOp[], collapses: CollapseRun[] = []): void {
    const carveHash = carves.reduce(
      (acc, c) =>
        (acc +
          Math.imul(Math.round(c.x), 73856093) +
          Math.imul(Math.round(c.y), 19349663) +
          Math.imul(Math.round(c.r), 83492791) +
          Math.imul(Math.round((c.penetration ?? 1) * 100), 2654435761) +
          Math.imul(Math.round((c.roughness ?? 0) * 1000), 40503)) |
        0,
      0,
    );
    const collapseHash = collapses.reduce(
      (acc, r) => (acc + Math.imul(r.y, 73856093) + Math.imul(r.x0, 19349663) + Math.imul(r.x1, 83492791)) | 0,
      0,
    );
    const key = `${seed}:${theme}:${carves.length}:${carveHash}:${collapses.length}:${collapseHash}`;
    if (this.terrainKey === key && this.localTerrain) return;
    const terrain = generateTerrain(seed, theme);
    if (carves.length > 0) applyCarveOps(terrain, carves);
    if (collapses.length > 0) applyCollapseRuns(terrain, collapses);
    this.localTerrain = terrain;
    this.terrainSeed = seed;
    this.terrainTheme = theme;
    this.terrainKey = key;
    this.terrainAppliedKey = '';
  }

  private applyTerrainNow(): boolean {
    if (!this.localTerrain || !this.scene || !this.scene.isBooted()) return false;
    if (this.terrainAppliedKey === this.terrainKey) return true;
    this.scene.beginMatch(this.localTerrain, this.terrainSeed, this.terrainTheme);
    this.terrainAppliedKey = this.terrainKey;
    byId('game-loading').classList.add('hidden');
    return true;
  }

  private requestTerrainThrottled(): void {
    const now = performance.now();
    if (now - this.lastTerrainRequest < 800) return;
    this.lastTerrainRequest = now;
    this.net.requestTerrain();
  }

  // ---------------------------------------------------------------------------
  // Banner & overlays
  // ---------------------------------------------------------------------------

  private showTurnBanner(msg: TurnStartMessage): void {
    const state = this.roomState;
    const active = state?.players.get(msg.activePlayerId);
    const cat = active?.cats[msg.activeCatIndex];
    const isMine = msg.activePlayerId === this.localSessionId;
    const banner = byId('turn-banner');
    byId('turn-banner-small').textContent = isMine ? 'YOUR TURN' : `TURN ${msg.turn}`;
    const big = byId('turn-banner-big');
    big.textContent = active?.teamName ?? 'TEAM';
    big.style.color = active ? teamColor(active.colorIndex).light : '#ffd23f';
    let sub = active ? `${active.name}${cat ? ` • CAT ${msg.activeCatIndex + 1}: ${cat.name}` : ''}` : '';
    if (msg.reason === 'timeout') sub += ' — TIME UP!';
    else if (msg.reason === 'skip') sub += ' — skipped turn';
    else if (msg.reason === 'eliminated') sub += ' — team eliminated';
    byId('turn-banner-sub').textContent = sub;
    banner.classList.remove('hidden', 'leaving');
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    if (this.bannerHideTimer !== null) window.clearTimeout(this.bannerHideTimer);
    this.bannerTimer = window.setTimeout(() => {
      banner.classList.add('leaving');
      this.bannerHideTimer = window.setTimeout(() => {
        banner.classList.add('hidden');
        banner.classList.remove('leaving');
      }, 260);
    }, 1750);
  }

  private hideBanner(): void {
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    if (this.bannerHideTimer !== null) window.clearTimeout(this.bannerHideTimer);
    const banner = byId('turn-banner');
    banner.classList.add('hidden');
    banner.classList.remove('leaving');
  }

  private hideGameOverlay(): void {
    byId('gameover-panel').classList.add('hidden');
    this.gameOverSig = '';
  }

  private showRoundBanner(msg: RoundAdvanceMessage): void {
    const banner = byId('round-banner');
    byId('round-banner-small').textContent = 'ARSENAL UPGRADED';
    byId('round-banner-title').textContent = `ROUND ${msg.round}`;
    const unlockedNames = (msg.unlocked ?? []).map((id) => WEAPONS[id]?.name ?? id);
    let text = '';
    if (unlockedNames.length > 0) {
      text = `NEW WEAPONS: ${unlockedNames.join(' · ').toUpperCase()}`;
    } else if (msg.nextRound !== null) {
      const nextNames = getWeaponsUnlockedAtRound(msg.nextRound).map((id) => WEAPONS[id]?.shortName ?? id);
      text = `NEXT UNLOCK AT ROUND ${msg.nextRound}: ${nextNames.join(' · ')}`;
    } else {
      text = 'FULL ARSENAL UNLOCKED';
    }
    byId('round-banner-unlocks').textContent = text;
    banner.classList.remove('hidden', 'leaving');
    if (this.roundBannerTimer !== null) window.clearTimeout(this.roundBannerTimer);
    if (this.roundBannerHideTimer !== null) window.clearTimeout(this.roundBannerHideTimer);
    this.roundBannerTimer = window.setTimeout(() => {
      banner.classList.add('leaving');
      this.roundBannerHideTimer = window.setTimeout(() => {
        banner.classList.add('hidden');
        banner.classList.remove('leaving');
      }, 260);
    }, 2800);
  }

  private hideRoundBanner(): void {
    if (this.roundBannerTimer !== null) window.clearTimeout(this.roundBannerTimer);
    if (this.roundBannerHideTimer !== null) window.clearTimeout(this.roundBannerHideTimer);
    this.roundBannerTimer = null;
    this.roundBannerHideTimer = null;
    const banner = byId('round-banner');
    banner.classList.add('hidden');
    banner.classList.remove('leaving');
  }

  // ---------------------------------------------------------------------------
  // HUD rendering
  // ---------------------------------------------------------------------------

  private renderHud(state: RoomState): void {
    const self = state.players.get(this.localSessionId);
    const activePlayer = state.players.get(state.activePlayerId);
    const activeCat = activePlayer ? activePlayer.cats[state.activeCatIndex] : undefined;
    const isMine = state.activePlayerId === this.localSessionId;
    const playing = state.phase === 'playing';
    const grappleActive = this.isGrappleActive(state);

    // Keep local aim in sync when the active turn changes
    const turnKey = `${state.activePlayerId}:${state.turn}:${this.localSessionId}`;
    if (turnKey !== this.localTurnKey) {
      this.localTurnKey = turnKey;
      this.firePending = false;
      this.skipPending = false;
      this.cancelPendingAim();
      this.resetInput(false);
      if (isMine && self) {
        const weapon = this.resolveLocalWeapon(state, self, self.selectedWeapon);
        const def = WEAPONS[weapon];
        this.localAim = {
          angleDeg: self.aimAngle,
          power: self.power,
          weapon,
          targetX: self.targetX,
          targetY: self.targetY,
          fuse: def.fuseConfig ? clampFuseFor(def, self.fuse ?? defaultFuseFor(def)) : (self.fuse ?? 2),
        };
      }
    }

    const isMyTurn = playing && isMine && !this.firePending && !this.skipPending && !grappleActive && !!activeCat?.alive;
    if (isMyTurn && self) {
      if (this.resolveLocalWeapon(state, self, this.localAim.weapon) !== this.localAim.weapon) {
        this.localAim.weapon = this.resolveLocalWeapon(state, self, 'zooka');
      }
    }

    // Top bar
    byId('hud-turn').textContent = String(Math.max(1, state.turn));
    byId('hud-env-name').textContent = getTheme(state.theme).name.toUpperCase();
    const progressionRound = Math.max(1, state.progressionRound || 1);
    byId('hud-progression-round').textContent = String(progressionRound);
    byId('hud-round').textContent = String(progressionRound);
    const nextUnlockRound = getNextUnlockRound(progressionRound);
    const nextUnlockEl = byId('hud-next-unlock');
    if (nextUnlockRound !== null) {
      const names = getWeaponsUnlockedAtRound(nextUnlockRound).map((id) => WEAPONS[id]?.shortName ?? id);
      nextUnlockEl.textContent = `NEXT R${nextUnlockRound}: ${names.join(' · ')}`;
    } else {
      nextUnlockEl.textContent = 'FULL ARSENAL UNLOCKED';
    }
    const teamNameEl = byId('hud-active-team');
    const nameEl = byId('hud-active-name');
    const dotEl = byId('hud-active-dot');
    const activeCatEl = byId('hud-active-cat');
    if (activePlayer) {
      const tc = teamColor(activePlayer.colorIndex);
      teamNameEl.textContent = activePlayer.teamName;
      teamNameEl.style.color = tc.hex;
      nameEl.textContent = activePlayer.name;
      dotEl.style.background = tc.hex;
      activeCatEl.textContent = activeCat ? `CAT ${state.activeCatIndex + 1}: ${activeCat.name}` : `CAT ${state.activeCatIndex + 1}`;
    } else {
      teamNameEl.textContent = state.phase === 'gameover' ? 'Match over' : 'Waiting';
      teamNameEl.style.color = '#b9aed6';
      nameEl.textContent = '';
      dotEl.style.background = '#5a4a8a';
      activeCatEl.textContent = '';
    }

    const timerEl = byId('hud-timer');
    timerEl.textContent = String(state.turnRemaining);
    timerEl.classList.toggle('low', playing && state.turnRemaining <= 10);

    const badge = byId('hud-turn-badge');
    badge.classList.remove('yours', 'enemy');
    if (state.phase === 'gameover') {
      badge.textContent = 'MATCH OVER';
    } else if (state.phase === 'resolving') {
      badge.textContent = 'RESOLVING...';
    } else if (grappleActive) {
      badge.textContent = 'GRAPPLE!';
      badge.classList.add(isMine ? 'yours' : 'enemy');
    } else if (isMine) {
      badge.textContent = 'YOUR TURN';
      badge.classList.add('yours');
    } else {
      badge.textContent = 'ENEMY TURN';
      badge.classList.add('enemy');
    }

    // Wind
    const w = state.wind;
    byId('hud-wind-value').textContent = w > 0 ? `+${w}` : `${w}`;
    const arrow = byId('hud-wind-arrow') as unknown as SVGElement;
    arrow.style.transform = w < 0 ? 'rotate(180deg)' : 'rotate(0deg)';
    arrow.style.opacity = w === 0 ? '0.25' : '1';
    const pct = Math.min(1, Math.abs(w) / 10);
    const fill = byId('hud-wind-fill');
    fill.style.width = `${pct * 50}%`;
    fill.style.left = w >= 0 ? '50%' : `${50 - pct * 50}%`;
    fill.style.background = w >= 0 ? '#7bd8ff' : '#ffb347';

    // Active hazards summary
    this.renderHazards(state);

    // Active cat panel (always shows the active team's cat)
    const panelPlayer = activePlayer ?? self;
    const panelCat = activeCat ?? panelPlayer?.cats[0];
    if (panelPlayer && panelCat) {
      const tc = teamColor(panelPlayer.colorIndex);
      const catPanel = document.querySelector<HTMLElement>('.hud-cat-panel');
      catPanel?.style.setProperty('--team-color', tc.hex);
      const teamLabel = byId('hud-team-name');
      teamLabel.textContent = panelPlayer.teamName;
      teamLabel.style.color = tc.hex;
      byId('hud-cat-name').textContent = panelCat.name;
      const panelCatIndex = activePlayer ? state.activeCatIndex : 0;
      byId('hud-cat-number').textContent = `CAT ${panelCatIndex + 1} OF ${panelPlayer.cats.length}`;
      const portraitKey = `${panelCat.skin}:${panelPlayer.colorIndex}`;
      if (portraitKey !== this.portraitKey) {
        this.portraitKey = portraitKey;
        const portrait = byId<HTMLCanvasElement>('hud-cat-portrait');
        drawCatToCanvas(portrait, panelCat.skin, panelPlayer.colorIndex, 4);
      }
      const hp = panelCat.alive ? Math.max(0, Math.min(100, panelCat.hp)) : 0;
      const hpFill = byId('hud-hp-fill');
      hpFill.style.width = `${hp}%`;
      hpFill.classList.toggle('hp-mid', hp <= 50 && hp > 25);
      hpFill.classList.toggle('hp-low', hp <= 25);
      byId('hud-hp-value').textContent = String(Math.round(hp));
      const fuel = Math.max(0, Math.min(100, state.moveFuel));
      byId('hud-fuel-fill').style.width = `${fuel}%`;
      byId('hud-fuel-value').textContent = String(Math.round(fuel));
    }

    // Cat switcher
    this.renderCatSelect(activePlayer, state.activeCatIndex, isMyTurn);

    // Weapons
    const eff = this.getEffectiveAim(state, activePlayer);
    this.renderWeapons(activePlayer, eff, isMyTurn);

    // Aim readouts
    if (eff) {
      byId('hud-angle').textContent = `${Math.round(eff.angleDeg)}°`;
      byId('hud-power').textContent = String(Math.round(eff.power));
      byId('hud-power-fill').style.width = `${clamp(((eff.power - POWER_MIN) / (POWER_MAX - POWER_MIN)) * 100, 0, 100)}%`;
    }
    this.renderWeaponDetail(eff, isMyTurn);
    (byId('btn-fire') as HTMLButtonElement).disabled = !isMyTurn;
    (byId('btn-skip') as HTMLButtonElement).disabled = !isMyTurn;

    // Roster & upcoming individual-cat activations
    this.renderRoster(state);
    this.renderTurnOrder(state);

    // Resolve / grapple indicator
    const resolveEl = byId('resolve-indicator');
    const showResolve = state.phase === 'resolving' || (playing && grappleActive);
    resolveEl.classList.toggle('hidden', !showResolve);
    if (showResolve) resolveEl.textContent = state.phase === 'resolving' ? 'SHOT IN FLIGHT...' : 'YARN GRAPPLE PULLING...';

    // Loading overlay for terrain
    const terrainReady = this.terrainKey !== '' && this.terrainAppliedKey === this.terrainKey && this.scene !== null;
    byId('game-loading').classList.toggle('hidden', terrainReady);
    if (!terrainReady && !this.localTerrain) this.requestTerrainThrottled();

    // Game over overlay
    if (state.phase === 'gameover') {
      this.renderGameOver(state);
    } else {
      byId('gameover-panel').classList.add('hidden');
    }
  }

  private isGrappleActive(state: RoomState | null): boolean {
    return !!state && typeof state.grappleCatRef === 'string' && state.grappleCatRef.length > 0;
  }

  private resolveLocalWeapon(state: RoomState, self: PlayerState, wanted: string): WeaponId {
    const progressionRound = Math.max(1, state.progressionRound || 1);
    if (isWeaponId(wanted) && isWeaponUnlocked(wanted, progressionRound) && (self.ammo[weaponIndex(wanted)] ?? 0) !== 0) {
      return wanted;
    }
    return 'zooka';
  }

  private renderHazards(state: RoomState): void {
    let mines = 0;
    let clouds = 0;
    let fires = 0;
    let cloudTurns = 0;
    let fireTurns = 0;
    state.hazards.forEach((h) => {
      if (h.kind === 'mine') mines++;
      else if (h.kind === 'cloud') {
        clouds++;
        cloudTurns = Math.max(cloudTurns, h.turnsLeft);
      } else if (h.kind === 'fire') {
        fires++;
        fireTurns = Math.max(fireTurns, h.turnsLeft);
      }
    });
    const sig = `${mines}:${clouds}:${cloudTurns}:${fires}:${fireTurns}`;
    if (sig === this.hazardsSig) return;
    this.hazardsSig = sig;
    const el = byId('hud-hazards');
    el.innerHTML = '';
    if (mines === 0 && clouds === 0 && fires === 0) {
      el.appendChild(makeEl('span', 'hazard-chip clear', 'NO HAZARDS'));
      return;
    }
    if (mines > 0) el.appendChild(makeEl('span', 'hazard-chip mine', `${mines} ${mines === 1 ? 'MINE' : 'MINES'}`));
    if (clouds > 0) el.appendChild(makeEl('span', 'hazard-chip cloud', `${clouds} ${clouds === 1 ? 'CLOUD' : 'CLOUDS'} ${cloudTurns}T`));
    if (fires > 0) el.appendChild(makeEl('span', 'hazard-chip fire', `${fires} ${fires === 1 ? 'FIRE' : 'FIRES'} ${fireTurns}T`));
  }

  private renderWeaponDetail(eff: LocalAim | null, isMyTurn: boolean): void {
    const def = eff ? WEAPONS[eff.weapon] ?? WEAPONS.zooka : WEAPONS.zooka;
    byId('hud-weapon-name').textContent = eff ? def.name : 'Select a weapon';
    byId('hud-weapon-category').textContent = eff ? def.category.toUpperCase() : 'IDLE';
    byId('hud-weapon-desc').textContent = eff ? def.description : 'Select a weapon';
    const fuseBtn = byId<HTMLButtonElement>('btn-fuse');
    if (eff && def.fuseConfig) {
      const fuse = clampFuseFor(def, eff.fuse ?? defaultFuseFor(def));
      byId('hud-fuse-value').textContent = `${fuse.toFixed(1)}s`;
      fuseBtn.classList.remove('hidden');
      fuseBtn.disabled = !isMyTurn;
      fuseBtn.title = `Cycle fuse (${def.fuseConfig.min.toFixed(1)}s–${def.fuseConfig.max.toFixed(1)}s) — press R`;
    } else {
      fuseBtn.classList.add('hidden');
      fuseBtn.disabled = true;
    }
  }

  private renderCatSelect(activePlayer: PlayerState | undefined, activeCatIndex: number, _isMyTurn: boolean): void {
    // V3: individual cats are scheduled by the server rotation; this line-up is display-only.
    const sig = activePlayer
      ? `${activePlayer.id}|${activeCatIndex}|${activePlayer.cats.map((c) => `${c.name}:${c.alive ? 1 : 0}:${Math.round(c.hp)}`).join(',')}`
      : 'none';
    if (sig === this.catSelectSig) return;
    this.catSelectSig = sig;
    const el = byId('hud-cat-select');
    el.innerHTML = '';
    if (!activePlayer) return;
    for (let i = 0; i < activePlayer.cats.length; i++) {
      const cat = activePlayer.cats[i];
      const chip = makeEl('div', `cat-chip${i === activeCatIndex ? ' selected' : ''}${cat.alive ? '' : ' dead'}`);
      chip.textContent = `${i + 1} ${cat.name}`;
      chip.title = i === activeCatIndex ? `${cat.name} is acting now` : `${cat.name} acts on its own scheduled turn`;
      el.appendChild(chip);
    }
  }

  private renderWeapons(activePlayer: PlayerState | undefined, eff: LocalAim | null, isMyTurn: boolean): void {
    const state = this.roomState;
    const progressionRound = Math.max(1, state?.progressionRound || 1);
    const ammoList = activePlayer ? Array.from({ length: WEAPON_IDS.length }, (_, i) => activePlayer.ammo[i] ?? 0) : [];
    const sig = `${activePlayer?.id ?? 'none'}|${progressionRound}|${isMyTurn ? 1 : 0}|${eff?.weapon ?? 'none'}|${ammoList.join(',')}`;
    if (sig === this.weaponsSig) return;
    this.weaponsSig = sig;
    const el = byId('hud-weapons');
    el.innerHTML = '';
    for (let i = 0; i < WEAPON_LIST.length; i++) {
      const def = WEAPON_LIST[i];
      const ammo = ammoList[i] ?? 0;
      const locked = progressionRound < def.unlockRound;
      const selected = eff?.weapon === def.id;
      const btn = makeEl(
        'button',
        `weapon-btn${selected ? ' selected' : ''}${locked ? ' locked' : ammo === 0 ? ' empty' : ''}`,
      ) as HTMLButtonElement;
      btn.type = 'button';
      btn.style.setProperty('--weapon-color', def.color);
      btn.title = locked
        ? `${def.name} — unlocks at arsenal round ${def.unlockRound}`
        : `${def.name}: ${def.description}`;
      btn.disabled = !isMyTurn || locked || ammo === 0;
      if (def.hotkey) btn.appendChild(makeEl('span', 'weapon-hotkey', def.hotkey));
      if (locked) {
        const lock = makeEl('span', 'weapon-lock');
        lock.appendChild(makeEl('b', undefined, 'LOCK'));
        lock.appendChild(makeEl('small', undefined, `R${def.unlockRound}`));
        btn.appendChild(lock);
      } else {
        btn.appendChild(makeEl('span', 'weapon-ammo', ammo < 0 ? '∞' : String(ammo)));
      }
      const canvas = makeEl('canvas');
      drawWeaponIcon(canvas, def.id);
      btn.appendChild(canvas);
      btn.appendChild(makeEl('span', 'weapon-name', def.shortName));
      btn.addEventListener('click', () => this.selectWeapon(def.id));
      el.appendChild(btn);
    }
  }

  private renderRoster(state: RoomState): void {
    const players: PlayerState[] = [];
    state.players.forEach((p) => players.push(p));
    players.sort((a, b) => a.order - b.order);
    const sig = `${state.activePlayerId}|${state.activeCatIndex}|${state.phase}|${players
      .map(
        (p) =>
          `${p.id}:${p.teamName}:${p.name}:${p.colorIndex}:${p.cats
            .map((c) => `${c.name}:${c.alive ? 1 : 0}:${Math.round(c.hp)}`)
            .join(',')}`,
      )
      .join(';')}|${state.winnerId}`;
    if (sig === this.rosterSig) return;
    this.rosterSig = sig;
    const el = byId('hud-roster');
    el.innerHTML = '';
    for (const p of players) {
      const tc = teamColor(p.colorIndex);
      const anyAlive = p.cats.some((c) => c.alive);
      const team = makeEl('div', `roster-team${state.activePlayerId === p.id && state.phase === 'playing' ? ' active' : ''}${anyAlive ? '' : ' eliminated'}`);
      team.style.setProperty('--team-color', tc.hex);
      const head = makeEl('div', 'roster-team-head');
      head.appendChild(makeEl('span', 'rt-name', p.teamName));
      head.appendChild(makeEl('span', 'rt-player', p.id === this.localSessionId ? 'YOU' : p.name));
      team.appendChild(head);
      const cats = makeEl('div', 'roster-cats');
      for (let ci = 0; ci < p.cats.length; ci++) {
        const c = p.cats[ci];
        const isCurrent = state.phase === 'playing' && p.id === state.activePlayerId && ci === state.activeCatIndex;
        const catEl = makeEl('div', `roster-cat${c.alive ? '' : ' dead'}${isCurrent ? ' current' : ''}`);
        catEl.appendChild(makeEl('div', 'rc-name', `${ci + 1} ${c.name}`));
        const hpWrap = makeEl('div', 'roster-hp');
        const hpBar = makeEl('div');
        const hp = c.alive ? Math.max(0, Math.min(100, c.hp)) : 0;
        hpBar.style.width = `${hp}%`;
        hpBar.style.background = hp > 50 ? '#7be06a' : hp > 25 ? '#ffd23f' : '#ff4d5a';
        hpWrap.appendChild(hpBar);
        catEl.appendChild(hpWrap);
        cats.appendChild(catEl);
      }
      team.appendChild(cats);
      el.appendChild(team);
    }
  }

  private renderTurnOrder(state: RoomState): void {
    const players: PlayerState[] = [];
    state.players.forEach((p) => players.push(p));
    players.sort((a, b) => a.order - b.order);
    const sig = `${state.phase}|${state.activePlayerId}|${state.activeCatIndex}|${players
      .map((p) => `${p.id}:${p.teamName}:${p.colorIndex}:${p.cats.map((c) => `${c.name}:${c.alive ? 1 : 0}:${c.hp}`).join(',')}`)
      .join(';')}`;
    if (sig === this.turnOrderSig) return;
    this.turnOrderSig = sig;
    const el = byId('hud-turn-order');
    el.innerHTML = '';
    if (state.phase === 'gameover') {
      el.appendChild(makeEl('div', 'turn-order-chip', 'MATCH OVER'));
      return;
    }
    const cycle = buildActivationCycle(players.map((p) => p.id));
    const isAlive = (pid: string, catIdx: number): boolean => {
      const p = state.players.get(pid);
      const c = p?.cats[catIdx];
      return !!p && !!c && c.alive && c.hp > 0;
    };
    const activeIndex = state.activePlayerId ? findActivationIndex(cycle, state.activePlayerId, state.activeCatIndex) : -1;
    const entries: Array<{ slot: (typeof cycle)[number]; now: boolean }> = [];
    if (activeIndex >= 0 && isAlive(cycle[activeIndex].playerId, cycle[activeIndex].catIndex)) {
      entries.push({ slot: cycle[activeIndex], now: true });
    }
    for (const slot of upcomingActivations(cycle, activeIndex, isAlive, 4 - entries.length)) {
      entries.push({ slot, now: false });
    }
    if (entries.length === 0) {
      el.appendChild(makeEl('div', 'turn-order-chip', 'NO CATS LEFT'));
      return;
    }
    for (const { slot, now } of entries) {
      const p = state.players.get(slot.playerId);
      const cat = p?.cats[slot.catIndex];
      if (!p || !cat) continue;
      const chip = makeEl('div', `turn-order-chip${now ? ' now' : ''}`);
      const dot = makeEl('span', 'to-dot');
      dot.style.setProperty('--team-color', teamColor(p.colorIndex).hex);
      dot.style.background = teamColor(p.colorIndex).hex;
      chip.appendChild(dot);
      chip.appendChild(makeEl('span', 'to-cat', `${now ? 'NOW' : 'NEXT'} · CAT ${slot.catIndex + 1}`));
      chip.appendChild(makeEl('span', 'to-team', `${cat.name} — ${p.teamName}`));
      chip.title = `${p.teamName} · Cat ${slot.catIndex + 1}: ${cat.name}`;
      el.appendChild(chip);
    }
  }

  private startMinimapLoop(): void {
    this.stopMinimapLoop();
    const step = (now: number): void => {
      if (this.screen !== 'game' || !this.phaserGame) {
        this.minimapRaf = null;
        return;
      }
      if (now - this.minimapLastPaint >= 80) {
        this.minimapLastPaint = now;
        this.drawMinimap();
      }
      this.minimapRaf = requestAnimationFrame(step);
    };
    this.minimapRaf = requestAnimationFrame(step);
  }

  private stopMinimapLoop(): void {
    if (this.minimapRaf !== null) {
      cancelAnimationFrame(this.minimapRaf);
      this.minimapRaf = null;
    }
  }

  private drawMinimap(): void {
    const state = this.roomState;
    const terrain = this.localTerrain;
    const scene = this.scene;
    if (!state || !terrain || !scene) return;
    const canvas = document.getElementById('hud-minimap') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const mw = canvas.width;
    const mh = canvas.height;
    const img = ctx.createImageData(mw, mh);
    const data = img.data;
    const theme = getTheme(state.theme);
    const hexRgb = (hex: string): [number, number, number] => {
      const clean = hex.startsWith('#') ? hex.slice(1) : hex;
      return [parseInt(clean.slice(0, 2), 16) || 0, parseInt(clean.slice(2, 4), 16) || 0, parseInt(clean.slice(4, 6), 16) || 0];
    };
    const matColors: Array<[number, number, number]> = [];
    matColors[1] = hexRgb(theme.materials[1]?.base ?? theme.dirt);
    matColors[2] = hexRgb(theme.materials[2]?.base ?? theme.dirtDark);
    matColors[3] = hexRgb(theme.materials[3]?.base ?? theme.rock);
    matColors[4] = hexRgb(theme.materials[4]?.base ?? '#bfeaff');
    matColors[5] = hexRgb(theme.materials[5]?.base ?? '#9a6a3c');
    matColors[6] = hexRgb(theme.materials[6]?.base ?? '#8f97a6');
    const water = hexRgb(theme.waterDeep);
    const bg = hexRgb('#121026');
    const worldW = terrain.width;
    const worldH = terrain.height;
    for (let py = 0; py < mh; py++) {
      const wy = Math.min(worldH - 1, Math.floor(((py + 0.5) / mh) * worldH));
      for (let px = 0; px < mw; px++) {
        const wx = Math.min(worldW - 1, Math.floor(((px + 0.5) / mw) * worldW));
        const i = (py * mw + px) * 4;
        if (terrain.get(wx, wy) === 1) {
          const c = matColors[terrain.getMaterial(wx, wy)] ?? matColors[1];
          data[i] = c[0];
          data[i + 1] = c[1];
          data[i + 2] = c[2];
          data[i + 3] = 255;
        } else if (wy >= WATER_Y) {
          data[i] = water[0];
          data[i + 1] = water[1];
          data[i + 2] = water[2];
          data[i + 3] = 220;
        } else {
          data[i] = bg[0];
          data[i + 1] = bg[1];
          data[i + 2] = bg[2];
          data[i + 3] = 190;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Destructible props / hazard markers
    state.props.forEach((p) => {
      const m = worldToMinimap(p.x, p.y, mw, mh, worldW, worldH);
      ctx.fillStyle = p.kind === 'barrel' || p.kind === 'boomcrate' ? '#ffd23f' : p.kind === 'rock' ? '#9aa3b8' : '#c4915a';
      ctx.fillRect(Math.round(m.x) - 1, Math.round(m.y) - 1, 3, 3);
    });
    state.hazards.forEach((h) => {
      const m = worldToMinimap(h.x, h.y, mw, mh, worldW, worldH);
      ctx.beginPath();
      if (h.kind === 'cloud') {
        ctx.fillStyle = 'rgba(165,107,216,0.55)';
        ctx.arc(m.x, m.y, Math.max(3, (h.radius / worldW) * mw), 0, Math.PI * 2);
      } else if (h.kind === 'fire') {
        ctx.fillStyle = 'rgba(255,122,42,0.85)';
        ctx.arc(m.x, m.y, Math.max(2.5, (h.radius / worldW) * mw), 0, Math.PI * 2);
      } else {
        ctx.fillStyle = '#ff5d73';
        ctx.arc(m.x, m.y, 2.5, 0, Math.PI * 2);
      }
      ctx.fill();
    });

    // Surviving individual cats + active ring
    state.players.forEach((p) => {
      const tc = teamColor(p.colorIndex);
      p.cats.forEach((c, ci) => {
        if (!c.alive) return;
        const m = worldToMinimap(c.x, c.y - 10, mw, mh, worldW, worldH);
        const isActive = state.phase === 'playing' && p.id === state.activePlayerId && ci === state.activeCatIndex;
        ctx.fillStyle = tc.hex;
        ctx.fillRect(Math.round(m.x) - 2, Math.round(m.y) - 2, 5, 5);
        if (isActive) {
          ctx.strokeStyle = '#fff3b8';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(Math.round(m.x) - 4, Math.round(m.y) - 4, 9, 9);
        }
      });
    });

    // Current camera viewport rectangle
    const rect = scene.getViewportWorldRect();
    const tl = worldToMinimap(rect.x, rect.y, mw, mh, worldW, worldH);
    const br = worldToMinimap(rect.x + rect.width, rect.y + rect.height, mw, mh, worldW, worldH);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(tl.x) + 0.5, Math.round(tl.y) + 0.5, Math.max(4, Math.round(br.x - tl.x)), Math.max(3, Math.round(br.y - tl.y)));
  }

  private renderGameOver(state: RoomState): void {
    const self = state.players.get(this.localSessionId);
    const winner = state.winnerId ? state.players.get(state.winnerId) : undefined;
    const localWon = !!state.winnerId && state.winnerId === this.localSessionId;
    const players: PlayerState[] = [];
    state.players.forEach((p) => players.push(p));
    players.sort((a, b) => {
      const aliveA = a.cats.filter((c) => c.alive).length;
      const aliveB = b.cats.filter((c) => c.alive).length;
      if (aliveB !== aliveA) return aliveB - aliveA;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return a.order - b.order;
    });
    const anyOffline = players.some((p) => !p.connected);
    const sig = `${state.round}|${state.winnerId}|${self?.id}|${self?.isHost ? 1 : 0}|${anyOffline ? 1 : 0}|${players
      .map((p) => `${p.id}:${p.name}:${p.teamName}:${p.colorIndex}:${p.kills}:${p.damageDealt}:${p.cats.filter((c) => c.alive).length}`)
      .join(';')}`;
    const panel = byId('gameover-panel');
    panel.classList.remove('hidden');
    if (sig === this.gameOverSig) return;
    this.gameOverSig = sig;

    byId('gameover-kicker').textContent = localWon ? 'VICTORY!' : state.winnerId ? 'MATCH OVER' : 'TOTAL MAYHEM';
    byId('gameover-title').textContent = state.winnerId ? `${winner?.teamName ?? 'WINNER'} WINS!` : "IT'S A DRAW!";
    byId('gameover-title').style.color = winner ? teamColor(winner.colorIndex).light : '#ffd23f';
    byId('gameover-sub').textContent = localWon
      ? 'Your cats stand victorious atop the wreckage. Glorious.'
      : state.winnerId
        ? `${winner?.name ?? 'The winner'} was the last commander standing.`
        : 'Everyone got blown up. Classic.';

    const table = byId('gameover-score');
    table.innerHTML = '';
    const head = makeEl('div', 'score-row head');
    head.appendChild(makeEl('span'));
    head.appendChild(makeEl('span', undefined, 'TEAM'));
    head.appendChild(makeEl('span', 'sr-stat', 'CATS'));
    head.appendChild(makeEl('span', 'sr-stat', 'KILLS'));
    head.appendChild(makeEl('span', 'sr-stat', 'DAMAGE'));
    table.appendChild(head);
    for (const p of players) {
      const row = makeEl('div', `score-row${p.id === state.winnerId ? ' winner' : ''}`);
      row.style.setProperty('--team-color', teamColor(p.colorIndex).hex);
      row.appendChild(makeEl('span'));
      const nameEl = makeEl('div', 'sr-name', p.teamName);
      nameEl.appendChild(makeEl('small', undefined, `${p.name}${p.id === this.localSessionId ? ' (YOU)' : ''}`));
      row.appendChild(nameEl);
      row.appendChild(makeEl('span', 'sr-stat', `${p.cats.filter((c) => c.alive).length}/3`));
      row.appendChild(makeEl('span', 'sr-stat', String(p.kills)));
      row.appendChild(makeEl('span', 'sr-stat', String(p.damageDealt)));
      table.appendChild(row);
    }

    const rematchBtn = byId('btn-rematch');
    const lobbyBtn = byId('btn-back-lobby');
    const wait = byId('gameover-wait');
    if (self?.isHost) {
      rematchBtn.classList.remove('hidden');
      lobbyBtn.classList.remove('hidden');
      const needMore = players.length < 2;
      (rematchBtn as HTMLButtonElement).disabled = anyOffline || needMore;
      (lobbyBtn as HTMLButtonElement).disabled = anyOffline;
      wait.textContent = needMore
        ? 'A rematch needs at least 2 players. Return to the lobby and share the room code!'
        : anyOffline
          ? 'Waiting for a disconnected player to reconnect...'
          : 'Pick a rematch or take everyone back to the lobby.';
    } else {
      rematchBtn.classList.add('hidden');
      lobbyBtn.classList.add('hidden');
      wait.textContent = anyOffline ? 'Waiting for the host (and a disconnected player)...' : 'Waiting for the host to start a rematch or return to the lobby.';
    }
  }

  // ---------------------------------------------------------------------------
  // Game buttons
  // ---------------------------------------------------------------------------

  private bindGameButtons(): void {
    byId('btn-fire').addEventListener('click', () => this.doFire());
    byId('btn-skip').addEventListener('click', () => this.doSkip());
    byId('btn-fuse').addEventListener('click', () => this.cycleFuse());
    byId('btn-camera-reset').addEventListener('click', () => {
      this.sound.click();
      this.scene?.resetCamera();
    });
    const minimap = byId<HTMLCanvasElement>('hud-minimap');
    minimap.addEventListener('click', (e) => {
      if (!this.scene) return;
      const rect = minimap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const mx = ((e.clientX - rect.left) / rect.width) * minimap.width;
      const my = ((e.clientY - rect.top) / rect.height) * minimap.height;
      const world = minimapToWorld(mx, my, minimap.width, minimap.height);
      this.scene.focusWorldPoint(world.x, world.y);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'c') return;
      if (this.screen !== 'game') return;
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (this.anyModalOpen()) return;
      this.scene?.resetCamera();
    });
    byId('btn-game-leave').addEventListener('click', () => {
      this.openConfirm('Leave room?', 'If a match is in progress, your team will be eliminated and you will return to the main menu.', 'Leave', () => void this.leaveRoom());
    });
    byId('btn-gameover-leave').addEventListener('click', () => {
      this.openConfirm('Leave room?', 'You will leave this room and return to the main menu.', 'Leave', () => void this.leaveRoom());
    });
    byId('btn-rematch').addEventListener('click', () => {
      this.sound.click();
      this.net.rematch();
    });
    byId('btn-back-lobby').addEventListener('click', () => {
      this.sound.click();
      this.net.backToLobby();
    });
  }

  // ---------------------------------------------------------------------------
  // Input (keyboard, pointer, aim)
  // ---------------------------------------------------------------------------

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('blur', () => {
      if (this.screen === 'game') {
        this.resetInput(true);
        this.updateMove();
      }
    });
  }

  private isLocalTurn(): boolean {
    const state = this.roomState;
    if (!state || state.phase !== 'playing') return false;
    if (state.activePlayerId !== this.localSessionId) return false;
    if (this.firePending || this.skipPending) return false;
    if (this.isGrappleActive(state)) return false;
    const self = state.players.get(this.localSessionId);
    const cat = self?.cats[state.activeCatIndex];
    return !!(self && cat && cat.alive);
  }

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const typing = !!target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
    if (e.key === 'Escape') {
      this.closeTopModal();
      if (typing) target?.blur();
      return;
    }
    if (typing || this.anyModalOpen()) return;
    if (this.screen !== 'game') return;
    const state = this.roomState;
    if (!state || state.phase !== 'playing') return;
    if (!byId('gameover-panel').classList.contains('hidden')) return;

    const key = e.key.toLowerCase();
    if (key === 'a' || key === 'arrowleft') {
      e.preventDefault();
      if (!e.repeat) {
        this.keys.add('left');
        this.updateMove();
      }
      return;
    }
    if (key === 'd' || key === 'arrowright') {
      e.preventDefault();
      if (!e.repeat) {
        this.keys.add('right');
        this.updateMove();
      }
      return;
    }
    if (!this.isLocalTurn()) return;
    if (key === ' ') {
      e.preventDefault();
      if (!e.repeat) this.doJump();
      return;
    }
    if (key === 'q') {
      this.changeAngle(2);
      return;
    }
    if (key === 'e') {
      this.changeAngle(-2);
      return;
    }
    if (key === 'w') {
      this.changePower(2);
      return;
    }
    if (key === 's') {
      this.changePower(-2);
      return;
    }
    if (key === 'r') {
      e.preventDefault();
      if (!e.repeat) this.cycleFuse();
      return;
    }
    if (e.code === 'BracketLeft' || key === '[') {
      e.preventDefault();
      if (!e.repeat) this.cycleWeapon(-1);
      return;
    }
    if (e.code === 'BracketRight' || key === ']') {
      e.preventDefault();
      if (!e.repeat) this.cycleWeapon(1);
      return;
    }
    if (key >= '1' && key <= '9') {
      const idx = Number(key) - 1;
      const weapon = WEAPON_IDS[idx];
      if (weapon) this.selectWeapon(weapon);
      return;
    }
    if (key === '0') {
      const weapon = WEAPON_IDS[9];
      if (weapon) this.selectWeapon(weapon);
      return;
    }
    if (key === 'f' || key === 'enter') {
      e.preventDefault();
      if (!e.repeat) this.doFire();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const key = e.key.toLowerCase();
    if (key === 'a' || key === 'arrowleft') {
      this.keys.delete('left');
      this.updateMove();
    } else if (key === 'd' || key === 'arrowright') {
      this.keys.delete('right');
      this.updateMove();
    }
  }

  private resetInput(sendStop: boolean): void {
    this.keys.clear();
    const hadMove = this.moveState.left || this.moveState.right;
    this.moveState = { left: false, right: false };
    if (sendStop && hadMove && this.roomState && this.roomState.phase === 'playing') {
      this.net.sendMove({ left: false, right: false });
    }
  }

  private updateMove(): void {
    const wantLeft = this.keys.has('left');
    const wantRight = this.keys.has('right');
    if (!this.isLocalTurn()) {
      if (this.moveState.left || this.moveState.right) {
        this.moveState = { left: false, right: false };
        if (this.roomState?.phase === 'playing') this.net.sendMove({ left: false, right: false });
      }
      return;
    }
    if (wantLeft === this.moveState.left && wantRight === this.moveState.right) return;
    this.moveState = { left: wantLeft, right: wantRight };
    this.net.sendMove({ left: wantLeft, right: wantRight });
  }

  private doJump(): void {
    if (!this.isLocalTurn()) return;
    this.net.sendJump();
  }

  private cancelPendingAim(): void {
    if (this.aimTimer !== null) {
      window.clearTimeout(this.aimTimer);
      this.aimTimer = null;
    }
    this.pendingAim = null;
  }

  private queueAim(payload: AimPayload, immediate = false): void {
    this.pendingAim = { ...(this.pendingAim ?? {}), ...payload };
    if (immediate) {
      this.flushAim();
      return;
    }
    const now = performance.now();
    if (now - this.lastAimSent >= 45) {
      this.flushAim();
    } else if (this.aimTimer === null) {
      this.aimTimer = window.setTimeout(() => {
        this.aimTimer = null;
        this.flushAim();
      }, 50);
    }
  }

  private flushAim(): void {
    if (this.aimTimer !== null) {
      window.clearTimeout(this.aimTimer);
      this.aimTimer = null;
    }
    if (!this.pendingAim) return;
    const payload = this.pendingAim;
    this.pendingAim = null;
    this.lastAimSent = performance.now();
    this.net.sendAim(payload);
  }

  private refreshHudNow(): void {
    if (this.roomState && this.screen === 'game') this.renderHud(this.roomState);
  }

  private selectWeapon(id: WeaponId): void {
    if (!this.isLocalTurn()) return;
    const state = this.roomState;
    const self = state?.players.get(this.localSessionId);
    if (!state || !self) return;
    if (!isWeaponId(id)) return;
    const def = WEAPONS[id];
    if (!isWeaponUnlocked(id, Math.max(1, state.progressionRound || 1))) {
      this.showToast(`${def.name} is locked until arsenal round ${def.unlockRound}!`, 'error');
      return;
    }
    const ammo = self.ammo[weaponIndex(id)] ?? 0;
    if (ammo === 0) {
      this.showToast('Out of ammo for that weapon!', 'error');
      return;
    }
    if (this.localAim.weapon === id) return;
    this.localAim.weapon = id;
    const payload: AimPayload = { weapon: id };
    if (def.fuseConfig) {
      this.localAim.fuse = clampFuseFor(def, this.localAim.fuse);
      payload.fuse = this.localAim.fuse;
    }
    this.sound.click();
    this.queueAim(payload, true);
    this.weaponsSig = '';
    this.refreshHudNow();
  }

  private cycleWeapon(dir: 1 | -1): void {
    if (!this.isLocalTurn()) return;
    const state = this.roomState;
    const self = state?.players.get(this.localSessionId);
    if (!state || !self) return;
    const progressionRound = Math.max(1, state.progressionRound || 1);
    const available = WEAPON_LIST.filter(
      (def) => progressionRound >= def.unlockRound && (self.ammo[weaponIndex(def.id)] ?? 0) !== 0,
    );
    if (available.length === 0) return;
    const currentIdx = available.findIndex((def) => def.id === this.localAim.weapon);
    let nextIdx: number;
    if (currentIdx < 0) nextIdx = dir > 0 ? 0 : available.length - 1;
    else nextIdx = (currentIdx + dir + available.length) % available.length;
    this.selectWeapon(available[nextIdx].id);
  }

  private cycleFuse(): void {
    if (!this.isLocalTurn()) return;
    const def = WEAPONS[this.localAim.weapon];
    const cfg = def?.fuseConfig;
    if (!def || !cfg) return;
    const current = clampFuseFor(def, this.localAim.fuse);
    const stepCount = Math.round((cfg.max - cfg.min) / cfg.step);
    const currentStep = Math.round((current - cfg.min) / cfg.step);
    const nextStep = (currentStep + 1) % (stepCount + 1);
    this.localAim.fuse = Math.round((cfg.min + nextStep * cfg.step) * 100) / 100;
    this.sound.click();
    this.queueAim({ fuse: this.localAim.fuse }, true);
    this.refreshHudNow();
  }

  private changeAngle(delta: number): void {
    if (!this.isLocalTurn()) return;
    this.localAim.angleDeg = normalizeAngle(this.localAim.angleDeg + delta);
    this.queueAim({ angle: this.localAim.angleDeg }, true);
    this.refreshHudNow();
  }

  private changePower(delta: number): void {
    if (!this.isLocalTurn()) return;
    this.localAim.power = clamp(Math.round(this.localAim.power + delta), POWER_MIN, POWER_MAX);
    this.queueAim({ power: this.localAim.power }, true);
    this.refreshHudNow();
  }

  private doFire(): void {
    if (!this.isLocalTurn()) return;
    const state = this.roomState;
    const self = state?.players.get(this.localSessionId);
    if (!state || !self) return;
    const def = WEAPONS[this.localAim.weapon];
    if (!isWeaponUnlocked(this.localAim.weapon, Math.max(1, state.progressionRound || 1))) {
      this.showToast(`${def.name} is locked until arsenal round ${def.unlockRound}!`, 'error');
      return;
    }
    const ammo = self.ammo[weaponIndex(this.localAim.weapon)] ?? 0;
    if (ammo === 0) {
      this.showToast('Out of ammo for that weapon!', 'error');
      return;
    }
    this.cancelPendingAim();
    this.resetInput(true);
    this.firePending = true;
    this.skipPending = true;
    const aim = this.localAim;
    const payload: FirePayload = { angle: aim.angleDeg, power: aim.power, targetX: aim.targetX, targetY: aim.targetY };
    if (def.fuseConfig) payload.fuse = clampFuseFor(def, aim.fuse);
    this.net.sendFire(payload);
    this.armActionSafety(def.utility === 'grapple' ? 260 : 1100);
    this.refreshHudNow();
  }

  private doSkip(): void {
    if (!this.isLocalTurn()) return;
    this.cancelPendingAim();
    this.resetInput(true);
    this.skipPending = true;
    this.net.sendSkip();
    this.armActionSafety();
    this.refreshHudNow();
  }

  onPointerMove(worldX: number, worldY: number): void {
    if (!this.isLocalTurn()) return;
    const state = this.roomState;
    const self = state?.players.get(this.localSessionId);
    if (!state || !self) return;
    const cat = self.cats[state.activeCatIndex];
    if (!cat || !cat.alive) return;
    const def = WEAPONS[this.localAim.weapon];
    if (def.aimMode === 'target') {
      this.localAim.targetX = Math.round(clamp(worldX, 12, WORLD_WIDTH - 12));
      this.localAim.targetY = Math.round(clamp(worldY, 0, WORLD_HEIGHT));
      this.queueAim({ targetX: this.localAim.targetX, targetY: this.localAim.targetY });
    } else {
      const cx = cat.x;
      const cy = cat.y - 14;
      const dx = worldX - cx;
      const dy = worldY - cy;
      if (dx * dx + dy * dy < 36) return;
      let deg = (Math.atan2(-dy, dx) * 180) / Math.PI;
      deg = normalizeAngle(deg);
      this.localAim.angleDeg = Math.round(deg * 2) / 2;
      this.queueAim({ angle: this.localAim.angleDeg });
    }
    this.refreshHudNow();
  }

  onWheel(deltaY: number): void {
    if (!this.isLocalTurn()) return;
    const step = deltaY < 0 ? 3 : -3;
    this.changePower(step);
  }
}

const app = new App();
app.boot();
