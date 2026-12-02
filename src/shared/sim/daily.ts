// Daily tasks and the daily login reward.
//
// Each day (Korean time, reset at midnight) a player gets three small tasks
// picked from a pool, counted from their running stats, and paid in mk as soon
// as they are done. Coming back on consecutive days builds a streak that pays
// a bigger login reward, up to day 7.

import type { DailyState, DailyTask } from './types';

export interface DailyKind {
  kind: string;
  label: (n: number) => string;
  range: [number, number];
  step?: number;
  /** mk per unit (before rounding) */
  per: number;
}

export const DAILY_POOL: DailyKind[] = [
  { kind: 'fish', label: (n) => `물고기 ${n}마리 잡기`, range: [3, 6], per: 45 },
  { kind: 'trees', label: (n) => `나무 ${n}그루 베기`, range: [3, 6], per: 35 },
  { kind: 'mined', label: (n) => `바위나 광맥 ${n}개 캐기`, range: [3, 6], per: 40 },
  { kind: 'cooked', label: (n) => `요리 ${n}개 만들기`, range: [2, 5], per: 50 },
  { kind: 'crafted', label: (n) => `작업대에서 ${n}개 만들기`, range: [2, 5], per: 40 },
  { kind: 'planted', label: (n) => `씨앗 ${n}개 심기`, range: [2, 5], per: 40 },
  { kind: 'soldMk', label: (n) => `물건을 팔아 ${n.toLocaleString('ko-KR')}mk 벌기`, range: [3, 8], step: 100, per: 0.3 },
];

/** Login reward by streak day (1..7). */
export const LOGIN_REWARD = [100, 150, 200, 250, 300, 400, 500];

/** Today's date in Korean time, e.g. '2026-12-02'. */
export function dayKey(ms = Date.now()): string {
  return new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Three different tasks for this player and day. */
export function rollTasks(pid: string, day: string, stats: Record<string, number>): DailyTask[] {
  let seed = hash(pid + '|' + day);
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pool = [...DAILY_POOL];
  const out: DailyTask[] = [];
  while (out.length < 3 && pool.length) {
    const k = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const units = k.range[0] + Math.floor(rnd() * (k.range[1] - k.range[0] + 1));
    const need = units * (k.step ?? 1);
    const reward = Math.round((need * k.per + 50) / 10) * 10;
    out.push({ kind: k.kind, need, base: stats[k.kind] ?? 0, reward, done: false });
  }
  return out;
}

export function taskLabel(t: DailyTask): string {
  return DAILY_POOL.find((k) => k.kind === t.kind)?.label(t.need) ?? t.kind;
}

export interface DailyHost {
  notice(p: { pid: string }, text: string, kind: 'info' | 'good' | 'bad' | 'event'): void;
}

/**
 * New day: new tasks and the login reward. Any day: pay out finished tasks.
 * Returns true when something changed.
 */
export function updateDaily(w: DailyHost, p: { pid: string; mk: number; stats: Record<string, number>; daily?: DailyState }, today = dayKey()): boolean {
  let changed = false;
  if (!p.daily || p.daily.day !== today) {
    const prev = p.daily;
    const yesterday = dayKey(Date.parse(today + 'T12:00:00Z') - 86400e3);
    const streak = prev && prev.day === yesterday ? Math.min(LOGIN_REWARD.length, prev.streak + 1) : 1;
    p.daily = { day: today, streak, tasks: rollTasks(p.pid, today, p.stats) };
    const bonus = LOGIN_REWARD[streak - 1];
    p.mk += bonus;
    w.notice(p, `출석 ${streak}일째! 보상 ${bonus}mk · 오늘의 과제 3개가 도착했어요`, 'event');
    changed = true;
  }
  for (const t of p.daily.tasks) {
    if (t.done || (p.stats[t.kind] ?? 0) - t.base < t.need) continue;
    t.done = true;
    p.mk += t.reward;
    w.notice(p, `오늘의 과제 완료: ${taskLabel(t)} · +${t.reward}mk`, 'good');
    changed = true;
  }
  return changed;
}
