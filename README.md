# PAWPOCALYPSE

**Turn-based online multiplayer cat artillery with fully destructible terrain.**

PAWPOCALYPSE is a complete, playable browser game for 2–4 friends: every player commands a team of three ridiculous pixel-art cats on a pixel-mask battlefield that is permanently destroyed by rockets, yarn bombs, hairballs, laser pointers and catnip airstrikes. Built with **Phaser 4**, **TypeScript**, **Vite**, **Node.js** and **Colyseus 0.18** — an authoritative server, real WebSocket rooms, private 4-character room codes, invite links and reconnection. All art and audio are generated procedurally and originally in code.

![PAWPOCALYPSE main menu](docs/screenshots/menu.png)

## Highlights

- **2–4 player online free-for-all** with private rooms: create a room, share the code or invite link, pick cats, ready up, host starts.
- **Server-authoritative simulation**: the Colyseus server validates every action, owns turn order, wind, movement, shot physics, damage, terrain destruction and win conditions.
- **Real destructible terrain**: a 1280×720 pixel mask generated deterministically from `(seed, theme)`. Explosions carve actual collision geometry, cats fall into craters, projectiles fly through tunnels. Clients regenerate the same terrain from the seed and replay carve operations — no bitmaps are streamed.
- **5 original weapons**: Purr-Zooka, Yarn Bomb (bouncing fuse grenade), Hairball Cluster (splits into 5), Laser Pointer (pinpoint hitscan-style bolt) and Catnip Strike (targeted 5-bomb airstrike). Limited ammo for the exotic ones.
- **6 original pixel-art cats**: Rusty (angry orange), Chonk (round grey), Void (grumpy black), Marshmallow (innocent white), Ziggy (cool ginger with shades) and Wrinkles (hairless thinker). Pick any three.
- **3 procedural themes**: Clover Hills (grassland), Meowjave Dunes (desert), Frostbite Fjord (snow), each with painted pixel backgrounds, decorations (trees/cacti/pines/rocks/flowers) and animated water.
- **3 terrain profiles**: hills, islands with water gaps, and floating islands. Spawns are validated to never start inside terrain or in water.
- **Reconnection**: unexpected drops auto-retry with a reconnecting overlay; reloading the page resumes the seat using a stored reconnection token and resyncs the full state + terrain carves within 90 s.
- **Rematch & return-to-lobby**, live roster/HP, turn timer with auto-advance, movement fuel, fall damage, drowning, knockback, wind, aim preview and damage popups.
- **Procedural WebAudio**: weapon launches, layered explosions, bounces, splashes, hurt/turn meows, victory/defeat jingles and a looping chiptune track, with SFX/music sliders in Settings.
- **Deployable**: single Node service can serve both the built client and the WebSocket backend; or host the static frontend and Node backend separately. Health endpoint, CORS/origin allowlist, `.env.example`, `Dockerfile`, `render.yaml` and `DEPLOYMENT.md` included.

![Battle screenshot](docs/screenshots/battle-desert.png)
![Lobby screenshot](docs/screenshots/lobby.png)
![Catnip strike](docs/screenshots/catnip-strike.png)
![Character selection](docs/screenshots/characters.png)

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
- No database, accounts, or paid service required.

Once deployed, share the game URL with friends: one player creates a room and sends the invite link; up to three others open it and join. HTTPS/WSS is automatic on the hosting platforms.

## Controls

| Input | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | Walk left/right (limited walking fuel per turn) |
| `Space` | Jump |
| Mouse over battlefield | Aim angle (or move the Catnip Strike target) |
| `Q` / `E` | Adjust angle by ±2° |
| `W` / `S` or mouse wheel | Adjust power |
| `1`–`5` or click a weapon card | Select weapon |
| `F`, `Enter` or **FIRE!** | Fire |
| **End Turn** | Pass the turn |
| `Esc` | Close an open panel |

The active player's dotted arc is a shared-physics preview; the server computes the real shot when you fire. Everything is rendered from authoritative outcome tracks and state.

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
              Isomorphic TypeScript engine: seeded RNG, themes, cats, weapons, pixel terrain,
              cat physics, deterministic shot resolution, preview, sanitizers, schema, protocol
