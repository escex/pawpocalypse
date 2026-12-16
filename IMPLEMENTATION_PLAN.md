# PAWPOCALYPSE — Implementation Plan & Status

This plan was executed milestone by milestone. All six V1 milestones are implemented and verified in this repository, followed by the V2 upgrade (see "V2 upgrade — complete" below and `V2_PLAN.md`) and the V3 dynamic-battlefield overhaul (see "V3 upgrade — complete" below and `V3_PLAN.md`). Last verified for V3: typecheck, build, 93 Vitest tests (82 engine + 11 real-server integration), the two-browser e2e smoke test against dev and the single-service production build, and Playwright browser checks covering all five environments, 2/3/4-player individual-cat rotation and up-next HUD, minimap rendering/click-pan, wheel zoom, right-drag pan, camera reset, and far-shot camera follow/zoom/return with zero console/page errors. The V1/V2 sections below are kept as a historical record; current rules/stats/architecture live in `GAME_DESIGN.md` and `README.md`.

## Milestone 1 — Project foundation ✅

- npm workspaces monorepo: `apps/web`, `apps/server`, `packages/shared`.
- TypeScript 5.9 strict configs, Vite 8 for the web app, tsup for the server bundle, Vitest 5 at the root.
- Colyseus 0.18 installed and used with the current API (Schema v5 `schema()/t` builder, `@colyseus/sdk` `Client`, `defineServer`/`defineRoom`, `setTimestep`, `allowReconnection`, `setMatchmaking`).
- Phaser 4.3 wired with a canvas + DOM overlay architecture; Press Start 2P font bundled locally (OFL); no external runtime assets.
- `.env.example`, `.gitignore`, `Dockerfile`, `.dockerignore`, `render.yaml`.
- Docs: `README.md`, `GAME_DESIGN.md`, `AGENTS.md`, `DEPLOYMENT.md`, this plan.
- Health endpoint `/health`, configurable CORS/origin allowlist, optional static serving of the web build.

## Milestone 2 — Playable game core ✅

- **Shared deterministic engine** (`packages/shared`):
  - `TerrainGrid` pixel mask (1280×720), seeded generator with `hills`, `islands` and `floating` profiles, three themes, deterministic decorations, carve ops, spawn-cluster search with slope/collision/water checks.
  - Cat physics: pixel AABB collision, walking, slope step-up/step-down, walls, jumping, gravity, landing resolution, fall damage, drowning, support loss when terrain is destroyed, knockback sliding.
  - Five data-driven weapons: Purr-Zooka, Yarn Bomb, Hairball Cluster, Laser Pointer, Catnip Strike, with ammo, fuse, bounce normals, splitting, airstrike scheduling, wind, explosion falloff, knockback, radial damage, death tracking.
  - `resolveShot`: fixed 60 Hz deterministic simulation producing cat motion tracks, projectile tracks, explosions, hits, bounces, splashes, splits, carves and final cat states; duration estimate for playback.
  - `previewTrajectory`: terrain-only shared preview for the aiming UI.
  - Pure rules/sanitizers/turn/winner helpers + Colyseus schema + protocol contracts.
- **Web client**: Phaser `BattleScene` renders themed procedural backgrounds, pixel terrain canvas, animated water, cat sprites with labels/HP/active arrow, aim indicator, dotted preview, projectiles, explosion blasts, pixel particles, damage popups, camera shake, cat track playback, graves, and the framed 16:9 camera. DOM HUD with timer, wind, roster, active cat panel, weapon cards, power/angle controls, FIRE/End Turn, turn banner and resolving indicator.
- **Server**: authoritative `PawRoom` tick loop for movement/turn timer + `resolveShot` on fire; `finishResolution` applies final cats/stats/winner/turn advance after playback.
- Tests: terrain/spawn determination, destruction, sprites, weapons, physics, shot resolution, rules/schema.

## Milestone 3 — Online multiplayer ✅

- Private Colyseus rooms with unique 4-character room codes, max 4 clients, `joinById` room codes + `?room=CODE` invite links, `private` + `unlisted` matchmaking flags.
- Lobby state sync: nicknames, team names, unique team colours, 3-cat loadouts, ready flags, host theme choice, start gating with explanatory toasts.
- Full match state in synchronized Schema v5 state; ephemeral shot outcomes via `shot` message; `terrainSync`, `turnStart`, `matchStart`, `gameOver`, `catEvent`, `toast` messages.
- Client SDK wrapper with callbacks, auto-reconnect status handling and manual reconnect token storage; reconnecting overlay; terrain re-sync on reconnect.
- Integration tests with two real SDK clients: identical shot outcome on both, turn ownership enforcement, repeated fire rejection, movement, skip, reconnect + terrain sync, timeout auto-advance, malformed payloads, full/private room rejection, 4-player cap.
- Real browser verification: two and three Chromium clients joined, played turns, reconnected by reload and finished matches with zero console/page errors.

## Milestone 4 — Complete gameplay ✅

