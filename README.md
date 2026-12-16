# PAWPOCALYPSE

**Turn-based online multiplayer cat artillery with fully destructible, material-aware terrain.**

PAWPOCALYPSE is a complete, playable browser game for 2–4 friends: every player commands a team of three ridiculous pixel-art cats on a pixel-mask battlefield that is permanently destroyed by rockets, yarn bombs, drills, catnip clouds, napalm, vacuum vortices and the one-shot PAW-CALYPSE CANNON. Built with **Phaser 4**, **TypeScript**, **Vite**, **Node.js** and **Colyseus 0.18** — an authoritative server, real WebSocket rooms, private 4-character room codes, invite links and reconnection. All art and audio are generated procedurally and originally in code.

![PAWPOCALYPSE main menu](docs/screenshots/menu.png)

## Highlights (V2)

- **2–4 player online free-for-all** with private rooms: create a room, share the code or invite link, pick cats, ready up, host starts.
- **Server-authoritative simulation**: the Colyseus server validates every action, owns turn order, wind, movement, shot physics, damage, terrain destruction, hazards, weapon progression and win conditions.
- **16 weapons with round progression**: 4 starter weapons are available immediately; new weapons unlock as the server-tracked arsenal round advances (rounds 2, 3, 4 and 6). Locked cards show a lock badge and unlock round, and a banner celebrates each unlock.
- **5 distinct environments**: CATastrophic Garden, The Junkyard, Arctic Catastrophe, Volcanic Litterbox and Kitchen Warfare. Each has its own biome art, silhouette layers, weather/particles, lava or water hazard, geology and props. The lobby shows a live generated map preview (including the random pick).
- **Material-aware destruction**: soft dirt, dense earth, rock, ice, wood and metal resist carving differently; weapons have penetration and irregular crater profiles. Destructible crates, rocks, explosive barrels and boomcrates can chain-react; bridges and platforms can collapse when support is destroyed.
- **Persistent hazards**: proximity mines triggered by enemy cats, drifting Catnip Clouds, and Napalm fire that lingers for three turns and melts ice/burns wood. Hazard state survives reconnect and is synced through the schema.
- **Movement upgrades**: directional jumps, mid-air control costing fuel, coyote time/jump buffer, slippery ice sliding, and the server-authoritative Yarn Grapple (pulls your cat to a terrain anchor without ending your turn).
- **24×24 pixel-art cats**: six original cats rendered at 2× (48×48 logical) with automatic outlines, whiskers, team collars, tails/accessories and expression variants (`normal`, `hurt`, `ko`, `happy`). Pick any three.
- **Visual playback**: projectile tracks for all weapon kinds, material-accurate crater repaint, collapse dust, chain-reaction explosions, vortex implosion, fire/cloud/mine visuals, cosmetic ragdolls, live-cat tumbling, grapple rope, weather particles, screen flash/shake and per-weapon SFX.
- **Reconnection**: unexpected drops auto-retry with a reconnecting overlay; reloading the page resumes the seat using a stored reconnection token and resyncs state + full terrain history (carves and collapses) within 90 s.
- **Rematch & return-to-lobby**, live roster/HP, turn timer with auto-advance, movement fuel, fall damage, drowning/lava, knockback, wind, aim preview with fuse support, damage popups and hazard summary.
- **Procedural WebAudio**: weapon launch sounds for all 16 weapons, layered explosions, bounces, splashes, collapses, fire/cloud/prop effects, hurt/turn meows, victory/defeat/round-up jingles and a looping chiptune track, with SFX/music sliders in Settings.
- **Deployable**: single Node service can serve both the built client and the WebSocket backend; or host the static frontend and Node backend separately. Health endpoint, CORS/origin allowlist, `.env.example`, `Dockerfile`, `render.yaml` and `DEPLOYMENT.md` included.

![Garden battle](docs/screenshots/battle-garden.png)
![Junkyard battle](docs/screenshots/battle-junkyard.png)
![Arctic battle](docs/screenshots/battle-arctic.png)
![Volcano battle](docs/screenshots/battle-volcano.png)
![Kitchen battle](docs/screenshots/battle-kitchen.png)
![Lobby with map preview](docs/screenshots/lobby.png)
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

Stats and unlock rounds live in `packages/shared/src/weapons.ts`. The arsenal round starts at 1 for every match and increments after every team alive at the start of that round has acted (or been eliminated).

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
| `A` / `D` or `←` / `→` | Walk (limited fuel per turn); steer mid-air; slide on ice |
| `Space` | Jump (hold a direction to leap sideways) |
| Mouse over battlefield | Aim angle (or move the Catnip Strike / Whisker Barrage target) |
| `Q` / `E` | Adjust angle by ±2° |
| `W` / `S` or mouse wheel | Adjust power |
| `1`–`0` or click a weapon card | Select one of the first 10 weapons (locked cards show `LOCK R#`) |
| `[` / `]` | Cycle through unlocked weapons with ammo |
| `R` or the fuse chip | Cycle the Tuna Tin fuse (1.0–4.0 s) |
| `F`, `Enter` or **FIRE!** | Fire |
| **End Turn** | Pass the turn |
| `Esc` | Close an open panel |

The active player's dotted arc is a shared-physics preview; for Tuna Tin it reflects the selected fuse. The server computes the real shot when you fire. Everything is rendered from authoritative outcome tracks, material-aware carve ops, collapse runs and synced state.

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

