/** CPUの思考を画面の処理から分けて動かす Web Worker */
import { SeededRng, type Action, type GameState } from '../engine/index.ts';
import { chooseAction, type CpuLevel } from './cpu.ts';

export interface CpuRequest {
  id: number;
  state: GameState;
  level: CpuLevel;
  /** 手の揺らぎに使う種（対局の乱数とは無関係） */
  seed: number[];
  timeLimitMs?: number;
}
export type CpuResponse = { id: number; version: number; action: Action } | { id: number; version: number; error: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<CpuRequest>) => void) | null;
  postMessage(msg: CpuResponse): void;
}
const ctx = self as unknown as WorkerScope;
ctx.onmessage = (e) => {
  const { id, state, level, seed, timeLimitMs } = e.data;
  try {
    ctx.postMessage({ id, version: state.version, action: chooseAction(state, { level, rng: new SeededRng(seed), timeLimitMs }) });
  } catch (err) {
    ctx.postMessage({ id, version: state.version, error: String(err) });
  }
};
