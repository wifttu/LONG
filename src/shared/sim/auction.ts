// The auction board in 본섬 전초기지, beside the request board.
//
// A player puts an item up with a starting price, a buyout price if they like
// (0: none) and a time: 1, 6 or 24 hours. The board holds the item. A bid's
// coins are held too, and the bid before it is given back at once (or kept in
// the board for a bidder who is away). A bid at the buyout price ends the sale
// there and then. When a sale ends, the item waits in the board for the winner
// and the coins, less a 5% fee, for the seller; an item nobody bid on goes back
// to the seller. A sale can be taken down only before anyone has bid. Nobody
// bids on their own sale, and nobody has more than 5 up at once.

import { ITEMS } from '../data/items';
import { josa } from '../data/mounts';
import { addItem, removeItem, room } from './inventory';
import type { Slot } from './types';

export const AUCTION_FEE = 0.05;
export const AUCTION_HOURS = [1, 6, 24];
export const AUCTION_MAX_OPEN = 5;
export const AUCTION_MAX_MK = 10_000_000;
/** a new bid beats the last by at least this much (and at least 1mk) */
export const AUCTION_STEP = 0.05;
const HOUR = 3600e3;

export interface Auction {
  id: number;
  /** the seller */
  pid: string;
  name: string;
  item: string;
  n: number;
  start: number;
  /** 0: no buyout */
  buyout: number;
  /** the highest bid so far (0: none) and who made it */
  bid: number;
  bidder: string;
  bidderName: string;
  bids: number;
  posted: number;
  ends: number;
  /** sold: to the highest bidder; unsold: nobody bid; cancelled: taken down by the seller */
  closed?: 'sold' | 'unsold' | 'cancelled';
}

/** what waits in the board for someone: coins and items */
export interface AuctionBox {
  mk: number;
  items: { id: string; n: number }[];
}

export interface AuctionState {
  next: number;
  list: Auction[];
  box: Record<string, AuctionBox>;
}

export function newAuctions(): AuctionState {
  return { next: 1, list: [], box: {} };
}

interface AuctionPlayer {
  pid: string;
  name: string;
  mk: number;
  inv: Slot[];
}

export type AuctionResult =
  | { ok: true; text: string; auc?: Auction; refund?: { pid: string; mk: number }; ended?: Auction }
  | { ok: false; text: string; auc?: undefined; refund?: undefined; ended?: undefined };
const fail = (text: string): AuctionResult => ({ ok: false, text });
const mkText = (n: number) => `${n.toLocaleString('ko-KR')}mk`;
export const itemText = (id: string, n: number) => `${ITEMS[id]?.name ?? id}${n > 1 ? ` ${n}개` : ''}`;

/** The fee taken from what a sale brings in. */
export function auctionFee(price: number): number {
  return Math.max(1, Math.ceil(price * AUCTION_FEE));
}

/** The lowest bid that can be made now. */
export function minBid(a: Auction): number {
  return a.bid ? a.bid + Math.max(1, Math.ceil(a.bid * AUCTION_STEP)) : a.start;
}

/** Items that can be put up. */
export function auctionable(id: string): boolean {
  return !!ITEMS[id] && id !== 'shop_counter';
}

export function openSales(s: AuctionState, pid: string): number {
  return s.list.filter((a) => a.pid === pid && !a.closed).length;
}

function boxOf(s: AuctionState, pid: string): AuctionBox {
  return (s.box[pid] ??= { mk: 0, items: [] });
}

/** Coins or an item into someone's box at the board. */
export function stash(s: AuctionState, pid: string, mk: number, item?: { id: string; n: number }) {
  const b = boxOf(s, pid);
  b.mk += mk;
  if (item) {
    const same = b.items.find((x) => x.id === item.id);
    if (same) same.n += item.n;
    else b.items.push({ ...item });
  }
}

/** End a sale: the item to the winner and the coins (less the fee) to the seller, or the item back. */
function settle(s: AuctionState, a: Auction) {
  if (a.bid) {
    a.closed = 'sold';
    stash(s, a.pid, a.bid - auctionFee(a.bid));
    stash(s, a.bidder, 0, { id: a.item, n: a.n });
  } else {
    a.closed = 'unsold';
    stash(s, a.pid, 0, { id: a.item, n: a.n });
  }
}

