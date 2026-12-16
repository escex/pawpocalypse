# PAWPOCALYPSE — Game Design (V2)

PAWPOCALYPSE is an original, browser-based, turn-based artillery party game inspired by the genre conventions of classic Worms titles. All characters, names, art, audio, maps, UI, and code are original and procedurally generated in this repository.

## 1. Fantasy & pillars

- **Funny cats with heavy artillery.** Each player commands a team of three expressive 24×24 pixel-art cats.
- **Readable chaos.** Simple controls (walk, jump, aim, power, fire) with deep, unpredictable outcomes thanks to wind, material-aware terrain destruction, collapsing structures, explosive props, persistent hazards and 16 weapons.
- **Short private matches with friends.** 2–4 players, 3 cats each, free-for-all, private room codes and invite links, no accounts.
- **Server-authoritative fairness.** The server owns simulation, turn order, damage, terrain, hazards, progression and win conditions; clients only request actions and render authoritative results.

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

Each cat is defined by a hand-authored 24×24 token grid. The client paints it at 2× (48×48 logical pixels) with an automatic dark outline, whiskers, team-coloured collar and bell, then derives expression variants (`normal`, `hurt`, `ko`, `happy`) used for hit reactions, ragdolls and victory poses. The collision hitbox remains 16×24 px, anchored at the feet. Idle bob, walk bounce, mid-air tumbling, hit tint, fur burst, ragdolls and a team-coloured tombstone are rendered in the Phaser scene.

## 3. Teams & progression

- Up to 4 teams, each with a distinct colour and editable team name.
- Colours: Crimson `#ff4d5a`, Ocean `#3fa9ff`, Lime `#65d64b`, Sunny `#ffd23f`. A colour can only be used by one team in a room.
- Each team has 3 cats. When a cat dies it is gone for the match.
- Friendly fire is on: your own explosions, fires and mines hurt your own cats. Fall damage and drowning/lava apply to everyone.
- Turn order is shuffled at match start from the match seed and normally cycles through teams that still have living cats (a team whose last cat dies is skipped).
- **Arsenal progression:** every match starts at arsenal round 1 with the 4 starter weapons. The server increments `progressionRound` once every team that was alive at the start of the round has acted (or been eliminated), broadcasting `roundAdvance` with newly unlocked weapons. Weapon availability is defined solely by `unlockRound` in `packages/shared/src/weapons.ts` (rounds 2, 3, 4 and 6). `state.round` remains the separate match/turn-session counter.

## 4. Turn flow

1. Server selects the active team and its selected living cat (or the first living cat if the selected one died), rolls wind, resets the 45 second timer and movement fuel.
2. Active player can switch to another living cat, walk, jump, pick an unlocked weapon with ammo, adjust aim/power/target/fuse, and fire — or end the turn.
3. Firing resolves the entire shot on the server with a deterministic fixed-step simulation (60 Hz). The server broadcasts a `shot` outcome record: projectile tracks, explosions, material-aware carve ops, collapses, hits, bounce/splash/split events, prop events/updates, hazard additions/removals, ragdolls, vortexes, cat motion tracks and final cat states. The Yarn Grapple is a utility action handled by the server tick instead: it consumes ammo, starts a rope pull, and does **not** end the turn.
4. Clients play the outcome back at real speed (server waits `durationMs + 350 ms` before applying final cats/props/hazards), carving the same craters and collapses locally. The server then applies damage/knockback/deaths, updates prop/hazard state and either advances the turn or ends the match.
5. Timeout (45 s) or "End Turn" advances to the next living team without a shot. Repeated/stale/out-of-turn/locked/out-of-ammo actions are rejected; errors arrive as `toast` messages.
6. The match ends when at most one team has living cats (0 living teams = draw).

### Movement

