// Backing up the island you play on this device: everything the local game
// keeps in this browser (the world, its settings, who you are in it, your
// title-screen choices and game settings) packed into one code. Copy it or
// save it as a file; paste or open it on another browser or phone to carry on.
//
// Store purchases are not in it: they are test purchases for now and will
// belong to an account once payments exist.
//
// Code: 'NV1:' + base64(gzip(JSON)), or 'NV0:' + base64(JSON) where the
// browser can't gzip.

const KEYS = ['nordvik-save-v1', 'nordvik-local-config', 'nordvik-pid', 'nordvik-prefs', 'nordvik-settings'];

interface Backup {
  v: 1;
  at: number;
  keys: Record<string, string | null>;
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Whether there's an island saved in this browser to back up. */
export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(KEYS[0]);
  } catch {
    return false;
  }
}

export async function exportCode(): Promise<string> {
  const keys: Record<string, string | null> = {};
  for (const k of KEYS) {
    try {
      keys[k] = localStorage.getItem(k);
    } catch {
      keys[k] = null;
    }
  }
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, at: Date.now(), keys } satisfies Backup));
  if (typeof CompressionStream !== 'undefined') {
    try {
      return 'NV1:' + toB64(await pipe(json, new CompressionStream('gzip')));
    } catch {
      /* fall through to plain */
    }
  }
  return 'NV0:' + toB64(json);
}

/** Read a code back. Null when it isn't one of ours or is damaged. */
export async function readCode(text: string): Promise<Backup | null> {
  const t = text.replace(/\s+/g, '');
  const m = /^NV([01]):(.+)$/.exec(t);
  if (!m) return null;
  try {
    let bytes = fromB64(m[2]);
    if (m[1] === '1') {
      if (typeof DecompressionStream === 'undefined') return null;
      bytes = await pipe(bytes, new DecompressionStream('gzip'));
    }
    const b = JSON.parse(new TextDecoder().decode(bytes)) as Backup;
    if (b?.v !== 1 || typeof b.keys !== 'object' || !b.keys) return null;
    const save = b.keys[KEYS[0]];
    if (!save) return null;
    const s = JSON.parse(save);
    if (!s || !Array.isArray(s.players) || !Array.isArray(s.structs)) return null;
    return b;
  } catch {
    return null;
  }
}

/** Put a backup in place of what this browser has. The caller reloads the page. */
export function applyBackup(b: Backup) {
  for (const k of KEYS) {
    const v = b.keys[k];
    if (v === null || v === undefined) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  }
}

/** File name for a saved backup, e.g. nordvik-backup-2026-12-04.txt */
export function backupFileName(at = Date.now()): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `nordvik-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.txt`;
}
