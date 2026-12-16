# PAWPOCALYPSE — Deployment Guide

PAWPOCALYPSE needs **no database, accounts, or paid services**. A single small Node.js service (or one Node service + one static host) is enough for a group of friends. All game rooms live in server memory for the lifetime of the room.

## Architecture options

### Option A — Single Node service (recommended, simplest)

One HTTPS URL serves the built Phaser client as static files **and** hosts the Colyseus WebSocket endpoint, `/health`, and the room backend.

```
https://pawpocalypse.example.com
  ├─ GET /            -> apps/web/dist/index.html + assets (served by Express static)
  ├─ GET /health      -> {"ok":true,...}
  └─ WS  /            -> Colyseus WebSocket backend (same origin, wss:// automatically)
```

The built client connects to `window.location.origin` when `VITE_SERVER_URL` is not set, so no frontend/backend URL configuration is needed. `Dockerfile` and `render.yaml` in the repo root implement this option.

### Option B — Static frontend + separate Node backend

Best if you want to host the UI on a CDN/static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages, S3...) and run the game server elsewhere (Render, Railway, Fly.io, a VPS...).

```
Browser ── HTTPS ──▶ Static host (apps/web/dist)  ── wss:// ──▶ Node game server (Colyseus)
```

The frontend needs `VITE_SERVER_URL` at **build time** (Vite inlines it), and the server should be restricted to the frontend origin with `ALLOWED_ORIGINS`.

## Environment variables

Copy `.env.example` to `.env` for local use, or set these in your hosting provider's dashboard.

| Variable | Used by | Default | Notes |
| --- | --- | --- | --- |
| `PORT` | Node server | `2567` | Most hosts inject `PORT` automatically. The server listens on it. |
| `NODE_ENV` | Node server | — | Set `production` on hosts. |
| `ALLOWED_ORIGINS` | Node server | empty (allow all) | Comma-separated exact browser origins allowed to join over WebSocket and call HTTP endpoints (also reflected in `Access-Control-Allow-Origin`). Example: `https://pawpocalypse.pages.dev,https://paw.example.com`. Do **not** include a trailing slash. Use `*` or leave empty to allow any origin. |
| `SERVE_WEB` | Node server | `true` | When `true` and `apps/web/dist` is found, the server serves the static game. Set `false` for Option B / a pure backend. |
| `WEB_DIST_PATH` | Node server | auto-detect | Optional absolute/relative path to built web assets if they are not in a standard location. |
| `TURN_SECONDS` | Node server | `45` | Optional turn timer override (1–300). Leave unset in production. |
| `VITE_SERVER_URL` | Web build/dev | dev `<host>:2567`; prod same origin | Colyseus endpoint for the browser SDK. For split hosting set it to your backend URL, e.g. `https://pawpocalypse-server.onrender.com` (no trailing slash). **Rebuild/redeploy the web app after changing it.** |

How the client resolves the server URL (`apps/web/src/net.ts`):
1. `VITE_SERVER_URL` if set at build time.
2. In Vite dev mode: `<protocol>//<current hostname>:2567` (so LAN friends can open `http://<your-ip>:5173`).
3. Otherwise (production build): `window.location.origin` (single-service setup).

## Production build locally

```bash
npm ci
npm run build      # apps/server/dist/index.js (tsup bundle) + apps/web/dist (Vite)
npm start          # Node server on PORT (default 2567), serves web build + WebSockets
# open http://localhost:2567 and verify:
curl http://localhost:2567/health
```

`npm run build` with `VITE_SERVER_URL=https://game-api.example.com npm run build` produces a client wired to a separate backend.

To test the production build with the browser smoke test:

```bash
GAME_URL=http://localhost:2567 npm run test:e2e
```

V3 uses the same single-service/split deployment model and environment variables as V2. No new server-side services, storage, CDN assets or environment variables are required: the 3200×1080 world, camera, minimap and procedural backgrounds are generated client-side and transmitted to clients as part of the existing web bundle. Client and server must be deployed from the same V3 commit because V3 changes simulation/impulse/spawning/scheduler behavior and adds `impact` events; redeploy both together. Verify the production single-service build with typecheck, `npm test` (93 tests), `npm run build`, `/health`, and the e2e smoke test above.