/** Close the sales whose time is up; returns them (to tell the people concerned). */
export function auctionExpire(s: AuctionState, ms = Date.now()): Auction[] {
  const out: Auction[] = [];
  for (const a of s.list) {
    if (!a.closed && ms >= a.ends) {
      settle(s, a);
      out.push(a);
    }
  }
  if (out.length) tidy(s);
  return out;
}

export function auctionPost(s: AuctionState, p: AuctionPlayer, slot: number, n: number, start: number, buyout: number, hours: number, ms = Date.now()): AuctionResult {
  auctionExpire(s, ms);
  const it = p.inv[slot];
  if (!it) return fail('올릴 물건을 골라 주세요.');
  if (!auctionable(it.id)) return fail('그 물건은 경매에 올릴 수 없습니다.');
  n = Math.floor(n);
  start = Math.floor(start);
  buyout = Math.floor(buyout) || 0;
  if (!(n >= 1 && n <= it.n)) return fail('개수를 다시 정해 주세요.');
  if (!(start >= 1 && start <= AUCTION_MAX_MK)) return fail(`시작가는 1~${mkText(AUCTION_MAX_MK)}로 정해 주세요.`);
  if (buyout && !(buyout >= start && buyout <= AUCTION_MAX_MK)) return fail('즉시 구매가는 시작가보다 낮을 수 없습니다.');
  if (!AUCTION_HOURS.includes(hours)) return fail('기간을 골라 주세요.');
  if (openSales(s, p.pid) >= AUCTION_MAX_OPEN) return fail(`경매는 한 번에 ${AUCTION_MAX_OPEN}개까지 올릴 수 있습니다.`);
  const id = it.id;
  removeItem(p.inv, id, n);
  const a: Auction = {
    id: s.next++, pid: p.pid, name: p.name, item: id, n, start, buyout, bid: 0, bidder: '', bidderName: '', bids: 0,
    posted: ms, ends: ms + hours * HOUR,
  };
  s.list.push(a);
  return { ok: true, text: `경매에 올렸습니다: ${itemText(id, n)} · 시작가 ${mkText(start)}${buyout ? ` · 즉시 구매 ${mkText(buyout)}` : ''} · ${hours}시간`, auc: a };
}

/** Bid on a sale; at or over the buyout price it is bought on the spot. */
export function auctionBid(s: AuctionState, p: AuctionPlayer, id: number, amount: number, ms = Date.now()): AuctionResult {
  auctionExpire(s, ms);
  const a = s.list.find((x) => x.id === id);
  if (!a || a.closed) return fail('이미 끝난 경매입니다.');
  if (a.pid === p.pid) return fail('내가 올린 경매에는 입찰할 수 없습니다.');
  amount = Math.floor(amount);
  if (a.buyout && amount >= a.buyout) amount = a.buyout;
  const buying = !!a.buyout && amount === a.buyout;
  // the one in the lead can still buy it out (their bid counts towards it), but not outbid themselves
  const mine = a.bidder === p.pid;
  if (mine && !buying) return fail('이미 최고 입찰자입니다.');
  if (!(amount >= minBid(a)) && !buying) return fail(`${mkText(minBid(a))} 이상 입찰해야 합니다.`);
  if (amount > AUCTION_MAX_MK) return fail(`입찰은 ${mkText(AUCTION_MAX_MK)}까지입니다.`);
  const pay = mine ? amount - a.bid : amount;
  if (p.mk < pay) return fail('코인이 모자랍니다.');
  p.mk -= pay;
  const refund = a.bid && !mine ? { pid: a.bidder, mk: a.bid } : undefined;
  a.bid = amount;
  a.bidder = p.pid;
  a.bidderName = p.name;
  a.bids++;
  if (a.buyout && amount >= a.buyout) {
    settle(s, a);
    tidy(s);
    return { ok: true, text: `즉시 구매했습니다: ${itemText(a.item, a.n)} · ${mkText(amount)}. 경매 게시판에서 받아 가세요.`, auc: a, refund, ended: a };
  }
  return { ok: true, text: `${mkText(amount)}에 입찰했습니다. 더 높은 입찰이 나오면 코인은 돌려받습니다.`, auc: a, refund };
}