- **Authoritative server.** `PawRoom` owns room phase (`lobby` / `playing` / `resolving` / `gameover`), players, cats, turn timer, wind, movement, grapple, hazard ticking, round progression and shot resolution. Clients send intents (`lobby:*`, `game:*`); invalid, out-of-turn, locked, out-of-ammo, repeated or malformed actions are rejected (with toast feedback where appropriate).
- **Deterministic shots.** On fire, the server runs `resolveShot` in `packages/shared/src/simulation.ts` at a fixed 60 Hz step: projectile integration with wind/gravity, bouncing, fuses, weapon-specific behaviors (Clawshot pellets, Tuna Tin rolling, Paw-Merang return, Drill burrowing, Catnip/Barrage strikes, Catnip Cloud, Napalm fire, Vacuum Vortex pull, PAW-CALYPSE CANNON), material-aware carving, collapse checks, prop/mine chain reactions, cat knockback/falls/water deaths and recording of tracks/events. It broadcasts one self-contained `ShotOutcome` and applies final cat/prop/hazard states after playback time (`durationMs + 350 ms`).
- **Synchronized terrain.** Map = `generateTerrain(seed, environment)` (same code on both sides) + ordered carve operations (`CarveOp` includes penetration/roughness) + collapse runs. The client paints the material-aware mask to a CanvasTexture, replays explosion carves/collapses during playback, applies live `terrainUpdate` deltas when fire melts terrain, and on reconnect receives `terrainSync` with all carves and collapses to rebuild identically. No terrain bitmaps are streamed.
- **Schema v5 state.** `packages/shared/src/schema.ts` defines the synchronizable state with the builder API; state patches at 20 Hz. Synced fields include progression round, preview seed/theme, props, hazards (mines/clouds/fire), grapple state and player fuse. Ephemeral shot FX and round-unlock banners travel as messages.
- **Client rendering.** `BattleScene` displays the framed world (camera zoom 0.78), environment-specific background/weather, material-aware terrain, animated water or lava, 24×24 cat sprites with expressions/labels/HP/active arrow, aim indicator, shared-physics preview, projectile playback, explosions, particles, props, hazards, vortexes, ragdolls, grapple rope, popups, camera shake and screen flash. DOM overlays (using container-query units) handle menu, lobby with map preview, HUD, game-over, settings and character selection.
- **Reconnection.** Server holds dropped seats with `allowReconnection(client, 90)`; SDK auto-retries; page reloads reconnect with `client.reconnect(token)` using a `sessionStorage` token and `?room=CODE` URL. Lobby or match state, terrain history (including fire deltas and collapses), hazards, props and turn timer restore.

More detail: [GAME_DESIGN.md](GAME_DESIGN.md) · [AGENTS.md](AGENTS.md) (contributor/agent rules) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [V2_PLAN.md](V2_PLAN.md) · [DEPLOYMENT.md](DEPLOYMENT.md).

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

- `npm test` — 67 tests across 5 files: engine unit tests (terrain/materials/collapse/environments/spawns, cat physics including directional jump/air control/ice/grapple, all 16 weapons + props/hazards/chain reactions, rules/progression/schema) and 9 real-server integration tests using actual `@colyseus/sdk` clients (room codes, lobby validation, 4-player cap, full turn, invalid action rejection, identical shot outcomes, reconnect + terrain sync, timer auto-advance, rematch/back-to-lobby, round unlocks/fuse clamping, Yarn Grapple authority, malformed payloads).
- `npm run test:e2e` — real Chromium two-client UI smoke test described above; verified against both dev (`5173`) and the production single-service build (`2567`).
- Additional browser verification for V2 covered all five environment previews and in-game biomes, lock/unlock banners, Tuna Tin fuse cycling, weapon cycling, all 16 weapons firing/resolving, hazard summaries and Yarn Grapple.
- `npm run typecheck` and `npm run build` pass for all workspaces.

## Known limitations

- **No accounts, profiles, or persistent stats** — rooms and reconnection tokens live in server memory; a server restart ends active matches.
- **Single server instance** — matchmaking/presence use the in-memory driver; scaling horizontally would need a Redis driver/presence and sticky sessions.
- **Desktop-first** — keyboard + mouse controls; no touch controls yet (layout is responsive, but gameplay requires a keyboard/mouse).
- **Private rooms only** — no public room browser; codes are 4 characters (about 1M combinations) and rooms are unlisted, intended for sharing with friends rather than adversarial matchmaking.
- **No touch/controller support, bots, hot-seat, chat, spectators or replay saving**; online multiplayer with keyboard/mouse is required.
- **Reconnection window is 90 s**; after that a dropped team is removed (and eliminated in a running match). A disconnected active player can stall their turn until the timer expires.
- **Sound and visuals are procedural** — no custom recorded audio or hand-authored sprite sheets; all pixel art is drawn from original grids/shapes in code.
- **The client preview is a planning aid**: it follows terrain and the selected weapon/fuse, but ignores cats, props, hazards and some random spread; the server outcome is authoritative.
- If a player leaves/forfeits, they are removed from the scoreboard; the last team standing wins (mutual elimination with 0 teams alive is a draw).
- Bundle size warning: Phaser 4 makes the single JS bundle ~1.9 MB (~520 KB gzip); acceptable for a game but could be code-split.

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for milestone status and backlog.
