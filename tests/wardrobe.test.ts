// The wardrobe: hats, things on the face and the neck, backpacks and clothes
// picked before a game. Looks only, some of them bought in the store.

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMOTES } from '../src/shared/data/emotes';
import {
  CLOTH_COLORS, DEFAULT_LOOK, DEFAULT_LOOK_CODE, LOOK_SIZES, OFFERED, OUTFITS, decodeLook, encodeLook, ownedLook, randomLook, soldIn, type LookParts,
} from '../src/shared/data/looks';
import { STORE_SKINS, isStoreId } from '../src/shared/data/skins';
import { CLOTHES, FACES, HATS, NECKS, PACKS, SOLD, THEMES, rankOf, wearId } from '../src/shared/data/wardrobe';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { createWorld } from '../src/shared/sim';

// the pictures on some things are painted on a canvas; one that draws nothing is enough here
const nothing: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 8 }) : nothing), apply: () => nothing, set: () => true });
const canvas = (): object => {
  const c: Record<string, unknown> = { width: 0, height: 0, style: {} };
  const pixels = (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
  c.getContext = () => new Proxy({}, { get: (_t, k) => (k === 'canvas' ? c : k === 'getImageData' ? pixels : nothing), set: () => true });
  return c;
};
Object.assign(globalThis, { document: { createElement: canvas } });

const LISTS = { hat: HATS, face: FACES, neck: NECKS, pack: PACKS } as const;
const SLOTS = Object.keys(LISTS) as (keyof typeof LISTS)[];
const at = (slot: keyof typeof LISTS, id: string) => LISTS[slot].findIndex((d) => d.id === id);
const outfit = (id: string) => OUTFITS.indexOf(id as (typeof OUTFITS)[number]);
/** counts up, so that every choice turns up sooner or later */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('the things in the wardrobe', () => {
  it('each list starts with nothing, and a look code can hold every thing and colouring in it', () => {
    for (const slot of SLOTS) {
      const list = LISTS[slot];
      expect(list[0].id).toBe('');
      expect(list.length).toBeLessThanOrEqual(36 * 36);
      expect(new Set(list.map((d) => d.id)).size).toBe(list.length);
      expect(new Set(list.map((d) => d.name)).size).toBe(list.length);
      for (const d of list) {
        expect(d.colors.length).toBeGreaterThan(0);
        expect(d.colors.length).toBeLessThanOrEqual(LOOK_SIZES[`${slot}Color`]);
        // ('': in the colour of the hair)
        for (const set of d.colors) for (const c of set) expect(c).toMatch(/^(#[0-9a-f]{6})?$/);
      }
    }
  });

  it('every set of clothes on offer has a name and ready-made colours a look code knows', () => {
    for (const i of OFFERED.outfit) {
      const d = CLOTHES[OUTFITS[i]];
      expect(d.id).toBe(OUTFITS[i]);
      expect(d.sets.length).toBe(4);
      for (const c of d.sets.flat()) expect(CLOTH_COLORS).toContain(c);
    }
  });

  it('a few things of each kind are free, and the store sells the rest at its three prices', async () => {
    const { STORE_ITEMS } = await import('../src/client/store');
    const all = [...SLOTS.flatMap((slot) => LISTS[slot].slice(1).map((d) => ({ slot: slot as string, ...d }))), ...OFFERED.outfit.map((i) => ({ slot: 'outfit', ...CLOTHES[OUTFITS[i]] }))];
    for (const slot of [...SLOTS, 'outfit']) expect(all.filter((d) => d.slot === slot && !d.price).length).toBeGreaterThan(0);
    for (const d of all) {
      const id = `${d.slot}_${d.id}`;
      const item = STORE_ITEMS.find((i) => i.id === id);
      expect([0, 300, 500, 1000]).toContain(d.price);
      expect(SOLD.has(id)).toBe(d.price > 0);
      expect(item ? [item.kind, item.name, item.price, item.grade, item.slot] : null).toEqual(d.price ? ['wear', d.name, d.price, rankOf(d.price), d.slot] : null);
    }
    // no two things in the store share a name in what a player owns
    expect(new Set(STORE_ITEMS.map((i) => i.id)).size).toBe(STORE_ITEMS.length);
    expect(STORE_ITEMS.every((i) => isStoreId(i.id))).toBe(true);
  });

  it('everything belongs to a theme, and has its ready-made picture', () => {
    const themes = new Set(THEMES.map(([t]) => t));
    const { cols, rows } = { cols: 6, rows: 8 }; // wearshelf.ts STILLS
    for (const slot of [...SLOTS, 'outfit'] as const) {
      const things = slot === 'outfit' ? OFFERED.outfit.map((i) => CLOTHES[OUTFITS[i]]) : LISTS[slot].slice(1);
      for (const d of things) expect(themes.has(d.theme), `${slot} ${d.id}`).toBe(true);
      const many = slot === 'outfit' ? OUTFITS.length : LISTS[slot].length - 1;
      for (let n = 0; n < Math.ceil(many / (cols * rows)); n++) expect(existsSync(`public/assets/store/wear_${slot}_${n}.webp`), `${slot} ${n}`).toBe(true);
    }
    for (const [t, label] of THEMES) expect([label.length > 0, SLOTS.some((s) => LISTS[s].some((d) => d.theme === t)) || OFFERED.outfit.some((i) => CLOTHES[OUTFITS[i]].theme === t)], t).toEqual([true, true]);
  });

  it("today's picks: six different things for sale, the same all day, none that the player has", async () => {
    const { todaysPicks } = await import('../src/client/store');
    const seen = new Set<string>();
    for (let day = 20800; day < 20860; day++) {
      const six = todaysPicks(day);
      expect(new Set(six).size).toBe(6);
      expect(six.every((id) => SOLD.has(id))).toBe(true);
      expect(todaysPicks(day)).toEqual(six);
      const next = todaysPicks(day, (id) => six.includes(id));
      expect(next.some((id) => six.includes(id))).toBe(false);
      six.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBeGreaterThan(100);
    // (whoever has everything still sees something)
    expect(todaysPicks(20800, () => true)).toHaveLength(6);
  });

  it('what is a model of its own has its file, loaded only when somebody wears it', () => {
    const dir = 'public/assets/models/';
    const manifest = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8')) as Record<string, { file: string; asMade?: boolean; later?: boolean }>;
    const own = SLOTS.flatMap((slot) => LISTS[slot].filter((d) => d.model).map((d) => `wear_${wearId(slot, d.id)}`));
    const suits = OFFERED.outfit.map((i) => CLOTHES[OUTFITS[i]]).filter((d) => d.model);
    own.push(...suits.map((d) => `wear_${wearId('outfit', d.id)}`));
    expect(own.length).toBeGreaterThan(300);
    for (const key of own) {
      expect(manifest[key], key).toMatchObject({ asMade: true, later: true });
      expect(existsSync(dir + manifest[key].file), key).toBe(true);
    }
    // nothing else waits to be asked for
    expect(Object.keys(manifest).filter((k) => manifest[k].later).sort()).toEqual(own.sort());

    // clothes tell where their parts are, and their picture has the colours of their first set
    for (const d of suits) {
      const file = readFileSync(dir + manifest[`wear_${wearId('outfit', d.id)}`].file);
      const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as { materials: { extras: { rooms: Record<string, [number, number, number, number]>; ends: Record<string, number>; dyes: (string | null)[]; seen?: (string | null)[] } }[] };
      const { rooms, ends, dyes, seen } = gltf.materials[0].extras;
      const names = Object.keys(rooms);
      // (the painted costumes have a hand and a shoe of their own too, and the right side's where it is not the left's mirror image)
      expect(names, d.id).toEqual(expect.arrayContaining(['coat', 'arm', 'leg']));
      expect(names.filter((n) => !/^(coat|(arm|leg|hand|foot)R?)$/.test(n)), d.id).toEqual([]);
      expect(names.filter((n) => n.endsWith('R') && !rooms[n.slice(0, -1)]), d.id).toEqual([]);
      expect(Object.keys(ends).sort(), d.id).toEqual([...names].sort());
      for (const [i, a] of names.entries()) {
        const [u0, v0, u1, v1] = rooms[a];
        expect(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u0 < u1 && v0 < v1, `${d.id} ${a}`).toBe(true);
        expect(ends[a] > v0 && ends[a] <= v1, `${d.id} ${a}`).toBe(true);
        for (const b of names.slice(i + 1)) expect(rooms[b][0] < u1 - 1e-9 && rooms[b][2] > u0 + 1e-9 && rooms[b][1] < v1 - 1e-9 && rooms[b][3] > v0 + 1e-9, `${d.id} ${a} ${b}`).toBe(false);
      }
      expect(dyes, d.id).toHaveLength(4);
      dyes.forEach((c, i) => expect(c === null || c === d.sets[0][i], `${d.id} ${i}`).toBe(true));
      if (seen) dyes.forEach((c, i) => expect(c === null ? seen[i] === null : /^#[0-9a-f]{6}$/.test(seen[i]!), `${d.id} ${i}`).toBe(true));
    }
  });
});

describe('whole sets', async () => {
  const { SET_FX, WEAR_SETS, missingOf, priceTogether, setOf, setOn, setPrice } = await import('../src/shared/data/sets');
  const ids = (s: (typeof WEAR_SETS)[number]) => s.parts.map((p) => wearId(p.slot, p.id));

  it('each is made of things there are, has a name, a theme and a picture of its own, and is not like another', () => {
    const themes = new Set(THEMES.map(([t]) => t));
    expect(new Set(WEAR_SETS.map((s) => s.id)).size).toBe(WEAR_SETS.length);
    expect(new Set(WEAR_SETS.map((s) => s.name)).size).toBe(WEAR_SETS.length);
    expect(new Set(WEAR_SETS.map((s) => ids(s).join())).size).toBe(WEAR_SETS.length);
    for (const s of WEAR_SETS) {
      expect(themes.has(s.theme), s.id).toBe(true);
      expect(s.parts.length, s.id).toBeGreaterThanOrEqual(3);
      expect(s.parts[0].slot, s.id).toBe('outfit');
      // (an outfit nobody is offered cannot be picked by itself afterwards)
      expect(OFFERED.outfit, s.id).toContain(outfit(s.parts[0].id));
      expect(new Set(s.parts.map((p) => p.slot)).size, s.id).toBe(s.parts.length);
    }
    for (const fx of Object.keys(SET_FX)) expect(WEAR_SETS.some((s) => s.fx === fx), fx).toBe(true);
    const { cols, rows } = { cols: 6, rows: 8 }; // wearshelf.ts STILLS
    for (let n = 0; n < Math.ceil(WEAR_SETS.length / (cols * rows)); n++) expect(existsSync(`public/assets/store/wear_set_${n}.webp`), String(n)).toBe(true);
  });

  it('costs less than its pieces, and nothing is paid twice', () => {
    for (const s of WEAR_SETS) {
      const paid = s.parts.filter((p) => p.price > 0), all = setPrice(s);
      expect(paid.length, s.id).toBeGreaterThanOrEqual(2);
      expect(all.before).toBe(paid.reduce((a, p) => a + p.price, 0));
      expect(all.gems / all.before, s.id).toBeCloseTo(0.8, 1);
      // piece by piece it only gets cheaper; the last piece costs what it costs alone
      const own = new Set<string>();
      let before = all.gems;
      for (const p of paid.slice(0, -1)) {
        own.add(wearId(p.slot, p.id));
        const now = setPrice(s, (i) => own.has(i));
        expect(now.gems, s.id).toBeLessThanOrEqual(before);
        before = now.gems;
      }
      expect(before).toBe(paid[paid.length - 1].price);
      own.add(wearId(paid[paid.length - 1].slot, paid[paid.length - 1].id));
      expect(setPrice(s, (i) => own.has(i))).toEqual({ gems: 0, before: 0 });
      expect(missingOf(s, (i) => own.has(i))).toEqual([]);
    }
  });

  it('things bought together in the wardrobe cost what the set costs when they make one', () => {
    const price = (i: string) => SOLD.get(i)!.price, none = () => false;
    const s = WEAR_SETS.find((x) => x.id === 'pirateking')!, buy = missingOf(s).map((p) => wearId(p.slot, p.id));
    expect(priceTogether(buy, price, none)).toEqual({ ...setPrice(s), set: s });
    // with something else on top, that is paid in full; with a piece missing there is no set
    expect(priceTogether([...buy, 'neck_pearls'], price, none)).toEqual({ gems: setPrice(s).gems + 1000, before: setPrice(s).before + 1000, set: s });
    const less = priceTogether(buy.slice(1), price, none);
    expect([less.gems, less.set]).toEqual([less.before, null]);
    // one piece at home already: the rest of the set is still a set
    expect(priceTogether(buy.slice(1), price, (i) => i === buy[0]).set).toBe(s);
  });

  it('putting one on is seen as that set, in any colours, and leaves the character itself alone', () => {
    const me: LookParts = { ...DEFAULT_LOOK, hair: 4, skin: 3, eyes: OFFERED.eyes.at(-1)!, mouth: OFFERED.mouth.at(-1)!, hairColor: 5, pack: at('pack', 'satchel') };
    for (const s of WEAR_SETS) {
      const l = setOn(s, me), code = encodeLook(l);
      expect(decodeLook(code), s.id).toEqual(l);
      expect([l.hair, l.skin, l.eyes, l.mouth, l.hairColor]).toEqual([me.hair, me.skin, me.eyes, me.mouth, me.hairColor]);
      expect(setOf(l), s.id).toBe(s);
      expect(setOf({ ...l, hatColor: 1, top: 3 } as LookParts), s.id).toBe(s);
      // what of it was not bought comes off, like everything else
      expect(soldIn(l).sort()).toEqual(missingOf(s).map((p) => wearId(p.slot, p.id)).sort());
    }
    expect(setOf(me)).toBeNull();
  });

  it("the store's front page: five sets of five themes, the same all day, the first of the season, none that is owned", async () => {
    const { todaysSets } = await import('../src/client/store');
    const seen = new Set<string>();
    for (let day = 20800; day < 20900; day++) {
      const five = todaysSets(day, 11);
      expect(new Set(five.map((s) => s.theme)).size).toBe(5);
      expect(five[0].theme).toBe('winter');
      expect(todaysSets(day, 11)).toEqual(five);
      const mine = new Set(five.flatMap(ids)), next = todaysSets(day, 11, (i) => mine.has(i));
      expect(next.every((s) => missingOf(s, (i) => mine.has(i)).length > 0)).toBe(true);
      five.forEach((s) => seen.add(s.id));
    }
    expect(seen.size).toBeGreaterThan(60);
    expect(todaysSets(20800, 6)[0].theme).toBe('sea');
    expect(todaysSets(20800, 6, () => true)).toHaveLength(5);
  });
});

describe('what moves about a figure', async () => {
  const { setFlow, thingFlow, thingSays } = await import('../src/client/three/wearfx');
  const { SET_FX } = await import('../src/shared/data/sets');

  it('everything legendary has something of its own that flies, in every colour, and the store says what', () => {
    for (const slot of SLOTS)
      for (const d of LISTS[slot].slice(1)) {
        const id = wearId(slot, d.id), says = thingSays(id);
        if (d.price >= 1000) expect(says, id).toMatch(/요$/);
        // (what costs less may only move by itself)
        if (d.price < 1000 && !thingFlow([[id, 0, d.colors[0]]], 0.45)) continue;
        d.colors.forEach((c, i) => {
          const p = thingFlow([[id, i, c]], 0.45)!, n = p.geometry.attributes.position.count;
          expect(n, id).toBeGreaterThan(0);
          expect(n, id).toBeLessThanOrEqual(20);
          for (const a of Object.values(p.geometry.attributes)) for (const v of a.array) if (!Number.isFinite(v)) throw new Error(`${id} ${i}`);
        });
        if (d.theme === 'wing') expect(says).toContain('날개가 펄럭이고');
      }
    expect(thingFlow([['hat_beret', 0, ['#ffffff']]], 0.45)).toBeNull();
  });

  it('what is made in code is whole in every colour and light enough for a phone; the store says of everything that moves by itself what it does, and of nothing else', async () => {
    const { CHIBI_FIT, Hat, frame } = await import('../src/client/three/hatkit');
    const { HEAD_HATS, HEAD_THINGS } = await import('../src/client/three/headthings');
    const { FACE_THINGS } = await import('../src/client/three/facethings');
    const { FACE_PAINT } = await import('../src/client/three/facepaint');
    const { NECK_THINGS } = await import('../src/client/three/neckthings');
    const { CAPE_MAKERS } = await import('../src/client/three/capes');
    const { PACK_THINGS } = await import('../src/client/three/packthings');
    const { BUILT_FACES, BUILT_HATS, BUILT_NECKS, BUILT_PACKS } = await import('../src/shared/data/wearlist');
    type Thing = InstanceType<typeof Hat>;
    const all = (h: Thing): Thing[] => [h, ...h.loose.flatMap((l) => all(l.hat))];
    const { E } = frame(CHIBI_FIT);
    const makers = {
      hat: Object.fromEntries(Object.entries({ ...HEAD_THINGS, ...HEAD_HATS }).map(([id, make]) => [id, (h: Thing, c: readonly string[]) => make(h, c, E)])),
      face: Object.fromEntries(Object.entries(FACE_THINGS).map(([id, make]) => [id, (h: Thing, c: readonly string[]) => make(h, c, '#5b3a28', 0)])),
      neck: NECK_THINGS, pack: { ...CAPE_MAKERS, ...PACK_THINGS },
    };
    const rows = { hat: BUILT_HATS, face: BUILT_FACES, neck: BUILT_NECKS, pack: BUILT_PACKS };
    for (const slot of SLOTS) {
      expect(Object.keys(makers[slot]).filter((id) => !rows[slot].some((d) => d.id === id)), slot).toEqual([]);
      for (const d of rows[slot]) {
        const make = makers[slot][d.id], id = wearId(slot, d.id);
        if (!make) {
          expect(slot === 'face' && FACE_PAINT[d.id], id).toBeTruthy(); // (a sticker is painted on the skin)
          continue;
        }
        d.colors.forEach((c, i) => {
          const h = new Hat(slot === 'hat' ? E : 0);
          make(h, c);
          const parts = all(h).flatMap((o) => o.parts);
          let faces = 0;
          for (const { geo } of parts) {
            faces += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
            for (const v of geo.attributes.position.array) if (!Number.isFinite(v)) throw new Error(`${id} ${i}`);
          }
          expect(faces, id).toBeGreaterThan(50);
          expect(faces, id).toBeLessThan(20000);
          const moves = h.loose.length > 0 || d.theme === 'wing' || !!thingFlow([[id, i, c]], 0.45);
          expect(!!thingSays(id), id).toBe(moves);
        });
      }
    }
  });

  it('every set has its own, few enough for a phone', () => {
    for (const fx of Object.keys(SET_FX) as (keyof typeof SET_FX)[]) {
      const n = setFlow(fx).geometry.attributes.position.count;
      expect(n, fx).toBeGreaterThan(2);
      expect(n, fx).toBeLessThanOrEqual(24);
    }
  });
});

describe('look codes with things from the wardrobe', () => {
  it('a code from before the wardrobe still gives the same character, and a plain look still gives that code', () => {
    const old = 'c4202307321';
    const l = decodeLook(old)!;
    expect([l.hat, l.hatColor, l.face, l.faceColor, l.neck, l.neckColor, l.pack, l.packColor]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(encodeLook(l)).toBe(old);
    expect(DEFAULT_LOOK_CODE).toHaveLength(11);
  });

  it('what is worn goes there and back; a place past the end of a list is no look', () => {
    for (const slot of SLOTS) for (let i = 1; i < LISTS[slot].length; i++) {
      const l: LookParts = { ...DEFAULT_LOOK, [slot]: i, [`${slot}Color`]: LISTS[slot][i].colors.length - 1 };
      expect(decodeLook(encodeLook(l))).toEqual(l);
    }
    const code = encodeLook({ ...DEFAULT_LOOK, hat: 1 });
    expect(code).toHaveLength(19);
    expect(decodeLook(code.slice(0, 12) + 'z' + code.slice(13))).toBeNull(); // (no hat has 36 colourings)
    expect(decodeLook(code.slice(0, 15))).toBeNull();
  });

  it('a place past the 36th of a list takes two letters; codes from before stay as they were', () => {
    const l: LookParts = { ...DEFAULT_LOOK, hat: at('hat', 'king'), pack: at('pack', 'angel'), packColor: 1 };
    expect(Math.max(l.hat, l.pack)).toBeGreaterThan(35);
    const code = encodeLook(l);
    expect(code).toMatch(/^d.{23}$/);
    expect(decodeLook(code)).toEqual(l);
    expect(encodeLook(decodeLook(code)!)).toBe(code);
    // past the end of the list, cut short, too long
    for (const bad of [code.replace(/^(d.{10})../, '$1zz'), code.slice(0, 23), code + '0']) expect(decodeLook(bad), bad).toBeNull();
    // a look from before the newest lot keeps its code
    const before = encodeLook({ ...DEFAULT_LOOK, hat: at('hat', 'fox'), neck: at('neck', 'scarf') });
    expect(before).toMatch(/^c.{18}$/);
  });

  it('only what was not bought comes off', () => {
    const l: LookParts = { ...DEFAULT_LOOK, hair: 4, outfit: outfit('raincoat'), hat: at('hat', 'fox'), hatColor: 2, neck: at('neck', 'scarf'), neckColor: 1, pack: at('pack', 'chest'), packColor: 3 };
    expect(soldIn(l)).toEqual(['hat_fox', 'pack_chest', 'outfit_raincoat']);
    expect(ownedLook(l, ['hat_fox', 'pack_chest', 'outfit_raincoat'])).toEqual(l);
    expect(ownedLook(l, ['hat_fox'])).toEqual({ ...l, outfit: 0, pack: 0, packColor: 0 });
    expect(ownedLook(l, [])).toEqual({ ...l, outfit: 0, hat: 0, hatColor: 0, pack: 0, packColor: 0 });
  });

  it('a random look wears only what is free or owned', () => {
    const rnd = dice(11);
    const some = Array.from({ length: 400 }, () => decodeLook(randomLook(rnd))!);
    expect(some.flatMap(soldIn)).toEqual([]);
    // (but does dress up)
    for (const slot of SLOTS) expect(new Set(some.map((l) => l[slot])).size).toBeGreaterThan(1);
    const mine = ['hat_crown', 'outfit_onesie'];
    const more = new Set(Array.from({ length: 400 }, () => decodeLook(randomLook(rnd, mine))!).flatMap(soldIn));
    expect([...more].sort()).toEqual(mine);
  });
});

describe('dressed players in the game', () => {
  const world = () => createWorld({ ...DEFAULT_CONFIG });

  it('a player is seen in what they own; the rest comes off when they join', () => {
    const w = world();
    const l: LookParts = { ...DEFAULT_LOOK, skin: 3, outfit: outfit('folk'), hat: at('hat', 'viking'), face: at('face', 'glasses'), pack: at('pack', 'satchel') };
    const code = encodeLook(l);
    expect(w.addPlayer({ name: 'a', skin: code, pid: 'wd-a', cos: ['hat_viking', 'outfit_folk'] }).skin).toBe(code);
    expect(w.addPlayer({ name: 'b', skin: code, pid: 'wd-b', cos: ['hat_viking'] }).skin).toBe(encodeLook({ ...l, outfit: 0 }));
    expect(w.addPlayer({ name: 'c', skin: code, pid: 'wd-c' }).skin).toBe(encodeLook({ ...l, outfit: 0, hat: 0 }));
    // made-up names are not taken for purchases
    expect(w.addPlayer({ name: 'd', skin: code, pid: 'wd-d', cos: ['hat_nothing', 7, null, 'outfit_parka'] }).cosmetics.size).toBe(0);
  });

  it('somebody who bought the whole store has all of it', () => {
    const everything = [...EMOTES.filter((e) => e.rare).map((e) => e.id), ...STORE_SKINS, ...SOLD.keys()];
    const p = world().addPlayer({ name: 'a', skin: 'player_grey', pid: 'wd-all', cos: [...everything, ...everything] });
    expect([...p.cosmetics].sort()).toEqual([...everything].sort());
    expect(p.skin).toBe('player_grey');
  });
});

describe('the shapes of the wardrobe', async () => {
  const THREE = await import('three');
  const { MASKS, OVER, SPINE, WINDOWS, clothesOf, faceOf, hatOf, inWindow, neckOf, packOf } = await import('../src/client/three/dress');
  const { HC, HR } = await import('../src/client/three/wearkit');
  const { FACE_PAINT } = await import('../src/client/three/facepaint');
  type Obj = InstanceType<typeof THREE.Object3D>;
  /** the room a thing takes up (what of it is further forward than `from`); no point of it may be broken */
  const box = (g: Obj, from = -Infinity) => {
    const b = new THREE.Box3();
    g.traverse((o) => {
      const m = o as InstanceType<typeof THREE.Mesh>;
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count * 3; i++) if (!Number.isFinite(p.array[i])) throw new Error(`broken point ${i}`);
      if (from === -Infinity) b.union(new THREE.Box3().setFromBufferAttribute(p as InstanceType<typeof THREE.BufferAttribute>));
      else for (let i = 0; i < p.count; i++) if (p.getZ(i) > from) b.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
    });
    return b;
  };

  it('every hat, scarf, backpack and thing on the face is made in all its colours, and sits where it belongs', () => {
    const make = { hat: (i: number, c: number) => hatOf(i, c), face: (i: number, c: number) => faceOf(i, c, '#5a3a24'), neck: (i: number, c: number) => neckOf(i, c), pack: (i: number, c: number) => packOf(i, c, 'parka') };
    for (const slot of SLOTS) for (let i = 1; i < LISTS[slot].length; i++) {
      const d = LISTS[slot][i];
      // (stickers are painted on the skin; models have their own files)
      if (d.model || (slot === 'face' && FACE_PAINT[d.id])) continue;
      for (let c = 0; c < d.colors.length; c++) {
        const g = make[slot](i, c);
        expect(g, `${slot} ${d.id}`).not.toBeNull();
        // (what a bag is carried by has its own rules, below)
        g!.getObjectByName('straps')?.removeFromParent();
        const b = box(g!);
        const size = b.getSize(new THREE.Vector3());
        expect(Math.max(size.x, size.y, size.z), `${slot} ${d.id}`).toBeGreaterThan(0.05);
        expect(Math.max(size.x, size.y, size.z), `${slot} ${d.id}`).toBeLessThan(1.15); // (nine tails, spread)
        // a hat reaches over the head, a backpack stands out behind the back, a thing on the face in front
        if (slot === 'hat') expect(b.max.y, d.id).toBeGreaterThan(0.25);
        // (and all of it is behind the back: no straps over the chest. A cape lies on the shoulders, a tail begins in the back, paper planes fly round)
        if (slot === 'pack') expect(b.min.z, d.id).toBeLessThan(-0.17);
        if (slot === 'pack' && d.theme === 'cape') {
          expect(box(g!, -0.09).min.y + SPINE, d.id).toBeGreaterThan(0.42);
          expect(b.max.z, d.id).toBeLessThan(0.1);
        } else if (slot === 'pack' && d.id !== 'paperplanes') expect(b.max.z, d.id).toBeLessThan(d.theme === 'tail' ? -0.02 : -0.09);
        if (slot === 'face') expect(b.max.z, d.id).toBeGreaterThan(0.15);
      }
    }
  });

  it('the helmets and hoods end at the chin: shoulders, arms and hands show under them; the towel is wound round the head over the eyes', () => {
    for (const [id, low] of [['astronaut', 0], ['aviator', 0], ['diver', 0], ['gumiho', 0], ['ninja', 0], ['towel', 0.19]] as const) {
      const file = readFileSync(`public/assets/models/wear_hat_${id}.glb`);
      const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as {
        nodes: { mesh?: number; scale?: number[]; translation?: number[] }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min: number[]; componentType: number; normalized?: boolean }[];
      };
      const node = gltf.nodes.find((n) => n.mesh !== undefined)!, a = gltf.accessors[gltf.meshes[node.mesh!].primitives[0].attributes.POSITION];
      const unit = a.normalized ? (a.componentType === 5122 ? 32767 : 127) : 1;
      // (over the head's bone, which is at the neck)
      expect((a.min[1] / unit) * (node.scale?.[1] ?? 1) + (node.translation?.[1] ?? 0), id).toBeGreaterThan(low - 0.005);
    }
  });

  it('a mask or a beard is seen in the opening of a closed hat, and nothing of it comes out beside it', () => {
    for (const [hat, [x, y, a, b]] of Object.entries(WINDOWS)) {
      expect(at('hat', hat), hat).toBeGreaterThan(0);
      for (const [id, fit] of Object.entries(MASKS)) {
        expect(at('face', id), id).toBeGreaterThan(0);
        // (a mask bigger than any: half a ball in front of the head)
        const p = inWindow(WINDOWS[hat], fit)(new THREE.SphereGeometry(0.33, 64, 48, 0, Math.PI).translate(HC.x, HC.y, HC.z)).attributes.position, v = new THREE.Vector3();
        let seen = 0;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          const out = Math.hypot(((v.x - x) / a) ** 2, ((v.y - y) / b) ** 2) ** 0.5, off = v.clone().sub(HC).divide(HR).length();
          // (what was beside the head lies down on its side: an opening can be as wide as the face)
          const side = Math.hypot((v.x - HC.x) / HR.x, (v.y - HC.y) / HR.y);
          if (out < 0.97 && side < 0.9) seen++, expect(off, `${id} with ${hat}`).toBeGreaterThan(1);
          else if (out > 1.2) expect(off, `${id} with ${hat}`).toBeLessThan(1.03);
        }
        expect(seen, `${id} with ${hat}`).toBeGreaterThan(20);
      }
    }
  });

  it('what is worn on top of a hood lies further out than without it', () => {
    for (const [hat, things] of Object.entries(OVER)) {
      expect(at('hat', hat), hat).toBeGreaterThan(0);
      for (const id of Object.keys(things)) {
        const i = at('face', id);
        expect(i, id).toBeGreaterThan(0);
        // (the models are not loaded here; they go out in the same way)
        if (!FACES[i].model) expect(box(faceOf(i, 0, '#5a3a24', 0, { id: hat, hat: () => null })!).max.z, id).toBeGreaterThan(box(faceOf(i, 0, '#5a3a24')!).max.z + 0.015);
      }
    }
  });

  it('the straps of a bag are over no clothes seen from the front', () => {
    const at = (id: string) => PACKS.findIndex((d) => d.id === id);
    for (const o of OFFERED.outfit) for (const id of ['satchel', 'guitar', 'ferris', 'pixelsword']) {
      const straps = packOf(at(id), 0, OUTFITS[o])!.getObjectByName('straps')!, b = box(straps), name = `${id} over ${OUTFITS[o]}`;
      // they go no further round than the side of the body (its chest is at 0.12), end under the arms and the head, and do not stand off it
      expect(b.max.z, name).toBeLessThan(0.02);
      expect(b.min.z, name).toBeGreaterThan(-0.19);
      expect(Math.max(b.max.x, -b.min.x), name).toBeLessThan(0.19);
      expect(b.min.y + SPINE, name).toBeGreaterThan(0.2);
      expect(b.max.y + SPINE, name).toBeLessThan(0.52);
    }
    // wings, capes, tails and what floats have none; nor has a picture of a long thing
    for (const [i, d] of PACKS.entries()) if (i && !d.model && ['wing', 'cape', 'tail'].includes(d.theme!)) expect(packOf(i, 0, 'parka')!.getObjectByName('straps'), d.id).toBeUndefined();
    expect(packOf(at('guitar'), 0)!.getObjectByName('straps')).toBeUndefined();
  });

  it('the backpacks found in the game have no straps over the chest either', async () => {
    const { buildBack } = await import('../src/client/three/wear');
    for (const id of ['backpack_hike', 'deer_pack', 'ghost_bag']) for (const tall of [false, true]) {
      const b = box(buildBack(id, tall)!);
      expect(b.min.z, id).toBeLessThan(-0.17);
      expect(b.max.z, id).toBeLessThan(-0.09);
    }
  });

  it('every set of clothes is made in all its colours', () => {
    for (const i of OFFERED.outfit) for (const s of CLOTHES[OUTFITS[i]].sets) {
      const [top, accent, pants, shoes] = s.map((c) => CLOTH_COLORS.indexOf(c));
      const b = box(clothesOf(encodeLook({ ...DEFAULT_LOOK, outfit: i, top, accent, pants, shoes })));
      expect(b.min.y).toBeLessThan(0.05);
      expect(b.max.y).toBeGreaterThan(0.4);
    }
  });
});