## Option A deployment recipes

### Render (blueprint included)

`render.yaml` at the repository root defines a single Node web service:

- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Health check path: `/health`
- Env: `NODE_ENV=production`, `SERVE_WEB=true`, optionally `ALLOWED_ORIGINS`.

Steps:
1. Push this repository to GitHub/GitLab.
2. In Render: **New → Blueprint**, select the repo, apply `render.yaml` (or create a Web Service manually with the commands above).
3. Wait for the first deploy; open `https://<your-service>.onrender.com`. Render terminates TLS and upgrades WebSockets to `wss://` automatically.
4. Share the URL. Players create a room and send the invite link `https://<your-service>.onrender.com/?room=CODE`.
5. Keep the service at **one instance**. Rooms are in memory; multiple instances would not share room state.

> Free tiers may sleep after inactivity; the first visitor waits for a cold start (refresh/retry once the service is awake). Any paid/free always-on Node host works the same.

### Railway / Fly.io / Heroku-style hosts

- Build: `npm ci && npm run build`
- Start: `npm start`
- Env: `NODE_ENV=production` (optionally `ALLOWED_ORIGINS`, `PORT` is provided by the platform).
- Ensure WebSocket support is enabled (default on Railway/Fly).
- Single instance only (no horizontal scaling without a Redis driver/presence and sticky sessions).

### Docker (any container host / VPS)

```bash
docker build -t pawpocalypse .
docker run -d --name pawpocalypse -p 2567:2567 -e ALLOWED_ORIGINS= pawpocalypse
# Optional split build: docker build --build-arg VITE_SERVER_URL=https://api.example.com -t pawpocalypse .
```

