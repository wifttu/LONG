// The players' request board in 본섬 전초기지.
//
// A player posts a request and the coins for it are held by the board, so
// whoever fills it is always paid:
//  - deliver: "bring 100 wood, get 500mk" — one player brings all of it at once
//    and is paid the whole reward;
//  - buy: "buying wood at 5mk each, 100 wanted" — anyone sells some, each paid
//    per item, until all are bought.
// Posting costs a fee (5% of the coins held, at least 1mk) that is not given
// back. A request is open for 3 days. What was brought waits in the board for
// the poster, along with the coins of a request that ran out or was taken down,
// until they come and collect it. Nobody fills their own request, and nobody
// has more than 3 open at once.

import { ITEMS } from '../data/items';
import { count, removeItem, room, addItem } from './inventory';
import type { Slot } from './types';

export const BOARD_FEE = 0.05;
export const BOARD_MAX_OPEN = 3;
export const BOARD_DAYS = 3;
export const BOARD_MAX_N = 999;
export const BOARD_MAX_MK = 1_000_000;
const DAY = 86400e3;

export type RequestKind = 'deliver' | 'buy';

export interface BoardRequest {
  id: number;
  kind: RequestKind;
  /** who posted it */
  pid: string;
  name: string;
  item: string;
  /** how many are wanted */
  n: number;
  /** how many have been brought */
  filled: number;
  /** deliver: the reward for all of them; buy: the price of each */
  mk: number;
  /** coins the board still holds for it */
  held: number;
  /** items brought and not yet collected by the poster */
  box: number;
  posted: number;
  expires: number;
  /** done: all brought; expired: ran out of time; cancelled: taken down by the poster */
  closed?: 'done' | 'expired' | 'cancelled';
}

export interface BoardState {
  next: number;
  list: BoardRequest[];
}

export function newBoard(): BoardState {
  return { next: 1, list: [] };
}

interface BoardPlayer {
  pid: string;
  name: string;
  mk: number;
  inv: Slot[];
}

export type BoardResult = { ok: true; text: string; req?: BoardRequest } | { ok: false; text: string; req?: undefined };
const fail = (text: string): BoardResult => ({ ok: false, text });

/** The coins a request holds: deliver pays its reward once, buy pays its price for each one. */
export function requestTotal(kind: RequestKind, n: number, mk: number): number {
  return kind === 'deliver' ? mk : mk * n;
}
export function requestFee(total: number): number {
  return Math.max(1, Math.ceil(total * BOARD_FEE));
}

/** Items that can be asked for on the board. */
export function requestable(id: string): boolean {
  return !!ITEMS[id];
}

export function itemLabel(id: string, n: number): string {
  return `${ITEMS[id]?.name ?? id} ${n.toLocaleString('ko-KR')}개`;
}

const mkText = (n: number) => `${n.toLocaleString('ko-KR')}mk`;

/** Close the requests whose time is up (their coins wait for the poster). */
export function boardExpire(b: BoardState, ms = Date.now()): BoardRequest[] {
  const out: BoardRequest[] = [];
  for (const r of b.list) {
    if (!r.closed && ms >= r.expires) {
      r.closed = 'expired';
      out.push(r);
    }
  }
  return out;
}

export function openCount(b: BoardState, pid: string): number {
  return b.list.filter((r) => r.pid === pid && !r.closed).length;
}

export function boardPost(b: BoardState, p: BoardPlayer, kind: RequestKind, item: string, n: number, mk: number, ms = Date.now()): BoardResult {
  boardExpire(b, ms);
  if (kind !== 'deliver' && kind !== 'buy') return fail('의뢰 종류를 골라 주세요.');
  if (!requestable(item)) return fail('그 물건은 의뢰할 수 없습니다.');
  n = Math.floor(n);
  mk = Math.floor(mk);
  if (!(n >= 1 && n <= BOARD_MAX_N)) return fail(`개수는 1~${BOARD_MAX_N}개로 정해 주세요.`);
  if (!(mk >= 1)) return fail(kind === 'deliver' ? '보상을 1mk 이상으로 정해 주세요.' : '개당 가격을 1mk 이상으로 정해 주세요.');
  const total = requestTotal(kind, n, mk);
  if (total > BOARD_MAX_MK) return fail(`맡길 코인은 ${mkText(BOARD_MAX_MK)}까지입니다.`);
  if (openCount(b, p.pid) >= BOARD_MAX_OPEN) return fail(`의뢰는 한 번에 ${BOARD_MAX_OPEN}개까지 올릴 수 있습니다.`);
  const fee = requestFee(total);
  if (p.mk < total + fee) return fail(`코인이 모자랍니다. (맡길 코인 ${mkText(total)} + 등록비 ${mkText(fee)})`);
  p.mk -= total + fee;
  const req: BoardRequest = {
    id: b.next++, kind, pid: p.pid, name: p.name, item, n, filled: 0, mk, held: total, box: 0,
    posted: ms, expires: ms + BOARD_DAYS * DAY,
  };
  b.list.push(req);
  return { ok: true, text: `의뢰를 올렸습니다: ${itemLabel(item, n)} (등록비 ${mkText(fee)})`, req };
}

