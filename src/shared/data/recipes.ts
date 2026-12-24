// Workbench crafting and cooking recipes.
// Crafting uses exact item ids. Cooking uses either item ids or cook tags,
// so "fish + spice" works with any fish and any spice.

import { ITEMS } from './items';

export interface Ingredient {
  id?: string;   // exact item id
  tag?: string;  // any item carrying this cook tag
  n: number;
}

export interface Recipe {
  id: string;
  out: string;
  outN: number;
  inputs: Ingredient[];
  station: 'workbench' | 'adv_workbench' | 'cook';
  blueprint?: boolean;  // must be studied first
}

export const RECIPES: Recipe[] = [];
const byId: Record<string, Recipe> = {};

function craft(out: string, inputs: [string, number][], opts: { n?: number; bp?: boolean; adv?: boolean; id?: string } = {}) {
  const r: Recipe = {
    id: opts.id ?? out,
    out,
    outN: opts.n ?? 1,
    inputs: inputs.map(([id, n]) => ({ id, n })),
    station: opts.adv ? 'adv_workbench' : 'workbench',
    blueprint: opts.bp,
  };
  if (byId[r.id]) throw new Error('duplicate recipe ' + r.id);
  for (const i of r.inputs) if (!ITEMS[i.id!]) throw new Error(`recipe ${r.id}: unknown input ${i.id}`);
  if (!ITEMS[out]) throw new Error(`recipe ${r.id}: unknown output ${out}`);
  RECIPES.push(r);
  byId[r.id] = r;
}

function cook(out: string, inputs: (string | [string, number])[], opts: { bp?: boolean; id?: string; n?: number } = {}) {
  // Inputs: 'tag:fish' or 'id:bread' or ['tag:fish', 2]
  const list: Ingredient[] = inputs.map((x) => {
    const [key, n] = Array.isArray(x) ? x : [x, 1];
    const [kind, val] = key.split(':');
    return kind === 'tag' ? { tag: val, n } : { id: val, n };
  });
  const r: Recipe = { id: opts.id ?? 'cook_' + out, out, outN: opts.n ?? 1, inputs: list, station: 'cook', blueprint: opts.bp };
  if (byId[r.id]) throw new Error('duplicate recipe ' + r.id);
  if (!ITEMS[out]) throw new Error(`recipe ${r.id}: unknown output ${out}`);
  for (const i of list) if (i.id && !ITEMS[i.id]) throw new Error(`recipe ${r.id}: unknown input ${i.id}`);
  RECIPES.push(r);
  byId[r.id] = r;
}

