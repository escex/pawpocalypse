# PAWPOCALYPSE

**Turn-based online multiplayer cat artillery on huge, dynamic, destructible battlefields.**

PAWPOCALYPSE is a complete, playable browser game for 2–4 friends: every player commands a team of three individual pixel-art cats spread across a **3200×1080** world that is permanently reshaped by rockets, yarn bombs, drills, catnip clouds, napalm, vacuum vortices and the one-shot PAW-CALYPSE CANNON. **V3** adds a dynamic per-client camera (follow, zoom, pan, projectile tracking, minimap), individual cat spawning and a fixed per-cat turn rotation, multi-level procedural maps with caves/bridges/floating islands/landmarks, and much stronger explosion physics that launches cats across the map. Built with **Phaser 4**, **TypeScript**, **Vite**, **Node.js** and **Colyseus 0.18** — an authoritative server, real WebSocket rooms, private 4-character room codes, invite links and reconnection. All art and audio are generated procedurally and originally in code.

![PAWPOCALYPSE main menu](docs/screenshots/menu.png)

## Highlights (V3)

- **Large battlefield, separate viewport**: the world is **3200×1080** (waterline y=1000) while the Phaser viewport is a 1280×720 logical camera window. Maps extend far beyond the screen in every direction and are rendered with nearest-neighbour pixel art.
- **Dynamic per-client camera**: smoothly follows the active cat with a dead zone, transitions between active cats, follows projectiles, explosions and airborne cats during playback, zooms out to frame large/distant action and returns to the active cat/zoom when the action resolves. Manual controls: mouse wheel zoom, right/middle-drag pan, minimap click-to-navigate and `C` / **C CENTER** reset. Camera movement is strictly local and never changes authoritative state.
- **Minimap**: compact live canvas showing the full terrain profile (material colours + water/lava), surviving cats in team colours with an active-cat ring, hazards, destructible props and the current camera view rectangle; click it to move the camera.
- **Individual cat spawning**: every cat gets a unique topology-validated, open-sky, stable (non-collapsible) spawn selected across the map's left/middle/right thirds and snaked across teams for fair elevation/region distribution. At least 12 spread locations are used for 4-player games, with deterministic seeding.
- **Individual cat turn rotation**: fixed activation order — every team's Cat 1 acts, then every team's Cat 2, then Cat 3, using stable join order. Dead cats and eliminated teams are skipped automatically, players cannot switch cats, and every surviving cat receives one activation per full round. Weapon unlocks advance only after the full surviving round, and reconnect restores the exact scheduled cat.
- **Stronger, more vertical explosion physics**: weapon-specific impulse profiles, steeper radial falloff, strong upward lift bias, additive existing velocity, terrain obstruction reduction, adjustable direct-hit impulses and a safe speed cap. Rockets/barrels punch hard; cluster weapons give multiple smaller impulses; Vortex and PAW-CALYPSE CANNON launch cats across large sections of the map.
- **Impact reactions & ragdolls**: high-speed wall slams and hard landings deal capped impact damage and trigger dust/burst effects; live cats tumble with squash/stretch during flight and recover on landing; death ragdolls spin, bounce and settle with dust.
- **Multi-level maps + landmarks**: primary terrain masses with 2–4 mountain peaks/valleys, deep chasms, raised tower platforms, cantilevered bank platforms, collapsible bridges, floating islands/shelves, horizontal tunnels, underground cave pockets and vertical shafts, plus larger environment-specific landmarks (giant garden trees/ruin, cranes/ruined towers, ice keeps/spires, lava spires, giant kitchen food) and denser clouds/weather.
- **Scaled characters**: 24×24 cat grids still drive the art, now rendered at a smaller visual scale (~22% smaller) with updated label/HP/arrow/ragdoll offsets so cats feel like small units on a large battlefield while remaining readable.
- **All V2 features preserved**: 2–4 player online private rooms, authoritative server, 16 weapons with round unlocks, fuse, Yarn Grapple, 5 environments, materials/collapse/props/persistent hazards, 24×24 cat art, reconnection, rematch/lobby, procedural WebAudio, single-service deployment.
- **Reconnection**: full state + terrain history (carves, collapses) + active scheduled cat/cat index/round restore within 90 s.

