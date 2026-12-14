// Teams and trading between players.
//
// Teams: create one, invite people (they accept or decline), leave. Your
// placed things follow your team. A team has at most four people, counting
// those who are away (co-op servers put everyone on one team, no limit).
//
// Friends: ask someone on the island; when they accept you're on each other's
// list for good (kept in the saves), can see when the other is on the island
// and invite them to your team from anywhere.
//
// Trading: ask someone nearby; when they accept, both get a trade window. What
// you offer leaves your bag and is held by the trade, so nothing can be used
// or dropped twice. Any change to either side clears both confirmations; when
// both confirm, the offers swap. Cancelling, walking apart or leaving the game
// hands everything back.

import { addItem } from './inventory';
import type { Stack } from './types';
import type { Player, World } from './world';

const TRADE_RANGE = 220; // px
export const TEAM_MAX = 4;
export const FRIEND_MAX = 30;
const invites = new Map<string, { team: string; from: string }>(); // pid -> invite
const friendAsks = new Map<string, { pid: string; name: string }[]>(); // asked pid -> who asked
const requests = new Map<number, number>(); // target player id -> asking player id

export interface PTrade {
  id: number;
  a: number;
  b: number;
  offer: Record<number, { items: Stack[]; mk: number; ok: boolean }>;
}

let nextTradeId = 1;

// ---------------------------------------------------------------- teams

function setTeam(w: World, p: Player, team: string) {
  p.team = team;
  for (const s of w.structs.values()) if (s.owner === p.pid && s.team !== team) {
    s.team = team;
    w.updateStruct(s);
  }
  p.dirty = true;
}

/** Everyone on a team, here or away (what's on the island now wins over the saves). */
export function teamRoster(w: World, team: string): { pid: string; name: string; id: number }[] {
  const out = new Map<string, { pid: string; name: string; id: number }>();
  if (!team) return [];
  for (const s of w.saves.values()) if (s.team === team) out.set(s.pid, { pid: s.pid, name: s.name, id: 0 });
  for (const o of w.players.values()) {
    if (o.team === team) out.set(o.pid, { pid: o.pid, name: o.name, id: o.id });
    else out.delete(o.pid);
  }
  return [...out.values()];
}

/** Whether a team has room for one more. */
function teamFull(w: World, team: string): boolean {
  return !w.cfg.CoopPlay && teamRoster(w, team).length >= TEAM_MAX;
}

/** The player on the island with this pid, if they're here. */
function online(w: World, pid: string): Player | undefined {
  for (const o of w.players.values()) if (o.pid === pid && !o.bot) return o;
  return undefined;
}

/** Everything the people window shows: my team, its members, who's online, my friends, pending asks. */
export function peopleView(w: World, p: Player) {
  const invite = invites.get(p.pid);
  const asked = (o: Player) => (friendAsks.get(o.pid) ?? []).some((a) => a.pid === p.pid);
  return {
    team: p.team,
    teamMax: w.cfg.CoopPlay ? 0 : TEAM_MAX,
    members: teamRoster(w, p.team).map((o) => ({ id: o.id, name: o.name, me: o.pid === p.pid, away: !o.id })),
    players: [...w.players.values()]
      .filter((o) => o.id !== p.id && !o.bot)
      .map((o) => ({
        id: o.id, name: o.name, team: o.team, near: Math.hypot(o.x - p.x, o.y - p.y) <= TRADE_RANGE,
        friend: p.friends.some((f) => f.pid === o.pid), asked: asked(o),
      })),
    friends: p.friends.map((f) => {
      const o = online(w, f.pid);
      return { pid: f.pid, name: o?.name ?? f.name, id: o?.id ?? 0, team: o?.team ?? '' };
    }),
    friendAsks: friendAsks.get(p.pid) ?? [],
    invite: invite ?? null,
    request: requests.has(p.id) ? { from: w.players.get(requests.get(p.id)!)?.name ?? '' , id: requests.get(p.id)! } : null,
  };
}

function refresh(w: World, ...ps: (Player | undefined)[]) {
  for (const p of ps) if (p && !p.bot) w.emitTo(p, { k: 'ui', ui: 'people', data: peopleView(w, p) });
}