- Base constants: walk speed 96 px/s, jump impulse 335 px/s, directional jump horizontal speed 140 px/s, air-control acceleration 420 px/s² (max 150 px/s), cat gravity 1150 px/s², max fall speed 980 px/s.
- Hitbox is 16×24 px, anchored at the feet. Terrain collision is pixel-accurate against the destructible mask.
- Cats step up slopes up to 6 px, follow ground down up to 9 px, fall off ledges, collide with walls, and cannot climb tall walls.
- **Directional jump & air control:** holding a direction while pressing Jump leaps sideways (costs 3.5 movement fuel); holding a direction in the air accelerates the cat horizontally and drains fuel.
- **Coyote time & jump buffer:** the server grants 0.1 s of coyote time after leaving the ground and buffers jump presses for 0.12 s. There is no double jump.
- **Ice:** standing on material 4 (ice) uses slippery acceleration and low friction; the cat keeps sliding after input stops.
- **Yarn Grapple:** shared raycast (`resolveGrapple`, max 380 px) finds a solid terrain pixel; the server tick runs shared rope physics (`stepGrappleCat`) pulling the cat toward the anchor for up to 1.35 s. Movement/aim/fire/skip actions are locked during the pull; it resumes the same turn afterward (with fall damage/water checks applied normally).
- Movement fuel: 100 units = 6 seconds of walking/air control per turn. Fuel resets each turn.
- Fall damage: drops over 160 px deal `min(50, round((fallDistance - 160) / 7))` damage.
- Water/lava line is at y = 664; any cat whose feet go below it is eliminated (counts as a kill for nobody; shown as `SPLASH!` or `MELTED!`).

### Aiming & controls

- **Angle weapons:** mouse position over the battlefield aims from the cat's centre; `Q`/`E` nudge angle by ±2°; state is stored as −180°..180° (0° = right, 90° = up, 135° = up-left).
- **Target weapons (Catnip Strike, Whisker Barrage):** mouse position sets a target `(x, y)` anywhere in the world; a reticle and approximate drop columns are drawn.
- **Power:** 5–100, adjusted with `W`/`S` or the mouse wheel in steps of 2–3.
- **Fuse:** Tuna Tin has a 1.0–4.0 s fuse in 0.5 s steps, cycled with `R` or the fuse chip. The server clamps it; the client sends the chosen fuse with aim/fire.
- **Weapon selection:** `1`–`0` select the first 10 weapons (hotkeys shown on cards), clicking any unlocked card selects it, locked cards show `LOCK R#`, and `[` / `]` cycle through unlocked weapons that still have ammo.
- A dotted preview trajectory is computed client-side from the shared physics for the current weapon, angle, power, wind, live terrain and fuse. It is a planning aid only; the server computes the authoritative shot.

| Input | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Walk left/right (and steer mid-air; slide on ice) |
| `Space` | Jump (hold a direction for a directional leap) |
| Mouse over battlefield | Aim angle, or set Catnip/Barrage target |
| `Q` / `E` | Adjust angle |
| `W` / `S`, mouse wheel | Adjust power |
| `1`–`0` or click weapon card | Select weapon (first 10 hotkeys) |
| `[` / `]` | Cycle unlocked non-empty weapons |
| `R` or fuse chip | Cycle Tuna Tin fuse |
| `F`, `Enter` or FIRE button | Fire |
| End Turn button | Skip the rest of your turn |
| `Esc` | Close open modal |

The local player's inputs are locked outside their own turn or while a grapple pull is active (`game:*` server handlers also enforce this).

## 5. Weapons

Stats live in `packages/shared/src/weapons.ts`; the simulation is data-driven so new weapons can be added by extending the definition, projectile handling in `simulation.ts`, client icon/audio, schema/protocol if needed, and tests.