/** Bring items for a request: a delivery takes all of them at once, a buy order any number up to what is left. */
export function boardFill(b: BoardState, p: BoardPlayer, id: number, k: number, ms = Date.now()): BoardResult {
  boardExpire(b, ms);
  const r = b.list.find((x) => x.id === id);
  if (!r || r.closed) return fail('이미 끝난 의뢰입니다.');
  if (r.pid === p.pid) return fail('내가 올린 의뢰는 내가 받을 수 없습니다.');
  const left = r.n - r.filled;
  k = r.kind === 'deliver' ? left : Math.min(left, Math.floor(k));
  if (!(k >= 1)) return fail('몇 개를 팔지 정해 주세요.');
  if (count(p.inv, r.item) < k) return fail(`${itemLabel(r.item, k)}가 필요합니다. (가진 것 ${count(p.inv, r.item)}개)`);
  const pay = r.kind === 'deliver' ? r.mk : r.mk * k;
  if (pay > r.held) return fail('이 의뢰에 남은 코인이 없습니다.');
  removeItem(p.inv, r.item, k);
  p.mk += pay;
  r.held -= pay;
  r.filled += k;
  r.box += k;
  if (r.filled >= r.n) r.closed = 'done';
  return { ok: true, text: `${itemLabel(r.item, k)}를 넘기고 ${mkText(pay)}을 받았습니다.`, req: r };
}

/** The poster takes their request down; the coins still held come straight back (the fee doesn't). */
export function boardCancel(b: BoardState, p: BoardPlayer, id: number, ms = Date.now()): BoardResult {
  boardExpire(b, ms);
  const r = b.list.find((x) => x.id === id && x.pid === p.pid);
  if (!r) return fail('내 의뢰가 아닙니다.');
  if (r.closed) return fail('이미 끝난 의뢰입니다.');
  r.closed = 'cancelled';
  const back = r.held;
  p.mk += back;
  r.held = 0;
  tidy(b);
  return { ok: true, text: `의뢰를 내렸습니다.${back ? ` 맡긴 코인 ${mkText(back)}을 돌려받았습니다.` : ''}` };
}

/** What is waiting for me: items brought for my requests, and the coins of the ones that are over. */
export function boardWaiting(b: BoardState, pid: string): { items: { id: string; n: number }[]; mk: number } {
  const items = new Map<string, number>();
  let mk = 0;
  for (const r of b.list) {
    if (r.pid !== pid) continue;
    if (r.box) items.set(r.item, (items.get(r.item) ?? 0) + r.box);
    if (r.closed) mk += r.held;
  }
  return { items: [...items].map(([id, n]) => ({ id, n })), mk };
}

/** Collect what is waiting for me: coins all at once, items as far as my bag has room. */
export function boardCollect(b: BoardState, p: BoardPlayer, ms = Date.now()): BoardResult {
  boardExpire(b, ms);
  let mk = 0;
  const got = new Map<string, number>();
  let full = false;
  for (const r of b.list) {
    if (r.pid !== p.pid) continue;
    if (r.closed && r.held) {
      mk += r.held;
      r.held = 0;
    }
    if (r.box) {
      const k = Math.min(r.box, room(p.inv, r.item));
      if (k < r.box) full = true;
      if (k > 0) {
        addItem(p.inv, r.item, k);
        r.box -= k;
        got.set(r.item, (got.get(r.item) ?? 0) + k);
      }
    }
  }
  p.mk += mk;
  tidy(b);
  if (!mk && !got.size) return fail(full ? '가방에 빈 칸이 없습니다.' : '받을 것이 없습니다.');
  const parts = [...got].map(([id, n]) => itemLabel(id, n));
  if (mk) parts.push(mkText(mk));
  return { ok: true, text: `받았습니다: ${parts.join(', ')}${full ? ' (가방이 가득 차서 나머지는 게시판에 남았습니다)' : ''}` };
}

/** Requests that are over and have nothing left in them go off the board. */
function tidy(b: BoardState) {
  b.list = b.list.filter((r) => !r.closed || r.held > 0 || r.box > 0);
}

export interface BoardRow {
  id: number;
  kind: RequestKind;
  name: string;
  item: string;
  n: number;
  filled: number;
  mk: number;
  expires: number;
  mine: boolean;
  closed?: BoardRequest['closed'];
  box: number;
  /** how many of the item I have */
  have: number;
}

export interface BoardView {
  rows: BoardRow[];
  open: number;
  maxOpen: number;
  fee: number;
  days: number;
  maxN: number;
  maxMk: number;
  waiting: { items: { id: string; n: number }[]; mk: number };
  now: number;
}

/** The board as I see it: everyone's open requests (newest first), and mine with what is waiting. */
export function boardView(b: BoardState, p: BoardPlayer, ms = Date.now()): BoardView {
  boardExpire(b, ms);
  const rows = b.list
    .filter((r) => !r.closed || r.pid === p.pid)
    .sort((a, c) => c.posted - a.posted)
    .map((r) => ({
      id: r.id, kind: r.kind, name: r.name, item: r.item, n: r.n, filled: r.filled, mk: r.mk, expires: r.expires,
      mine: r.pid === p.pid, closed: r.closed, box: r.pid === p.pid ? r.box : 0, have: count(p.inv, r.item),
    }));
  return {
    rows, open: openCount(b, p.pid), maxOpen: BOARD_MAX_OPEN, fee: BOARD_FEE, days: BOARD_DAYS, maxN: BOARD_MAX_N, maxMk: BOARD_MAX_MK,
    waiting: boardWaiting(b, p.pid), now: ms,
  };
}
