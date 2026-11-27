// Shared handles for UI code: the active connection and the 3D world view.

import type { ClientMsg } from '../shared/sim/types';
import type { Connection } from './net';
import type { SceneApi } from './three/world3d';

export const ctx = {
  conn: null as Connection | null,
  scene: null as SceneApi | null,
  send(msg: ClientMsg) {
    this.conn?.send(msg);
  },
  act(a: string, extra: Record<string, unknown> = {}) {
    this.conn?.send({ t: 'act', a, ...extra });
  },
};