/** The seller takes a sale down before anyone has bid; the item comes straight back (into the box when the bag is full). */
export function auctionCancel(s: AuctionState, p: AuctionPlayer, id: number, ms = Date.now()): AuctionResult {
  auctionExpire(s, ms);
  const a = s.list.find((x) => x.id === id && x.pid === p.pid);
  if (!a) return fail('내 경매가 아닙니다.');
  if (a.closed) return fail('이미 끝난 경매입니다.');
  if (a.bid) return fail('입찰이 들어온 경매는 내릴 수 없습니다.');
  a.closed = 'cancelled';
  const k = Math.min(a.n, room(p.inv, a.item));
  if (k > 0) addItem(p.inv, a.item, k);
  if (k < a.n) stash(s, p.pid, 0, { id: a.item, n: a.n - k });
  tidy(s);
  return { ok: true, text: `경매를 내렸습니다.${k < a.n ? ' (가방이 가득 차서 나머지는 게시판에 남았습니다)' : ''}` };
}

/** Collect what waits for me: coins all at once, items as far as my bag has room. */
export function auctionCollect(s: AuctionState, p: AuctionPlayer, ms = Date.now()): AuctionResult {
  auctionExpire(s, ms);
  const b = s.box[p.pid];
  if (!b || (!b.mk && !b.items.length)) return fail('받을 것이 없습니다.');
  const parts: string[] = [];
  let full = false;
  for (const it of b.items) {
    const k = Math.min(it.n, room(p.inv, it.id));
    if (k < it.n) full = true;
    if (k > 0) {
      addItem(p.inv, it.id, k);
      it.n -= k;
      parts.push(itemText(it.id, k));
    }
  }
  b.items = b.items.filter((x) => x.n > 0);
  if (b.mk) {
    p.mk += b.mk;
    parts.push(mkText(b.mk));
    b.mk = 0;
  }
  if (!b.items.length) delete s.box[p.pid];
  if (!parts.length) return fail('가방에 빈 칸이 없습니다.');
  return { ok: true, text: `받았습니다: ${parts.join(', ')}${full ? ' (가방이 가득 차서 나머지는 게시판에 남았습니다)' : ''}` };
}

/** Who should hear that a sale has ended, and what to tell them. */
export function auctionNews(a: Auction): { pid: string; text: string }[] {
  const what = itemText(a.item, a.n);
  if (a.closed === 'sold') {
    const net = a.bid - auctionFee(a.bid);
    return [
      { pid: a.pid, text: `경매 낙찰: ${josa(what, '이', '가')} ${mkText(a.bid)}에 팔렸습니다 (수수료 빼고 ${mkText(net)}). 경매 게시판에서 받아 가세요.` },
      { pid: a.bidder, text: `경매 낙찰: ${josa(what, '을', '를')} ${mkText(a.bid)}에 샀습니다. 경매 게시판에서 받아 가세요.` },
    ];
  }
  if (a.closed === 'unsold') return [{ pid: a.pid, text: `경매 유찰: ${josa(what, '은', '는')} 입찰이 없었습니다. 경매 게시판에서 돌려받으세요.` }];
  return [];
}

/** Sales that are over go off the board (what they left is in the boxes). */
function tidy(s: AuctionState) {
  s.list = s.list.filter((a) => !a.closed);
}

export interface AuctionRow {
  id: number;
  name: string;
  item: string;
  n: number;
  start: number;
  buyout: number;
  bid: number;
  bidderName: string;
  bids: number;
  ends: number;
  min: number;
  mine: boolean;
  leading: boolean;
}

export interface AuctionView {
  rows: AuctionRow[];
  open: number;
  maxOpen: number;
  fee: number;
  hours: number[];
  maxMk: number;
  box: AuctionBox;
  now: number;
}

/** The board as I see it: every sale running (ending soonest first), and what waits for me. */
export function auctionView(s: AuctionState, p: AuctionPlayer, ms = Date.now()): AuctionView {
  auctionExpire(s, ms);
  const rows = s.list
    .filter((a) => !a.closed)
    .sort((a, b) => a.ends - b.ends)
    .map((a) => ({
      id: a.id, name: a.name, item: a.item, n: a.n, start: a.start, buyout: a.buyout, bid: a.bid, bidderName: a.bidderName, bids: a.bids, ends: a.ends,
      min: minBid(a), mine: a.pid === p.pid, leading: a.bidder === p.pid,
    }));
  const b = s.box[p.pid];
  return {
    rows, open: openSales(s, p.pid), maxOpen: AUCTION_MAX_OPEN, fee: AUCTION_FEE, hours: AUCTION_HOURS, maxMk: AUCTION_MAX_MK,
    box: { mk: b?.mk ?? 0, items: b ? b.items.map((x) => ({ ...x })) : [] }, now: ms,
  };
}
