# AGENTS.md — PAWPOCALYPSE persistent instructions

This file is for future coding agents (and humans) working in this repository. Read it before changing code.

## What this project is

PAWPOCALYPSE is a complete, deployable, browser-based online multiplayer turn-based artillery game (Worms-inspired, fully original assets and code). It is **not** a mockup: the Colyseus server is authoritative, terrain is a real pixel mask that mutates, and the Phaser 4 client renders server outcomes on a **3200×1080 V3 battlefield** through a per-client dynamic camera with minimap.

- **Stack:** Phaser 4.3 · TypeScript 5.9 · Vite 8 · Node.js 22+ (dev on 24) · Colyseus 0.18 (`@colyseus/sdk`, Schema v5 builder API) · Vitest 5 · npm workspaces.
- **Docs:** `README.md` (quick start), `GAME_DESIGN.md` (rules, stats, architecture), `IMPLEMENTATION_PLAN.md` (milestones/status), `V3_PLAN.md` (V3 audit/decisions), `V2_PLAN.md` (V2 audit/decisions), `DEPLOYMENT.md` (hosting).

## Commands (run from repo root)

```bash
npm install            # install all workspace dependencies
npm run dev            # server (http://localhost:2567) + Vite web (http://localhost:5173)
npm run build          # builds apps/server/dist (tsup) and apps/web/dist (Vite)
npm start              # runs built server; serves apps/web/dist if present on PORT (default 2567)
npm test               # vitest: shared engine + server integration tests
npm run typecheck      # tsc --noEmit in all workspaces
npm run test:e2e       # optional: real Chromium two-client smoke test (needs a running game URL + Chrome)
```

- `npm run dev` needs both processes; stop with Ctrl+C.
- For e2e: start `npm run dev` (or `npm run build && npm start`), then `GAME_URL=http://localhost:5173 npm run test:e2e`. Chrome path defaults to macOS Google Chrome; override with `CHROME_PATH`.
- `TURN_SECONDS` env var overrides the 45 s turn timer (used by server tests; keep default in production).
- After changes always run: `npm run typecheck`, `npm test`, `npm run build`. Run the e2e smoke test when touching client UI/networking/rendering.

## Repository map

