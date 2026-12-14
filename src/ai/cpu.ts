/**
 * CPU（端末内で動く。外部APIは使わない）。
 * - 入門: 1手読み。相手の反撃を考えず、ゆらぎも大きい。
 * - 標準: 1手読み＋相手の次の攻撃（残りダイスと反転できる3から）の見積もり。
 * - 上級: 相手の応手まで読む2手読み。ラウンドをまたぐときは、公開情報から一様に配札を作って平均する。
 * 受け取るのは公開状態だけ。山の順番・未来の出目は知らない。
 */
import {
  applyDeal,
  applyLegal,
  currentSide,
  legalActions,
  type Action,
  type DealEvent,
  type GameState,
  type Rng,
  type Side,
} from '../engine/index.ts';
import { sampleNextDeal } from './deck.ts';
import { NEUTRAL, STYLES, WIN, evaluate, type Style } from './evaluate.ts';

/** CPUの考え方の版（自動対戦の記録に残し、変わったら打ち直しの一致を求めない） */
export const CPU_VERSION = '1.1.0';

export type CpuLevel = 'beginner' | 'standard' | 'advanced';
export const CPU_LEVEL_NAME: Record<CpuLevel, string> = { beginner: '入門', standard: '標準', advanced: '上級' };
/** 自動対戦だけで使う性格つきCPU（標準の読みで、評価の重みだけが違う）。対戦メニューには出さない。 */
export type CpuStyle = keyof typeof STYLES;
export type CpuKind = CpuLevel | CpuStyle;
export const CPU_KIND_NAME: Record<CpuKind, string> = { ...CPU_LEVEL_NAME, center: '中央狙い', chase: '王を追う', guard: '守備優先', flat: '技の価値を一律' };
export const CPU_KINDS = Object.keys(CPU_KIND_NAME) as CpuKind[];

export interface CpuOptions {
  level: CpuLevel;
  /** 評価の性格（既定は通常の重み） */
  style?: Style;
  rng: Rng;
  /** 公開済みの配札（ラウンドをまたぐ見込みに使う） */
  history?: readonly DealEvent[];
  /** 上級の思考時間の上限 */
  timeLimitMs?: number;
  now?: () => number;
}

interface Scored {
  a: Action;
  after: GameState;
  v: number;
}

function noise(rng: Rng, amp: number): number {
  return ((rng.u32() / 0x100000000) * 2 - 1) * amp;
}

/** 同じ結果になる行動（同じ目のダイス違いなど）をまとめる */
function dedupe(s: GameState, side: Side, acts: Action[]): Action[] {
  const dice = s.players[side].dice;
  const seen = new Set<string>();
  const out: Action[] = [];
  for (const a of acts) {
    const d = dice.find((x) => x.id === a.die)!;
    const key = `${d.face}|${a.flip ? 1 : 0}|${a.kind}|${a.tech ?? ''}|${a.piece ?? ''}|${a.piece2 ?? ''}|${a.target ?? ''}|${a.to ?? ''}|${a.dir ?? ''}|${a.record ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

function scoreAll(s: GameState, side: Side, threats: boolean, style: Style = NEUTRAL): Scored[] {
  const acts = dedupe(s, side, legalActions(s));
  return acts.map((a) => {
    const after = applyLegal(s, side, a);
    return { a, after, v: evaluate(after, side, { threats, style }) };
  });
}

/** CPUの種類から読みの深さと性格を決める */
export function cpuOptionsFor(kind: CpuKind, rng: Rng): CpuOptions {
  if (kind === 'beginner' || kind === 'standard' || kind === 'advanced') return { level: kind, rng };
  return { level: 'standard', style: STYLES[kind], rng };
}

export function chooseAction(s: GameState, opts: CpuOptions): Action {
  if (s.phase !== 'play') throw new Error('CPUが行動できる局面ではありません');
  const side = currentSide(s);
  switch (opts.level) {
    case 'beginner':
      return beginner(s, side, opts.rng);
    case 'standard':
      return standard(s, side, opts.rng, opts.style);
    case 'advanced':
      return advanced(s, side, opts);
  }
}

function beginner(s: GameState, side: Side, rng: Rng): Action {
  const list = scoreAll(s, side, false);
  // 王を倒せるなら倒す（入門でも見逃すと不自然なため）
  const win = list.find((x) => x.after.result?.winner === side);
  if (win) return win.a;
  for (const x of list) x.v += noise(rng, 160);
  list.sort((x, y) => y.v - x.v);
  if (rng.u32() / 0x100000000 < 0.25) return list[Math.min(list.length - 1, Math.floor((rng.u32() / 0x100000000) * 5))].a;
  return list[0].a;
}

function standard(s: GameState, side: Side, rng: Rng, style?: Style): Action {
  const list = scoreAll(s, side, true, style);
  let best = list[0];
  let bestV = -Infinity;
  for (const x of list) {
    const v = x.v + noise(rng, 6);
    if (v > bestV) {
      bestV = v;
      best = x;
    }
  }
  return best.a;
}

/** 相手の最善の応手を仮定した値（alpha 以下が確定したら打ち切る） */
function minReply(s1: GameState, me: Side, alpha: number): number {
  const opp = currentSide(s1);
  let acts = dedupe(s1, opp, legalActions(s1));
  if (acts.length === 0) return evaluate(s1, me);
  // 攻撃・聖域攻撃・技を先に調べると打ち切りが早い
  const rank = (a: Action) => (a.kind === 'attack' || a.kind === 'sanct' ? 0 : a.kind === 'tech' ? 1 : 2);
  acts = acts.sort((x, y) => rank(x) - rank(y));
  let min = Infinity;
  for (const r of acts) {
    const s2 = applyLegal(s1, opp, r);
    const v = evaluate(s2, me);
    if (v < min) {
      min = v;
      if (min <= alpha) return min;
    }
  }
  return min;
}

function advanced(s: GameState, side: Side, opts: CpuOptions): Action {
  const now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const deadline = now() + (opts.timeLimitMs ?? 1500);
  const list = scoreAll(s, side, true);
  const win = list.find((x) => x.after.result?.winner === side);
  if (win) return win.a;
  list.sort((x, y) => y.v - x.v);
  let best = list[0];
  let bestV = -Infinity;
  const samples = 4;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (i > 0 && now() > deadline) break;
    // ゆらぎは先に決め、打ち切りの基準にも含める（打ち切った上限値にゆらぎを足して誤って選ばないように）
    const nz = noise(opts.rng, 2);
    let v: number;
    if (c.after.phase === 'over') {
      v = evaluate(c.after, side);
    } else if (c.after.phase === 'deal') {
      // 次のラウンドの出目と札は未定: 一様に作った配札で平均する
      let sum = 0;
      for (let k = 0; k < samples; k++) {
        const deal = sampleNextDeal(c.after, opts.history ?? [], opts.rng);
        const dealt = applyDeal(c.after, deal);
        sum += currentSide(dealt) === side ? evaluate(dealt, side) : minReply(dealt, side, -Infinity);
      }
      v = sum / samples;
    } else if (currentSide(c.after) === side) {
      v = c.v;
    } else {
      v = minReply(c.after, side, bestV - nz);
    }
    v += nz;
    if (v > bestV) {
      bestV = v;
      best = c;
    }
    if (bestV >= WIN / 2) break;
  }
  return best.a;
}
