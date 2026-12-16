# PAWPOCALYPSE V3 — Dynamic Battlefield, Camera & Chaos Overhaul

**Goal:** Make PAWPOCALYPSE feel like a large, vertical, chaotic artillery battlefield while preserving authoritative online play, all V2 weapons/unlocks, deployment, and existing tests.

**Guiding rule:** BIG MAPS. VERTICAL GAMEPLAY. BIG EXPLOSIONS. FLYING CATS. COMPLETE CHAOS.

## 1. Audit findings (baseline)

- **World & camera:** `WORLD_WIDTH=1280`, `WORLD_HEIGHT=720`, `WATER_Y=664`. The Phaser viewport uses the same 1280×720 dimensions, and `BattleScene` fixes `camera.setZoom(0.78)` + `centerOn(620,423)`. There is no camera follow, zoom, pan, projectile tracking, minimap, or independent viewport/world sizing. Art backgrounds, terrain canvases, weather, water, and lobby preview all assume world coordinates equal the viewport.
- **Spawning:** `computeSpawns` places each team as a compact 3-cat cluster around fixed centres `[272,1008]`, `[272,640,1008]`, `[272,577,703,1008]`, using a local cluster search. Cats of the same team start beside each other and there is no multi-level/topology-aware individual spawn selection.
- **Turn scheduling:** The room shuffles players into `turnOrder`, activates one player per turn, and lets the active player choose any living cat via `selectedCatIndex`/`handleSelectCat` (`firstAliveCat` used for auto-selection). `roundTeams`/`actedTeams` advance `progressionRound` after each team acts once. There is no fixed per-cat rotation.
- **Knockback:** `triggerExplosion` uses the same `falloff = clamp(1 - 0.6*d/r, 0.4, 1)` for damage and knockback, adds `spec.knockback * falloff` radially plus fixed `-75 * falloff` upward, with no weapon-specific impulse identity, no speed cap, no terrain obstruction, and damage is coupled to the same falloff. Direct hits add `knockback` radially with `-120` upward. `stepCatPhysics` caps vertical speed at 980 but has no horizontal/collision impact damage.
- **Terrain/maps:** one surface height profile per map with 0–2 gaps, a central garden bridge, a few bank platforms, up to 2 floats and an edge tunnel. `generateMap` produces worlds of the old size; multi-level topology (high peaks, trenches, shafts, multiple shelves, useful caves) is limited. Landmarks are mostly decoration sprites; environment landmarks are sparse.
- **Ragdolls/FX:** client ragdolls only for deaths (`RagdollEvent`), live cats tumble via angle integration on cat tracks, no wall/landing impact hit kind, no camera framing of large action.
- **Baseline checks:** `npm run typecheck` passes. `npm test` passes 67/67 when run alone; one server integration wait (`waitFor next turn or gameover`, 7 s) flakes under heavy parallel CPU load. Baseline known and will be made robust without weakening assertions.

## 2. V3 architecture decisions

### 2.1 World vs. viewport

- `packages/shared/src/constants.ts`:
  - `WORLD_WIDTH = 3200`, `WORLD_HEIGHT = 1080`, `WATER_Y = 1000`.
  - `VIEW_WIDTH = 1280`, `VIEW_HEIGHT = 720` for the Phaser game viewport and camera math.
  - `CAT_MAX_SPEED = 1150` and physics impulse constants.
- Phaser game config uses `VIEW_WIDTH×VIEW_HEIGHT`; all world textures/canvases/graphics use `WORLD_WIDTH×WORLD_HEIGHT`. Camera bounds cover the full world; world coordinates are used for aiming, preview, playback, minimap, and physics.
- Character art keeps the 24×24 grids and 16×24 gameplay hitbox; sprite visual scale becomes ~0.78 (≈22% smaller) with adjusted label/HP/arrow/ragdoll offsets. Projectiles/props stay readable; maps and camera now dominate screen space.

### 2.2 Dynamic camera (client, shared math)

- New `packages/shared/src/camera.ts` (pure, no DOM/Phaser) with:
  - Camera state `{ x, y, zoom }`, target `{ x, y, zoom }`.
  - Bounds clamping for any zoom/viewport/world, quantized zoom levels (`CAMERA_BASE_ZOOM=0.85`, min `0.45`, max `1.35`, wheel step `0.08`, auto zoom quantized to 0.025; action framing padding 150 px, clamped to min zoom 0.45).
  - Dead-zone follow target for active cat; exponential smoothing with configurable speeds; action-framing helper that takes a world bounding box + active cat and returns center/zoom (zooms out when action spans more than the view; includes active cat so far-away shots stay connected; clamps to zoom range).
  - Minimap/world coordinate conversion helpers.
- `BattleScene` owns the camera:
  - Follow active cat with dead zone; smooth transition between cats; during `resolving` playback, frame active projectiles, recent explosions, moving/airborne cats, and the active cat via action bounds; after `resolving` ends, smoothly return to the new active cat at the user zoom.
  - Manual controls: mouse wheel zoom (unless Shift is held, which keeps wheel power adjustment), right/middle drag pan, minimap click focuses a world point, `C`/HUD button resets to active cat. Manual panning pauses auto-follow until reset/next action/turn.
  - Camera changes are local-only and never mutate game state.
