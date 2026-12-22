// Client-side mirror of the world: deterministic map + dynamic state from
// snapshots and events. The renderer and the UI both read from here.

import { fruitPicks, generateWorld, type WorldMap } from '../shared/world/mapgen';
import type { EntSnap, GameEvent, MeState, Struct, Weather } from '../shared/sim/types';
import type { TravelerState } from '../shared/sim/world';
import type { FishRecord } from '../shared/sim/fishsize';
import type { WreckState } from '../shared/sim/wreck';

export interface EntView {
  snap: EntSnap;
  prev: EntSnap | null;
  t: number;       // time the latest snap arrived (ms)
  pt: number;      // time of previous snap
  rx: number;      // rendered position
  ry: number;
}

export interface CrateView {
  id: number;
  x: number;
  y: number;
  type: string;
  ready: boolean;
  unlockAt: number;
  dynamic: boolean;
}

export interface Marker {
  id: string;
  x: number;
  y: number;
  label: string;
  until: number;
}

export interface ChatLine {
  from: string;
  text: string;
  ch: string;
  at: number;
}

type Listener = () => void;

export class ClientState {
  map!: WorldMap;
  me: MeState | null = null;
  myId = 0;
  energy = 100;
  time = 0;
  serverTime = 0;
  cfg: Record<string, unknown> = {};
  ents = new Map<number, EntView>();
  structs = new Map<number, Struct>();
  nodesDown = new Set<number>();
  /** fruit trees that have been picked: picks left (full trees are not listed) */
  fruitLeft = new Map<number, number>();
  fishLeft = new Map<number, number>();
  crates = new Map<number, CrateView>();
  markers = new Map<string, Marker>();
  /** the island's biggest fish of each kind */
  fishRec = new Map<string, FishRecord>();
  /** a shipwreck on a beach now */
  wreck: WreckState | null = null;
  chat: ChatLine[] = [];
  traveler: TravelerState | null = null;
  lastSnapAt = 0;
  snapInterval = 50;
  ready = false;

  private listeners = new Map<string, Set<(data?: unknown) => void>>();

