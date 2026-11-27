// Shared handles for UI code: the active connection and the game scene.

import type { ClientMsg } from '../shared/sim/types';
import type { Connection } from './net';
import type { GameScene } from './scenes/GameScene';

export const ctx = {
  conn: null as Connection | null,
  scene: null as GameScene | null,
  send(msg: ClientMsg) {
    this.conn?.send(msg);
  },
  act(a: string, extra: Record<string, unknown> = {}) {
    this.conn?.send({ t: 'act', a, ...extra });
  },
};