![Garden battle](docs/screenshots/battle-garden.png)
![Junkyard battle](docs/screenshots/battle-junkyard.png)
![Arctic battle](docs/screenshots/battle-arctic.png)
![Volcano battle](docs/screenshots/battle-volcano.png)
![Kitchen battle](docs/screenshots/battle-kitchen.png)
![Lobby with map preview](docs/screenshots/lobby.png)
![4-player battle](docs/screenshots/battle-4p.png)
![Camera following a rocket](docs/screenshots/camera-follow.png)
![Round unlock banner](docs/screenshots/round-unlock.png)
![Weapons and fuse chip](docs/screenshots/weapons.png)
![Character selection](docs/screenshots/characters.png)

## Weapons

| Weapon | Unlock | Ammo | Role |
| --- | --- | --- | --- |
| Purr-Zooka | Round 1 | ∞ | Reliable direct-fire rocket |
| Yarn Bomb | Round 1 | ∞ | Bouncy fused grenade (2.3 s) |
| Laser Pointer | Round 1 | 3 | Pinpoint beam, no arc/wind |
| Clawshot | Round 1 | ∞ | Short-range 5-pellet scatter |
| Tuna Tin | Round 2 | ∞ | Rolling timed tin with adjustable 1–4 s fuse (`R`) |
| Scratch Mine | Round 2 | 2 | Lobs a proximity mine that chains with blasts |
| Paw-Merang | Round 2 | 3 | Returns and slices up to four cats |
| Hairball Cluster | Round 3 | 2 | Splits into five clusterlets |
| Litterbox Drill | Round 3 | 2 | Bores a tunnel through terrain, then detonates |
| Yarn Grapple | Round 3 | 2 | Pulls your cat to a terrain anchor; does not end your turn |
| Catnip Cloud | Round 3 | 2 | Drifting damage cloud lasting two turns |
| Catnip Strike | Round 4 | 1 | Targeted 5-bomb airstrike |
| Whisker Barrage | Round 4 | 1 | Wide 8-bomb zig-zag rain |
| Napalm Tuna | Round 4 | 1 | Burning fire hazard lasting three turns; melts ice and wood |
| Vacuum Vortex | Round 6 | 1 | Implodes and drags cats in before a huge blast |
| PAW-CALYPSE CANNON | Round 6 | 1 | Colossal crater and knockback, once per match |

Stats and unlock rounds live in `packages/shared/src/weapons.ts`. The arsenal round starts at 1 for every match and increments after every surviving cat (as of round start) has completed or skipped its scheduled individual activation, died, or left. Each cat acts in the fixed rotation (all Cat 1s in team order, then Cat 2s, then Cat 3s); the HUD shows the active cat and upcoming scheduled cats.

## Quick start (local)

Requirements: **Node.js 22+** (tested on Node 24) and npm 10+.

```bash
npm install
npm run dev
```

- Web client: <http://localhost:5173>
- Game server / health check: <http://localhost:2567/health>

Open two browser windows (or two computers on your LAN using the Vite "Network" URL), create a private game in one, then join with the room code or invite link in the other. Click **Ready Up** on both and the host clicks **Start Match**.

### Play with a friend locally over LAN

`npm run dev` exposes Vite on your LAN (host `0.0.0.0`) and the server on port 2567. In dev the client connects to `<current-hostname>:2567`, so a friend on the same network can open `http://<your-lan-ip>:5173`. Use **Copy Invite Link** (replace `localhost` with your LAN IP if needed) or just share the 4-character room code. On macOS allow Node incoming connections if prompted.

To expose a dev server to the internet without deploying, any HTTPS tunnel in front of ports 5173/2567 works (e.g. a tunnel forwarding the single production server port is simplest — see below).

### Production build locally

```bash
npm run build        # builds apps/server/dist and apps/web/dist
npm start            # http://localhost:2567 serves the game AND hosts WebSockets + /health
```

Because the built Node server automatically serves `apps/web/dist` when present (`SERVE_WEB=true` default), the built app is reachable on a single port with no env vars.

