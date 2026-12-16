# PAWPOCALYPSE — Game Design

PAWPOCALYPSE is an original, browser-based, turn-based artillery party game inspired by the genre conventions of classic Worms titles. All characters, names, art, audio, maps, UI, and code are original and procedurally generated in this repository.

## 1. Fantasy & pillars

- **Funny cats with heavy artillery.** Each player commands a team of three expressive pixel-art cats.
- **Readable chaos.** Simple controls (walk, jump, aim, power, fire) with deep, unpredictable outcomes thanks to wind, bouncing projectiles and permanent terrain destruction.
- **Short private matches with friends.** 2–4 players, 3 cats each, free-for-all, private room codes and invite links, no accounts.
- **Server-authoritative fairness.** The server owns simulation, turn order, damage, terrain and win conditions; clients only request actions and render authoritative results.

## 2. Cat roster

Every player picks three cat appearances from six original characters. Cats can repeat; duplicates get `Jr.` / `III` name suffixes.

| Skin id | Name | Title | Personality |
| --- | --- | --- | --- |
| `orange` | Rusty | Angry Orange | Small, furious, blames the wind. Tabby stripes. |
| `chonk` | Chonk | Round Grey Boy | A boulder with opinions. Wide body, tiny feet. |
| `void` | Void | Grumpy Black Cat | Yellow eyes, heavy brows, approves of nothing. |
| `marshmallow` | Marshmallow | Innocent White Cat | Big blue eyes, blush, war criminal. |
| `cool` | Ziggy | Cool Ginger | Sunglasses with blue glints, tabby stripes. |
| `wrinkles` | Wrinkles | Hairless Thinker | Pink, wrinkled, zero thoughts behind the eyes. |

Each cat has 100 HP and is drawn from a 16×16 token grid rendered at 2× into a 32×32 sprite. The collar row is recoloured with the team colour. Idle bob, walk bounce, knockback tilt, hit tint, fur burst and a team-coloured tombstone are implemented in the Phaser scene.

## 3. Teams

- Up to 4 teams, each with a distinct colour and editable team name.
- Colours: Crimson `#ff4d5a`, Ocean `#3fa9ff`, Lime `#65d64b`, Sunny `#ffd23f`. A colour can only be used by one team in a room.
- Each team has 3 cats. When a cat dies it is gone for the match.
- Friendly fire is on: your own explosions hurt your own cats. Fall damage and drowning apply to everyone.
- Turn order is shuffled at match start from the match seed and normally cycles through teams that still have living cats (a team whose last cat dies is skipped).

## 4. Turn flow

1. Server selects the active team and its selected living cat (or the first living cat if the selected one died), rolls wind, resets the 45 second timer and movement fuel.
2. Active player can switch to another living cat, walk (limited), jump, pick a weapon, adjust aim/power/target, and fire — or end the turn.
3. Firing resolves the entire shot on the server with a deterministic fixed-step simulation (60 Hz). The server broadcasts a `shot` outcome record: projectile tracks, explosions, carves, hits, bounce/splash/split events, cat motion tracks, final cat states.
4. Clients play the outcome back at real speed (max ~12 s; server waits `durationMs + 350 ms` before applying final cats), carving the same terrain craters locally. The server applies damage/knockback/deaths when the playback window ends, then either advances the turn or ends the match.
5. Timeout (45 s) or "End Turn" advances to the next living team without a shot. Repeated/stale/out-of-turn actions are rejected; errors are sent as `toast` messages.
6. The match ends when at most one team has living cats (0 living teams = draw).

### Movement

- Walk speed 96 px/s, jump impulse 335 px/s, cat gravity 1150 px/s².
- Hitbox is 16×24 px, anchored at the feet. Terrain collision is pixel-accurate against the destructible mask.
- Cats step up slopes up to 6 px, follow ground down up to 9 px, fall off ledges, collide with walls, and cannot climb tall walls.
- Movement fuel: 100 units = 6 seconds of walking per turn. Jumping is free. Fuel resets each turn.
- Fall damage: drops over 160 px deal `min(50, round((fallDistance - 160) / 7))` damage.
- Waterline is at y = 664; any cat whose feet go below it is eliminated (counts as a kill for nobody; shown as `SPLASH!`).