- DOM HUD gets a compact canvas minimap (world outline, terrain silhouette, surviving cats in team colours, active cat ring, hazards, destructible props, current view rectangle). Clicking it calls the scene camera focus method.

### 2.3 Individual spawning

- `computeSpawns(terrain, teamCount, seed)` keeps the `SpawnSlot[][]` shape (`[team][cat]`) for server/UI compatibility but returns individual, distributed positions:
  - Build deterministic candidate positions across map columns, checking real standable topology (multi-level surfaces, not only `mainSurface`), footprint collision, slope, stable non-collapsible ground, elevation room, distance from water/edges, and distance from props/hazards (props generated after spawns still avoid them).
  - Select `teamCount*3` well-separated locations via seeded deterministic selection (≥12 for 4 teams) covering multiple map regions and elevations; snake-draft/fair assignment gives every team a spread of regions/elevations and prevents same-team neighbours.
  - Fallback deterministic scan guarantees full allocation on degenerate maps.
- Server spawns each cat at its own slot; spawn tests validate 2/3/4 teams across environments/seeds.

### 2.4 Individual cat turn scheduler + progression

- New `packages/shared/src/turnScheduler.ts`:
  - `buildActivationCycle(teamIds)` produces fixed wave order: all Cat 1s in stable team order, then all Cat 2s, then all Cat 3s (stable team order = player `order`).
  - `findActivationIndex`, `nextAliveActivation` (skip missing/dead slots, wrap, return null when none), `upcomingActivations` (for HUD), `aliveRefs`, `isRoundComplete` helpers.
- Server `PawRoom`:
  - Replaces player shuffle/turnOrder and `selectedCatIndex` control with `activationOrder`/`activationIndex`. First alive slot starts; each advance finds the next alive slot; dead cats and eliminated/disconnected-removed teams are skipped; only one cat can be active and `handleSelectCat` is rejected with a toast.
  - Round progression is separate: `roundParticipants` (refs alive at round start) + `actedRefs`; progression advances only when every participant acted or died/left; then reset participants and broadcast `roundAdvance` unlocks. Scheduler, round progression, and weapon unlocks keep separate state/responsibilities.
  - Reconnect/schema state (`activePlayerId`, `activeCatIndex`, `progressionRound`) restores the exact scheduled cat; client derives upcoming order from synced players + active slot.
  - Hazard lifetimes continue to decrement per activation; `finishResolution` world-blast resume keeps current scheduled cat.
- HUD:
  - Active line shows team / player / `CAT n: name`; cat panel shows `CAT n OF 3`; line-up chips are display-only; top bar shows `ROUND` (progression round) + `TURN`; a new `UP NEXT` panel lists next scheduled cats with team colours; turn banner mentions cat number/name. Cat switcher buttons are removed/disabled.

### 2.5 Explosion physics & ragdolls

- New `packages/shared/src/impulse.ts`:
  - `BlastImpulseProfile` per weapon/outcome (`impulseMult`, `lift`) with distinct identities (e.g. cannon/vortex highest, rocket/barrel strong, cluster/small moderate, laser/clawshot lower; different vertical lift).
  - `computeBlastImpulse({ spec, cat, terrain })`: radial direction from blast to cat, steeper impulse falloff than damage, additive weapon multiplier, guaranteed upward lift bias blended with radial vertical, terrain line-of-sight obstruction reduction, additive to existing velocity, final speed cap `CAT_MAX_SPEED`. Damage falloff stays independent in simulation.
  - `computeDirectImpulse` and `clampCatVelocity` helpers.
- `simulation.ts` uses the impulse module in `triggerExplosion` and `directHit`; ragdoll event velocities capture the stronger impulse.
- `physics.ts`:
  - `stepCatPhysics` tracks impact speed on landing/wall hits; adds `impact` physics events with capped damage (wall/cliff hits above high horizontal speed, hard landings above high vertical speed), preserves fall damage, emits landing/impact events; keeps substep collision stable and respects velocity cap.
  - `CatEventMessage`/`HitEvent` gain `'impact'` handling; server broadcasts impact events; simulation outcome includes impact hits; client renders impact burst/popups, live-cat tumbling enhanced (spin + squash/wobble on impact, recover on landing), exaggerated death ragdolls with bounces/dust.
  - `WORLD_HEIGHT_SAFE` hardcodes replaced with constants.

### 2.6 Map generator V3 + landmarks