- Teams of three cats with individual HP/alive/name/skin/position/facing; 3-cat switcher on the HUD; selected cat survival handling.
- All five weapons with limited ammo where appropriate, auto-fallback to Purr-Zooka when special ammo is spent, ammo tracked per team and reset on rematch/new match.
- All three terrain themes selectable by the host (or random); profile variety.
- Win condition (≤ 1 living team), draw handling, post-game scoreboard (surviving cats, kills, damage), rematch with new seed/theme, return-to-lobby reset, leave/forfeit handling that continues or ends matches correctly.
- Reconnection window 90 s with full state snapshot + terrain sync; explicit terrain request fallback.
- Tests cover game over, rematch, return-to-lobby, timer timeout, partial team leave, reconnect.

## Milestone 5 — Polish ✅

- Six original pixel-art cats with distinct silhouettes/palettes/accessories (sunglasses, blush, hairless wrinkles, grumpy brows, fat body) and idle/walk/hurt/death reactions; team-coloured collars and tombstones.
- Procedural pixel backgrounds and decorations per theme; depth-shaded terrain with speckles and strata; animated pixel water; framed viewport so HUD never covers the waterline.
- Weapon/projectile pixel icons and catnip reticle/drop-column preview; HP bars, staggered labels, active arrow and pulsing ring.
- Procedural WebAudio sound effects and chiptune loop; Settings volume sliders and screen-shake toggle persisted locally.
- Character Selection modal with slot assignment and roster previews; responsive CSS layout with container-query HUD scaling; menu invite/reconnect flows; toasts and confirmation dialogs.
- Balance pass: 45 s turns, 6 s walk fuel, rocket speed 300–640, blast radii 32–66, fall damage, power curve, weapon ammo; wind range ±10.
- Verified at 1280×720, 1366×768 and 1440×900; no browser errors across the full flow.

## Milestone 6 — Deployment ✅

- Single-service mode: built server serves `apps/web/dist` and WebSockets on one port; production build verified locally via `npm run build && npm start` on port 2567/2568 and exercised with the browser smoke test.
- Split mode documented: static frontend (`VITE_SERVER_URL`) + Node backend (`SERVE_WEB=false`, `ALLOWED_ORIGINS`).
- `Dockerfile`, `render.yaml`, `.env.example`, health check, `.env` loading, static path auto-detection.
- `DEPLOYMENT.md`: Render blueprint steps, Railway/Fly/Docker/VPS reverse-proxy notes, Netlify/Vercel/Cloudflare Pages frontend instructions, HTTPS/WSS, CORS/origin configuration, friend invite flow, troubleshooting, operational limits and cost notes.

## V2 upgrade — complete ✅

Detailed audit/decisions: `V2_PLAN.md`. Summary of what shipped:

- **Shared engine V2:** materials (soft dirt, dense earth, rock, ice, wood, metal) with resistance/flammability and penetration/roughness carving; collapsible structures (`collapseUnsupported`/`CollapseRun`); 5 environments with distinct geology, caves, bridges, floats, cone/arch, quantized kitchen terraces, props and validated spawns; props + chain reactions; persistent mines/clouds/fire and fire terrain melt; 16 data-driven weapons with unlock rounds and Tuna Tin fuse config; directional jump/air control/coyote/buffer/ice slide/grapple raycast+pull; `resolveWorldBlast`; self-contained `ShotOutcome` with collapses, prop/hazard/ragdoll/vortex events.
- **Server V2:** authoritative progression round (`roundAdvance`), unlock/fuse validation, Yarn Grapple pull in tick (keeps turn, blocks actions), synced props/hazards/grapple/fuse, mine world-blast playback with same-turn resume, fire melt `terrainUpdate`, collapse/carve reconnect history, updated schema/protocol and integration tests (round unlocks, fuse clamp, grapple, reconnect sync).
- **Client V2:** 24×24 cat art with outlines/whiskers/expressions and ragdolls; five environment backgrounds/weather/water-lava; material-aware terrain canvas with region repaint; props/hazards/vortex/grapple rope/playback rendering; 16-weapon 2-row arsenal with lock badges, round/next-unlock HUD, unlock banner, selected weapon detail/category, fuse chip + `R`, `[`/`]` cycling, hazard summary, environment name; lobby environment picker + live generated map preview; updated SFX and controls/settings.
- **Verification:** typecheck, 67 Vitest tests, production build, two-browser E2E smoke test, and Playwright browser checks with zero console/page errors for all 5 environments (lobby previews + in-game), lock/unlock progression, fuse cycling, weapon cycling, all 16 weapons firing/playback, mine/cloud/fire hazard summaries, and Yarn Grapple.

## V3 upgrade — complete ✅

Detailed audit/decisions: `V3_PLAN.md`. Summary of what shipped:

- **World vs. viewport:** logical world expanded to **3200×1080** (`WATER_Y=1000`); Phaser viewport stays **1280×720** as a camera window. All world textures/canvases/graphics use world dimensions; previews/aim/minimap use world coordinates. Lobby map preview uses true 3200:1080 aspect.
- **Shared V3 engine:** new pure modules `camera.ts` (bounds clamping, quantized zoom 0.45–1.35, dead-zone follow, smooth exponential moves, action framing, minimap/viewport conversions), `turnScheduler.ts` (fixed individual-cat cycle Cat 1s → Cat 2s → Cat 3s, upcoming/alive/round-complete helpers) and `impulse.ts` (per-weapon `{mult, lift}` profiles, steeper radial falloff, vertical lift, obstruction reduction, velocity cap). `physics.ts` adds wall-slam/hard-landing impact events and capped damage; `simulation.ts` uses the new impulse model and emits impact hits. Shared tests: 82 across 7 files.
- **Maps & spawning V3:** `generateMap` rewritten around composable deterministic components for the large world: mountains/peaks/valleys/chasms, 2 tunnels, cave pockets + vertical shaft, collapsible bridges, raised tower/bank platforms, floating islands/shelves, quantized kitchen terraces and environment landmarks. `computeSpawns` now selects every cat individually via deterministic topology-validated candidates (slope, footprint, stable non-collapsible footing, open-sky clearance, water/edge clearance), spread across map thirds and elevations with snake-draft team assignment; props avoid spawn clearances.
- **Server V3:** individual spawn placement; fixed per-cat activation scheduler (independent of progression, dead cats/eliminated teams skipped, reconnect restores scheduled cat); cat switching rejected; round progression via participant snapshot + acted refs advancing unlocks only after a full surviving-cat cycle; impact `catEvent` broadcasts; expanded schema/protocol usage unchanged externally; `v:3` metadata. Server integration tests: 11 (incl. individual spawn distribution, full-cycle unlocks, 3/4-player rotation/eliminated-team skipping, reconnect, grapple).
- **Client V3:** `BattleScene` dynamic local camera (dead-zone follow, smooth transitions, playback action framing of projectiles/explosions/airborne cats, dynamic zoom, bounds clamp, wheel zoom unless Shift, right/middle-drag pan, minimap focus, `C`/button reset) and smaller cat visuals (~0.78) with unchanged 16×24 hitbox. V3 background painter at world dimensions with landmarks, clouds/weather, resized waves/terrain canvases. HUD adds round/turn display, active cat number/name, UP NEXT schedule, display-only line-up, minimap canvas + **C CENTER**; cat switcher removed. Impact FX, dust/hurt/popups and exaggerated ragdolls added.
- **Verification:** `npm run typecheck`, `npm test` (93 tests), `npm run build`, two-browser e2e on dev and production single-service, plus Playwright checks (zero console/page errors) for all 5 environments, minimap rendering/click-pan, wheel zoom, right-drag pan, reset, far-shot projectile camera follow/zoom/return and 2-/4-player rotation/up-next HUD.
- **Deferred:** optional Chaos Mode (gusts/supply drops) was not shipped; core V3 systems are complete.

## How to run / verify

```bash
npm install
npm run dev                 # http://localhost:5173 + server 2567
npm run typecheck
npm test                    # 93 tests (82 engine + 11 server integration)
npm run build               # dist bundles
npm start                   # http://localhost:2567 single-service production build
npm run test:e2e            # against http://localhost:5173 (or GAME_URL=...)
```

## Remaining issues / known limitations (backlog)

- No accounts, leaderboards, or persistent stats; rooms live in memory and are lost on server restart.
- Single in-memory instance only; no Redis driver/presence or multi-instance sticky-session setup.
- No touch/mobile controls; the layout scales but input is keyboard + mouse. V3 camera controls rely on mouse wheel, right/middle-drag and minimap clicks; `C`/button reset plus the minimap are still usable on touch-less setups.
- Optional V3 Chaos Mode (wind gusts, supply drops, rising water) is not implemented; the core V3 dynamic systems (large maps, per-client camera/minimap, individual spawning and cat rotation, stronger impulse/impact physics) are complete.
- V3 camera is strictly local/visual; map generation and very large projectile arcs can require manual panning/zooming to inspect distant areas, and the client shot preview remains terrain-only.
- No public matchmaking/room browser; private rooms only (4-char codes are privacy by obscurity, not passwords).
- No bots/single-player practice or hot-seat mode; online multiplayer is required to play.
- Client shot preview follows terrain and the selected weapon/fuse, but ignores cats, props, hazards and some RNG spread (it is a planning aid; authoritative result comes from the server).
- Disconnected players' turns wait for the normal 45 s timer before auto-skip; a disconnected active player can stall for up to 45 s per turn until they reconnect or their seat expires (90 s).
- Leavers are removed from the state, so the post-game scoreboard only shows players still in the room.
- Spectator mode, in-game chat/emotes, save/replay and custom user audio/art are not implemented.
- Bundle size warning: Phaser 4 makes the single JS bundle ~1.9 MB (~520 KB gzip); acceptable for a game but could be code-split.
- Reconnection relies on `sessionStorage`; opening a room link in a new tab without the token joins as a new player while the match is running (rejected) or in the lobby (new seat).
