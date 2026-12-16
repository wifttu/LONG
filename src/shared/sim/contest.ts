// The weekly fishing contest at 낚시대회섬.
//
// Fish caught at the venue's spots (the lake in the middle of the island) count
// only once they are handed in to the host there; each one handed in scores by
// rarity, and the fish stays with the host. Fish caught anywhere else can't be
// entered, and catches not handed in by the week's end don't count. The board
// is everyone who entered fish this week plus a few island
// regulars whose totals climb as the week goes on, so there is someone to beat
// when you fish alone. A week runs Monday to Sunday, Korean time. When it ends
// the places are fixed, and each entrant collects their prize from the host once.

import { FISH } from '../data/items';
import type { Rarity } from '../data/items';

export const CONTEST_POINTS: Record<Rarity, number> = { common: 1, rare: 3, epic: 8, legendary: 20 };

export interface ContestPrize {
  /** places up to and including this one */
  upTo: number;
  mk: number;
  items: { id: string; n: number }[];
}
export const CONTEST_PRIZES: ContestPrize[] = [
  { upTo: 1, mk: 3000, items: [{ id: 'blueberry_pack', n: 3 }] },
  { upTo: 2, mk: 2000, items: [{ id: 'blueberry_pack', n: 2 }] },
  { upTo: 3, mk: 1200, items: [{ id: 'blueberry_pack', n: 1 }] },
  { upTo: 10, mk: 600, items: [] },
  { upTo: Infinity, mk: 200, items: [] },
];

/** island regulars: how much each tends to score in a full week */
const RIVALS = [
  { name: '어부 올라프', base: 240 },
  { name: '그물장이 시리', base: 160 },
  { name: '노인 베른트', base: 100 },
  { name: '꼬마 닐스', base: 55 },
  { name: '아스트리드', base: 25 },
];

export interface ContestEntry {
  pid: string;
  name: string;
  score: number;
  catches: number;
  /** the best fish caught for the contest this week */
  best?: string;
}
export interface BoardRow {
  name: string;
  score: number;
  pid?: string;
}
export interface ContestState {
  week: string;
  entries: ContestEntry[];
  /** last finished week's final standings */
  last?: { week: string; board: BoardRow[] };
}

/** what a world needs to run the contest */
export interface ContestHost {
  contest: ContestState;
}
interface ContestPlayer {
  pid: string;
  name: string;
  contestClaimed?: string;
  /** fish caught at the venue and not yet handed in */
  contestFish?: ContestCreel | null;
}

/** Fish caught at the venue in one contest week, waiting to be handed in: kind → how many. */
export interface ContestCreel {
  week: string;
  fish: Record<string, number>;
}

const DAY = 86400e3;
const WEEK = 7 * DAY;
const KST = 9 * 3600e3;

/** When this week started (Monday 00:00 Korean time), as a timestamp. */
export function weekStart(ms = Date.now()): number {
  const day = Math.floor((ms + KST) / DAY);
  // 1970-01-01 was a Thursday: (day + 3) % 7 counts from Monday
  return (day - ((day + 3) % 7)) * DAY - KST;
}

/** This week's Monday in Korean time, e.g. '2026-11-30'. */
export function weekKey(ms = Date.now()): string {
  return new Date(weekStart(ms) + KST).toISOString().slice(0, 10);
}

export function newContest(ms = Date.now()): ContestState {
  return { week: weekKey(ms), entries: [] };
}

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** The regulars' totals for a week, `frac` of the way through it (1 = final). */
export function rivalRows(week: string, frac: number): BoardRow[] {
  const f = Math.min(1, Math.max(0, frac));
  // they fish in sessions: totals move on the hour
  const hours = Math.floor(f * 168) / 168;
  return RIVALS.map((r, k) => {
    const final = Math.round(r.base * (0.75 + 0.5 * hash01(week + '|' + k)));
    const pace = 0.8 + 0.4 * hash01(k + '|' + week);
    return { name: r.name, score: f >= 1 ? final : Math.floor(final * Math.pow(hours, pace)) };
  });
}

function sortBoard(rows: BoardRow[]): BoardRow[] {
  return rows.sort((a, b) => b.score - a.score || (a.pid ? -1 : 0) - (b.pid ? -1 : 0) || a.name.localeCompare(b.name));
}

function boardOf(c: ContestState, frac: number): BoardRow[] {
  return sortBoard([...c.entries.filter((e) => e.score > 0).map((e) => ({ name: e.name, score: e.score, pid: e.pid })), ...rivalRows(c.week, frac)]);
}

/** Start a new week when the clock has passed the old one; the old one's places are fixed. */
export function contestRoll(w: ContestHost, ms = Date.now()) {
  const c = w.contest;
  const wk = weekKey(ms);
  if (c.week === wk) return;
  if (c.entries.some((e) => e.score > 0)) c.last = { week: c.week, board: boardOf(c, 1) };
  c.week = wk;
  c.entries = [];
}

export function prizeFor(rank: number): ContestPrize {
  return CONTEST_PRIZES.find((p) => rank <= p.upTo)!;
}

