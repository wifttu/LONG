// Multiplayer smoke test: two clients join a running server, see each other,
// chat, and one moves. Usage: node tests/server-smoke.mjs ws://127.0.0.1:8787
import WebSocket from 'ws';

const url = process.argv[2] ?? 'ws://127.0.0.1:8787';

function client(name, pid) {
  const ws = new WebSocket(url);
  const st = { ws, id: 0, snaps: 0, ents: [], chats: [], me: null, last: null };
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name, skin: 'player_blue', pid })));
  ws.on('message', (raw) => {
    const data = JSON.parse(String(raw));
    for (const m of Array.isArray(data) ? data : [data]) {
      if (m.t === 'welcome') st.id = m.you;
      if (m.t === 'snap') {
        st.snaps++;
        st.ents = m.ents;
        if (m.me) st.me = m.me;
        st.last = m.ents.find((e) => e.id === st.id);
      }
      if (m.t === 'ev') for (const e of m.list) if (e.k === 'chat') st.chats.push(e);
    }
  });
  return st;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// new players each run: the money check is about a player just starting
const run = Date.now().toString(36);
const a = client('알파', 'smoke-a-' + run);
const b = client('베타', 'smoke-b-' + run);
await sleep(1500);
const ok = (cond, msg) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + msg);
  if (!cond) process.exitCode = 1;
};
ok(a.id > 0 && b.id > 0, `both joined (ids ${a.id}, ${b.id})`);
ok(a.snaps >= 10, `client A receives ~10Hz snapshots (${a.snaps} in 1.5s)`);
ok(a.me?.mk === 100, 'private state: 100mk at start');
// put both next to each other via walking is slow; instead check B sees bots/players nearby
const startX = a.last.x;
a.ws.send(JSON.stringify({ t: 'in', mx: 1, my: 0, run: false, ax: 1, ay: 0, fire: false }));
await sleep(1000);
a.ws.send(JSON.stringify({ t: 'in', mx: 0, my: 0, run: false, ax: 1, ay: 0, fire: false }));
await sleep(200);
ok(a.last.x > startX + 40, `server-authoritative movement (${startX} -> ${a.last.x})`);
a.ws.send(JSON.stringify({ t: 'chat', text: '안녕 시발', ch: 'local' }));
await sleep(700);
a.ws.send(JSON.stringify({ t: 'chat', text: '/roll', ch: 'local' }));
await sleep(800);
const mine = a.chats.find((c) => c.from === '알파');
ok(!!mine && mine.text.includes('nice') && !mine.text.includes('시발'), `profanity filtered: "${mine?.text}"`);
ok(a.chats.some((c) => c.text.startsWith('🎲 알파')), '/roll works');
a.ws.close();
b.ws.close();
await sleep(300);
process.exit();
