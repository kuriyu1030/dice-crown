/**
 * CPU。見えている情報（盤・両者の技とダイス・技石）だけで考える。
 * 乱数の状態や、次に出る目・石は渡されないし、使わない。
 */
import { THRONE } from '../engine/board.ts';
import { KINDS } from '../engine/moves.ts';
import { randInt, type Rng } from '../engine/rng.ts';
import { findLegal, legalActions } from '../engine/game.ts';
import type { Action, GameState, Slot } from '../engine/types.ts';
import { Position, WIN, evaluate, plyCode, plySlot, plyTake, type Ply } from './position.ts';

export const CPU_VERSION = '3.1.0';
export type CpuLevel = 'beginner' | 'standard' | 'advanced';
export const CPU_LEVELS: readonly CpuLevel[] = ['beginner', 'standard', 'advanced'];
export const CPU_LEVEL_NAME: Readonly<Record<CpuLevel, string>> = { beginner: 'やさしい', standard: 'ふつう', advanced: 'つよい' };

export interface CpuOptions {
  level: CpuLevel;
  rng: Rng;
  /** つよい: 考える時間の上限（ms） */
  timeLimitMs?: number;
  /** 読みの深さを固定する（自動対戦の比較用） */
  depth?: number;
}

const SETTING: Record<CpuLevel, { depth: number; noise: number; slip: number; claim: number }> = {
  // 自分の手だけを見る。取れる駒は取るが、取り返しは見えていない。ときどき気まぐれに指す
  beginner: { depth: 1, noise: 45, slip: 0.2, claim: 60 },
  // 相手の返し手まで読む。ただし少し気まぐれで、ときどき読み落とす
  standard: { depth: 2, noise: 36, slip: 0.05, claim: 60 },
  // 時間の許すかぎり先まで読む
  advanced: { depth: 6, noise: 3, slip: 0, claim: 0 },
};

class TimeUp extends Error {}

class Search {
  nodes = 0;
  private readonly p: Position;
  private readonly deadline: number;
  private readonly history = new Int32Array(1 << 12);
  private readonly lists: Ply[][] = Array.from({ length: 16 }, () => []);

  /** 手番の側が次に玉座へ入れるときの加点（浅く読む強さだけ） */
  private readonly claim: number;

  constructor(p: Position, deadline: number, claim: number) {
    this.claim = claim;
    this.p = p;
    this.deadline = deadline;
  }

  /** 取る手・王が玉座に入る手・石を取る手を先に読む */
  private order(m: Ply): number {
    const p = this.p;
    const c = plyCode(m);
    const hit = p.board[(c >> 4) & 63];
    let k = this.history[c];
    if (hit >= 0) k += hit % 5 === 0 ? 1 << 28 : 1 << 22;
    if (plyTake(m) >= 0) k += 1 << 20;
    if ((c & 15) % 5 === 0 && ((c >> 4) & 63) === 24) k += 1 << 21;
    return k;
  }

  sorted(list: Ply[]): Ply[] {
    const keys = new Map<Ply, number>();
    for (const m of list) keys.set(m, this.order(m));
    return list.sort((a, b) => keys.get(b)! - keys.get(a)!);
  }

  /** 読みの終わり。王が玉座にいるときだけは、次の手で決着がつくので確かめる */
  private leaf(ply: number): number {
    const p = this.p;
    const foe = (1 - p.turn) as 0 | 1;
    if (p.sq[foe * 5] === THRONE) return p.hits(p.turn, THRONE) ? WIN - ply - 1 : ply + 1 - WIN;
    const v = evaluate(p, p.turn);
    return this.claim && p.canClaim() ? v + this.claim : v;
  }

  run(depth: number, alpha: number, beta: number, ply: number): number {
    const p = this.p;
    if (p.winner >= 0) return p.winner === p.turn ? WIN - ply : ply - WIN;
    if (depth === 0) return this.leaf(ply);
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new TimeUp();
    const list = this.lists[ply];
    list.length = 0;
    p.moves(list);
    if (!list.length) return evaluate(p, p.turn);
    this.sorted(list);
    // 王を取れるなら、それで決まり
    if (p.board[(plyCode(list[0]) >> 4) & 63] === (1 - p.turn) * 5) return WIN - ply - 1;
    let best = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      p.play(m);
      let v: number;
      try {
        v = -this.run(depth - 1, -beta, -alpha, ply + 1);
      } finally {
        p.back(m);
      }
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) {
        this.history[plyCode(m)] += depth * depth;
        break;
      }
    }
    return best;
  }
}

function toAction(s: GameState, m: Ply): Action {
  const c = plyCode(m);
  const a: Action = { slot: plySlot(m) as Slot, kind: KINDS[c >> 10], piece: c & 15, to: (c >> 4) & 63 };
  if (a.kind !== 'shoot' && s.stones.some((x) => x.sq === a.to)) a.take = plyTake(m) as Slot | -1;
  return a;
}

export interface Thought {
  action: Action;
  score: number;
  depth: number;
  nodes: number;
}

/** 1手を選ぶ。score は手番の側から見た形勢（1兵 = 100） */
export function think(s: GameState, opt: CpuOptions): Thought {
  const set = SETTING[opt.level];
  const legal = legalActions(s);
  if (!legal.length) throw new Error('指せる手がありません');
  if (set.slip > 0 && opt.depth === undefined && randInt(opt.rng, 1000) < set.slip * 1000) {
    return { action: legal[randInt(opt.rng, legal.length)], score: 0, depth: 0, nodes: 0 };
  }
  const p = Position.from(s);
  const limit = opt.depth === undefined && opt.level === 'advanced' ? (opt.timeLimitMs ?? 900) : Infinity;
  const search = new Search(p, performance.now() + limit, set.claim);
  const root: Ply[] = [];
  p.moves(root);
  // 同じくらいの手の中で毎回違う手を選ぶための揺らぎ。読みの深さを変えても同じ値を使う
  const noise = new Map(root.map((m) => [m, ((randInt(opt.rng, 2001) - 1000) / 1000) * set.noise]));
  const maxDepth = opt.depth ?? set.depth;
  let best = root[0];
  let score = -Infinity;
  let done = 0;
  let order = search.sorted(root);
  try {
    for (let depth = opt.level === 'advanced' && opt.depth === undefined ? 2 : maxDepth; depth <= maxDepth; depth++) {
      let top = -Infinity;
      let topMove = order[0];
      const scored: [Ply, number][] = [];
      for (const m of order) {
        const n = noise.get(m)!;
        p.play(m);
        let v: number;
        try {
          v = -search.run(depth - 1, -Infinity, -(top - n - 1), 1);
        } finally {
          p.back(m);
        }
        if (Math.abs(v) < WIN / 2) v += n;
        scored.push([m, v]);
        if (v > top) {
          top = v;
          topMove = m;
        }
      }
      best = topMove;
      score = top;
      done = depth;
      order = scored.sort((a, b) => b[1] - a[1]).map((x) => x[0]);
      if (Math.abs(top) > WIN / 2) break;
    }
  } catch (e) {
    // 時間が来たら、読み終えた深さまでの答えを使う
    if (!(e instanceof TimeUp)) throw e;
  }
  const action = findLegal(s, toAction(s, best));
  if (!action) throw new Error('読みと規則が食い違っています');
  return { action, score, depth: done, nodes: search.nodes };
}

export function chooseAction(s: GameState, opt: CpuOptions): Action {
  return think(s, opt).action;
}