/** A fish handed in to the host: points for it. */
export function contestCatch(w: ContestHost, p: ContestPlayer, fish: string, ms = Date.now()): { points: number; score: number; rank: number } {
  contestRoll(w, ms);
  const c = w.contest;
  const row = FISH.find((f) => f.id === fish);
  const points = row ? CONTEST_POINTS[row.rarity] : 0;
  let e = c.entries.find((x) => x.pid === p.pid);
  if (!e) c.entries.push((e = { pid: p.pid, name: p.name, score: 0, catches: 0 }));
  e.name = p.name;
  e.score += points;
  e.catches++;
  const best = e.best ? FISH.find((f) => f.id === e!.best) : undefined;
  if (row && (!best || CONTEST_POINTS[row.rarity] > CONTEST_POINTS[best.rarity] || (row.rarity === best.rarity && row.value > best.value))) e.best = fish;
  const board = boardOf(c, (ms - weekStart(ms)) / WEEK);
  return { points, score: e.score, rank: board.findIndex((r) => r.pid === p.pid) + 1 };
}

/** A fish caught at a contest spot: it can be handed in this week. */
export function contestNote(p: ContestPlayer, fish: string, ms = Date.now()) {
  const wk = weekKey(ms);
  if (p.contestFish?.week !== wk) p.contestFish = { week: wk, fish: {} };
  p.contestFish.fish[fish] = (p.contestFish.fish[fish] ?? 0) + 1;
}

/** This week's venue catches, as many of each as are still in the bag (`have`). */
export function contestCreel(p: ContestPlayer, have: (id: string) => number, ms = Date.now()): { id: string; n: number; caught: number; points: number }[] {
  if (!p.contestFish || p.contestFish.week !== weekKey(ms)) return [];
  return Object.entries(p.contestFish.fish).map(([id, caught]) => {
    const n = Math.min(caught, have(id));
    const row = FISH.find((f) => f.id === id);
    return { id, n, caught, points: n * (row ? CONTEST_POINTS[row.rarity] : 0) };
  });
}

/**
 * Hand in this week's venue catches still in the bag: each scores, and `take`
 * removes it from the bag. Catches sold or eaten meanwhile are gone for good.
 */
export function contestSubmit(w: ContestHost, p: ContestPlayer, have: (id: string) => number, take: (id: string, n: number) => void, ms = Date.now()): { fish: number; points: number; score: number; rank: number } | null {
  const rows = contestCreel(p, have, ms).filter((r) => r.n > 0);
  p.contestFish = null;
  if (!rows.length) return null;
  let fish = 0;
  let points = 0;
  let last = { points: 0, score: 0, rank: 0 };
  for (const r of rows) {
    take(r.id, r.n);
    for (let k = 0; k < r.n; k++) {
      last = contestCatch(w, p, r.id, ms);
      points += last.points;
      fish++;
    }
  }
  return { fish, points, score: last.score, rank: last.rank };
}

/** The prize waiting for this player from last week, if any. */
export function contestClaimable(w: ContestHost, p: ContestPlayer, ms = Date.now()) {
  contestRoll(w, ms);
  const last = w.contest.last;
  if (!last || p.contestClaimed === last.week) return null;
  const k = last.board.findIndex((r) => r.pid === p.pid);
  if (k < 0) return null;
  return { week: last.week, rank: k + 1, score: last.board[k].score, prize: prizeFor(k + 1) };
}

/** What the host shows: this week's board, my place, last week's prize. */
export function contestView(w: ContestHost, p: ContestPlayer, ms = Date.now(), have: (id: string) => number = () => 0) {
  contestRoll(w, ms);
  const c = w.contest;
  const start = weekStart(ms);
  const board = boardOf(c, (ms - start) / WEEK);
  const mine = c.entries.find((e) => e.pid === p.pid);
  const myRank = board.findIndex((r) => r.pid === p.pid) + 1;
  const rows = board.map((r, k) => ({ rank: k + 1, name: r.name, score: r.score, me: r.pid === p.pid, rival: !r.pid }));
  const top = rows.slice(0, 10);
  if (myRank > 10) top.push(rows[myRank - 1]);
  const lastRank = c.last ? c.last.board.findIndex((r) => r.pid === p.pid) + 1 : 0;
  return {
    week: c.week,
    endsAt: start + WEEK,
    now: ms,
    score: mine?.score ?? 0,
    catches: mine?.catches ?? 0,
    best: mine?.best ?? null,
    rank: myRank,
    entrants: board.length,
    board: top,
    claim: contestClaimable(w, p, ms),
    /** venue catches waiting to be handed in (n: how many are still in the bag) */
    creel: contestCreel(p, have, ms),
    last: c.last && lastRank ? { week: c.last.week, rank: lastRank, score: c.last.board[lastRank - 1].score } : null,
    points: CONTEST_POINTS,
    prizes: CONTEST_PRIZES.map((x) => ({ upTo: Number.isFinite(x.upTo) ? x.upTo : 0, mk: x.mk, items: x.items })),
  };
}
export type ContestView = ReturnType<typeof contestView>;