| Weapon | Unlock | Ammo | Role / behavior |
| --- | --- | --- | --- |
| **Purr-Zooka** (`zooka`) | R1 | ∞ | Reliable rocket, speed 300–640, gravity 380, full wind, blast 66 / carve 58 / damage 46, penetration 1.0 |
| **Yarn Bomb** (`yarn`) | R1 | ∞ | Bouncy fused grenade: 2.3 s fuse, up to 6 bounces (restitution 0.46, friction 0.74), blast 58 / carve 50 / damage 40 |
| **Laser Pointer** (`laser`) | R1 | 3 | Pinpoint beam, fixed speed 1500, no gravity/wind, damage 28, carve 26, penetration 0.85 |
| **Clawshot** (`clawshot`) | R1 | ∞ | 5 short-range pellets in a ±16° spread, 9 damage / 15 blast / 11 carve each, 0.55 s lifetime |
| **Tuna Tin** (`tunatin`) | R2 | ∞ | Bounces and rolls downhill (`rollOnGround`); adjustable 1–4 s fuse; blast 60 / carve 52 / damage 42 |
| **Scratch Mine** (`mine`) | R2 | 2 | Lobs a proximity mine (trigger radius 48, enemy-triggered); impact blast 60 / carve 46 / damage 42, chains with other blasts |
| **Paw-Merang** (`merang`) | R2 | 3 | Flies out, curves back toward the thrower, slices up to 4 cats (26 damage each) |
| **Hairball Cluster** (`hairball`) | R3 | 2 | 1.6 s fuse or impact splits into 5 clusterlets (20 damage, 36 blast / 31 carve each; 1.8 s fuse) |
| **Litterbox Drill** (`drill`) | R3 | 2 | Bores a 230 px tunnel through terrain at high penetration (2.0) then detonates (44 damage, carve 50) |
| **Yarn Grapple** (`grapple`) | R3 | 2 | Utility: server raycast + rope pull up to 380 px; does not end the turn; blocked actions while pulling |
| **Catnip Cloud** (`cloud`) | R3 | 2 | Ruptures into a drifting gas cloud (radius 68, 8 damage per 0.75 s hazard tick, lasts 2 turns); wind pushes it |
| **Catnip Strike** (`catnip`) | R4 | 1 | Targeted airstrike: 5 bombs 0.14 s apart over a 128 px band, 30 damage / 44 blast / 37 carve each |
| **Whisker Barrage** (`barrage`) | R4 | 1 | Targeted 8-bomb zig-zag rain over a wide area, 22 damage / 32 blast / 27 carve each |
| **Napalm Tuna** (`napalm`) | R4 | 1 | Impact leaves burning fire (radius 58, 12 damage per tick, 3 turns); fire melts ice and burns wood terrain via synced carves |
| **Vacuum Vortex** (`vortex`) | R6 | 1 | Implodes for 1.3 s (pull radius 172) dragging cats toward the core, then detonates (58 damage, 96 blast / 86 carve) |
| **PAW-CALYPSE CANNON** (`cannon`) | R6 | 1 | Huge shell: 95 damage, 150 blast / 125 carve, knockback 680, penetration 2.4, huge screen flash/shake |

Damage model (explosions): effective radius = blast radius + 5 px. For a cat at distance `d`:
`falloff = clamp(1 − 0.6·d/effectiveRadius, 0.4, 1)`, `damage = max(1, round(baseDamage · falloff))`,
`knockback = baseKnockback · falloff` along the explosion→cat direction plus a small upward pop. Cats hit by multiple explosions (clusterlets/barrage) take each hit separately.

## 6. Physics, materials & destructible terrain

- Logical world: 1280×720 px, water/lava line y = 664. Terrain uses two per-pixel arrays shared by server and client: a solid mask (`data`) and material ids (`materials`), plus a `collapsible` marker and `mainSurface` design heightmap.
- **Materials:** `0 air`, `1 soft dirt`, `2 dense earth`, `3 rock`, `4 ice`, `5 wood`, `6 metal`. Carving scales the radius per material by `clamp(penetration / resistance, 0.12, 1.25)` and applies deterministic angular roughness (sector hashing) for weapon-specific craters.

