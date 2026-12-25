// The house's power: how much there is and how much is used, which kind the
// house runs on, building what makes it, and a switch for everything that uses
// it. Shown as a tab of the house window, at the power box on the house room's
// wall, and from every electric thing.

import { POWER_MAKE, POWER_USE, fuelLeft, powerHome, powerPlan, type PowerKind, type PowerPlan } from '../../shared/sim/power';
import { HOUSE_UPGRADES } from '../../shared/sim/actions';
import { isNightTime } from '../../shared/sim/fishing';
import { count } from '../../shared/sim/inventory';
import type { Struct } from '../../shared/sim/types';
import { ctx } from '../ctx';
import { state } from '../state';
import { closeSheet, fmtSpan, fmtTime, h, icon, itemName, openSheet } from './core';
import { refreshSoon, ticking } from './live';
import { UPG_TEXT, housePic, matLine, skyPic, upgHead } from './upg';

const act = (a: string, extra: Record<string, unknown> = {}) => ctx.act(a, extra);

export const BOLT_SVG = '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M7.6 0.6 1.2 11.4h4.5L4 19.4l6.8-11.2H6.3L8.2 0.6z"/></svg>';
export function boltIcon(): HTMLElement {
  return h('span', { class: 'pw-bolt', html: BOLT_SVG });
}

const KIND: Record<PowerKind, string> = { sustainable: '친환경', fuel: '연료' };

function planOf(home: Struct): PowerPlan {
  return powerPlan(home, state.structs.values(), state.serverTime, !isNightTime(state.dayTime()));
}

/** What the window shows, to tell when it must be drawn again. */
function planKey(home: Struct, p: PowerPlan): string {
  return [p.supply, p.demand, p.used, home.house!.power, p.kinds.sustainable.now, p.kinds.fuel.now, ...p.things.map((t) => `${t.s.id}${t.on ? 1 : 0}${t.s.off ? 1 : 0}`), ...p.yard.map((y) => `${y.s.id}:${y.make}`)].join();
}

/** The power window of a house (or tent) on its own. */
export function openPower(homeId: number) {
  const home = state.structs.get(homeId);
  if (!home?.house) return closeSheet();
  openSheet('power:' + homeId, '전력', powerView(home), { full: true, refresh: () => openPower(homeId) });
}