```
apps/web/                 Phaser 4 client + DOM UI (Vite)
  index.html              All screens/modals markup (menu, lobby, HUD, gameover, settings, characters)
  src/main.ts             App controller: screens, lobby/HUD DOM rendering (round/active cat/up-next/lineup), minimap canvas, env preview, local input/aim/fuse, camera reset, terrain sync, Phaser lifecycle
  src/net.ts              Colyseus SDK wrapper (create/join/reconnect/leave, message fan-out incl. roundAdvance/terrainUpdate, sessionStorage token)
  src/audio.ts            Procedural WebAudio SFX (all weapons + props/hazards/collapse/roundUp) + chiptune music loop
  src/settings.ts         localStorage preferences + sessionStorage reconnection token
  src/style.css           Pixel-retro styling (cqw units scale the HUD with the 16:9 stage)
  src/game/BattleScene.ts Phaser scene: local dynamic camera (follow/action framing/zoom/pan/reset), env background/weather/water-lava, material terrain repaint, scaled cats/impact FX/ragdolls/props/hazards/vortex/rope/projectiles/playback/preview
  src/game/session.ts     Bridge interface implemented by App and consumed by BattleScene (AimPreviewData includes fuse)
  src/art/*               Procedural pixel art: 24×24 cat grids + expressions, 16 weapon icons, projectile/prop textures, material terrain painting, 5-environment 3200×1080 backgrounds + landmarks
apps/server/              Colyseus 0.18 authoritative server
  src/index.ts            Loads .env files, starts server on PORT
  src/server.ts           defineServer: room definition, /health, CORS, optional static serving of apps/web/dist
  src/rooms/PawRoom.ts    All room lifecycle, validation, progression/unlocks, fuse, grapple, props/hazards, tick loop, terrain deltas, shot resolution/playback scheduling
  test/room.test.ts       Real-SDK integration tests against an ephemeral server
packages/shared/          Isomorphic deterministic engine + contracts
  src/constants.ts        World 3200×1080 / viewport 1280×720, WATER_Y=1000, timers, physics/movement constants (jump/air/ice/grapple/velocity cap/impact), hazards, team colours
  src/camera.ts           Pure camera math: bounds clamp, zoom quantization, dead-zone follow, smoothing, action framing, minimap/viewport conversions
  src/turnScheduler.ts    Fixed individual-cat activation cycle helpers + upcoming/alive/round-complete queries
  src/impulse.ts          Per-weapon blast/direct impulse profiles, radial/lift/obstruction/falloff math, velocity cap
  src/rng.ts              Seeded PRNG, value noise, hashing, clamp/lerp
  src/types.ts            Shared plain TypeScript types (ShotOutcome, CarveOp, CollapseRun, props/hazards, ragdolls, vortexes, SimCat...)
  src/materials.ts        Material ids/defs (soft dirt, dense earth, rock, ice, wood, metal) + resistance/flammability
  src/themes.ts           5 EnvironmentId palettes, material palettes, weather/hazard metadata, legacy theme aliases
  src/cats.ts             6 cat 24×24 grids + palettes + names (rendered by client art code)
  src/weapons.ts          16 data-driven weapon definitions, ammo, unlockRound schedule, fuse helpers, speed curve
  src/props.ts            Destructible prop definitions/generation, hazard defs, blast specs for mines/props
  src/terrain.ts          Material-aware TerrainGrid, 5-environment 3200×1080 multi-level map generation (mountains/chasms/caves/tunnels/shafts/bridges/platforms/floats), penetration/roughness carve, collapse runs, individual open-sky spawn selection/distribution, decorations
  src/physics.ts          Cat hitbox collision, slopes, directional jump/air control/ice slide, gravity, landing, fall damage, impact wall/landing damage, velocity cap, drowning, grapple raycast/step
  src/simulation.ts       Deterministic shot/world-blast resolution (all weapon behaviors, V3 impulse/impacts, props/chains/mines, hazards, collapses, ragdolls, vortexes) + preview
  src/rules.ts            Sanitizers (incl. fuse/theme choice), turn/winner helpers, host assignment
  src/schema.ts           Colyseus Schema v5 state definitions (RoomState, PlayerState, CatState, PropState, HazardState)
  src/protocol.ts         MSG names + payload interfaces (roundAdvance, terrainUpdate, extended shot/terrainSync)
  tests/                  Vitest engine tests (terrain/spawns, physics, simulation/weapons/props, camera, turnScheduler, impulse, rules/schema)
scripts/e2e-smoke.mjs     Playwright-core two-browser smoke test
Dockerfile / render.yaml  Deployment helpers
```

## Architecture rules (do not break these)