## Hosting & playing online

See **[DEPLOYMENT.md](DEPLOYMENT.md)** in full. Short version:

- **Option A — single Node service (recommended, free-tier friendly):** deploy the repo to Render/Railway/Fly/a VPS with build `npm ci && npm run build` and start `npm start`. Set `NODE_ENV=production`. The server serves the game and its WebSocket backend from one HTTPS URL. `render.yaml` and `Dockerfile` are included.
- **Option B — static frontend + Node backend:** deploy `apps/web/dist` to Netlify/Vercel/Cloudflare Pages/GitHub Pages built with `VITE_SERVER_URL=https://your-server.example.com`, and deploy the server with `SERVE_WEB=false` and `ALLOWED_ORIGINS=https://your-frontend.example.com`.
- Health check: `GET /health` → `{"ok":true,...}`.
- No database, accounts, or paid service required. V2 needs no new environment variables.

Once deployed, share the game URL with friends: one player creates a room and sends the invite link; up to three others open it and join. HTTPS/WSS is automatic on the hosting platforms.

## Controls

| Input | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Walk the active cat (limited fuel); steer mid-air; slide on ice |
| `Space` | Jump (hold a direction to leap sideways) |
| Mouse over battlefield | Aim angle (or move the Catnip Strike / Whisker Barrage target) |
| `Q` / `E` | Adjust angle by ±2° |
| `W` / `S` (or `Shift` + wheel) | Adjust power |
| `1`–`0` or click a weapon card | Select one of the first 10 weapons (locked cards show `LOCK R#`) |
| `[` / `]` | Cycle through unlocked weapons with ammo |
| `R` or the fuse chip | Cycle the Tuna Tin fuse (1.0–4.0 s) |
| Mouse wheel | Zoom camera (local only) |
| Right/middle mouse drag | Pan camera (local only) |
| Click minimap | Navigate camera to that part of the battlefield |
| `C` or **C CENTER** | Reset camera to the active cat and default zoom |
| `F`, `Enter` or **FIRE!** | Fire |
| **End Turn** | Pass the turn (cat selection is automatic by rotation) |
| `Esc` | Close an open panel |

The active player's dotted arc is a shared-physics preview; for Tuna Tin it reflects the selected fuse. The server computes the real shot when you fire. Everything is rendered from authoritative outcome tracks, material-aware carve ops, collapse runs, impact/knockback tracks and synced state. Camera controls never send gameplay messages.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run Colyseus server (`tsx watch`, port 2567) + Vite dev client (port 5173) |
| `npm run dev:server` / `npm run dev:web` | Run one side only |
| `npm run build` | Production builds: server bundle `apps/server/dist/index.js` + client `apps/web/dist` |
| `npm start` | Run built server on `PORT` (default 2567); serves web build if present |
| `npm test` | Vitest: deterministic engine tests + real-SDK server integration tests |
| `npm run typecheck` | `tsc --noEmit` across all workspaces |
| `npm run test:e2e` | Two-browser Chromium smoke test (needs Chrome + running game URL, see below) |

### Running the end-to-end smoke test

```bash
# Terminal 1
npm run dev                      # or: npm run build && npm start

# Terminal 2 (macOS Chrome default; override CHROME_PATH if needed)
npm run test:e2e
GAME_URL=http://localhost:2567 npm run test:e2e   # when testing the production build

# Linux example
CHROME_PATH=/usr/bin/google-chrome npm run test:e2e
```

The script launches two real browser contexts and verifies: creating a private room, opening an invite link, joining, readying, starting, server-enforced turn ownership, mouse aim + firing, authoritative turn advance, reconnecting via a page reload, forfeiting to trigger game over, and returning to the lobby — failing on any browser error.

## Architecture

```
apps/web      Phaser 4 scene + DOM screens/HUD + procedural art/sound + Colyseus SDK client
apps/server   Colyseus 0.18 authoritative PawRoom, validation, tick loop, HTTP health/static serving
packages/shared
              Isomorphic TypeScript engine: seeded RNG, materials, environments, cats, weapons,
              props/hazards, pixel terrain + collapse, cat physics, deterministic shot resolution,
              preview, sanitizers, schema, protocol
```

