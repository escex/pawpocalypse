# PAWPOCALYPSE V2 — Implementation Plan

Upgrade of the shipped V1 game (Phaser 4 + Colyseus 0.18 + shared deterministic engine). V1 architecture, online rooms, authority model and deployment setup are preserved. All V2 features extend the existing pixel-mask terrain, shared simulation and schema sync.

## 1. Audit summary (baseline)

- `packages/shared`: deterministic `TerrainGrid` mask (1 byte/pixel, no materials), seeded 3-profile generator (`hills`/`islands`/`floating`), 3 themes, 5 weapons, cat AABB physics, fixed-step `resolveShot` (projectile tracks, explosions, carves, hits, cat tracks), `previewTrajectory`, Schema v5 state (monolithic `RoomState`), protocol.
- `apps/server`: `PawRoom` authoritative state machine (`lobby`/`playing`/`resolving`/`gameover`), 60 Hz movement/timer tick, instant shot simulation + delayed `finishResolution`, 90 s reconnection, terrain sync via seed + carve list.
- `apps/web`: Phaser `BattleScene` (procedural background, terrain canvas, 16×16 cat grids at 2×, water, projectile playback, blasts, particles), DOM HUD/lobby/menu/modals, WebAudio synth, `NetClient`.
- Baseline checks: `typecheck` pass, `vitest` 41/41 pass, `build` pass, `test:e2e` pass (dev).

### Gaps addressed by V2

| Area | V1 state | V2 change |
| --- | --- | --- |
| Character art | 16×16 grids, limited shading, no whiskers/tails on most skins | 24×24 hand-authored grids at 2× (48×48 logical), outlines, shading, whiskers, tails, accessories, extra expression variants |
| Battlefield | 3 palette themes with simple hills | 5 distinct environments with different geology, materials, props, palette, sky/lava/lighting, lobby map preview |
| Destruction | Perfect circles on homogeneous dirt | Material-aware carving, weapon penetration, rough crater profiles, collapsible structures, destructible props, explosive chain reactions, persistent hazards |
| Weapons | 5 | 16 (all V1 weapons kept + Clawshot, Tuna Tin, Scratch Mine, Litterbox Drill, Paw-Merang, Yarn Grapple, Catnip Cloud, Vacuum Vortex, Whisker Barrage, Napalm Tuna, PAW-CALYPSE CANNON) with data-driven stats and per-weapon effects |
| Progression | None | Server-authoritative round progression with per-weapon `unlockRound`, locked weapon UI, round/unlock banners |
| Movement | Vertical jump, no air control | Directional jump impulses, coyote time + jump buffer, air control with fuel cost, ice sliding, server-authoritative Yarn Grapple pull |
| Ragdoll | None | Cosmetic deterministic death ragdolls driven by server impact events + live-cat tumbling/rotation |
| FX/UI | Basic blasts/particles | Crater repaint, dust/debris/smoke, vortex implosion, fire/cloud/mine visuals, unlock HUD, fuse control, hazard list, environment preview |

## 2. V2 architecture decisions

### 2.1 Shared engine (`packages/shared`)

- **Terrain grid extension:** `TerrainGrid` keeps `data` (solid mask) and adds `materials` (0 air, 1 soft dirt, 2 dense earth, 3 rock, 4 ice, 5 wood, 6 metal), `collapsible` (marker for constructed bridges/platforms), and optional `mainSurface` (design surface used for spawns/decorations independent of caves/bridges). All existing `fillRect/fillEllipse/carveCircle` calls remain valid (default material = soft dirt, perfect circle).
- **Materials:** `MATERIALS` table with `resistance`. Carving scales radius per material by `clamp(penetration / resistance, 0.12, 1.25)` and applies deterministic angular `roughness` (sector hashing) for weapon-specific crater shapes. `CarveOp` carries optional `penetration`, `roughness`, `t` so clients and reconnect sync replay the exact mask.
- **Collapse:** `collapseUnsupported(terrain)` BFS over `collapsible` pixels; a component with no adjacent non-collapsible solid pixel is unsupported and is removed, returning compressed horizontal runs (`CollapseRun`). Applied inside the deterministic simulation at the step where support is lost (cats fall in the same outcome via normal physics). Clients replay run removals visually; reconnect applies carves + collapse runs to the final mask (union semantics are order-independent for removal).
- **Environments:** `EnvironmentId = garden | junkyard | arctic | volcano | kitchen` replaces the 3-theme union (legacy names mapped in `getTheme`). `generateMap(seed, env)` composes a base height profile with environment-specific features: caves/tunnels, root/wood/metal/ice/rock bridges, plateaus, volcano cone, floating ice/rock shelves, quantized kitchen counters, material layering, and `mainSurface`. Bridges are marked collapsible. Props are generated deterministically with `generateProps(terrain, seed, env, avoidSpawns)`.
- **World entities in the simulation:** `resolveShot` accepts copies of `cats`, `props` (barrels/boomcrates/crates/rocks) and `mines` (persistent hazards). It returns the existing `ShotOutcome` plus:
  - `carves` (now with `t`, penetration/roughness), `collapses: {t, runs}[]`, `propEvents`, `propUpdates`, `hazardAdds`, `hazardRemoves`, `ragdolls`, `vortexes`.
  - `finalProps`, `finalHazards` derived arrays so the server can apply state atomically at resolution end (terrain is mutated immediately, as in V1, for reconnect correctness).
  - Chain reactions (barrels/boomcrates/mines) are queued as delayed blasts inside the single deterministic sim, so they are server-authoritative and identically playable on clients.
  - `resolveWorldBlast` reuses the same core simulation for mines triggered during walking (no projectile, one initial blast).