// ---------------------------------------------------------------- workbench
craft('plank', [['wood', 4]]);
craft('juniper_plank', [['juniper', 4]]);
craft('fence', [['wood', 2]], { n: 2 });
craft('gate', [['wood', 3]]);
craft('lock_door', [['plank', 2], ['metal_parts', 2]]);
craft('bench', [['plank', 2], ['juniper_plank', 1]]);
craft('stool', [['plank', 3]]);
craft('table', [['plank', 4]]);
craft('sign', [['plank', 2], ['wood', 2]]);
craft('planter', [['tarp', 3], ['wood', 3]]);
craft('slab_planter', [['plank', 2], ['tarp', 1]]);
craft('container', [['plank', 6], ['metal_parts', 1]]);
craft('matches', [['wood', 5]]);
craft('bonfire', [['wood', 20], ['stone', 5]]);
craft('metal_parts', [['gear', 1], ['metal_sheet', 1], ['metal_block', 1]]);
craft('metal_sheet', [['metal_scrap', 3]]);
craft('metal_block', [['metal_scrap', 4]]);
craft('gear', [['metal_scrap', 2]]);
craft('titanium_ingot', [['titanium_ore', 3]]);
craft('solar_kit', [['gear', 3], ['battery', 1]], { bp: true });
craft('solar_panel', [['solar_kit', 1], ['metal_sheet', 2], ['metal_parts', 1]]);
craft('lamp_post', [['bulb', 1], ['solar_panel', 1], ['plank', 1]]);
craft('village_lamp', [['bulb', 2], ['solar_panel', 1], ['metal_parts', 2]], { bp: true });
craft('satcom', [['metal_sheet', 2], ['circuit', 1], ['antenna', 1]]);
craft('shotgun', [['kit_shotgun', 1], ['barrel_short', 1], ['stock_wood', 1], ['metal_parts', 1]]);
craft('assault', [['kit_assault', 1], ['barrel_long', 1], ['stock_wood', 1], ['metal_parts', 1]]);
craft('smg', [['kit_smg', 1], ['barrel_short', 1], ['stock_wood', 1], ['metal_parts', 1]]);
craft('semi_rifle', [['kit_semi', 1], ['barrel_long', 1], ['stock_wood', 1], ['metal_parts', 1]]);
craft('auto_shotgun', [['kit_autoshotgun', 1], ['barrel_short', 1], ['stock_steel', 1], ['metal_parts', 1]]);
craft('modern_rifle', [['kit_modern', 1], ['barrel_long', 1], ['stock_steel', 1], ['metal_parts', 1]], { bp: true });
craft('burst_rifle', [['kit_modern', 1], ['barrel_long', 1], ['stock_wood', 1], ['metal_parts', 1]], { bp: true });
craft('sniper', [['kit_sniper', 1], ['barrel_long', 1], ['stock_steel', 1], ['metal_parts', 1]]);
craft('auto_pistol', [['kit_autopistol', 1], ['barrel_short', 1], ['stock_steel', 1], ['metal_parts', 1]], { bp: true });
craft('machinegun', [['kit_mg', 1], ['barrel_long', 1], ['stock_steel', 1], ['metal_parts', 2], ['metal_sheet', 3]], { bp: true, adv: true });
craft('auto_defender', [['assault', 1], ['battery', 1], ['metal_parts', 1], ['kit_turret', 1]]);
craft('marksman', [['sniper', 1], ['battery', 2], ['metal_parts', 1], ['kit_turret', 1]]);
craft('adv_workbench', [['workbench', 1], ['battery', 1], ['metal_parts', 2]], { bp: true });
craft('big_grenade', [['grenade', 4]]);
craft('rod_tele', [['rod', 1], ['metal_parts', 1]]);
craft('rod_bait', [['rod', 1], ['metal_parts', 1], ['gear', 2]], { bp: true });
craft('rod_fortune', [['rod', 1], ['metal_parts', 2], ['gold_ingot', 1]], { bp: true });
craft('sofa', [['plank', 3], ['tarp', 2]], { bp: true });
craft('sprinkler', [['metal_parts', 1], ['water_bottle', 2], ['gear', 1]], { bp: true });
craft('disassembler', [['metal_parts', 3], ['gear', 2], ['battery', 1]], { bp: true });
craft('portable_gen', [['metal_parts', 4], ['fuel', 2], ['gear', 1]], { bp: true });
craft('arrow_box', [['wood', 2], ['hazel_feather', 1]], { n: 5 });
craft('fence_mint', [['fence', 1], ['paint_mint', 1]], { n: 1 });
craft('fence_blush', [['fence', 1], ['paint_blush', 1]], { n: 1 });
craft('stone_wall', [['stone', 20], ['metal_scrap', 2]]);
craft('shooting_plate', [['metal_sheet', 4], ['titanium_ingot', 1]]);
craft('hot_pack', [['fuel', 1], ['tarp', 1]], { n: 3 });
// regional things: each needs what only one part of the islands gives
craft('hat_polar', [['polar_pelt', 2], ['wolf_pelt', 1]]);
craft('frost_lamp', [['frost_crystal', 4], ['metal_scrap', 2]]);
craft('mushroom_lamp', [['poison_mushroom', 4], ['empty_bottle', 1]]);
craft('deer_pack', [['deer_hide', 3], ['old_wood', 4]]);
craft('old_table', [['old_wood', 8]]);
craft('obsidian_pickaxe', [['pickaxe', 1], ['obsidian', 4]]);
craft('obsidian_brazier', [['obsidian', 6], ['sulfur', 3], ['stone', 10]]);
craft('sulfur_pack', [['sulfur', 2], ['tarp', 1]], { n: 3 });
// fish displays
craft('fish_tank', [['plank', 4], ['metal_sheet', 2], ['empty_bottle', 4], ['water_bottle', 2]]);
craft('fish_mount', [['plank', 3], ['metal_scrap', 1]]);
// Seeds from 4 harvested plants (berries make bush seeds).
for (const id of ['cloudberry', 'mezereon', 'raspberry', 'blackberry', 'blueberry', 'lingonberry', 'kingcup', 'windflower', 'hepatica', 'poppy', 'black_lotus', 'wheat', 'sugar_beet', 'pumpkin', 'potato', 'chili', 'carrot', 'onion', 'cucumber', 'cabbage']) {
  craft('seed_' + id, [[id, 4]]);
}