- **Authoritative server.** `PawRoom` owns room phase (`lobby` / `playing` / `resolving` / `gameover`), players, cats, individual activation scheduler, turn timer, wind, movement, grapple, hazard ticking, separate progression round tracking and shot resolution. Clients send intents (`lobby:*`, `game:*`); invalid, out-of-turn, locked, out-of-ammo, repeated, cat-switch or malformed actions are rejected (with toast feedback where appropriate).
- **Individual-cat scheduler.** `packages/shared/src/turnScheduler.ts` builds the fixed cycle (Cat 1s across stable team order, Cat 2s, Cat 3s), skips missing/dead cats and wraps deterministically; `PawRoom` marks round participants separately and only advances `progressionRound`/unlocks when every participant acted, died or left. Schema state (`activePlayerId`, `activeCatIndex`, `progressionRound`) restores the exact scheduled cat after reconnect.
- **Deterministic shots.** On fire, the server runs `resolveShot` in `packages/shared/src/simulation.ts` at a fixed 60 Hz step: projectile integration with wind/gravity, bouncing, fuses, weapon-specific behaviors (Clawshot pellets, Tuna Tin rolling, Paw-Merang return, Drill burrowing, Catnip/Barrage strikes, Catnip Cloud, Napalm fire, Vacuum Vortex pull, PAW-CALYPSE CANNON), material-aware carving, collapse checks, prop/mine chain reactions, stronger impulse-based knockback/launches, impact/fall/water deaths and recording of tracks/events. It broadcasts one self-contained `ShotOutcome` and applies final cat/prop/hazard states after playback time (`durationMs + 350 ms`).
- **Explosion physics.** `packages/shared/src/impulse.ts` separates damage falloff from impulse falloff, applies per-weapon `mult`/`lift` profiles, adds upward lift, reduces impulse through terrain cover, adds existing velocity and caps speed at `CAT_MAX_SPEED`. `physics.ts` adds wall-slam and hard-landing impact damage/events, velocity guarding and stable sub-stepped collision.
- **Synchronized terrain.** Map = `generateMap(seed, environment)` (same shared code, 3200×1080, multi-level components) + ordered carve operations (`CarveOp` includes penetration/roughness) + collapse runs + live `terrainUpdate` fire melts. The client paints the material-aware mask to a CanvasTexture, replays carves/collapses during playback and on reconnect rebuilds identically. No terrain bitmaps are streamed.
- **Schema v5 state.** `packages/shared/src/schema.ts` defines the synchronizable state with the builder API; state patches at 20 Hz. Synced fields include progression round, preview seed/theme, props, hazards (mines/clouds/fire), grapple state and player fuse. Ephemeral shot FX and round-unlock banners travel as messages.
- **Client rendering & camera.** `BattleScene` renders the large world through a dynamic 1280×720 camera (`packages/shared/src/camera.ts` math): dead-zone follow, smooth transitions, action framing/projectile tracking, dynamic zoom, bounded clamping, wheel zoom, right/middle-drag pan, minimap focus and reset. Environment backgrounds include scaled landmarks/weather; material terrain canvas, water/lava, scaled 24×24 cats with expressions/labels/HP/active arrow, preview, projectile playback, explosions, props, hazards, vortexes, impact FX, ragdolls, grapple rope, popups, shake and flash. DOM overlays (container-query units) handle menu, lobby with true-aspect map preview, HUD with active cat/round/up-next/minimap, game-over, settings and character selection.
- **Reconnection.** Server holds dropped seats with `allowReconnection(client, 90)`; SDK auto-retries; page reloads reconnect with `client.reconnect(token)` using a `sessionStorage` token and `?room=CODE` URL. Lobby or match state, scheduled cat, progression round, terrain history (including fire deltas/collapses), hazards, props and turn timer restore.

More detail: [GAME_DESIGN.md](GAME_DESIGN.md) · [AGENTS.md](AGENTS.md) (contributor/agent rules) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [V3_PLAN.md](V3_PLAN.md) · [V2_PLAN.md](V2_PLAN.md) · [DEPLOYMENT.md](DEPLOYMENT.md).