### Aiming

- **Angle weapons:** mouse position over the battlefield aims from the cat's centre; `Q`/`E` nudge angle by ±2°; state is stored as −180°..180° (0° = right, 90° = up, 135° = up-left).
- **Target weapons (Catnip Strike):** mouse position sets a target `(x, y)` anywhere in the world; a reticle and five approximate drop columns are drawn.
- **Power:** 5–100, adjusted with `W`/`S` or the mouse wheel in steps of 2–3.
- A dotted preview trajectory is computed client-side from the shared physics for the current weapon, angle, power, wind and live terrain. It is a planning aid only; the server computes the authoritative shot.

### Controls

| Input | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Walk left / right |
| `Space` | Jump |
| Mouse over battlefield | Aim angle, or set Catnip target |
| `Q` / `E` | Adjust angle |
| `W` / `S`, mouse wheel | Adjust power |
| `1`–`5` or click weapon card | Select weapon |
| `F`, `Enter` or FIRE button | Fire |
| End Turn button | Skip the rest of your turn |
| `Esc` | Close open modal |

The local player's inputs are locked outside their own turn (`game:*` server handlers also enforce this).

## 5. Weapons

Stats live in `packages/shared/src/weapons.ts`; the simulation is data-driven so new weapons can be added by extending the definition, the projectile handling in `simulation.ts`, the client icon, and tests.

| Weapon | Ammo | Role | Damage | Blast radius | Carve radius | Knockback | Projectile physics |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Purr-Zooka** (`zooka`) | ∞ | Reliable direct-fire rocket | 46 | 66 | 58 | 360 | Speed 300–640 by power, gravity 380, full wind, explodes on terrain/cat/water splash |
| **Yarn Bomb** (`yarn`) | ∞ | Banked grenade | 40 | 58 | 50 | 300 | Speed 210–500, gravity 520, wind 0.45, 2.3 s fuse, up to 6 bounces (restitution 0.46, friction 0.74), explodes on fuse/cat or after bounces run out |
| **Hairball Cluster** (`hairball`) | 2 | Area denial / cluster | 5 × 20 | 5 × 36 | 5 × 31 | 5 × 190 | Speed 220–480, gravity 520, wind 0.5, 1.6 s fuse; splits on impact or expiry into 5 clusterlets fanned 50°–130°, each with fuse 1.8–2.15 s and speed 130–270 |
| **Laser Pointer** (`laser`) | 3 | Precise low-splash shot | 28 | 32 | 26 | 150 | Fixed speed 1500, no gravity, no wind, sub-stepped collision; leaves a small crater |
| **Catnip Strike** (`catnip`) | 1 | Targeted airstrike | 5 × 30 | 5 × 44 | 5 × 37 | 5 × 220 | 5 bombs spawned 0.14 s apart over a 128 px wide band around target X from above the map, gravity 280, wind 0.15 |

Damage model (explosions): effective radius = blast radius + 5 px. For a cat at distance `d`:
`falloff = clamp(1 − 0.6·d/effectiveRadius, 0.4, 1)`, `damage = max(1, round(baseDamage · falloff))`,
`knockback = baseKnockback · falloff` along the explosion→cat direction plus a small upward pop. Catches in multiple explosions (e.g., Hairball clusterlets) take each hit separately.

## 6. Physics & destructible terrain