| Material | Resistance | Flammability | Notes |
| --- | --- | --- | --- |
| Soft Dirt | 1.0 | 0 | Default terrain; baseline craters |
| Dense Earth | 1.35 | 0 | Deep layers, tougher craters |
| Rock | 2.2 | 0 | Very resistant; lava shelves/arches |
| Ice | 0.8 | 0 | Easily carved; slippery to stand on; fire melts it |
| Wood | 0.62 | 1 | Easy to carve; fire burns it; root/wood bridges |
| Metal | 1.85 | 0 | Tough; junkyard bridges/debris |

- **Crater ops:** `CarveOp { x, y, r, penetration?, roughness?, t? }` replays identically on server/client/reconnect; default arguments reproduce a perfect circle in soft dirt.
- **Collapse:** `collapseUnsupported(terrain)` finds components made only of `collapsible` pixels that no longer touch any supported solid pixel; they are removed and returned as horizontal `CollapseRun`s (with timing inside the shot outcome). Bridges/platforms stay anchored until damaged.
- **Environments & generation:** deterministic from `(seed, environment)` using seeded PRNG, value noise, per-environment profiles and features: caves/tunnels, root/wood/metal/ice/rock bridges, plateaus, volcano cone, floating shelves, quantized kitchen counters and material layering. `mainSurface` records the intended surface for spawns/decorations independent of caves/bridges.
- **Spawns:** fixed balanced team centres (2 teams `[272, 1008]`, 3 `[272, 640, 1008]`, 4 `[272, 577, 703, 1008]`), with a cluster search validating three cat footprints on main ground above the waterline, not blocked by overhead structures or other teams. Tests cover every environment × many seeds × 2–4 teams.
- **Props:** `generateProps(terrain, seed, env, avoidSpawns)` deterministically places environment-themed barrels (explosive), boomcrates (explosive), crates and rocks on the main surface. Props have HP, resist explosions, and destructible ones produce burst/smoke; explosive props chain-react through the same deterministic simulation (`propBlastSpec`).
- **Persistent hazards:** mines (placed, trigger when an enemy cat enters radius), clouds (drift with wind, damage cats inside on each 0.75 s hazard tick, expire after 2 turns) and fire (damage over time, melt ice/burn nearby wood via deterministic carve ops, expire after 3 turns). Lifetime decrements at end of each turn; all hazards are in schema and reconnect safely.
- **Synchronization:** seed/env sent once; live destruction travels as `carve` events in the shot outcome + `terrainUpdate` messages for fire melting; collapses travel in the outcome and in reconnect `terrainSync`. Reconnecting clients regenerate the map and apply all carves + collapse runs — no terrain bitmaps are streamed.
- **Simulation:** fixed step `SIM_DT = 1/60 s`, deterministic PRNG seeded per shot `(matchSeed, turn, progressionRound)`. Projectile collision uses sub-stepping (≤ 6 px). Chain blasts cap at 64. Max shot duration ~14 s but typical outcomes are much shorter.

## 7. Battlefield environments

| Id | Name | Look & hazards |
| --- | --- | --- |
| `garden` | CATastrophic Garden | Bright blue sky, sun, flowers and trees; rolling overgrown hills, a central valley with a wooden root bridge, secret cave tunnels and pockets; water hazard; petals weather. |
| `junkyard` | The Junkyard | Smoggy sunset, industrial silhouettes/cranes, scrap-heap islands, metal bridges, rusty metal/deep-earth layers, explosive barrels everywhere; water hazard; sparks weather. |
| `arctic` | Arctic Catastrophe | Starry dark-blue sky, moon, snowy pines and mountains, ice bridges and floating ice shelves, slippery slopes; water hazard; snow weather. |
| `volcano` | Volcanic Litterbox | Purple/red ashen sky, lava below with glowing crust/bubbles, basalt islands, a volcanic cone, rock arch and floating rock shelf; lava hazard; ember weather. |
| `kitchen` | Kitchen Warfare | Warm kitchen backdrop with giant counters, hanging utensils, window and shelf; tiered chopping-board terraces, wooden bridges, frosting-crust surfaces, sink gaps; water hazard; steam weather. |

