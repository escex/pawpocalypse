import { schema, t, type SchemaType } from '@colyseus/schema';
import { CAT_MAX_HP, TURN_SECONDS } from './constants';

export const CatState = schema(
  {
    index: t.uint8().default(0),
    name: t.string().default('Cat'),
    skin: t.string().default('orange'),
    hp: t.int16().default(CAT_MAX_HP),
    alive: t.boolean().default(true),
    x: t.float32().default(0),
    y: t.float32().default(0),
    facing: t.int8().default(1),
  },
  'CatState',
);
export type CatState = SchemaType<typeof CatState>;

export const PlayerState = schema(
  {
    id: t.string().default(''),
    name: t.string().default('Player'),
    teamName: t.string().default('Team'),
    colorIndex: t.uint8().default(0),
    ready: t.boolean().default(false),
    connected: t.boolean().default(true),
    isHost: t.boolean().default(false),
    order: t.uint8().default(0),
    cats: t.array(CatState),
    ammo: t.array('int16'),
    selectedWeapon: t.string().default('zooka'),
    aimAngle: t.float32().default(45),
    power: t.uint8().default(70),
    targetX: t.float32().default(640),
    targetY: t.float32().default(300),
    selectedCatIndex: t.uint8().default(0),
    damageDealt: t.uint16().default(0),
    kills: t.uint8().default(0),
  },
  'PlayerState',
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const RoomState = schema(
  {
    roomCode: t.string().default(''),
    phase: t.string().default('lobby'),
    hostId: t.string().default(''),
    themeChoice: t.string().default('random'),
    theme: t.string().default('grassland'),
    seed: t.number().default(1),
    turn: t.uint16().default(0),
    activePlayerId: t.string().default(''),
    activeCatIndex: t.uint8().default(0),
    wind: t.int8().default(0),
    turnRemaining: t.uint8().default(TURN_SECONDS),
    moveFuel: t.uint8().default(100),
    winnerId: t.string().default(''),
    round: t.uint16().default(0),
    players: t.map(PlayerState),
  },
  'RoomState',
);
export type RoomState = SchemaType<typeof RoomState>;

export type RoomPhase = 'lobby' | 'playing' | 'resolving' | 'gameover';
