/** CPUの思考を Web Worker に依頼する。古い局面への返答は捨てる。 */
import { chooseAction, type CpuLevel } from '../../ai/cpu.ts';
import type { CpuRequest, CpuResponse } from '../../ai/worker.ts';
import { SeededRng, type Action, type DealEvent, type GameState } from '../../engine/index.ts';

function seed(): number[] {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return [...a];
}

export class CpuClient {
  private worker: Worker | null = null;
  private seq = 0;
  private waits = new Map<number, { resolve: (a: Action) => void; reject: (e: Error) => void; version: number }>();

  private ensure(): Worker | null {
    if (this.worker) return this.worker;
    try {
      this.worker = new Worker(new URL('../../ai/worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<CpuResponse>) => {
        const w = this.waits.get(e.data.id);
        if (!w) return;
        this.waits.delete(e.data.id);
        if ('error' in e.data) w.reject(new Error(e.data.error));
        else w.resolve(e.data.action);
      };
      this.worker.onerror = () => {
        for (const w of this.waits.values()) w.reject(new Error('CPUの処理で問題が起きました'));
        this.waits.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  async request(state: GameState, level: CpuLevel, history: DealEvent[]): Promise<Action> {
    const id = ++this.seq;
    const req: CpuRequest = { id, state, level, seed: seed(), history, timeLimitMs: 1400 };
    const w = this.ensure();
    if (!w) {
      // Worker が使えない環境では同じ処理をこの場で行う
      await new Promise((r) => setTimeout(r, 0));
      return chooseAction(state, { level, rng: new SeededRng(req.seed), history, timeLimitMs: 800 });
    }
    return new Promise<Action>((resolve, reject) => {
      this.waits.set(id, { resolve, reject, version: state.version });
      w.postMessage(req);
    });
  }

  /** 考え中の依頼をすべて取り消す（返答が来ても使わない） */
  cancel(): void {
    for (const w of this.waits.values()) w.reject(new Error('cancelled'));
    this.waits.clear();
  }

  dispose(): void {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }
}