1. **The server is authoritative.** Never let a client mutate HP, positions, terrain, turn ownership, inventories, wind, or timers. Clients send intent messages (`lobby:*`, `game:*`); `PawRoom` validates and applies. Add new actions as messages in `protocol.ts` + handlers in `PawRoom.ts`.
2. **Shared deterministic engine.** All rules/physics/mapgen/simulation live in `packages/shared` and are imported by both server and client. `packages/shared` must stay free of DOM, Node, and Phaser APIs (it may import `@colyseus/schema` only in `schema.ts`).
3. **Terrain consistency:** terrain is regenerated from `(seed, environment)` and updated only with deterministic `CarveOp`s (including optional penetration/roughness/t) and `CollapseRun`s. Never send terrain bitmaps. Fire hazards use deterministic carve ops and broadcast `terrainUpdate`; reconnect history includes all carves and collapses. If you change generation, materials, carving or collapse, check server, client terrain canvas/region repaint, spawn tests and reconnect sync. The client mutates its local `TerrainGrid` copy with the same shared `carveCircle`/`applyCollapseRuns` during playback and live updates.
4. **Shot outcome playback:** the server runs `resolveShot` once at fire time (mutating the authoritative terrain), broadcasts a `ShotOutcome` record, and applies final cats/props/hazards after `durationMs + RESOLVE_GRACE_MS`. Clients animate tracks, carves, collapses, explosions, hits, prop/hazard events, ragdolls and vortexes, and keep playback position overrides until the state phase leaves `resolving`. World blasts (triggered mines) reuse `resolveWorldBlast` and the `shot` playback pipeline. Keep `ShotOutcome` self-contained and serializable.
5. **Schemas:** use the Schema v5 builder API (`schema({...}, "Name")` + `t.*` + `SchemaType`), not decorators. Fields are synced to clients; adding fields is safe if they have defaults. `ammo` uses `int16` because infinite ammo is `-1`. Keep each schema under 63 fields. V2 state includes `progressionRound`, `previewSeed`/`previewTheme`, `grappleCatRef/anchorX/anchorY`, `props`, `hazards`, and `PlayerState.fuse`.
6. **Turn ownership & phase guards (V3 individual-cat scheduler):** `lobby` / `playing` / `resolving` / `gameover`. The server schedules a fixed cycle: Cat 1s of teams in stable join order, then Cat 2s, then Cat 3s, skipping dead cats/eliminated teams; `activePlayerId`/`activeCatIndex` identify the scheduled cat and reconnect restores it. `handleSelectCat` is intentionally rejected. Fire/skip/aim/move/jump require `playing`, the active session, an unlocked weapon with ammo, and no active grapple pull; `shot` uses `resolving` and schedules `finishResolution`. Progression/unlock messages are server-authoritative and separate from the activation cycle: snapshot `roundParticipants` alive at round start, increment `progressionRound` only after all participants acted/died/left (then new snapshot + `roundAdvance`). `round` is the match counter while `progressionRound` is the arsenal unlock round. Clear timers on `resetToLobby`, `endGame`, `onDispose`.
7. **Client rendering vs. logic:** the Phaser scene only renders. Weapon preview uses shared `previewTrajectory` from the same terrain/aim state (including fuse). DOM HUD is driven by `RoomState` plus local optimistic aim/fuse for the active client; non-active clients show the active player's synced aim/weapons/fuse. Weapon buttons show lock badges for `unlockRound > progressionRound`; `R` and the fuse chip cycle fuse, `[`/`]` cycle unlocked non-empty weapons. HUD shows active cat, up-next schedule (derived from synced players/scheduler helpers), and line-up as display-only.
8. **Input sanitization:** every lobby/game payload passes through helpers in `rules.ts` (`sanitizeName`, `sanitizeSkins`, `sanitizeAngle`, `sanitizePower`, ...). Never inject player-supplied strings with `innerHTML`; the client builds DOM with `textContent`/`createElement`.
9. **No external art/audio assets.** Everything is procedural canvas/WebAudio. The only bundled asset is the OFL-licensed Press Start 2P font (`apps/web/public/fonts`) and a hand-written SVG favicon. Keep it that way unless the user explicitly asks for replaceable assets.
10. **Camera & world/view separation (V3):** the logical world is 3200×1080 (`WATER_Y=1000`), the Phaser viewport is 1280×720, and all world textures/canvases/graphics use world dimensions. `BattleScene` owns a **local-only** dynamic camera using `packages/shared/src/camera.ts` (dead-zone follow, smooth transitions, action framing during playback, wheel zoom unless Shift is held, right/middle-drag pan, minimap focus, `C`/button reset, bounds clamping). Camera state must never be synced to the server or affect authoritative gameplay. Preview/aim math must use world coordinates (Phaser `pointer.worldX/worldY`) and shared logic (`getMuzzle`, `getWeapon`). Cat visuals scale ~0.78 while the 16×24 gameplay hitbox stays unchanged.
11. **V3 combat/physics:** explosion knockback comes from `impulse.ts` per-weapon `{mult, lift}` profiles with steeper impulse falloff, additive radial+vertical lift, terrain obstruction reduction and `CAT_MAX_SPEED` cap; damage falloff stays separate. `physics.ts` emits wall-slam/hard-landing impact events with capped damage (`IMPACT_WALL_SPEED`, `IMPACT_LAND_SPEED`, `IMPACT_DAMAGE_MAX`), and both simulation outcomes (`HitEvent.kind='impact'`) and server broadcasts (`CatEventMessage.kind='impact'`) must reach client FX. Map generation keeps constructed bridges/platforms anchored at start (`collapseUnsupported` empty).
12. **V3 spawning:** every cat spawns individually via deterministic topology-validated selection (`computeSpawns`): unique, separated, stable non-collapsible footing, open-sky clearance, slope/footprint valid, spread across map thirds/elevations and snake-drafted per team; props avoid spawn clearance. Update terrain/spawn tests whenever generation changes.