## Configuration

Copy `.env.example` to `.env` if you need overrides. Vite reads the repo-root `.env` for `VITE_*` variables; the server loads `.env` from the repo root / `apps/server`.

| Variable | Consumer | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | server | `2567` | HTTP + WebSocket port |
| `ALLOWED_ORIGINS` | server | empty (allow all) | Comma-separated browser origins allowed for WebSocket auth + CORS; set your frontend origin(s) in production |
| `SERVE_WEB` | server | `true` | Serve `apps/web/dist` from the Node server when found |
| `WEB_DIST_PATH` | server | auto-detect | Explicit path to built web assets |
| `TURN_SECONDS` | server | `45` | Optional turn timer override (1–300; used by tests) |
| `VITE_SERVER_URL` | web build/dev | dev: `<host>:2567`; prod: same origin | Colyseus endpoint for split hosting. Baked in at build time. |

## Tests & verification

- `npm test` — 93 tests across 8 files: engine unit tests (terrain/materials/collapse/environments/multi-level maps/individual spawns, cat physics including directional jump/air control/ice/grapple/impacts/velocity caps, all 16 weapons + props/hazards/chains + V3 knockback/vertical launches/chain physics, camera bounds/follow/framing/zoom/minimap math, individual-cat scheduler/round completion, impulse profiles/falloff/obstruction, rules/schema) and 11 real-server integration tests using actual `@colyseus/sdk` clients (room codes, lobby validation, 4-player cap, individual spawn distribution, full turn, invalid action rejection, identical shot outcomes, reconnect + terrain/active-cat sync, timer auto-advance, rematch/back-to-lobby, full-cycle round unlocks/fuse clamping, 4-player and 3-player cat rotation with eliminated-team skipping, Yarn Grapple authority, malformed payloads).
- `npm run test:e2e` — real Chromium two-client UI smoke test described above; verified against both dev (`5173`) and the production single-service build (`2567`).
- Additional V3 browser checks covered all five environment previews and in-game biomes, the dynamic camera (follow, far projectile tracking/zoom, minimap click pan, wheel zoom, right-drag pan, reset), minimap rendering, 2- and 4-player cat rotation/HUD up-next, and zero console/page errors.
- `npm run typecheck` and `npm run build` pass for all workspaces.

## Known limitations

- **No accounts, profiles, or persistent stats** — rooms and reconnection tokens live in server memory; a server restart ends active matches.
- **Single server instance** — matchmaking/presence use the in-memory driver; scaling horizontally would need a Redis driver/presence and sticky sessions.
- **Desktop-first** — keyboard + mouse controls; no touch controls yet (layout is responsive, but gameplay requires a keyboard/mouse).
- **Private rooms only** — no public room browser; codes are 4 characters (about 1M combinations) and rooms are unlisted, intended for sharing with friends rather than adversarial matchmaking.
- **No touch/controller support, bots, hot-seat, chat, spectators or replay saving**; online multiplayer with keyboard/mouse is required.
- **Optional Chaos Mode is not shipped** — the V3 spec listed it as optional after core systems; announced gusts/supply drops/rising water remain a future extension. Core dynamic systems (camera, spawning, individual turns, knockback, multi-level maps) are complete.
- **Reconnection window is 90 s**; after that a dropped team is removed (and eliminated in a running match). A disconnected active player can stall their turn until the timer expires.
- **Sound and visuals are procedural** — no custom recorded audio or hand-authored sprite sheets; all pixel art is drawn from original grids/shapes in code.
- **The client preview is a planning aid**: it follows terrain and the selected weapon/fuse, but ignores cats, props, hazards and some random spread; the server outcome is authoritative.
- **Camera is local-only and desktop-first**: wheel/right-drag/minimap controls require a mouse; the camera never affects gameplay state or server physics.
- If a player leaves/forfeits, they are removed from the scoreboard; the last team standing wins (mutual elimination with 0 teams alive is a draw).
- Bundle size warning: Phaser 4 makes the single JS bundle ~1.9 MB (~522 KB gzip); acceptable for a game but could be code-split.

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for milestone status and backlog.