  on(ev: string, f: (data?: unknown) => void) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev)!.add(f);
    return () => this.listeners.get(ev)!.delete(f);
  }
  emit(ev: string, data?: unknown) {
    // one broken screen must not stop the others (or the events after it) from updating
    this.listeners.get(ev)?.forEach((f) => {
      try {
        f(data);
      } catch (err) {
        console.error('screen update failed:', ev, err);
      }
    });
  }

  /** the weather over the islands and until when (world time) */
  weather: Weather = 'clear';
  weatherUntil = 0;

  welcome(msg: { you: number; seed: number; time: number; weather?: Weather; weatherUntil?: number; cfg: Record<string, unknown>; structs: Struct[]; nodesDown: number[]; fruit?: [number, number][]; fishLeft: [number, number][]; crates: CrateView[]; markers: GameEvent[]; fishRec?: Record<string, FishRecord>; wreck?: WreckState | null }) {
    this.myId = msg.you;
    this.map = generateWorld(msg.seed);
    this.time = msg.time;
    this.serverTime = msg.time;
    this.weather = msg.weather ?? 'clear';
    this.weatherUntil = msg.weatherUntil ?? 0;
    this.cfg = msg.cfg;
    for (const s of msg.structs) this.structs.set(s.id, s);
    for (const id of msg.nodesDown) this.nodesDown.add(id);
    for (const [id, left] of msg.fruit ?? []) this.fruitLeft.set(id, left);
    for (const [id, n] of msg.fishLeft) this.fishLeft.set(id, n);
    for (const c of this.map.crates) this.crates.set(c.id, { id: c.id, x: c.x, y: c.y, type: c.type, ready: true, unlockAt: 0, dynamic: false });
    for (const c of msg.crates) this.crates.set(c.id, { ...this.crates.get(c.id), ...c });
    for (const m of msg.markers) this.applyEvent(m);
    for (const [id, r] of Object.entries(msg.fishRec ?? {})) this.fishRec.set(id, r);
    this.wreck = msg.wreck ?? null;
    this.ready = true;
    this.emit('ready');
  }

  snapshot(msg: { tick: number; time: number; ents: EntSnap[]; me?: MeState; en: number; am?: number; ar?: number; tr?: TravelerState | null }) {
    const now = performance.now();
    if (this.lastSnapAt) this.snapInterval = this.snapInterval * 0.9 + (now - this.lastSnapAt) * 0.1;
    this.lastSnapAt = now;
    this.serverTime = msg.time;
    this.energy = msg.en;
    const seen = new Set<number>();
    for (const e of msg.ents) {
      seen.add(e.id);
      const v = this.ents.get(e.id);
      if (v) {
        v.prev = v.snap;
        v.pt = v.t;
        v.snap = e;
        v.t = now;
      } else {
        this.ents.set(e.id, { snap: e, prev: null, t: now, pt: now, rx: e.x, ry: e.y });
      }
    }
    for (const [id, v] of this.ents) if (!seen.has(id)) this.ents.delete(id), void v;
    this.traveler = msg.tr ?? (this.traveler && Math.hypot(this.traveler.x - (this.myEnt()?.snap.x ?? 0), this.traveler.y - (this.myEnt()?.snap.y ?? 0)) < 900 ? null : this.traveler);
    if (msg.me) {
      this.me = msg.me;
      this.emit('me');
    } else if (this.me) {
      this.me.energy = msg.en;
      if (msg.am !== undefined) this.me.ammo = msg.am;
      if (msg.ar !== undefined) this.me.arrows = msg.ar;
    }
    this.emit('snap');
  }

  myEnt(): EntView | undefined {
    return this.ents.get(this.myId);
  }

  applyEvent(ev: GameEvent) {
    switch (ev.k) {
      case 'struct':
        this.structs.set(ev.s.id, ev.s);
        this.emit('struct', ev.s);
        break;
      case 'unstruct':
        this.structs.delete(ev.id);
        this.emit('unstruct', ev.id);
        break;
      case 'node':
        if (ev.up) this.nodesDown.delete(ev.id);
        else this.nodesDown.add(ev.id);
        this.emit('node', ev.id);
        break;
      case 'fruit':
        if (ev.left >= fruitPicks(ev.id, this.map.nodes[ev.id - 1]?.kind ?? '')) this.fruitLeft.delete(ev.id);
        else this.fruitLeft.set(ev.id, ev.left);
        this.emit('node', ev.id);
        break;
      case 'crate': {
        const c = this.crates.get(ev.id);
        if (c) {
          c.ready = ev.ready;
          if (ev.unlockAt !== undefined) c.unlockAt = ev.unlockAt;
        } else if (ev.x !== undefined) {
          this.crates.set(ev.id, { id: ev.id, x: ev.x, y: ev.y!, type: ev.type ?? 'common', ready: ev.ready, unlockAt: ev.unlockAt ?? 0, dynamic: !!ev.dynamic });
        }
        this.emit('crate', ev.id);
        break;
      }
      case 'uncrate':
        this.crates.delete(ev.id);
        this.emit('crate', ev.id);
        break;
      case 'fishspot':
        this.fishLeft.set(ev.id, ev.left);
        this.emit('fishspot', ev.id);
        break;
      case 'marker':
        this.markers.set(ev.id, { id: ev.id, x: ev.x, y: ev.y, label: ev.label, until: ev.until });
        this.emit('markers');
        break;
      case 'chat':
        this.chat.push({ from: ev.from, text: ev.text, ch: ev.ch, at: performance.now() });
        if (this.chat.length > 80) this.chat.shift();
        this.emit('chat', ev);
        break;
      case 'time':
        this.serverTime = ev.time;
        break;
      case 'wreck':
        this.wreck = ev.wreck;
        this.emit('wreck', ev.wreck);
        break;
      case 'fishrec':
        this.fishRec.set(ev.fish, ev.rec);
        this.emit('fishrec', ev);
        break;
      case 'weather':
        this.weather = ev.w;
        this.weatherUntil = ev.until;
        this.emit('weather', ev);
        break;
      default:
        this.emit(ev.k, ev);
    }
  }

  dayTime(): number {
    const len = Number(this.cfg.DayLengthMinutes ?? 24) * 60;
    return ((this.serverTime / len) + 0.3) % 1;
  }
}

export const state = new ClientState();
export type { Listener };