// ---------------------------------------------------------------- cooking
// Single fish/meat cooking is handled through ItemDef.cooksTo.
cook('flour', [['id:wheat', 4]]);
cook('sugar', [['id:sugar_beet', 4]]);
cook('bread', [['tag:flour', 3]]);
cook('croissant', [['tag:flour', 3], 'tag:butter']);
cook('cake', [['tag:flour', 3], 'tag:milk', 'tag:sugar']);
cook('jam_croissant', ['tag:croissant', 'tag:jam']);
cook('berry_pie', [['tag:flour', 3], 'tag:sugar', 'tag:berry']);
cook('pumpkin_pie', [['tag:flour', 3], 'tag:pumpkin']);
cook('apple_pie', [['tag:flour', 3], 'tag:sugar', 'tag:apple']);
cook('seasoned_fish', ['tag:fish', 'tag:spice']);
cook('fish_sandwich', ['tag:fish', 'tag:bread']);
cook('fish_chips', ['tag:fish', 'tag:potato', 'tag:oil']);
cook('fish_soup', [['tag:fish', 2], 'tag:water', 'tag:spice']);
cook('fish_veg', ['tag:fish', 'tag:veg']);
cook('fish_bowl', [['tag:fish', 3]]);
cook('seasoned_meat', ['tag:meat', 'tag:spice']);
cook('sauteed_meat', ['tag:meat', 'tag:oil']);
cook('meat_pie', [['tag:flour', 3], 'tag:meat', 'tag:oil']);
cook('fried_meat', ['tag:meat', 'tag:oil', 'tag:veg']);
cook('battered_meat', ['tag:meat', 'tag:flour', 'tag:oil', 'tag:milk']);
cook('meat_soup', ['tag:meat', 'tag:veg', 'tag:water', 'tag:spice']);
cook('cabbage_roll', ['tag:cabbage', 'tag:meat']);
cook('meat_veg', ['tag:meat', 'tag:veg']);
cook('crab_shrooms', ['tag:crab', 'tag:mushroom', 'tag:potato']);
cook('roasted_veg', [['tag:veg', 3]]);
cook('roasted_mush', [['tag:mushroom', 3]]);
cook('mush_salad', [['tag:mushroom', 2], 'tag:veg']);
cook('caramel_carrot', ['tag:carrot', 'tag:sugar']);
cook('sandwich', ['tag:bread', 'tag:veg']);
cook('chanterelle_soup', [['tag:chanterelle', 2], 'tag:flour', 'tag:spice']);
cook('cloudberry_jam', [['id:cloudberry', 3], 'tag:sugar']);
cook('raspberry_jam', [['id:raspberry', 3], 'tag:sugar']);
cook('blackberry_jam', [['id:blackberry', 3], 'tag:sugar']);
cook('blueberry_jam', [['id:blueberry', 3], 'tag:sugar']);
cook('lingonberry_jam', [['id:lingonberry', 3], 'tag:sugar']);
cook('mezereon_jam', [['id:mezereon', 3], 'tag:sugar']);
cook('berry_salad', [['tag:berry', 3]]);
cook('onion_rings', ['tag:onion', 'tag:flour', 'tag:oil']);
cook('energy_mild', [['tag:sugar', 3], 'id:kingcup']);
cook('energy_normal', [['tag:sugar', 3], 'id:windflower']);
cook('energy_strong', [['tag:sugar', 3], 'id:hepatica']);
cook('energy_shock', [['tag:sugar', 3], 'id:black_lotus'], { bp: true, id: 'cook_energy_shock' });
cook('coffee', [['tag:coffee', 3], 'tag:water']);
cook('tea', [['tag:tea', 3], 'tag:water']);
cook('poison_extract', [['id:mezereon', 2]]);
cook('poison_bread', ['id:bread', 'id:poison_extract']);
// regional dishes
cook('seafood_soup', ['tag:crab', 'tag:oyster', 'tag:water']);
cook('frost_sorbet', ['tag:ice', ['tag:berry', 2], 'tag:sugar']);
cook('swamp_stew', [['tag:poison', 2], 'tag:meat', 'tag:water']);

export function recipe(id: string): Recipe | undefined {
  return byId[id];
}

function itemHasTag(itemId: string, tag: string): boolean {
  const d = ITEMS[itemId];
  return !!d && !!d.cookTags && d.cookTags.includes(tag);
}

/**
 * Find the cooking recipe that uses exactly the given ingredients
 * (every unit must be consumed). Returns null if nothing matches.
 */