- Rewrite `generateMap` around composable deterministic components for 3200×1080:
  - Primary masses: multi-octave lower terrain + 2–4 large mountain peaks/raised massifs + deep valleys/trenches; per-environment profiles (garden hills/valleys, junkyard scrap islands + metal scraps, arctic ice shelves + peaks, volcano cone + basalt ridges, kitchen stepped counters).
  - Secondary components: raised/mid-level plateaus and ledges attached to mountains/cliffs; floating islands/shelves (stable) at 2–4 positions/elevations; collapsible bridges (wood/metal/ice/rock) across chasms and between high masses; cantilevered platforms; natural caves/overhangs; horizontal tunnels through mountains; vertical shafts/access holes connecting levels; material layering/pockets per environment.
  - Keep deterministic seeded generation and `mainSurface` semantics; bridges/platforms stay anchored initially (`collapseUnsupported` = []).
  - `computeDecorations` step scaled for larger world; environment landmarks added to background painter (giant tree, ruined tower/crane, ice structure, volcano/lava formation, giant kitchen object) at seeded positions across the map, plus existing silhouettes and larger cloud/weather counts.
  - Background art coordinates scaled to new world height/waterline; lobby preview still renders the full generated map.

### 2.7 Optional Chaos Mode

Deferred unless primary milestones + verification are complete and stable (documented as not shipped). Host-configurable chaos events are not part of acceptance criteria; avoid risking fairness/stability.

## 3. Milestones & tasks

1. **Audit & plan** — complete (this document; baseline commands recorded).
2. **Shared foundations** — constants/world/view; `camera.ts`; `turnScheduler.ts`; `impulse.ts`; physics impact/velocity; simulation integration; tests for all three modules + physics/simulation.
3. **Map generation V3 + individual spawning** — multi-level terrain components, landmarks, new `computeSpawns`, props scaling; terrain/spawn tests.
4. **Server V3** — world/props constants, individual spawns, per-cat scheduler, separate round progression/unlocks, impact broadcasts, reconnect; server integration tests updated/added.
5. **Client world/camera/minimap/HUD/CSS** — Phaser viewport/world split, dynamic camera, pan/zoom/reset/minimap, cat visual scale, larger-world art, HUD cat number/round/turn order/up-next, no cat switching; impact/ragdoll FX.
6. **Verification** — `npm run typecheck`, `npm test`, `npm run build`, E2E dev + production, Playwright two-client checks for camera follow/zoom/minimap/pan, 2/3/4-player rotation, distant/vertical spawns, strong knockback, large maps, console-error free.
7. **Docs** — `V3_PLAN.md`, `README.md`, `GAME_DESIGN.md`, `AGENTS.md`, `IMPLEMENTATION_PLAN.md`, screenshots.

## 3b. Completion status (verified)

All primary V3 milestones are implemented and verified; optional Chaos Mode remains deferred.

1. **Audit & plan** — complete (`V3_PLAN.md`).
2. **Shared foundations** — complete: `constants.ts`, `camera.ts`, `turnScheduler.ts`, `impulse.ts`, physics velocity caps/impact damage, simulation impulse/impact integration; 82 shared tests across 7 files (including new `camera.test.ts`, `turnScheduler.test.ts`, `impulse.test.ts`).
3. **Map generation V3 + individual spawning** — complete: 3200×1080 multi-level generator (mountains/valleys/chasms, tunnels, caves, vertical shaft, collapsible bridges, tower/bank platforms, floats, quantized kitchen terraces), scaled environment landmarks/backgrounds, topology-validated individual spawns across thirds/elevations with snake-draft team assignment, expanded props. Terrain/spawn tests cover all environments/seeds/team counts, open-sky/stable/unique/spread requirements and anchored bridges.
4. **Server V3** — complete: individual spawns, fixed activation scheduler, separate round-progression participants/acted snapshot, cat-switch rejection, active-cat sync on reconnect, impact cat events, 3-player and 4-player rotation/eliminated-team skipping integration tests; 11 server integration tests (93 total).
5. **Client V3** — complete: 1280×720 viewport over world textures, local dynamic camera (dead-zone follow, smooth transitions, playback action framing, zoom-out/follow/return, wheel zoom, right/middle drag, minimap click, `C`/button reset), live minimap, smaller cat visuals with unchanged hitbox, V3 HUD (round/active cat/up-next/line-up), impact/ragdoll/FX updates, V3 background landmarks, verified across all environments.
6. **Verification** — complete: `npm run typecheck`, `npm test` (93 tests), `npm run build`, `npm run test:e2e` on dev and production single-service, and Playwright two-client browser checks (all 5 environments, minimap/zoom/pan/reset/camera follow/action return, 2-/4-player rotation and up-next) with zero console/page errors.
7. **Docs** — complete: `V3_PLAN.md`, `README.md`, `GAME_DESIGN.md`, `AGENTS.md`, `IMPLEMENTATION_PLAN.md`, `DEPLOYMENT.md`, and refreshed V3 screenshots.
8. **Optional Chaos Mode** — deliberately deferred; not shipped, documented in README/plan limitations.

## 4. Global constraints

- Server remains authoritative; no client state mutation; shared code stays DOM/Node/Phaser-free.
- Preserve all 16 weapons, unlock schedule, fuse, grapple, hazards, props, collapse, reconnect, rematch/lobby, deployment, procedural art/audio policy.
- Do not remove working features; existing tests must pass without weakening assertions (update spawn tests only because spec intentionally replaces cluster spawning with distributed spawning; add new tests for all V3 requirements).
- Keep deterministic simulation and serializable `ShotOutcome`.
- No automatic deployment.