The image builds the server and web, serves both on `PORT` (default 2567), and includes a `HEALTHCHECK` against `/health`. Put it behind a TLS-terminating reverse proxy (Caddy, Nginx, Traefik, or your platform's load balancer) for HTTPS/WSS.

### VPS with systemd + Caddy (sketch)

```bash
# On the server (Node 22+)
git clone <your repo> pawpocalypse && cd pawpocalypse
npm ci && npm run build
sudo tee /etc/systemd/system/pawpocalypse.service >/dev/null <<'EOF'
[Unit]
Description=PAWPOCALYPSE
After=network.target

[Service]
WorkingDirectory=/opt/pawpocalypse
ExecStart=/usr/bin/node apps/server/dist/index.js
Environment=NODE_ENV=production
Environment=PORT=2567
Environment=ALLOWED_ORIGINS=https://paw.example.com
Restart=always

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now pawpocalypse
```

Caddy (`/etc/caddy/Caddyfile`) gives automatic HTTPS + WebSocket proxying:

```
paw.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:2567
}
```

Nginx equivalent (note the WebSocket upgrade headers):

```nginx
server {
    listen 443 ssl http2;
    server_name paw.example.com;
    # ssl_certificate ...; ssl_certificate_key ...;
    location / {
        proxy_pass http://127.0.0.1:2567;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 300s;
    }
}
```

Because the frontend is served from the same origin, the WebSocket client automatically uses `wss://` over HTTPS.

## Option B deployment — static frontend + Node backend

### 1. Deploy the backend

Use Option A's platform steps but with:
- `SERVE_WEB=false` (no static files served)
- `ALLOWED_ORIGINS=https://<your-frontend-origin>` (e.g. `https://pawpocalypse.pages.dev`). You can list several origins or use `*` temporarily for testing.
- Record its public HTTPS URL, e.g. `https://pawpocalypse-server.onrender.com`.
- Verify `https://<backend>/health`.

### 2. Build and deploy the frontend

On Netlify / Vercel / Cloudflare Pages:

| Setting | Value |
| --- | --- |
| Root directory | repository root |
| Build command | `npm ci && npm run build` |
| Output / publish directory | `apps/web/dist` |
| Environment variable | `VITE_SERVER_URL=https://<your-backend-url>` |

Then add the resulting static site origin (e.g. `https://pawpocalypse.pages.dev`) to the backend's `ALLOWED_ORIGINS` and redeploy/restart the backend if it was started with a different value.

Notes:
- Vite inlines `VITE_SERVER_URL` at build time. Changing the backend URL requires a frontend rebuild.
- GitHub Pages project sites live under a sub-path (e.g. `https://user.github.io/repo/`). The invite-link builder preserves the current pathname (`origin + pathname + ?room=CODE`), but Vite's `base` may need to be set to `/<repo>/` for assets to load. Cloudflare Pages/Netlify/Vercel at a domain root need no change.
- The Colyseus SDK switches `https://` endpoints to secure WebSockets automatically. Mixed content (HTTPS page → `http://` backend) is blocked by browsers — always use HTTPS on both sides.
- Static file fallback: only the root page is needed; `?room=CODE` is a query string on `/` and works with any static host.

## Inviting friends & verifying a deployment

1. Open the deployed URL and enter a nickname.
2. Click **Create Private Game**. The lobby shows a 4-character room code and buttons **Copy Code** / **Copy Invite Link**.
3. Send the invite link (or code) to 1–3 friends. Each opens it, enters a nickname, clicks **Join Room**, picks cats/team colour/team name, and clicks **Ready Up**.
4. The host picks an environment (or Random; the lobby shows a live map preview) and clicks **Start Match** once everyone is ready.
5. Play; use **Rematch** for a fresh map with the same players or **Return to Lobby**.

Health check: `GET https://<backend>/health` should return HTTP 200 with `{"ok":true,"service":"pawpocalypse",...}`.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Menu loads but "Could not reach the game server" | Split hosting without `VITE_SERVER_URL` set at build time, wrong URL, backend sleeping/crashed, or mixed content (HTTPS page → HTTP backend). Check browser devtools Network/WS and the backend logs. |
| "This server is not accepting connections from this website" / connection closes on join | `ALLOWED_ORIGINS` is set and does not exactly match the browser origin (scheme + host + optional port, no trailing slash). Update env and restart, or set `*`/empty for testing. |
| "Room not found" | Expired room (rooms auto-dispose when empty), typo in the code, server restarted, or requests hit different instances. Use a single instance for the in-memory driver. |
| "That match is already in progress" | New players cannot join a running match. Use **Return to Lobby** (host) or finish the match / create a new room. If a player is reconnecting, their old token resumes their seat instead. |
| WebSocket fails behind Nginx | Add `proxy_http_version 1.1`, `Upgrade`, `Connection "upgrade"` headers and raise `proxy_read_timeout`. Caddy handles this automatically. |
| Free host cold starts | First request takes ~30–60 s while the service wakes; reload once it is up. |
| Assets 404 on GitHub Pages sub-path | Set `base` in `apps/web/vite.config.ts` to your repository path and rebuild. |
| Game works locally but friends cannot connect over LAN dev | Use the Vite `Network` URL shown in the terminal, ensure port 2567 is reachable, leave `ALLOWED_ORIGINS` empty in dev, and allow Node through the OS firewall. |
| Turn timer seems wrong | Unset `TURN_SECONDS` in production (defaults to 45 s). |

## Operational notes & limits

- **State/rooms are in memory.** Restarting the server ends active rooms. Reconnection tokens and held seats only last 90 seconds and only on the same process.
- **Single instance** is required for the default in-memory driver/presence. Horizontal scaling would require `RedisDriver` + `RedisPresence` and WebSocket affinity; not needed for private friend matches.
- **Room capacity**: 4 players; 3 cats each. Rooms auto-dispose when the last client leaves. Codes are 4 characters from a 32-symbol alphabet (no `0/O/1/I`), registered via Presence and freed on dispose. They are private/unlisted, not password-protected.
- **Security posture**: no user accounts by design; all gameplay actions are validated server-side (including weapon unlocks, ammo, fuse, grapple and round progression); names/team names/inputs sanitized; message rate limited (120/s); no HTML injection (DOM built with textContent); origin allowlist optional. Use HTTPS in production.
- **Cost**: no database, no object storage, no third-party APIs, no paid assets. A single free/cheap Node web service is sufficient. Bandwidth is small: 20 Hz state patches of a few hundred bytes plus one-shot shot outcome messages (typically a few KB).