```

- **Authoritative server.** `PawRoom` owns room phase (`lobby` / `playing` / `resolving` / `gameover`), players, cats, turn timer, wind, movement and shot resolution. Clients send intents (`lobby:*`, `game:*`); invalid, out-of-turn, out-of-ammo, repeated or malformed actions are rejected (with toast feedback where appropriate).
- **Deterministic shots.** On fire, the server runs `resolveShot` in `packages/shared/src/simulation.ts` at a fixed 60 Hz step: projectile integration with wind/gravity, bouncing (terrain-gradient normals), fuses, hairball splitting, Catnip bomb scheduling, pixel collision, radial damage/knockback, terrain carving, cat knockback/falls/water deaths and recording of tracks/events. It broadcasts one self-contained `ShotOutcome` and applies final cat states after playback time (`durationMs + 350 ms`).
- **Synchronized terrain.** Map = `generateTerrain(seed, theme)` (same code on both sides) + ordered list of circular carve ops. The client paints the mask to a CanvasTexture, replays explosion carves during playback, and on reconnect receives `terrainSync` with all carves to rebuild identically.
- **Schema v5 state.** `packages/shared/src/schema.ts` defines the synchronizable state with the builder API; state patches at 20 Hz. Ephemeral shot FX travel as messages.
- **Client rendering.** `BattleScene` displays framed world (camera zoom 0.78), themed background, terrain, animated water, cat sprites with labels/HP/active arrow, aim indicator, shared-physics trajectory preview, projectile sprites, explosion blasts, pixel particle bursts, popups, camera shake and playback of cat knockback/fall tracks. DOM overlays (using container-query units) handle menu, lobby, HUD, game-over, settings and character selection.
- **Reconnection.** Server holds dropped seats with `allowReconnection(client, 90)`; SDK auto-retries; page reloads reconnect with `client.reconnect(token)` using a `sessionStorage` token and `?room=CODE` URL. Lobby or match state, terrain and turn timer restore.

More detail: [GAME_DESIGN.md](GAME_DESIGN.md) · [AGENTS.md](AGENTS.md) (contributor/agent rules) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [DEPLOYMENT.md](DEPLOYMENT.md).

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

- `npm test` — 41 tests across 5 files: engine unit tests (terrain/spawns, cat physics, all weapons & shot resolution, rules/schema) and 8 real-server integration tests using actual `@colyseus/sdk` clients (room codes, lobby validation, 4-player cap, full turn, invalid action rejection, identical shot outcomes, reconnect + terrain sync, timer auto-advance, rematch/back-to-lobby, malformed payloads).
- `npm run test:e2e` — real Chromium two-client UI smoke test described above; verified against both dev (`5173`) and the production single-service build (`2567`).
- `npm run typecheck` and `npm run build` pass for all workspaces.

## Known limitations

- **No accounts, profiles, or persistent stats** — rooms and reconnection tokens live in server memory; a server restart ends active matches.
- **Single server instance** — matchmaking/presence use the in-memory driver; scaling horizontally would need a Redis driver/presence and sticky sessions.
- **Desktop-first** — keyboard + mouse controls; no touch controls yet (layout is responsive, but gameplay requires a keyboard/mouse).
- **Private rooms only** — no public room browser; codes are 4 characters (about 1M combinations) and rooms are unlisted, intended for sharing with friends rather than adversarial matchmaking.
- **Five weapons, three themes, three terrain profiles** — data-driven systems are ready for more.
- **Reconnection window is 90 s**; after that a dropped team is removed (and eliminated in a running match).
- **Sound and visuals are procedural** — no custom recorded audio or hand-authored sprite sheets; all pixel art is drawn from original grids/shapes in code.
- The client preview is an approximation (terrain only, no cats); the server outcome is authoritative.
- If a player leaves/forfeits, they are removed from the scoreboard; the last team standing wins (mutual elimination with 0 teams alive is a draw).

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for milestone status and backlog.
