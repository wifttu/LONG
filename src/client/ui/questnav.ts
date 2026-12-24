// Where my active quests send me: places to visit, people to talk to, and whoever
// hears the report once everything is done. Drawn on the full map and the minimap.

import { SURFACE_H } from '../../shared/constants';
import { ITEMS } from '../../shared/data/items';
import { QUESTS } from '../../shared/data/progress';
import { SHOPS } from '../../shared/data/shops';
import { objectiveValue } from '../../shared/sim/actions';
import type { MeState } from '../../shared/sim/types';
import { state } from '../state';
import { compPct, drawArt } from './core';

export interface QuestTarget {
  x: number;
  y: number;
  /** short text for the map */
  label: string;
  /** all done: go back to the giver */
  turnIn: boolean;
}

function npcSpot(shop: string): { x: number; y: number } | null {
  const n = state.map.npcs.find((s) => s.shop === shop);
  return n ? { x: n.x, y: n.y } : null;
}

export function questTargets(me: MeState | null): QuestTarget[] {
  if (!me) return [];
  const out: QuestTarget[] = [];
  for (const q of me.quests) {
    const def = QUESTS[q.id];
    if (!def) continue;
    let allDone = true;
    def.objectives.forEach((o, i) => {
      const v = objectiveValue(null, me, q.id, i, o, (c) => compPct(me, c));
      if (v.cur >= v.need) return;
      allDone = false;
      if (o.type === 'visit') {
        const r = state.map.regions.find((x) => x.id === o.loc);
        if (r) out.push({ x: r.x, y: r.y, label: r.name, turnIn: false });
      } else if (o.type === 'have') {
        // something a shop sells: the nearest place that sells it
        const at = state.myEnt();
        let best: { x: number; y: number } | null = null;
        let bd = Infinity;
        for (const n of state.map.npcs) {
          if (!SHOPS[n.shop]?.sells?.some((l) => l.id === o.id) || n.y >= SURFACE_H * 32) continue;
          const d = at ? Math.hypot(n.x - at.rx, n.y - at.ry) : 0;
          if (d < bd) {
            bd = d;
            best = { x: n.x, y: n.y };
          }
        }
        if (best) out.push({ ...best, label: `${ITEMS[o.id]?.name ?? o.id} 구매`, turnIn: false });
      } else if (o.type === 'talk') {
        const s = npcSpot(o.npc);
        if (s) out.push({ ...s, label: def.name, turnIn: false });
      }
    });
    if (allDone) {
      const s = npcSpot(def.report ?? def.giver);
      if (s) out.push({ ...s, label: '완료 보고: ' + def.name, turnIn: true });
    }
  }
  return out;
}

/** A gold pin with '!' (or a green one with a tick when it's time to hand in). */
export function drawQuestPin(g: CanvasRenderingContext2D, x: number, y: number, r: number, turnIn: boolean) {
  g.save();
  g.fillStyle = turnIn ? '#3c9f66' : '#f6b73c';
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(1.5, r * 0.22);
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff';
  g.font = `${Math.round(r * 1.4)}px Jua, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(turnIn ? '✓' : '!', x, y + r * 0.08);
  g.restore();
}

/** A small speech-bubble marker for a person you can talk or trade with. */
export function drawNpcPin(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.fillStyle = 'rgba(255, 250, 238, 0.92)';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  drawArt(g, 'ui_chat', x - r * 0.8, y - r * 0.8, r * 1.6);
}