export function teamOp(w: World, p: Player, op: string, arg: string) {
  const say = (t: string, kind: 'good' | 'bad' | 'info' = 'info') => w.notice(p, t, kind);
  switch (op) {
    case 'view':
      break;
    case 'create': {
      const name = arg.trim().slice(0, 12);
      if (!name) return say('팀 이름을 적어 주세요.', 'bad');
      // joining a team is by invitation only: a name in use can't be taken
      if (teamRoster(w, name).some((o) => o.pid !== p.pid)) return say('이미 있는 팀 이름이에요. 다른 이름을 적어 주세요.', 'bad');
      setTeam(w, p, name);
      say(`팀 "${name}"을(를) 만들었어요.`, 'good');
      break;
    }
    case 'invite': {
      const o = w.players.get(Number(arg)) ?? [...w.players.values()].find((x) => x.name === arg);
      if (!o || o.id === p.id || o.bot) return say('초대할 사람이 없어요.', 'bad');
      if (!p.team) return say('먼저 팀을 만들어 주세요.', 'bad');
      if (o.team === p.team) return say(`${o.name} 님은 이미 팀원이에요.`, 'bad');
      if (teamFull(w, p.team)) return say(`팀은 최대 ${TEAM_MAX}명까지예요.`, 'bad');
      invites.set(o.pid, { team: p.team, from: p.name });
      w.notice(o, `${p.name} 님이 팀 "${p.team}"에 초대했어요. 사람들 창에서 수락할 수 있어요.`, 'event');
      say(`${o.name} 님을 초대했어요.`, 'good');
      refresh(w, o);
      break;
    }
    case 'accept': {
      const inv = invites.get(p.pid);
      if (!inv) return say('받은 초대가 없어요.', 'bad');
      invites.delete(p.pid);
      if (teamFull(w, inv.team)) return say(`팀 "${inv.team}"은(는) 이미 ${TEAM_MAX}명이 다 찼어요.`, 'bad');
      setTeam(w, p, inv.team);
      say(`팀 "${inv.team}"에 들어갔어요.`, 'good');
      for (const o of w.players.values()) if (o.team === inv.team && o.id !== p.id) {
        w.notice(o, `${p.name} 님이 팀에 들어왔어요.`, 'good');
        refresh(w, o);
      }
      break;
    }
    case 'decline':
      invites.delete(p.pid);
      break;
    case 'leave': {
      const was = p.team;
      if (!was) break;
      setTeam(w, p, '');
      say('팀을 떠났어요.');
      for (const o of w.players.values()) if (o.team === was) {
        w.notice(o, `${p.name} 님이 팀을 떠났어요.`, 'info');
        refresh(w, o);
      }
      break;
    }
  }
  refresh(w, p);
}

// ---------------------------------------------------------------- friends

/** Change a player's friend list whether they're here or away (in the saves). */
function editFriends(w: World, pid: string, f: (list: { pid: string; name: string }[]) => { pid: string; name: string }[]) {
  const o = online(w, pid);
  if (o) {
    o.friends = f(o.friends);
    return;
  }
  const s = w.saves.get(pid);
  if (s) s.friends = f(s.friends ?? []);
}