- **Weapons:** single `WEAPONS` table with category, unlock round, ammo, damage, radii, penetration, roughness, fuse configurable range, projectile kind, physics, visual/audio hints. Existing ids/kinds kept. Special behaviors: Clawshot pellets, Tuna Tin adjustable fuse + rolling, Scratch Mine placement, Drill burrowing + tunnel carve ops, Paw-Merang returning pierce, Catnip Cloud hazard, Whisker Barrage rain, Napalm Tuna fire hazard, Vacuum Vortex pull window + final blast, PAW-CALYPSE CANNON huge deformation. Yarn Grapple is a shared raycast (`resolveGrapple`) + shared rope physics (`stepGrappleCat`) executed in the server tick; it does not end the turn.
- **Progression:** `WEAPON_IDS` ordered by unlock round; `getUnlockedWeapons(round)`, `nextUnlockRound(round)`, `roundUnlocks(round)` helpers. Weapon definition holds `unlockRound` (single source of truth, easy to retune).
- **Schema additions:** `RoomState.progressionRound`, `previewSeed`, `previewTheme`, `hazards[]`, `props[]`, `grappleCatRef/grappleAnchorX/grappleAnchorY`; `PlayerState.fuse`. New `HazardState`, `PropState` schemas. All fields appended with defaults (Schema v5 builder).
- **Protocol additions:** `roundAdvance`, `terrainUpdate`, extended `shot`, `terrainSync` (collapses), `catEvent` kinds cloud/fire, `grapple` state fields. Existing message names/payloads remain compatible.
- **Movement:** `tryJump(cat, dir)` directional impulse; `applyAirControl`; `slideCatOnIce`; `resolveGrapple`, `stepGrappleCat`. Server tick owns coyote time (0.1 s), jump buffer (0.12 s), air control fuel consumption and ice sliding; no double jump because jump requires grounded/coyote and invalidates coyote on takeoff.
- **Persistent hazard ticking:** mines trigger during walking via `resolveWorldBlast`; clouds drift with wind and damage over time; fire damages over time and melts/burns ice/wood terrain (server broadcasts `terrainUpdate` with carves/collapses). Turns-left decrement at end of each turn; all state is in schema so reconnect restores it.

### 2.2 Server (`PawRoom`)

- Local authoritative mirrors: `propsLocal`, `hazardsLocal` (with `bornTurn`), `collapseHistory`; synced to schema after changes/finish resolution.
- Round progression: `roundTeams` (teams alive at round start) + `actedTeams`; after each turn completion/elimination, when all are done → `progressionRound++`, reset sets, broadcast `roundAdvance` with newly unlocked weapons. Turn timer remains independent (`turnRemaining`/`turnDeadline`).
- Weapon validation: unlock check + ammo check + fuse clamp on aim and fire; grapple handled specially in `handleFire`.
- `finishResolution` handles both `shot` and `world` pending outcomes: applies final cats, prop updates, hazard removals/adds (new ids), stats credit (shooter or hazard owner), collapse/carve histories, then either ends match, advances turn (with hazard turn decrement + round progression), or resumes the same turn after a world blast.
- Fire/melt terrain deltas broadcast `terrainUpdate`; reconnect `terrainSync` includes seed, env, all carves and flattened collapse runs; state snapshot includes round, unlocks (derived), ammo, hazards, props, grapple.

### 2.3 Client (`apps/web`)

