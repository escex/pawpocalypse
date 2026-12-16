/** V3: large world separated from the logical viewport. */
export const WORLD_WIDTH = 3200;
export const WORLD_HEIGHT = 1080;
export const WATER_Y = 1000;
/** Logical camera viewport size (Phaser canvas / camera math); world is much larger. */
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;

export const MAX_PLAYERS = 4;
export const CATS_PER_TEAM = 3;
export const CAT_MAX_HP = 100;

export const TURN_SECONDS = 45;
export const MOVE_SECONDS = 6;
export const RESOLVE_GRACE_MS = 350;
export const RECONNECT_SECONDS = 90;

/** Fixed simulation step for shots. Shared by server (authority) and client (playback + preview). */
export const SIM_DT = 1 / 60;
export const SIM_MAX_SECONDS = 14;

export const CAT_HALF_WIDTH = 8;
export const CAT_HEIGHT = 24;
export const CAT_WALK_SPEED = 96;
export const CAT_JUMP_SPEED = 335;
export const CAT_JUMP_HORIZONTAL_SPEED = 140;
export const AIR_CONTROL_ACCEL = 420;
export const AIR_CONTROL_MAX_SPEED = 150;
export const JUMP_COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.12;
export const JUMP_DIRECTION_FUEL_COST = 3.5;
export const ICE_WALK_SPEED_MULT = 1.28;
export const ICE_SLIDE_ACCEL = 900;
export const ICE_SLIDE_FRICTION = 2.6;
export const CAT_GRAVITY = 1150;
export const FALL_DAMAGE_THRESHOLD = 160;
export const FALL_DAMAGE_PER_PX = 1 / 7;
export const FALL_DAMAGE_MAX = 50;

/** V3 explosion physics: sensible velocity cap for launched cats + collision impact tuning. */
export const CAT_MAX_SPEED = 1150;
export const IMPACT_WALL_SPEED = 520;
export const IMPACT_LAND_SPEED = 780;
export const IMPACT_DAMAGE_MAX = 26;

/** Yarn Grapple movement utility */
export const GRAPPLE_RANGE = 460;
export const GRAPPLE_MAX_TIME = 1.35;
export const GRAPPLE_PULL_ACCEL = 1550;
export const GRAPPLE_MIN_ROPE = 24;
export const GRAPPLE_MAX_SPEED = 460;

/** Persistent hazard ticking */
export const HAZARD_TICK_SECONDS = 0.75;
export const CLOUD_DRIFT_PER_WIND = 5.5;
export const MAX_CHAIN_BLASTS = 64;

/** One wind unit = this many px/s^2 of horizontal acceleration. */
export const WIND_ACCEL_PER_UNIT = 15;
export const WIND_MIN = -10;
export const WIND_MAX = 10;

export const POWER_MIN = 5;
export const POWER_MAX = 100;

export interface TeamColor {
  name: string;
  hex: string;
  dark: string;
  light: string;
}

export const TEAM_COLORS: TeamColor[] = [
  { name: 'Crimson', hex: '#ff4d5a', dark: '#b3202f', light: '#ff9aa2' },
  { name: 'Ocean', hex: '#3fa9ff', dark: '#1c62b8', light: '#9fd6ff' },
  { name: 'Lime', hex: '#65d64b', dark: '#2f8a24', light: '#b6f2a3' },
  { name: 'Sunny', hex: '#ffd23f', dark: '#b8860b', light: '#ffe99b' },
];

export function teamColor(index: number): TeamColor {
  return TEAM_COLORS[((index % TEAM_COLORS.length) + TEAM_COLORS.length) % TEAM_COLORS.length];
}