export function matchCooking(stacks: { id: string; n: number }[], known: (r: Recipe) => boolean): Recipe | null {
  const units: string[] = [];
  for (const s of stacks) for (let i = 0; i < s.n; i++) units.push(s.id);
  if (units.length === 0) return null;
  if (units.length === 1) return null; // single items use cooksTo
  const candidates = RECIPES.filter((r) => r.station === 'cook' && known(r));
  // Prefer recipes with exact ids, then more specific tags (fewer generic 'veg'/'berry').
  candidates.sort((a, b) => specificity(b) - specificity(a));
  for (const r of candidates) {
    const total = r.inputs.reduce((s, i) => s + i.n, 0);
    if (total !== units.length) continue;
    if (assign(units, r.inputs)) return r;
  }
  return null;
}

function specificity(r: Recipe): number {
  let s = 0;
  for (const i of r.inputs) s += (i.id ? 3 : ['veg', 'berry', 'fish', 'meat', 'mushroom'].includes(i.tag!) ? 1 : 2) * i.n;
  return s;
}

function assign(units: string[], reqs: Ingredient[]): boolean {
  const need = reqs.map((r) => r.n);
  const fits = (u: string, r: Ingredient) => (r.id ? r.id === u : itemHasTag(u, r.tag!));
  const rec = (i: number): boolean => {
    if (i === units.length) return need.every((n) => n === 0);
    for (let k = 0; k < reqs.length; k++) {
      if (need[k] > 0 && fits(units[i], reqs[k])) {
        need[k]--;
        if (rec(i + 1)) return true;
        need[k]++;
      }
    }
    return false;
  };
  return rec(0);
}

/**
 * What the general store will pay against for an item: its listed value, but
 * for things made at a workbench never more than a little over what their
 * materials are worth (otherwise crafting furniture from wood and selling it
 * was an endless money machine). Uses the cheapest workbench recipe.
 */
const worthMemo = new Map<string, number>();
export function storeWorth(id: string, depth = 0): number {
  const hit = worthMemo.get(id);
  if (hit !== undefined) return hit;
  const base = ITEMS[id]?.value ?? 0;
  let best = base;
  if (depth < 6) {
    for (const r of RECIPES) {
      if (r.out !== id || r.station === 'cook' || r.inputs.some((i) => !i.id)) continue;
      const mats = r.inputs.reduce((s, i) => s + storeWorth(i.id!, depth + 1) * i.n, 0) / Math.max(1, r.outN);
      best = Math.min(best, Math.ceil(mats * 1.25));
    }
  }
  if (depth === 0) worthMemo.set(id, best);
  return best;
}

// ---------------------------------------------------------------- taking things apart
/** Only made things come apart: crafted items, equipment and furniture. Food, fish, raw resources, seeds and the like don't. */
const COMES_APART = new Set(['weapon', 'tool', 'furniture', 'gadget', 'back', 'belt', 'hat']);
/** Made things without a recipe that are not simply metal parts or planks. An empty list: nothing useful comes out. */
const PARTS: Record<string, Part[]> = {
  shop_counter: [], map_item: [],
  rod: [{ id: 'wood', n: 2 }], saddle: [{ id: 'deer_hide', n: 2 }], boat: [{ id: 'plank', n: 4 }],
};

export interface Part {
  id: string;
  n: number;
}

/**
 * What the disassembler gives for one item: half of what one of them cost to
 * make (a material used once comes back, a bulb always comes out whole). Things
 * made several at a time from less than one material each give nothing, so
 * nothing can be multiplied by making it and taking it apart again.
 */
export function partsOf(id: string): Part[] {
  const def = ITEMS[id];
  if (!def || def.cat === 'seed') return [];
  if (PARTS[id]) return PARTS[id];
  const r = RECIPES.find((x) => x.out === id && x.station !== 'cook');
  if (r) {
    return r.inputs.map((i) => {
      const cost = i.n / r.outN;
      return { id: i.id!, n: cost < 1 ? 0 : i.id === 'bulb' ? Math.floor(cost) : Math.max(1, Math.floor(cost / 2)) };
    }).filter((x) => x.n > 0);
  }
  if (!COMES_APART.has(def.cat)) return [];
  if (def.cat === 'weapon' || def.cat === 'tool') return [{ id: 'metal_parts', n: 1 }, { id: 'gear', n: 1 }];
  return def.cat === 'furniture' ? [{ id: 'plank', n: 2 }] : [{ id: 'metal_scrap', n: 1 }];
}