- Logical world: 1280×720 px, waterline y = 664. Terrain is a pixel mask (`Uint8Array`, 1 = solid) shared by server and client.
- **Generation:** deterministic from `(seed, theme)` using a seeded PRNG, value noise and one of three profiles: `hills`, `islands` (two deep water gaps created by dipping the heightmap below the waterline) or `floating` (low main ground plus two floating ellipse islands). Client and server call the same `generateTerrain(seed, theme)`.
- **Destruction:** each explosion carves an exact circle in the mask on the server (`carveCircle`) and the same circle on the client canvas (`destination-out`). Pixels actually participate in collision, so cats fall into new craters and shots can pass through tunnels. Terrain persists for the whole match.
- **Synchronization:** the seed/theme are sent once; live destruction travels as carve events inside the `shot` outcome. Reconnecting clients receive `terrainSync` containing the full list of carve operations and replay it on a freshly generated map — no terrain bitmaps are streamed.
- **Simulation:** fixed step `SIM_DT = 1/60 s`, deterministic PRNG seeded per shot `(matchSeed, turn, round)`. Projectile sub-stepping (≤ 6 px, usually 3 px) prevents tunnelling. Yarn bounces use the terrain gradient for a surface normal. Projectiles that hit water vanish with a splash and do no damage. Max shot duration 12 s.
- **Spawns:** teams are placed at evenly spaced zones (22%..78% of map width), with a cluster search that finds three valid, collision-free footholds on main ground above the waterline (never inside terrain, never in gaps). Slots are validated for every seed/theme/team count in tests.
- **Collision helpers:** cat vs. terrain AABB pixel checks; walking handles step-up/step-down slopes, ceiling collision, gravity, landing resolution, fall damage and drowning. All of it lives in `packages/shared/src/physics.ts`.

## 7. Battlefield themes

| Theme | Name | Look |
| --- | --- | --- |
| `grassland` | Clover Hills | Blue sky, sun, blocky clouds, green hills, trees (apple/blossom variants), flowers, brown dirt with grass crust. |
| `desert` | Meowjave Dunes | Orange sunset, big sun, dunes, cacti with flowers, warm sand crust over tan dirt, turquoise water. |
| `snow` | Frostbite Fjord | Dark blue starry sky, snow-capped pines, pale mountains, white snow crust over blue-grey rock, icy water. |

Backgrounds are procedurally painted once per match on a 1280×720 canvas: pixel-gradient sky bands, sun/moon, blocky clouds, two noise-silhouette hill layers, deterministic decorations rooted at the terrain surface, haze and vignette. Terrain is painted pixel-by-pixel with depth-based crust/dirt/rock colours and deterministic speckles. Water is animated in-engine as pixel-stepped waves. The world is framed inside the canvas with a camera zoom of 0.78 so the HUD never covers the battlefield.

## 8. Interface

- **Main menu:** nickname, Play Online panel (create / join by code), Create Private Game, Join Game, Character Selection, Settings, invitation banner for `?room=CODE` links, auto-reconnect on reload when a session token exists.
- **Lobby:** large room code, Copy Code, Copy Invite Link, 4 player cards with live cat previews, team name editor, colour swatches with taken-state, 3-slot cat loadout cycler, Ready toggle, host-only Match Settings (theme picker + Start Match with validation hints), Leave.
- **In-game HUD:** turn number, active team/player, timer, wind arrow + strength bar, team roster with per-cat HP, active cat portrait/HP/move fuel, 3-cat switcher, 5 weapon cards with icons/ammo/hotkeys, aim angle/power readout, power bar, FIRE and End Turn buttons, controls hint, resolving indicator, turn banner, leave button. Controls are disabled for non-active players.
- **Post-game:** winner banner, final scoreboard (surviving cats, kills, damage dealt), Rematch (new seed/theme, same players), Return to Lobby (resets ready/loadout state), Leave Room, host-only actions with a waiting hint for guests.
- **Modals:** Settings (SFX/music volume, screen shake toggle, control reference), Character Selection (3 loadout slots + six-character roster with descriptions), confirm dialog for leaving.
- **Audio:** fully synthesized WebAudio (no asset files) — weapon launch sounds, layered explosions, bounces, splashes, hairball splits, pitch-randomised hurt/turn meows, fall thud, death, victory/defeat jingles, UI blips and a looping chiptune bass/lead pattern. Volumes come from Settings and are saved locally.