Legacy V1 theme ids (`grassland`/`desert`/`snow`) are accepted and mapped to garden/junkyard/arctic by `getTheme`/`sanitizeThemeChoice`.

Backgrounds are procedurally painted per match on 1280×720 canvas layers: pixel-gradient sky, sun/moon, environment silhouettes, blocky clouds (separate drifting layer), parallax hills/mountains, deterministic decorations rooted at the terrain surface, haze and vignette. Terrain is painted from the material mask with depth-based crust/dirt/rock colours and deterministic speckles; partial region repaint keeps craters/collapses pixel-accurate. Water/lava is animated in-engine as pixel-stepped waves. The world is framed inside the canvas with camera zoom 0.78 so the DOM HUD never covers the waterline.

## 8. Interface

- **Main menu:** nickname, Play Online panel (create/join by code), Create Private Game, Join Game, Character Selection, Settings, invitation banner for `?room=CODE` links, auto-reconnect on reload when a session token exists.
- **Lobby:** large room code, Copy Code, Copy Invite Link, 4 player cards with live 24×24 cat previews, team name editor, colour swatches with taken-state, 3-slot cat loadout cycler, Ready toggle, host-only Match Settings (environment picker with 5 environments + random, Start Match validation hints), a Battlefield Preview card showing the exact generated map (`previewSeed`/`previewTheme`) with the environment name, blurb and feature tags, Leave.
- **In-game HUD:** turn number + environment name, active team/player, timer, wind arrow/strength, team roster with per-cat HP, active hazards summary (`1 FIRE 3T`, `1 CLOUD 2T`, `N MINES`, `NO HAZARDS`), active cat portrait/HP/move fuel, 3-cat switcher, 16-weapon 2-row arsenal tray with icons/ammo/hotkeys/lock badges (`LOCK R#`), selected weapon detail line (name, category, description) and fuse chip for Tuna Tin, arsenal round + next-unlock hint, aim angle/power readout, power bar, FIRE and End Turn buttons, updated controls hint, resolving/grapple indicator, turn banner, round/unlock banner (`ARSENAL UPGRADED`, new weapon names), leave button. Controls are disabled for non-active players and during grapple pulls.
- **Post-game:** winner banner, final scoreboard (surviving cats, kills, damage dealt), Rematch (new preview/seed/theme, same players), Return to Lobby (resets ready/loadout/ammo/progression), Leave Room, host-only actions with a waiting hint for guests.
- **Modals:** Settings (SFX/music volume, screen shake toggle, updated control reference incl. fuse/cycle), Character Selection (3 loadout slots + six-character roster with descriptions), confirm dialog for leaving.
- **Audio:** fully synthesized WebAudio (no asset files) — launch sounds for all 16 weapons, layered explosions, bounces, splashes, hairball splits, collapses, prop breaks, fire bursts, cloud hiss, ragdoll thuds, round-up chime, pitch-randomised hurt/turn meows, fall thud, death, victory/defeat jingles, UI blips and a looping chiptune bass/lead pattern. Volumes come from Settings and are saved locally.

## 9. Online architecture & fairness model

```
Browser (Phaser 4 + DOM HUD)            Node.js (Colyseus 0.18)
────────────────────────────           ───────────────────────────
Room state (schema v5)   ◀── patches ──  PawRoom authoritative state
send: lobby:*, game:*     ── messages ─▶ validation + turn ownership + unlocks
                                        resolveShot/resolveWorldBlast (shared)
shot playback             ◀── "shot" ──  terrain/collapse/prop/hazard changes
terrain = seed + carves + collapses     clock-driven turn timer, movement,
terrainUpdate             ◀─ "terrainUpdate"  grapple, hazards, round progress
preview = shared physics                private room code, reconnection, rematch
```