export function friendOp(w: World, p: Player, op: string, arg: string) {
  const say = (t: string, kind: 'good' | 'bad' | 'info' = 'info') => w.notice(p, t, kind);
  switch (op) {
    case 'ask': {
      const o = w.players.get(Number(arg));
      if (!o || o.id === p.id || o.bot) return say('친구 요청을 보낼 사람이 없어요.', 'bad');
      if (p.friends.some((f) => f.pid === o.pid)) return say(`${o.name} 님은 이미 친구예요.`, 'bad');
      if (p.friends.length >= FRIEND_MAX) return say(`친구는 ${FRIEND_MAX}명까지예요.`, 'bad');
      // they asked me first: that's a yes from both
      if ((friendAsks.get(p.pid) ?? []).some((a) => a.pid === o.pid)) return friendOp(w, p, 'accept', o.pid);
      const list = friendAsks.get(o.pid) ?? [];
      if (!list.some((a) => a.pid === p.pid)) list.push({ pid: p.pid, name: p.name });
      friendAsks.set(o.pid, list);
      w.notice(o, `${p.name} 님이 친구 요청을 보냈어요. 사람들 창에서 수락할 수 있어요.`, 'event');
      say(`${o.name} 님에게 친구 요청을 보냈어요.`, 'good');
      refresh(w, o);
      break;
    }
    case 'accept': {
      const list = friendAsks.get(p.pid) ?? [];
      const a = list.find((x) => x.pid === arg);
      if (!a) return say('받은 친구 요청이 없어요.', 'bad');
      friendAsks.set(p.pid, list.filter((x) => x.pid !== arg));
      if (p.friends.length >= FRIEND_MAX) return say(`친구는 ${FRIEND_MAX}명까지예요.`, 'bad');
      const name = online(w, a.pid)?.name ?? a.name;
      editFriends(w, p.pid, (l) => [...l.filter((f) => f.pid !== a.pid), { pid: a.pid, name }]);
      editFriends(w, a.pid, (l) => [...l.filter((f) => f.pid !== p.pid), { pid: p.pid, name: p.name }]);
      // and any ask the other way is settled too
      friendAsks.set(a.pid, (friendAsks.get(a.pid) ?? []).filter((x) => x.pid !== p.pid));
      say(`${name} 님과 친구가 됐어요.`, 'good');
      const o = online(w, a.pid);
      if (o) {
        w.notice(o, `${p.name} 님과 친구가 됐어요.`, 'good');
        refresh(w, o);
      }
      break;
    }
    case 'decline':
      friendAsks.set(p.pid, (friendAsks.get(p.pid) ?? []).filter((x) => x.pid !== arg));
      break;
    case 'remove': {
      const f = p.friends.find((x) => x.pid === arg);
      if (!f) return;
      editFriends(w, p.pid, (l) => l.filter((x) => x.pid !== arg));
      editFriends(w, arg, (l) => l.filter((x) => x.pid !== p.pid));
      say(`${f.name} 님을 친구 목록에서 뺐어요.`);
      refresh(w, online(w, arg));
      break;
    }
  }
  p.dirty = true;
  refresh(w, p);
}

/** The old chat command (/team create|invite|join|leave) goes through the same rules. */
export function teamChat(w: World, p: Player, args: string[]) {
  const sub = (args[0] ?? '').toLowerCase();
  if (sub === 'create') return teamOp(w, p, 'create', args[1] ?? '');
  if (sub === 'invite') return teamOp(w, p, 'invite', args[1] ?? '');
  if (sub === 'join') {
    const inv = invites.get(p.pid);
    if (inv && (!args[1] || inv.team === args[1])) return teamOp(w, p, 'accept', '');
    if (w.cfg.CoopPlay && args[1]) {
      setTeam(w, p, args[1].slice(0, 12));
      return w.notice(p, `팀 "${p.team}"에 들어갔어요.`, 'good');
    }
    return w.notice(p, '초대받지 않은 팀이에요.', 'bad');
  }
  if (sub === 'leave') return teamOp(w, p, 'leave', '');
  w.notice(p, p.team ? `현재 팀: ${p.team}` : '팀이 없어요.', 'info');
}

// ---------------------------------------------------------------- trading

function tradeOf(w: World, p: Player): PTrade | undefined {
  return p.ptrade ? w.ptrades.get(p.ptrade) : undefined;
}

function other(t: PTrade, id: number) {
  return t.a === id ? t.b : t.a;
}

/** Send both sides the trade window as each of them sees it. */
function sendTrade(w: World, t: PTrade) {
  for (const id of [t.a, t.b]) {
    const p = w.players.get(id);
    if (!p) continue;
    const o = w.players.get(other(t, id));
    w.emitTo(p, { k: 'ui', ui: 'ptrade', data: { id: t.id, with: o?.name ?? '', mine: t.offer[id], theirs: t.offer[other(t, id)] } });
  }
}

/** End a trade: everything offered goes back to whoever offered it. */
export function endTrade(w: World, t: PTrade, why: string) {
  w.ptrades.delete(t.id);
  for (const id of [t.a, t.b]) {
    const p = w.players.get(id);
    const o = t.offer[id];
    if (p) {
      for (const s of o.items) w.give(p, s.id, s.n);
      p.mk += o.mk;
      p.ptrade = 0;
      p.dirty = true;
      w.emitTo(p, { k: 'ui', ui: 'ptrade', data: null });
      if (why) w.notice(p, why, 'info');
    }
  }
}

function swap(w: World, t: PTrade) {
  w.ptrades.delete(t.id);
  for (const id of [t.a, t.b]) {
    const p = w.players.get(id)!;
    const got = t.offer[other(t, id)];
    for (const s of got.items) w.give(p, s.id, s.n); // what doesn't fit drops at their feet
    p.mk += got.mk;
    p.ptrade = 0;
    p.dirty = true;
    w.emitTo(p, { k: 'ui', ui: 'ptrade', data: null });
    w.notice(p, '거래 완료!', 'good');
  }
}

