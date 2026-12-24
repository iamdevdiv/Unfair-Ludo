import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { LudoRoom, codeToRoom, flushAllRooms, trustedSaves } from './room';
import { loadRooms } from './persist';
import { login, rigEnabled, signedIn } from './auth';
import { limitRooms } from './limits';

const PORT = Number(process.env.PORT ?? 2567);
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../client/dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  const cors = { 'Access-Control-Allow-Origin': '*' };
  const m = url.pathname.match(/^\/api\/room\/([A-Za-z]{4})$/);
  if (m) {
    const code = m[1].toUpperCase();
    const roomId = codeToRoom.get(code);
    let body: any = null;
    if (roomId) {
      const rooms = await matchMaker.query({ roomId });
      const r = rooms[0];
      if (r) body = { roomId, clients: r.clients, maxClients: r.maxClients };
    }
    res.writeHead(body ? 200 : 404, { ...cors, 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body ?? { error: 'not_found' }));
    return;
  }
  // /rig: pick a player in a room and set the message that replaces whatever they type in the chat. Needs the password.
  const rg = url.pathname.match(/^\/api\/rig\/(login|[A-Za-z]{4})$/);
  if (rg) {
    const headers = { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization' };
    const json = (status: number, body: unknown) => { res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...headers, 'Access-Control-Allow-Methods': 'GET, POST' }); res.end(); return; }
    if (!rigEnabled()) return json(503, { error: 'off' });
    const isLogin = rg[1] === 'login';
    if (!isLogin && !signedIn(req)) return json(401, { error: 'signed_out' });
    let b: { password?: unknown; playerId?: unknown; text?: unknown; rickroll?: unknown } = {};
    if (req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 2048) return json(413, { error: 'too_big' }); }
      try { b = JSON.parse(raw); } catch { return json(400, { error: 'bad_json' }); }
      if (!b || typeof b !== 'object') return json(400, { error: 'bad_json' });
    }
    if (isLogin) {
      if (req.method !== 'POST') return json(405, { error: 'post_only' });
      const result = login(req, b.password);
      return json('token' in result ? 200 : result.error === 'wrong' ? 401 : 429, result);
    }
    const roomId = codeToRoom.get(rg[1].toUpperCase());
    const room = roomId ? (matchMaker.getLocalRoomById(roomId) as LudoRoom | undefined) : undefined;
    if (!room) return json(404, { error: 'not_found' });
    if (req.method === 'POST') {
      if (typeof b.rickroll === 'boolean') room.rickroll = b.rickroll;
      else {
        const { playerId } = b;
        if (typeof playerId !== 'string' || !room.lobby.some((p) => p.id === playerId)) return json(404, { error: 'no_player' });
        const text = (typeof b.text === 'string' ? b.text : '').trim().slice(0, 200);
        if (text) room.rigged.set(playerId, text); else room.rigged.delete(playerId);
      }
    }
    return json(200, { rickroll: room.rickroll, players: room.lobby.map((p) => ({ id: p.id, name: p.name, rig: room.rigged.get(p.id) ?? '' })) });
  }
  if (!fs.existsSync(dist)) { res.writeHead(404); res.end('client not built (run npm run build, or use npm run dev)'); return; }
  let file = path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  const hashed = file.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

const httpServer = http.createServer((req, res) => {
  // a malformed address or body gets an error back instead of leaving the request hanging
  handle(req, res).catch(() => {
    if (res.headersSent) return res.destroy();
    res.writeHead(400);
    res.end('bad request');
  });
});

const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer, maxPayload: 16 * 1024 }),
  // Colyseus's own shutdown closes every room cleanly, which would end the games. We save them and just stop: players reconnect and carry on.
  gracefullyShutdown: false,
});
gameServer.define('ludo', LudoRoom);
limitRooms();

let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  try { flushAllRooms(); } catch (e) { console.error('could not save rooms on exit', e); }
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('SIGUSR2', () => stop(0));
process.on('uncaughtException', (e) => { console.error(e); stop(1); });

gameServer.listen(PORT, '0.0.0.0').then(async () => {
  console.log(`Unfair Ludo server on :${PORT}`);
  // bring back the games that were running when the server last stopped
  let n = 0;
  for (const saved of loadRooms()) {
    trustedSaves.add(saved);
    try { await matchMaker.createRoom('ludo', { restore: saved }); n++; } catch (e) { console.error('could not restore room', saved.code, e); }
  }
  if (n) console.log(`Restored ${n} room${n === 1 ? '' : 's'}`);
});
