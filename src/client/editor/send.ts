// Sending the map editor's edits to Claude: the game asks the play-test page
// it runs in (the artifact page) to keep them in the artifact's shared store,
// where Claude reads them, lays them into the official map and commits it.
// The patch travels gzipped and in base64, cut into parts small enough for
// the store's documents.

import { patchSize, type MapPatch } from '../../shared/world/mapedit';

const PART = 180_000;

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** What a patch holds, in a few numbers. */
export function patchCounts(p: MapPatch) {
  return {
    cells: p.cells.length / 4,
    gone: p.gone?.length ?? 0,
    moved: p.moved?.length ?? 0,
    added: p.added?.length ?? 0,
    fishGone: p.fishGone?.length ?? 0,
    fishAdded: p.fishAdded?.length ?? 0,
  };
}

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

/** Whether this game runs inside the play-test page (so edits can be sent). */
export function canSend(): boolean {
  return window.parent !== window && typeof CompressionStream !== 'undefined';
}

export async function sendEdits(seed: number, patch: MapPatch): Promise<SendResult> {
  if (!canSend()) return { ok: false, error: '플레이 페이지(아티팩트)에서 열었을 때만 보낼 수 있어요' };
  if (!patchSize(patch)) return { ok: false, error: '보낼 편집이 없어요' };
  const json = JSON.stringify(patch);
  const b64 = base64(await gzip(json));
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += PART) parts.push(b64.slice(i, i + PART));
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const id = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`;
  const meta = { seed, at: d.getTime(), size: json.length, parts: parts.length, ...patchCounts(patch) };
  return new Promise((resolve) => {
    const done = (r: SendResult) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, error: '플레이 페이지가 답하지 않아요. 페이지를 새로 고친 뒤 다시 보내 주세요' }), 25000);
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; id?: string; ok?: boolean; error?: string } | null;
      if (e.source !== window.parent || m?.type !== 'nordvik-map-sent' || m.id !== id) return;
      done(m.ok ? { ok: true, id } : { ok: false, error: m.error || '보내지 못했어요' });
    };
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type: 'nordvik-map-send', id, meta, parts }, '*');
  });
}