/** A little on/off switch. */
function toggle(on: boolean, label: string, flip: () => void): HTMLElement {
  return h('button', { class: 'pw-sw' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': label, onclick: flip }, h('i'));
}

/** How the power stands, in a few words. */
function standing(home: Struct, p: PowerPlan): { cls: 'ok' | 'short' | 'none'; text: string } {
  const hd = home.house!;
  const dark = isNightTime(state.dayTime());
  if (!p.supply) {
    if (p.kinds.sustainable.max && hd.power === 'sustainable' && dark) return { cls: 'none', text: '밤이라 태양광이 쉬고 있어요. 아침이 되면 다시 만들어요.' };
    if (hd.power === 'fuel') return { cls: 'none', text: '발전기에 연료가 없어요. 아래에서 연료를 넣으세요.' };
    if (p.yard.length) return { cls: 'none', text: dark ? '지금은 만드는 전력이 없어요. 밤에는 태양광이 쉬어요.' : '지금은 만드는 전력이 없어요. 휴대용 발전기에 연료를 넣으세요.' };
    return { cls: 'none', text: hd.stage === 'house' ? '아직 전력이 없어요. 아래에서 송신기와 발전 시설을 지으세요.' : '아직 전력이 없어요.' };
  }
  if (p.demand > p.supply) return { cls: 'short', text: `${p.demand - p.supply} 모자라서 ${p.things.filter((t) => !t.on && !t.s.off).length}개가 멈췄어요. 아래에서 끄거나 더 지으세요.` };
  if (!p.demand) return { cls: 'ok', text: '지금 전력을 쓰는 물건이 없어요.' };
  return { cls: 'ok', text: p.supply > p.demand ? `넉넉해요. ${p.supply - p.demand} 남아요.` : '딱 맞게 쓰고 있어요. 더 놓으려면 전력을 늘리세요.' };
}

/** Used / made, as a number and a bar. */
function gauge(home: Struct, p: PowerPlan): HTMLElement {
  const st = standing(home, p);
  const full = Math.max(p.supply, p.demand, 1);
  return h('div', { class: 'pw-gauge ' + st.cls },
    h('div', { class: 'pw-nums' }, boltIcon(),
      h('span', { class: 'pw-num' }, h('small', null, '쓰는 전력'), h('b', null, p.demand)),
      h('span', { class: 'pw-slash' }, '/'),
      h('span', { class: 'pw-num' }, h('small', null, '만드는 전력'), h('b', null, p.supply))),
    h('div', { class: 'pw-bar' },
      h('i', { class: 'use', style: `width:${(Math.min(p.demand, p.supply) / full) * 100}%` }),
      p.demand > p.supply ? h('i', { class: 'lack', style: `width:${((p.demand - p.supply) / full) * 100}%` }) : null),
    h('div', { class: 'pw-state' }, st.text));
}

export function powerView(home: Struct): HTMLElement {
  const hd = home.house!;
  const me = state.me!;
  const id = home.id;
  const plan = planOf(home);
  const house = hd.stage === 'house';
  const dark = isNightTime(state.dayTime());
  const wrap = h('div', { class: 'upg pw' });
  const group = (tag: string, ...items: (HTMLElement | null)[]) => h('div', { class: 'upg-group' }, h('div', { class: 'upg-tag' }, tag), ...items);

  // --- which kind the house runs on
  const kindBtn = (kind: PowerKind) => {
    const k = plan.kinds[kind];
    const on = hd.power === kind;
    const left = fuelLeft(hd, state.serverTime);
    const sub = !k.max ? (kind === 'fuel' ? '대형 발전기가 없어요' : '태양광·풍력이 없어요')
      : kind === 'fuel' ? (left > 0 ? `${k.max} · 연료 ${fmtSpan(Math.ceil(left / 60) * 60)}` : `${k.max} · 연료 없음`)
      : k.now < k.max ? `지금 ${k.now} · 낮 ${k.max}` : `${k.max}`;
    return h('button', {
      class: 'pw-kind' + (on ? ' on' : '') + (k.max ? '' : ' off'),
      onclick: () => !on && act('house', { id, op: 'power', path: kind, self: true }),
    }, h('b', null, KIND[kind], on ? h('span', { class: 'pw-using' }, '사용 중') : null), h('small', null, sub));
  };
  wrap.append(h('div', { class: 'pw-top' }, gauge(home, plan),
    house ? h('div', { class: 'pw-pick' }, h('div', { class: 'pw-pick-t' }, '어떤 전력을 쓸까요?'), h('div', { class: 'pw-kinds' }, kindBtn('sustainable'), kindBtn('fuel'))) : null));

  // --- what makes it
  const flags: Record<string, boolean> = { transmitter: hd.transmitter, solar: hd.solar, windmill: hd.windmill, generator: hd.generator };
  const look = { floors: hd.floors === 2 ? 2 as const : 1 as const, color: hd.colorSet ? hd.color : '', transmitter: hd.transmitter, solar: hd.solar, windmill: hd.windmill, generator: hd.generator };
  const build = (what: 'transmitter' | 'solar' | 'windmill' | 'generator', badge?: string) => {
    const [name, sub] = UPG_TEXT[what];
    const done = flags[what];
    const locked = !done && what !== 'transmitter' && !hd.transmitter;
    const body = h('div', { class: 'upg-body' }, upgHead(name, done && what !== 'generator' ? '' : sub, badge, done));
    const el = h('div', { class: 'upg-item' + (done ? ' is-done' : '') + (locked ? ' is-locked' : '') }, housePic({ ...look, [what]: true }), body);
    if (done) return el;
    if (locked) body.append(h('div', { class: 'upg-lock' }, '전력 송신기를 먼저 지으세요.'));
    const paid = hd.paid?.[what] ?? {};
    for (const c of HOUSE_UPGRADES[what].cost) {
      body.append(matLine(c.id, Math.min(c.n, paid[c.id] ?? 0), c.n, count(me.inv, c.id), locked ? null : () => act('house', { id, op: 'upgrade', what, item: c.id, self: true })));
    }
    return el;
  };
  let make: HTMLElement[] = [];
  if (house) {
    const gen = build('generator', `+${POWER_MAKE.generator}`);
    if (hd.generator) {
      const fuel = count(me.inv, 'fuel');
      const left = h('span', { class: 'upg-n' });
      ticking(left, () => {
        const t = fuelLeft(hd, state.serverTime);
        left.textContent = t > 0 ? `${fmtTime(t)}${hd.power === 'fuel' ? '' : ' (멈춤)'}` : '연료 없음';
      });
      gen.querySelector('.upg-body')!.append(h('div', { class: 'upg-mat' }, icon('fuel', undefined, { small: true }), left,
        h('span', { class: 'upg-bag' + (fuel ? '' : ' none') }, `가방 ${fuel}`),
        h('button', { class: 'btn small' + (fuel ? '' : ' disabled'), onclick: () => fuel && act('house', { id, op: 'fuel', n: 1, self: true }) }, '1통 넣기')));
    }
    make = [
      group('송신기', build('transmitter')),
      group('친환경', build('solar', `낮 +${POWER_MAKE.solar}`), build('windmill', `+${POWER_MAKE.windmill}`)),
      group('연료', gen),
    ];
  } else make = [group('집 전력', h('div', { class: 'upg-item' }, h('div', { class: 'upg-body' }, upgHead('텐트에는 집 전력이 없어요', '통나무집으로 업그레이드하면 태양광·풍력·대형 발전기를 지을 수 있어요.'))))];
  // things of the yard that make power
  const yard = new Map<string, { n: number; make: number }>();
  for (const y of plan.yard) {
    const had = yard.get(y.s.kind) ?? { n: 0, make: 0 };
    yard.set(y.s.kind, { n: had.n + 1, make: had.make + y.make });
  }
  const yardRows = [...yard].map(([kind, y]) => h('div', { class: 'pw-row' }, skyPic(icon(kind, undefined, { small: true })),
    h('div', { class: 'pw-row-t' }, h('div', null, itemName(kind), y.n > 1 ? h('span', { class: 'gh-n' }, `×${y.n}`) : null), h('small', null, y.make ? '만드는 중' : kind === 'solar_panel' ? '밤이라 쉬는 중' : '연료 없음')),
    h('span', { class: 'pw-use' + (y.make ? ' plus' : '') }, `+${y.make}`)));
  make.push(group('마당에 놓은 것', ...yardRows, yardRows.length ? null : h('div', { class: 'upg-sub pw-note' }, `${itemName('solar_panel')}(낮 +${POWER_MAKE.solar_panel})이나 ${itemName('portable_gen')}(+${POWER_MAKE.portable_gen})를 마당에 놓으면 여기에 더해져요.`)));

  // --- what uses it, first served first
  const kinds = new Map<string, PowerPlan['things']>();
  for (const t of plan.things) kinds.set(t.s.kind, [...(kinds.get(t.s.kind) ?? []), t]);
  const rows = [...kinds].map(([kind, list]) => {
    const want = list.filter((t) => !t.s.off);
    const run = list.filter((t) => t.on).length;
    const [cls, text] = !want.length ? ['off', '꺼 둠'] : !run ? ['short', '전력이 모자라 멈춤'] : run < list.length ? ['part', `${list.length}개 중 ${run}개 작동 중`] : ['ok', '작동 중'];
    return h('div', { class: 'pw-row ' + cls }, skyPic(icon(kind, undefined, { small: true })),
      h('div', { class: 'pw-row-t' }, h('div', null, itemName(kind), list.length > 1 ? h('span', { class: 'gh-n' }, `×${list.length}`) : null), h('small', null, text)),
      h('span', { class: 'pw-use' }, `-${list[0].use * list.length}`),
      toggle(want.length > 0, itemName(kind), () => act('house', { id, op: 'switch', kind, on: !want.length, self: true })));
  });
  const use = group('전력 쓰는 곳', ...rows,
    h('div', { class: 'upg-sub pw-note' }, rows.length ? '모자라면 위에 있는 것부터 켜져요. 안 쓰는 것은 꺼 두세요.' : '아직 전력을 쓰는 물건이 없어요. 온실·사우나·전기 우물·스프링클러·전등·포탑을 놓으면 여기에 나와요.'));
  wrap.append(h('div', { class: 'upg-cols' }, h('div', { class: 'upg-col' }, use, ...(rows.length > 3 ? [] : make.splice(-1))), h('div', { class: 'upg-col' }, ...make)));

  if (dark && plan.kinds.sustainable.max && hd.solar && hd.power === 'sustainable' && plan.supply) {
    wrap.querySelector('.pw-state')?.append(h('span', { class: 'pw-night' }, ` 밤이라 태양광(${POWER_MAKE.solar})은 쉬어요.`));
  }
  const key = planKey(home, plan);
  let drawn = false;
  ticking(wrap, () => {
    if (!drawn) return void (drawn = true);
    const now = state.structs.get(id);
    if (now?.house && planKey(now, planOf(now)) !== key) refreshSoon();
  });
  return wrap;
}

/** A short line on a house's power with a button to its window. */
export function powerSummary(home: Struct): HTMLElement {
  const plan = planOf(home);
  return h('div', { class: 'upg-item' }, h('div', { class: 'upg-body' }, gauge(home, plan)));
}

/** In an electric thing's own window: what it uses, whether it runs, its switch, and the way to the power window. */
export function powerLine(s: Struct): HTMLElement | null {
  const use = POWER_USE[s.kind];
  if (!use) return null;
  const home = powerHome(state.structs.values(), s);
  const mine = s.owner === state.me?.pid;
  const text = s.off ? '꺼 둠' : s.powered ? '작동 중' : !home ? '내 집이나 텐트 마당에 있어야 전력을 받아요' : planOf(home).supply ? '전력이 모자라 멈춤' : '전력이 없어 멈춤';
  return h('div', { class: 'card pw-line ' + (s.off ? 'off' : s.powered ? 'ok' : 'short') },
    boltIcon(),
    h('div', { class: 'pw-row-t' }, h('div', null, `전력 ${use}`), h('small', null, text)),
    home && mine ? h('button', { class: 'btn small ghost', onclick: () => openPower(home.id) }, '전력 창') : null,
    home && mine ? toggle(!s.off, '전원', () => act('house', { id: home.id, op: 'switch', sid: s.id, on: !!s.off, self: true })) : null);
}