- **Art system:** 24×24 cat grids rendered at 2× (48×48 logical, hitbox unchanged 16×24) with outlines/shading/whiskers/tails/accessories and expression variants (`hurt`, `ko`, `happy` via token overlays/eye rows). 48px foot-anchored sprites, adjusted labels/HP/portrait scales. Environment background painter with 5 distinct skies/biomes/parallax layers; terrain canvas renderer now material-aware and supports partial region repaint for pixel-accurate carves/collapses; animated water/lava; destructible props and hazards drawn from state.
- **Scene:** playback processes timed carve ops, collapses, prop destruction, explosions with per-weapon styles (fire, implosion, huge cannon, cluster), vortex pull visuals, drill tunnels, projectile sprites for all new kinds, trails, mine/cloud/fire hazards (from schema + local playback previews), cosmetic deterministic death ragdolls, live-cat tumbling, grapple rope from state, environment weather/embers, refined particles/debris/shake/flash.
- **UI:** 16-weapon compact tray (2 rows, icons, ammo, lock badge + unlock round, hotkeys for first 10, click + `[`/`]` cycling), selected weapon detail line with category/description, fuse chip + `R` for Tuna Tin, round counter + next unlock hint, round/unlock banner, hazard summary, environment name; lobby environment selector (5 + random) and map preview canvas; updated menu/character modal for new sprites; new SFX.
- **Input:** `R` fuse cycle, `[`/`]` weapon cycle, existing keys; grapple locks controls while active; local aim/power/target sync unchanged.

## 3. Technical risks & mitigations

| Risk | Mitigation |
| --- | --- |
| Simulation explosion complexity / perf | Only up to ~10 props + few hazards; BFS collapse only over collapsible pixels after terrain change; carve limited to bounding boxes; carts tracks unchanged. Cap chain depth/explosion count (e.g., max 64 chain blasts) to avoid loops. |
| Determinism drift from materials/roughness/rolling | All carve/collapse/prop/mine logic lives in shared deterministic functions with seeded PRNG; clients never simulate gameplay, only replay authoritative tracks/events; tests compare repeated outcomes and carve replay equality. |
| Reconnect terrain mismatch (materials, bridge collapse, fire melts) | Single `CarveOp` representation (with pen/rough) + `CollapseRun` list; server histories include all; client rebuilds from seed → applies carves → applies collapse runs; hazard fire deltas sent via `terrainUpdate`. |
| Mines/hazards triggered outside shots | Generic `resolveWorldBlast` + pending outcome kind `world` reuses playback pipeline; same-turn resume with timer compensation. |
| Grapple authority | Server executes shared `stepGrappleCat` in tick and syncs schema positions + anchor fields; client only draws rope; actions rejected while grapple active. |
| 15-weapon HUD clutter | Icon-first 2-row tray, detail line + tooltips, locked badges, hotkeys for first 10 + cycling; world remains framed above bottom HUD. |
| Spawn/collision conflicts with caves/bridges/floating terrain | Generator records `mainSurface`; spawn finder validates footprint collision (skips spots blocked by overhead structures) and waterline; tests over many seeds × 5 envs × 2–4 teams. |
| Schema field limits / bandwidth | RoomState stays well under 63 fields; props/hazards are small arrays; terrain still never sent as bitmap. |
| Existing tests/E2E breaking | Keep V1 APIs/semantics where possible (`resolveShot` params/outcome fields additive, `WEAPON_IDS` order changed → update ammo index tests, environment ids updated); add regression tests; run baseline suite + browser checks after each milestone. |

## 4. Milestones

1. **Audit & plan** — complete (this document + baseline checks).
2. **Shared engine V2** — complete: constants/types/weapons/progression/materials/terrain/envs/props/collapse/physics/simulation/schema/protocol + 58 shared tests.
3. **Server V2** — complete: room integration for progression, unlock/fuse/grapple validation, props/hazards/chain/collapse/terrain updates, world blasts, reconnect sync + 9 integration tests.
4. **Client V2 visuals** — complete: new cat sprites & animations, environment backgrounds, material terrain renderer, props/hazards/vortex/ragdoll/rope rendering, playback for new events.
5. **Client V2 UI/audio** — complete: 16-weapon tray/locks/round/fuse/hazard HUD, lobby env preview, unlock banners, new SFX, controls.
6. **Verification & polish** — complete: typecheck, 67 tests, production build, E2E smoke, browser verification of all 5 environments and all 16 weapons with zero console/page errors, docs and screenshots updated. (Verification remains a repeatable checklist for future changes.)
