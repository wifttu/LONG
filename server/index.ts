// Dedicated server: runs the shared simulation, talks WebSocket to clients
// and serves the built web client from dist/ on the same port.
//
//   npm run build && npm run server
//   PORT=8787 CONFIG=server/Game.ini npm run server

import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_CONFIG, parseIni } from '../src/shared/config';
import { SNAPSHOT_EVERY, TICK_DT, TICK_RATE } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import type { ClientMsg } from '../src/shared/sim/types';
import type { WorldSave } from '../src/shared/sim/world';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const PORT = Number(process.env.PORT ?? 8787);
const CONFIG_PATH = resolve(root, process.env.CONFIG ?? 'server/Game.ini');
const DATA_DIR = resolve(root, process.env.DATA_DIR ?? 'server/data');
const SAVE_PATH = join(DATA_DIR, 'world.json');
const DIST = resolve(root, 'dist');

const cfg = existsSync(CONFIG_PATH) ? parseIni(readFileSync(CONFIG_PATH, 'utf8')) : { ...DEFAULT_CONFIG };
mkdirSync(DATA_DIR, { recursive: true });
let save: WorldSave | undefined;
if (existsSync(SAVE_PATH)) {
  try {
    save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
    console.log('[world] loaded save from', SAVE_PATH);
  } catch (e) {
    console.error('[world] could not read save, starting fresh', e);
  }
}
const world = createWorld(cfg, save);
console.log(`[world] "${cfg.ServerName}" PVP=${cfg.PVP} MaxPlayers=${cfg.MaxPlayers} bots=${cfg.Bots}`);

function persist() {
  const tmp = SAVE_PATH + '.tmp';
  writeFileSync(tmp, JSON.stringify(world.serialize()));
  renameSync(tmp, SAVE_PATH);
  if (cfg.SaveBackups) {
    const day = new Date().toISOString().slice(0, 10);
    const bak = join(DATA_DIR, `world-${day}.json`);
    if (!existsSync(bak)) copyFileSync(SAVE_PATH, bak);
  }
}

// ---------------------------------------------------------------- static web client
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
};
const http = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/status') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ name: cfg.ServerName, motd: cfg.ServerMOTD, players: world.onlineCount(), max: cfg.MaxPlayers, pvp: cfg.PVP, tag: cfg.ServerTag, password: !!cfg.Password }));
    return;
  }
  let file = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('노르빅 섬 서버 작동 중. 웹 클라이언트를 함께 제공하려면 먼저 "npm run build"를 실행하세요.');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600' });
  createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------- websockets
interface Client {
  ws: WebSocket;
  playerId: number;
  msgs: number;
  window: number;
}
const clients = new Set<Client>();
const wss = new WebSocketServer({ server: http, maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  const client: Client = { ws, playerId: 0, msgs: 0, window: Date.now() };
  const ip = req.socket.remoteAddress;
  ws.on('message', (raw) => {
    // simple flood protection
    const now = Date.now();
    if (now - client.window > 1000) {
      client.window = now;
      client.msgs = 0;
    }
    if (++client.msgs > 80) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!client.playerId) {
      if (msg.t !== 'join') return;
      if (cfg.Password && msg.password !== cfg.Password) {
        ws.send(JSON.stringify({ t: 'error', text: '비밀번호가 틀렸습니다.' }));
        ws.close(4001, '비밀번호가 틀렸습니다.');
        return;
      }
      if (world.onlineCount() >= cfg.MaxPlayers) {
        ws.close(4002, '서버가 가득 찼습니다.');
        return;
      }
      const pid = String(msg.pid ?? '').slice(0, 64);
      if (!pid) return;
      for (const c of clients) if (c.playerId && world.players.get(c.playerId)?.pid === pid) c.ws.close(4003, '다른 곳에서 접속했습니다.');
      // cos: what the player bought in the store (test purchases for now; real
      // purchases will be checked here against the payment receipts)
      const p = world.addPlayer({ name: String(msg.name ?? ''), skin: String(msg.skin ?? ''), pid, cos: msg.cos });
      client.playerId = p.id;
      clients.add(client);
      ws.send(JSON.stringify(world.welcome(p)));
      console.log(`[join] ${p.name} (${ip}) online=${world.onlineCount()}`);
      return;
    }
    if (msg.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', at: (msg as { at: number }).at }));
      return;
    }
    world.handle(client.playerId, msg);
  });
  ws.on('close', () => {
    if (client.playerId) {
      const p = world.players.get(client.playerId);
      world.removePlayer(client.playerId);
      console.log(`[leave] ${p?.name ?? '?'} online=${world.onlineCount()}`);
    }
    clients.delete(client);
  });
  ws.on('error', () => ws.close());
});

// ---------------------------------------------------------------- game loop
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (acc >= TICK_DT) {
    world.step(TICK_DT);
    acc -= TICK_DT;
    if (world.tick % SNAPSHOT_EVERY === 0) {
      for (const c of clients) {
        const p = world.players.get(c.playerId);
        if (!p || c.ws.readyState !== c.ws.OPEN) continue;
        const out: unknown[] = [world.snapshotFor(p)];
        const ev = world.drainEvents(p);
        if (ev.length) out.push({ t: 'ev', list: ev });
        c.ws.send(JSON.stringify(out));
      }
    }
  }
}, 1000 / TICK_RATE);

setInterval(persist, 60_000);
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    console.log('[world] saving before exit…');
    persist();
    process.exit(0);
  });
}

http.listen(PORT, () => console.log(`[server] http + ws on :${PORT}  (open http://<this-computer-ip>:${PORT} on a phone)`));