## Adding or changing a weapon

1. Add the id to `WeaponId` in `types.ts` and extend `WEAPON_LIST` in `weapons.ts` (behaviour fields have neutral defaults through the `weapon()` helper). Set `unlockRound` there — it is the single source of truth for progression; `shortName` is the HUD label.
2. Add projectile kind/art in `types.ts` (`ProjectileKind`), `simulation.ts` (`makeMainProjectile`, `stepProjectile`, explosion/split/special logic), and an `IMPULSE_PROFILES` entry in `impulse.ts` (stronger/vertical profiles for heavier explosives); add shared tests in `packages/shared/tests/simulation.test.ts` / `impulse.test.ts`.
3. Add client texture key/art in `apps/web/src/art/textures.ts` (`PROJECTILE_ART`, `projectileTextureKey`, `drawWeaponIcon`), SFX in `apps/web/src/audio.ts` (`SHOOT_SOUNDS`/`shoot`).
4. `WEAPON_IDS` / `INITIAL_AMMO` / `WEAPON_LIST` order drives hotkeys (`1`–`0` first ten), ammo arrays and cycle order. Keep existing order stable unless you also update tests and UI assumptions; state is per-match.
5. Remember `handleFire`/`applyAimFields` use `weaponIndex` into `player.ammo`, validate `isWeaponUnlocked(id, state.progressionRound)`, and clamp fuse with `clampFuseFor`. Fuse-adjustable weapons need `fuseConfig`; the client shows the fuse chip from that config.
6. If a weapon creates new terrain/prop/hazard/vortex/ragdoll events, make sure they are included in `ShotOutcome`, applied by `PawRoom.finishResolution` histories/schema, and rendered by `BattleScene` playback.

## Testing expectations

- Engine changes: add/adjust tests in `packages/shared/tests/` (currently 82 engine tests across 7 files: terrain/spawns, physics, simulation/weapons/props, camera, turnScheduler, impulse, rules/schema). Keep tests deterministic (no real timers except physics stepping loops).
- Server/protocol changes: extend `apps/server/test/room.test.ts` using real `@colyseus/sdk` clients (currently 11 integration tests incl. individual spawns, 3/4-player cat rotation & eliminated-team skipping, full-cycle round unlocks, fuse clamp, Yarn Grapple, reconnect sync). Reset `process.env.TURN_SECONDS` carefully (tests set `'1'` briefly for timeout tests, then restore `'30'`); keep long timers generous for the 3200×1080 world.
- Client changes: `npm run typecheck` and `npm run build` must pass; run the e2e smoke test when possible. For visual checks, the app can be driven with Playwright-core + installed Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`).
- Don't add fake features/buttons/placeholder players. If something isn't implemented, leave it out of the UI or document it as a limitation.

## Known limitations / backlog

See the bottom of `IMPLEMENTATION_PLAN.md`. Highlights: no accounts/persistence, single in-memory server instance (no Redis scaling), desktop-first (no touch controls; V3 camera uses mouse wheel/right-drag/minimap), rooms are not listed publicly, 4-character room codes rely on room privacy rather than passwords, reconnection window is 90 s, client preview is an approximation that ignores cats/props/hazards/RNG spread, no bots/hot-seat/chat/spectators/replay saving, and optional V3 Chaos Mode (gusts/supply drops) was deliberately deferred.
