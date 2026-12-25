// What the title screen keeps on the device: the character they made, and the
// store skin they wear (only when bought).

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, DEFAULT_LOOK_CODE, encodeLook } from '../src/shared/data/looks';
import { STORE_SKINS } from '../src/shared/data/skins';
import { HATS } from '../src/shared/data/wardrobe';

const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  },
  location: { protocol: 'http:', port: '5173', host: 'localhost:5173', hostname: 'localhost' },
});

const { loadPrefs, savePrefs } = await import('../src/client/prefs');
const { STORE_ITEMS, testPurchase } = await import('../src/client/store');

const made = encodeLook({ ...DEFAULT_LOOK, hair: 5, hairColor: 9, outfit: 1 });
const keep = (v: object) => mem.set('nordvik-prefs', JSON.stringify(v));

describe('customize prefs', () => {
  beforeEach(() => mem.clear());

  it('starts as the default character', () => {
    const p = loadPrefs();
    expect(p.look).toBe(DEFAULT_LOOK_CODE);
    expect(p.skin).toBe(DEFAULT_LOOK_CODE);
  });

  it('an old free character not bought becomes the default made one', () => {
    keep({ skin: 'player_pink' });
    const p = loadPrefs();
    expect(p.skin).toBe(DEFAULT_LOOK_CODE);
    expect(p.look).toBe(DEFAULT_LOOK_CODE);
  });

  it('a made character is both what they made and what they wear', () => {
    keep({ skin: made });
    const p = loadPrefs();
    expect(p.look).toBe(made);
    expect(p.skin).toBe(made);
  });

  it('a bought store skin stays on and their made character is kept for later', () => {
    testPurchase('player_blue');
    keep({ skin: 'player_blue', look: made });
    const p = loadPrefs();
    expect(p.skin).toBe('player_blue');
    expect(p.look).toBe(made);
  });

  it('a store skin they do not own goes back to their made character', () => {
    keep({ skin: 'player_red', look: made });
    expect(loadPrefs().skin).toBe(made);
  });

  it('broken values fall back to the default', () => {
    keep({ skin: 'czzzzzzzzzz', look: 'nope' });
    const p = loadPrefs();
    expect(p.look).toBe(DEFAULT_LOOK_CODE);
    expect(p.skin).toBe(DEFAULT_LOOK_CODE);
  });

  it('saves and loads the same', () => {
    const p = loadPrefs();
    p.look = made;
    p.skin = made;
    p.name = '연구원';
    savePrefs(p);
    expect(loadPrefs()).toMatchObject({ look: made, skin: made, name: '연구원' });
  });

  it('a wardrobe thing stays on only when it was bought on this device', () => {
    const plain = { ...DEFAULT_LOOK, hair: 4, neck: 1 };
    const dressed = encodeLook({ ...plain, hat: HATS.findIndex((h) => h.id === 'fox'), hatColor: 2 });
    keep({ look: dressed, skin: dressed });
    expect(loadPrefs()).toMatchObject({ look: encodeLook(plain), skin: encodeLook(plain) });
    testPurchase('hat_fox');
    expect(loadPrefs()).toMatchObject({ look: dressed, skin: dressed });
  });

  it('every store skin is for sale', () => {
    for (const id of STORE_SKINS) {
      const item = STORE_ITEMS.find((i) => i.id === id);
      expect(item?.kind).toBe('skin');
      expect(item!.price).toBeGreaterThan(0);
    }
  });
});
