import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { defineServer, defineRoom } from 'colyseus';
import { PawRoom } from './rooms/PawRoom';
import { corsOriginFor } from './config';
import { ROOM_NAME } from '@pawpocalypse/shared';

/** Locates the built web client so a single Node service can host both the game and its WebSocket backend. */
function findWebDist(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.WEB_DIST_PATH,
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(here, '../../web/dist'),
    path.resolve(here, '../../../web/dist'),
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
    } catch {
      // keep looking
    }
  }
  return null;
}

export function createPawServer() {
  const webDist = process.env.SERVE_WEB === 'false' ? null : findWebDist();
  return defineServer({
    rooms: {
      [ROOM_NAME]: defineRoom(PawRoom),
    },
    greet: process.env.NODE_ENV !== 'test',
    express: (app) => {
      app.use((req, res, next) => {
        const origin = corsOriginFor(req.headers.origin);
        if (origin) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
        next();
      });
      app.get('/health', (_req, res) => {
        res.json({
          ok: true,
          service: 'pawpocalypse',
          status: 'ok',
          uptimeSeconds: Math.round(process.uptime()),
          timestamp: new Date().toISOString(),
        });
      });
      if (webDist) {
        app.use(
          express.static(webDist, {
            index: 'index.html',
            maxAge: '1h',
            setHeaders: (res, filePath) => {
              if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
            },
          }),
        );
      } else {
        app.get('/', (_req, res) => {
          res.json({
            name: 'PAWPOCALYPSE',
            message: 'Multiplayer server is running. Connect with the Colyseus SDK to room "pawpocalypse".',
          });
        });
      }
    },
  });
}
