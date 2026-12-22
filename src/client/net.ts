// Connections: the local one runs the whole world in the browser (single
// player); the WebSocket one talks to the Node server.

import { DEFAULT_CONFIG, type ServerConfig } from '../shared/config';
import { TICK_DT, TICK_RATE } from '../shared/constants';
import { createWorld } from '../shared/sim';
import type { ClientMsg } from '../shared/sim/types';
import type { World, WorldSave } from '../shared/sim/world';

export type ServerMsg = { t: string; [k: string]: unknown };

export interface Connection {
  send(msg: ClientMsg): void;
  onMessage: (msg: ServerMsg) => void;
  onClose: (reason: string) => void;
  close(): void;
  readonly local: boolean;
}

const SAVE_KEY = 'nordvik-save-v1';
const CFG_KEY = 'nordvik-local-config';

export function loadLocalSave(): { save: WorldSave; cfg: ServerConfig } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const cfgRaw = localStorage.getItem(CFG_KEY);
    if (!raw) return null;
    return { save: JSON.parse(raw), cfg: { ...DEFAULT_CONFIG, ...(cfgRaw ? JSON.parse(cfgRaw) : {}) } };
  } catch {
    return null;
  }
}

export function clearLocalSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(CFG_KEY);
  } catch {
    /* storage unavailable */
  }
}

export class LocalConnection implements Connection {
  readonly local = true;
  world: World;
  playerId = 0;
  timer: ReturnType<typeof setInterval> | null = null;
  onMessage: (msg: ServerMsg) => void = () => {};
  onClose: (reason: string) => void = () => {};
  private acc = 0;
  private last = 0;
  private saveTimer = 0;
  /** the world stands still (the map editor is open over it) */
  paused = false;
  /** nothing is ever saved (a world made to try out the map editor's changes) */
  private readonly noSave: boolean;

  constructor(private cfg: ServerConfig, save?: WorldSave, opts: { noSave?: boolean } = {}) {
    this.world = createWorld(cfg, save);
    this.noSave = !!opts.noSave;
  }

  join(name: string, skin: string, pid: string, cos: string[] = []) {
    const p = this.world.addPlayer({ name, skin, pid, cos }, { admin: true });
    this.playerId = p.id;
    queueMicrotask(() => this.onMessage(this.world.welcome(p) as unknown as ServerMsg));
    this.last = performance.now();
    this.timer = setInterval(() => this.pump(), 1000 / TICK_RATE);
    // also save when the tab is hidden or closed
    document.addEventListener('visibilitychange', this.persistOnHide);
    window.addEventListener('pagehide', this.persist);
  }

  private persistOnHide = () => {
    if (document.visibilityState === 'hidden') this.persist();
  };

  persist = () => {
    if (this.noSave) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.world.serialize()));
      localStorage.setItem(CFG_KEY, JSON.stringify(this.cfg));
    } catch {
      /* storage full or unavailable: the game keeps running */
    }
  };

  private pump() {
    const now = performance.now();
    if (this.paused) {
      this.last = now;
      this.acc = 0;
      return;
    }
    // catch up at most 0.5 s after a stall (e.g. background tab)
    this.acc = Math.min(this.acc + (now - this.last) / 1000, 0.5);
    this.last = now;
    const p = this.world.players.get(this.playerId);
    while (this.acc >= TICK_DT) {
      this.world.step(TICK_DT);
      this.acc -= TICK_DT;
      if (p) {
        const snap = this.world.snapshotFor(p);
        const events = this.world.drainEvents(p);
        // the events are already taken from the world: a screen that throws on the
        // snapshot must not cost them (a lost 'struct' left a placed thing invisible)
        this.deliver(snap as unknown as ServerMsg);
        if (events.length) this.deliver({ t: 'ev', list: events });
      }
    }
    this.saveTimer += 1 / TICK_RATE;
    if (this.saveTimer > 30) {
      this.saveTimer = 0;
      this.persist();
    }
  }

  private deliver(m: ServerMsg) {
    try {
      this.onMessage(m);
    } catch (err) {
      console.error('message handling failed:', m.t, err);
    }
  }

  send(msg: ClientMsg) {
    this.world.handle(this.playerId, msg);
    if (msg.t === 'ping') this.onMessage({ t: 'pong', at: msg.at });
  }

  close() {
    this.persist();
    if (this.timer) clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.persistOnHide);
    window.removeEventListener('pagehide', this.persist);
  }
}

export class WsConnection implements Connection {
  readonly local = false;
  ws: WebSocket;
  onMessage: (msg: ServerMsg) => void = () => {};
  onClose: (reason: string) => void = () => {};
  private queue: ClientMsg[] = [];

  constructor(url: string, join: { name: string; skin: string; pid: string; password?: string; cos?: string[] }) {
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.ws.send(JSON.stringify({ t: 'join', ...join }));
      for (const m of this.queue) this.ws.send(JSON.stringify(m));
      this.queue = [];
    };
    this.ws.onmessage = (e) => {
      try {
        const data = JSON.parse(String(e.data));
        if (Array.isArray(data)) for (const m of data) this.onMessage(m);
        else this.onMessage(data);
      } catch {
        /* ignore malformed frames */
      }
    };
    this.ws.onclose = (e) => this.onClose(e.reason || '서버와 연결이 끊어졌습니다.');
    this.ws.onerror = () => this.onClose('서버에 연결할 수 없습니다.');
  }

  send(msg: ClientMsg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else if (this.ws.readyState === WebSocket.CONNECTING) this.queue.push(msg);
  }

  close() {
    this.ws.close();
  }
}

export function playerId(): string {
  try {
    let id = localStorage.getItem('nordvik-pid');
    if (!id) {
      id = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem('nordvik-pid', id);
    }
    return id;
  } catch {
    return 'p-' + Math.random().toString(36).slice(2, 10);
  }
}
