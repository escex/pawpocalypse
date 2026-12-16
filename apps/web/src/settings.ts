import { sanitizeSkins } from '@pawpocalypse/shared';

export interface AppSettings {
  name: string;
  skins: string[];
  sfx: number;
  music: number;
  shake: boolean;
}

const STORAGE_KEY = 'pawpocalypse:settings:v1';

const FUN_NAMES = ['Whiskers', 'Mittens', 'Pawblo', 'Clawdia', 'Sir Pounce', 'Noodle', 'Meowzart', 'Fuzz', 'Pickles', 'Waffle', 'Bean', 'Mochi'];

export function randomFunName(): string {
  return `${FUN_NAMES[Math.floor(Math.random() * FUN_NAMES.length)]}${Math.floor(10 + Math.random() * 90)}`;
}

function defaults(): AppSettings {
  return {
    name: randomFunName(),
    skins: ['orange', 'chonk', 'void'],
    sfx: 0.8,
    music: 0.35,
    shake: true,
  };
}

export function loadSettings(): AppSettings {
  const base = defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim().length > 0 ? parsed.name.trim().slice(0, 16) : base.name,
      skins: sanitizeSkins(parsed.skins),
      sfx: typeof parsed.sfx === 'number' && Number.isFinite(parsed.sfx) ? Math.min(1, Math.max(0, parsed.sfx)) : base.sfx,
      music: typeof parsed.music === 'number' && Number.isFinite(parsed.music) ? Math.min(1, Math.max(0, parsed.music)) : base.music,
      shake: typeof parsed.shake === 'boolean' ? parsed.shake : base.shake,
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode); preferences simply won't persist.
  }
}

const SESSION_KEY = 'pawpocalypse:session:v1';

export interface StoredSession {
  roomId: string;
  token: string;
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.roomId === 'string' && typeof parsed.token === 'string') {
      return { roomId: parsed.roomId, token: parsed.token };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveStoredSession(session: StoredSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