function unready(t: PTrade) {
  t.offer[t.a].ok = false;
  t.offer[t.b].ok = false;
}

export function tradeOp(w: World, p: Player, op: string, m: { id?: number; slot?: number; n?: number; i?: number }) {
  const t = tradeOf(w, p);
  switch (op) {
    case 'request': {
      const o = w.players.get(Number(m.id));
      if (!o || o.bot || o.id === p.id) return w.notice(p, '거래할 사람이 없어요.', 'bad');
      if (t || o.ptrade) return w.notice(p, '이미 거래 중이에요.', 'bad');
      if (Math.hypot(o.x - p.x, o.y - p.y) > TRADE_RANGE) return w.notice(p, '가까이 가야 거래할 수 있어요.', 'bad');
      requests.set(o.id, p.id);
      w.notice(o, `${p.name} 님이 거래를 원해요. 사람들 창에서 수락할 수 있어요.`, 'event');
      w.notice(p, `${o.name} 님에게 거래를 요청했어요.`, 'info');
      refresh(w, o);
      return;
    }
    case 'accept': {
      const fromId = requests.get(p.id);
      requests.delete(p.id);
      const o = fromId !== undefined ? w.players.get(fromId) : undefined;
      if (!o || o.ptrade || t) return w.notice(p, '거래 요청이 없어졌어요.', 'bad');
      if (Math.hypot(o.x - p.x, o.y - p.y) > TRADE_RANGE) return w.notice(p, '너무 멀어요. 가까이 가서 다시 해 주세요.', 'bad');
      const nt: PTrade = { id: nextTradeId++, a: o.id, b: p.id, offer: { [o.id]: { items: [], mk: 0, ok: false }, [p.id]: { items: [], mk: 0, ok: false } } };
      w.ptrades.set(nt.id, nt);
      o.ptrade = nt.id;
      p.ptrade = nt.id;
      sendTrade(w, nt);
      return;
    }
    case 'decline': {
      const fromId = requests.get(p.id);
      requests.delete(p.id);
      const o = fromId !== undefined ? w.players.get(fromId) : undefined;
      if (o) w.notice(o, `${p.name} 님이 거래를 거절했어요.`, 'info');
      refresh(w, p);
      return;
    }
  }
  if (!t) return;
  const mine = t.offer[p.id];
  switch (op) {
    case 'offer': {
      // put some of a bag stack on the table
      const s = p.inv[Number(m.slot)];
      if (!s) return;
      const n = Math.max(1, Math.min(s.n, Math.floor(Number(m.n) || s.n)));
      s.n -= n;
      if (s.n <= 0) p.inv[Number(m.slot)] = null;
      const same = mine.items.find((x) => x.id === s.id);
      if (same) same.n += n;
      else mine.items.push({ id: s.id, n });
      break;
    }
    case 'back': {
      // take a stack back off the table
      const i = Number(m.i);
      const s = mine.items[i];
      if (!s) return;
      mine.items.splice(i, 1);
      const left = addItem(p.inv, s.id, s.n);
      if (left > 0) mine.items.splice(i, 0, { id: s.id, n: left });
      break;
    }
    case 'mk': {
      const n = Math.max(0, Math.floor(Number(m.n) || 0));
      // money moves between the bag and the table
      const total = p.mk + mine.mk;
      mine.mk = Math.min(n, total);
      p.mk = total - mine.mk;
      break;
    }
    case 'ok': {
      mine.ok = !mine.ok;
      p.dirty = true;
      if (t.offer[t.a].ok && t.offer[t.b].ok) return swap(w, t);
      return sendTrade(w, t);
    }
    case 'cancel':
      return endTrade(w, t, '거래를 취소했어요.');
    default:
      return;
  }
  unready(t);
  p.dirty = true;
  sendTrade(w, t);
}

/** Trades end when the two walk apart or one leaves. Called now and then. */
export function checkTrades(w: World) {
  for (const t of [...w.ptrades.values()]) {
    const a = w.players.get(t.a);
    const b = w.players.get(t.b);
    if (!a || !b) endTrade(w, t, '상대가 떠나서 거래가 취소됐어요.');
    else if (Math.hypot(a.x - b.x, a.y - b.y) > TRADE_RANGE * 1.6) endTrade(w, t, '너무 멀어져서 거래가 취소됐어요.');
  }
}