- **Rooms** are private Colyseus rooms with a custom 4-character room code (`A–Z` without I/O plus `2–9`), registered through the Presence API and cleaned up on dispose. Max 4 clients. Matchmaking is never used to find rooms; only create + join by ID.
- **State schema** (`packages/shared/src/schema.ts`) uses the `schema()/t` builder (Colyseus Schema v5): room phase, code, host, theme choice, seed, turn, active player/cat, wind, timer, move fuel, winner, match round, progression round, preview seed/theme, grapple cat/anchor, props array, hazards array, and a map of players (name, team, colour, ready/connected/host flags, cats, ammo, selected weapon, aim, stats, fuse). State patches are sent at 20 Hz.
- **Server tick** (60 Hz): updates the turn countdown and auto-advances on timeout; processes walking, directional jumping (coyote/buffer), air control, ice sliding and grapple pulling for the active cat with shared physics; updates hazards (cloud drift, mine triggers, periodic damage/fire terrain melt with `terrainUpdate`); detects fall/water deaths and broadcasts `catEvent`.
- **Message contracts** live in `packages/shared/src/protocol.ts` (`MSG` constants + TypeScript payloads). Unknown message types are ignored instead of disconnecting; message rate is limited.
- **Validation:** only the active player can select cats, aim, move, jump, fire or skip; only the host can start/rematch/back-to-lobby; lobby edits are length/token sanitized; aim values, angles, power, targets and fuse are clamped server-side; weapon selection/fire require an unlocked weapon with remaining ammo; actions are blocked during resolution or an active grapple pull; firing during resolution or twice is rejected with a toast.
- **World blasts:** mines triggered while walking run `resolveWorldBlast`, schedule the same playback pipeline as a `shot` with `kind: 'world'`, apply results/terrain and resume the same turn with timer compensation (or advance/end if the active cat died or the match ended).
- **Reconnection:** unexpected disconnects hold the seat for 90 s via `allowReconnection`. The client SDK auto-retries with backoff and shows a reconnecting overlay; reloading the page reconnects manually using the stored `reconnectionToken` and the `?room=CODE` URL. On reconnect the server sends a full state snapshot plus `terrainSync` (seed, environment, all carves + collapses), and the client can also request terrain explicitly.
- **Leaving:** a consented leave in the lobby removes the player and reassigns host; leaving mid-match eliminates the team (cats removed) and the match either continues or ends with the remaining team as winner. Disconnected seats that expire are handled the same way.
- **No database required:** rooms, terrain/prop/hazard histories and reconnection tokens live in memory for the life of a room. Rooms auto-dispose when empty. localStorage stores preferences only; sessionStorage stores the reconnection token.

## 10. Determinism & testing

- `packages/shared` has zero platform dependencies (except Colyseus schema for shared state types) and is tested with Vitest (58 engine tests): terrain/material determinism, environment features, bridge support before damage, collapse, spawn validity over many seeds × environments × team counts, cat physics (walking, slopes, walls, jumping, directional jump/air control, ice slide, fall damage, drowning, grapple raycast/pull, destroyed support), all 16 weapons and their special behaviors, props/explosions/chain reactions/mines, persistent hazards, wind, damage/knockback/death, ragdolls/vortexes, preview, progression/unlock helpers, turn/winner rules, input sanitization/fuse clamping and schema construction.
- `apps/server/test/room.test.ts` starts a real server on an ephemeral port and uses real `@colyseus/sdk` clients (9 integration tests) covering room codes, private rooms, lobby validation, colour collisions, 4-player cap, start rules, authoritative turns, movement, shooting with identical outcomes on both clients, rejection of out-of-turn/repeated/locked actions, round progression/unlock messages, fuse clamping, Yarn Grapple pull/turn retention, timer auto-advance, reconnect + terrain sync, world blasts, game over, rematch, return-to-lobby and malformed payloads.
- `scripts/e2e-smoke.mjs` drives two real Chromium contexts through the full UI flow (create, invite link, ready, start, aim, fire, reconnect by reload, forfeit → game over → lobby). Additional V2 browser checks verified all environments, all 16 weapons, fuse/cycle controls, unlock banners, hazard summary and grapple.
