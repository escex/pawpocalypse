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
    /** Selected fuse duration in seconds for fuse-adjustable weapons (Tuna Tin). */
    fuse: t.float32().default(2.0),
  },
  'PlayerState',
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const PropState = schema(
  {
    id: t.uint16().default(0),
    kind: t.string().default('crate'),
    x: t.float32().default(0),
    y: t.float32().default(0),
    hp: t.int16().default(20),
  },
  'PropState',
);
export type PropState = SchemaType<typeof PropState>;

export const HazardState = schema(
  {
    id: t.uint16().default(0),
    kind: t.string().default('mine'),
    x: t.float32().default(0),
    y: t.float32().default(0),
    radius: t.float32().default(48),
    ownerId: t.string().default(''),
    colorIndex: t.uint8().default(0),
    turnsLeft: t.uint8().default(0),
    damage: t.uint8().default(0),
  },
  'HazardState',
);
export type HazardState = SchemaType<typeof HazardState>;

export const RoomState = schema(
  {
    roomCode: t.string().default(''),
    phase: t.string().default('lobby'),
    hostId: t.string().default(''),
    themeChoice: t.string().default('random'),
    theme: t.string().default('garden'),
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
    /** V2: progressive weapon round (starts at 1, advances when every team has acted). */
    progressionRound: t.uint16().default(1),
    /** V2: lobby map preview (also used as the seed/theme of the next match). */
    previewSeed: t.number().default(0),
    previewTheme: t.string().default('garden'),
    /** V2: active Yarn Grapple pull (empty cat ref = none). */
    grappleCatRef: t.string().default(''),
    grappleAnchorX: t.float32().default(0),
    grappleAnchorY: t.float32().default(0),
    /** V2: destructible environmental props and persistent hazards. */
    props: t.array(PropState),
    hazards: t.array(HazardState),
  },
  'RoomState',
);
export type RoomState = SchemaType<typeof RoomState>;

export type RoomPhase = 'lobby' | 'playing' | 'resolving' | 'gameover';
