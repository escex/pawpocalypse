# AGENTS.md — PAWPOCALYPSE persistent instructions

This file is for future coding agents (and humans) working in this repository. Read it before changing code.

## What this project is

PAWPOCALYPSE is a complete, deployable, browser-based online multiplayer turn-based artillery game (Worms-inspired, fully original assets and code). It is **not** a mockup: the Colyseus server is authoritative, terrain is a real pixel mask that mutates, and the Phaser 4 client renders server outcomes.

- **Stack:** Phaser 4.3 · TypeScript 5.9 · Vite 8 · Node.js 22+ (dev on 24) · Colyseus 0.18 (`@colyseus/sdk`, Schema v5 builder API) · Vitest 5 · npm workspaces.
- **Docs:** `README.md` (quick start), `GAME_DESIGN.md` (rules, stats, architecture), `IMPLEMENTATION_PLAN.md` (milestones/status), `DEPLOYMENT.md` (hosting).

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
  src/main.ts             App controller: screens, lobby/HUD DOM rendering, local input/aim, terrain sync, Phaser lifecycle
  src/net.ts              Colyseus SDK wrapper (create/join/reconnect/leave, message fan-out, sessionStorage token)
  src/audio.ts            Procedural WebAudio SFX + chiptune music loop
  src/settings.ts         localStorage preferences + sessionStorage reconnection token
  src/style.css           Pixel-retro styling (cqw units scale the HUD with the 16:9 stage)
  src/game/BattleScene.ts Phaser scene: terrain/background/water/cats/projectiles/explosions/playback/preview
  src/game/session.ts     Bridge interface implemented by App and consumed by BattleScene
  src/art/*               Procedural pixel art: cat grids, weapon/projectile textures, terrain/background painting
apps/server/              Colyseus 0.18 authoritative server
  src/index.ts            Loads .env files, starts server on PORT
  src/server.ts           defineServer: room definition, /health, CORS, optional static serving of apps/web/dist
  src/rooms/PawRoom.ts    All room lifecycle, validation, turn state, tick loop, shot resolution/playback scheduling
  test/room.test.ts       Real-SDK integration tests against an ephemeral server
packages/shared/          Isomorphic deterministic engine + contracts
  src/constants.ts        World size, timers, physics/movement constants, team colours
  src/rng.ts              Seeded PRNG, value noise, hashing, clamp/lerp
  src/types.ts            Shared plain TypeScript types (ShotOutcome, tracks, events, SimCat...)
  src/themes.ts           Theme palettes
  src/cats.ts             6 cat pixel grids + palettes + names (rendered by client art code)
  src/weapons.ts          Data-driven weapon definitions, ammo, speed curve
  src/terrain.ts          Pixel-mask TerrainGrid, deterministic map generation, carve, spawns, decorations
  src/physics.ts          Cat hitbox collision, walking/slopes/jump, gravity, landing, fall damage, drowning
  src/simulation.ts       Deterministic shot resolution (projectiles, explosions, splits, wind, tracks) + preview
  src/rules.ts            Sanitizers, turn/winner helpers, host assignment
  src/schema.ts           Colyseus Schema v5 state definitions (shared types with the client)
  src/protocol.ts         MSG names + payload interfaces
  tests/                  Vitest engine tests (terrain, physics, simulation/weapons, rules/schema)
scripts/e2e-smoke.mjs     Playwright-core two-browser smoke test
Dockerfile / render.yaml  Deployment helpers
```

## Architecture rules (do not break these)

1. **The server is authoritative.** Never let a client mutate HP, positions, terrain, turn ownership, inventories, wind, or timers. Clients send intent messages (`lobby:*`, `game:*`); `PawRoom` validates and applies. Add new actions as messages in `protocol.ts` + handlers in `PawRoom.ts`.
2. **Shared deterministic engine.** All rules/physics/mapgen/simulation live in `packages/shared` and are imported by both server and client. `packages/shared` must stay free of DOM, Node, and Phaser APIs (it may import `@colyseus/schema` only in `schema.ts`).
3. **Terrain consistency:** terrain is regenerated from `(seed, theme)` and updated only with deterministic `CarveOp`s. Never send terrain bitmaps. If you change generation or carving, check server, client terrain canvas, spawn tests, and reconnect sync. The client mutates its local `TerrainGrid` copy with the same `carveCircle` when playing back explosions.
4. **Shot outcome playback:** the server runs `resolveShot` once at fire time (mutating the authoritative terrain), broadcasts a `ShotOutcome` record, and applies `finalCats` after `durationMs + RESOLVE_GRACE_MS`. Clients animate tracks/events from the outcome and keep playback position overrides until the state phase leaves `resolving`. Keep `ShotOutcome` self-contained and serializable.
5. **Schemas:** use the Schema v5 builder API (`schema({...}, "Name")` + `t.*` + `SchemaType`), not decorators. Fields are synced to clients; adding fields is safe if they have defaults. `ammo` uses `int16` because infinite ammo is `-1`. Keep each schema under 63 fields.
6. **Turn ownership & phase guards:** `lobby` / `playing` / `resolving` / `gameover`. Fire/skip/aim/move/jump/select cat require `playing` and the active session; `shot` uses `resolving` and schedules `finishResolution`. Clear timers on `resetToLobby`, `endGame`, `onDispose`.
7. **Client rendering vs. logic:** the Phaser scene only renders. Weapon preview uses shared `previewTrajectory` from the same terrain/aim state. DOM HUD is driven by `RoomState` plus local optimistic aim for the active client; non-active clients show the active player's synced aim.
8. **Input sanitization:** every lobby/game payload passes through helpers in `rules.ts` (`sanitizeName`, `sanitizeSkins`, `sanitizeAngle`, `sanitizePower`, ...). Never inject player-supplied strings with `innerHTML`; the client builds DOM with `textContent`/`createElement`.
9. **No external art/audio assets.** Everything is procedural canvas/WebAudio. The only bundled asset is the OFL-licensed Press Start 2P font (`apps/web/public/fonts`) and a hand-written SVG favicon. Keep it that way unless the user explicitly asks for replaceable assets.
10. **Camera framing:** the Phaser world is 1280×720 but framed with camera zoom 0.78 centered at (620, 423) so the DOM bottom HUD never hides the waterline. Preview/aim math must use world coordinates (Phaser `pointer.worldX/worldY`) and shared logic (`getMuzzle`, `getWeapon`).

## Adding or changing a weapon

1. Add the id to `WeaponId` in `types.ts` and extend `WEAPONS` in `weapons.ts` (behaviour fields have neutral defaults through the `weapon()` helper).
2. Add projectile kind/art in `types.ts` (`ProjectileKind`), `simulation.ts` (`makeMainProjectile`, `stepProjectile`, explosion/split logic), shared test in `packages/shared/tests/simulation.test.ts`.
3. Add client texture key/art in `apps/web/src/art/textures.ts` (`PROJECTILE_ART`, `projectileTextureKey`, `drawWeaponIcon`) and label in `WEAPON_SHORT` in `main.ts`.
4. `WEAPON_IDS` / `INITIAL_AMMO` are derived from `WEAPON_LIST` order; ammo arrays are positional. Keep existing order stable to avoid migrating saved nothing (state is per-match).
5. Remember `handleFire`/`applyAimFields` use `weaponIndex` into `player.ammo`.

## Testing expectations

- Engine changes: add/adjust tests in `packages/shared/tests/`. Keep tests deterministic (no real timers except physics stepping loops).
- Server/protocol changes: extend `apps/server/test/room.test.ts` using real `@colyseus/sdk` clients. Reset `process.env.TURN_SECONDS` carefully (tests set `'1'` briefly for timeout tests, then restore `'30'`).
- Client changes: `npm run typecheck` and `npm run build` must pass; run the e2e smoke test when possible. For visual checks, the app can be driven with Playwright-core + installed Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`).
- Don't add fake features/buttons/placeholder players. If something isn't implemented, leave it out of the UI or document it as a limitation.

## Known limitations / backlog

See the bottom of `IMPLEMENTATION_PLAN.md`. Highlights: no accounts/persistence, single in-memory server instance (no Redis scaling), desktop-first (no touch controls), rooms are not listed publicly, only the five initial weapons, 4-character room codes rely on room privacy rather than passwords, reconnection window is 90 s.