## 9. Online architecture & fairness model

```
Browser (Phaser 4 + DOM HUD)            Node.js (Colyseus 0.18)
────────────────────────────           ───────────────────────────
Room state (schema v5)   ◀── patches ──  PawRoom authoritative state
send: lobby:*, game:*     ── messages ─▶ validation + turn ownership
                                        resolveShot(shared) ── carves terrain,
shot outcome playback     ◀── "shot" ──  damage, knockback, deaths
terrain = seed + carves                 clock-driven turn timer & movement tick
preview = shared physics                private room code, reconnection, rematch
```

- **Rooms** are private Colyseus rooms with a custom 4-character room code (`A–Z` without I/O plus `2–9`), registered through the Presence API and cleaned up on dispose. Max 4 clients. Matchmaking is never used to find rooms; only create + join by ID.
- **State schema** (`packages/shared/src/schema.ts`) uses the `schema()/t` builder (Colyseus Schema v5): room phase, code, host, theme, seed, turn, active player/cat, wind, timer, move fuel, winner, round, and a map of players (name, team, colour, ready/connected/host flags, cats with position/HP/alive/facing, ammo, weapon, aim, stats). State patches are sent at 20 Hz.
- **Server tick** (60 Hz): updates the turn countdown once per second and auto-advances on timeout; processes walking/jumping/gravity for the active cat with shared physics; detects fall/water deaths and broadcasts `catEvent`.
- **Message contracts** live in `packages/shared/src/protocol.ts` (`MSG` constants + TypeScript payloads). Unknown message types are ignored instead of disconnecting; `maxMessagesPerSecond = 90`.
- **Validation:** only the active player can select cats, aim, move, jump, fire or skip; only the host can start/rematch/back-to-lobby; lobby edits are length/token sanitized; aim values, angles, power and targets are clamped; weapon selection is validated against remaining ammo; firing during resolution or twice is rejected with a toast.
- **Reconnection:** unexpected disconnects hold the seat for 90 s via `allowReconnection`. The client SDK auto-retries with backoff and shows a reconnecting overlay; reloading the page reconnects manually using the stored `reconnectionToken` and the `?room=CODE` URL. On reconnect the server sends a full style snapshot plus `terrainSync`, and the client can also request terrain explicitly.
- **Leaving:** a consented leave in the lobby removes the player and reassigns host; leaving mid-match eliminates the team (cats removed) and the match either continues or ends with the remaining team as winner. Disconnected seats that expire are handled the same way.
- **No database required:** rooms, carves and reconnection tokens live in memory for the life of a room. Rooms auto-dispose when empty. No accounts or local-storage multiplayer state are used (localStorage only stores preferences, sessionStorage only stores the reconnection token).

## 10. Determinism & testing

- `packages/shared` has zero platform dependencies (except Colyseus schema for shared state types) and is tested with Vitest: terrain determinism/profiles/spawn validity/destruction, cat physics (walking, slopes, walls, jumping, fall damage, drowning, destroyed support), every weapon's behaviour, wind, damage/knockback/death, preview, turn/winner rules, input sanitization and schema construction.
- `apps/server/test/room.test.ts` starts a real server on an ephemeral port and uses real `@colyseus/sdk` clients to test room codes, private rooms, lobby validation, colour collisions, 4-player cap, start rules, authoritative turns, movement, shooting with identical outcomes on both clients, rejection of out-of-turn/repeated actions, timer auto-advance, reconnect + terrain sync, game over, rematch, return-to-lobby and malformed payloads.
- `scripts/e2e-smoke.mjs` drives two real Chromium contexts through the full UI flow (create, invite link, ready, start, aim, fire, reconnect by reload, forfeit → game over → lobby).
