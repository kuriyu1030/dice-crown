/**
 * 局面評価（公開情報のみ）。値は me から見た損得で、勝ち = +WIN。
 * 相手の次の1手で起こる攻撃は、相手の残りダイス（反転できる3を含む）から見積もる。
 */
import {
  D4,
  SANCTUARY_GUARDS,
  attackTargets,
  chebyshev,
  currentSide,
  roundStarter,
  kingOf,
  sanctuaryAttacker,
  sanctuaryBlockers,
  type GameState,
  type Kind,
  type Side,
  type TechId,
} from '../engine/index.ts';

export const WIN = 100000;
const KING_HP_VALUE = 1100;
const KIND_VALUE: Record<Kind, number> = { K: 0, G: 300, A: 340, M: 320 };
/** 覚えた技の価値（盤の状況によらない目安） */
export const TECH_VALUE: Record<TechId, number> = { 1: 46, 2: 40, 3: 34, 4: 52, 5: 36, 6: 30, 7: 38, 8: 44, 9: 56, 10: 50, 11: 42, 12: 46 };
/** 残しておくダイスの価値（同じ効果ならどのダイスで払うかの判断に使う） */
const FACE_KEEP: Record<number, number> = { 1: 6, 2: 10, 3: 16, 4: 30, 5: 20, 6: 20 };
/** 次のラウンドの出目が分からないときに、攻撃（4か反転した3）がある確率の目安 */
const UNKNOWN_ATTACK = 0.78;

/**
 * 自動対戦で試す性格（自分の駒・自分の王にだけ掛かる係数）。通常のCPUは NEUTRAL。
 * center = 中央・聖域、chase = 敵王への接近と圧力、guard = 自王の守り。
 */
export interface Style {
  center: number;
  chase: number;
  guard: number;
  /** 覚えた技の価値を技ごとの表でなく一律にする（評価の癖と札の性質を切り分ける比較用） */
  flatTech?: boolean;
}
export const NEUTRAL: Style = Object.freeze({ center: 1, chase: 1, guard: 1 });
export const STYLES = Object.freeze({
  center: Object.freeze({ center: 2.2, chase: 0.7, guard: 1 }),
  chase: Object.freeze({ center: 0.6, chase: 2.2, guard: 0.8 }),
  guard: Object.freeze({ center: 0.8, chase: 0.7, guard: 2.2 }),
  flat: Object.freeze({ center: 1, chase: 1, guard: 1, flatTech: true }),
}) satisfies Record<string, Style>;
const FLAT_TECH_VALUE = 43;

export interface EvalOptions {
  /** 相手・自分の次の攻撃を見積もるか（入門は見ない） */
  threats: boolean;
  style?: Style;
}

/** side の次の1手で攻撃できる見込み（0〜1）。 */
export function attackChance(s: GameState, side: Side): number {
  if (s.phase === 'over') return 0;
  if (s.phase === 'deal') return UNKNOWN_ATTACK;
  const ps = s.players[side];
  let any = false;
  let has3 = false;
  for (const d of ps.dice) {
    if (d.used) continue;
    any = true;
    if (d.face === 4) return 1;
    if (d.face === 3) has3 = true;
  }
  if (!any) return UNKNOWN_ATTACK;
  if (has3 && !ps.flipUsed) return 0.92;
  return 0;
}

/** side が今の配置で1回攻撃したときに得られる最大の利益。 */
export function bestAttackGain(s: GameState, side: Side): number {
  let best = 0;
  for (const p of s.pieces) {
    if (p.side !== side || p.sq < 0) continue;
    for (const t of attackTargets(s, p)) {
      const g = t.kind === 'K' ? (t.hp <= 1 ? WIN * 0.8 : KING_HP_VALUE) : KIND_VALUE[t.kind] + 40;
      if (g > best) best = g;
    }
  }
  if (sanctuaryAttacker(s, side)) {
    const k = kingOf(s, (1 - side) as Side);
    const g = k.hp <= 1 ? WIN * 0.8 : KING_HP_VALUE;
    if (g > best) best = g;
  }
  return best;
}

export function evaluate(s: GameState, me: Side, opts: EvalOptions = { threats: true }): number {
  if (s.phase === 'over') {
    const r = s.result!;
    if (r.winner === null) return 0;
    // 早い勝ち・遅い負けを好む
    return r.winner === me ? WIN - s.ply : -WIN + s.ply;
  }
  let v = 0;
  const st = opts.style ?? NEUTRAL;
  const kings = [kingOf(s, 0), kingOf(s, 1)];
  for (const p of s.pieces) {
    if (p.sq < 0) continue;
    const mine = p.side === me;
    const sign = mine ? 1 : -1;
    if (p.kind === 'K') {
      v += sign * p.hp * KING_HP_VALUE;
      continue;
    }
    let pv = KIND_VALUE[p.kind];
    const enemyKing = kings[1 - p.side];
    // 中央と敵王への接近
    pv -= chebyshev(p.sq, D4) * 7 * (mine ? st.center : 1);
    pv -= chebyshev(p.sq, enemyKing.sq) * 5 * (mine ? st.chase : 1);
    if (SANCTUARY_GUARDS.includes(p.sq)) pv += 14 * (mine ? st.center : 1);
    const ownKing = kings[p.side];
    if (chebyshev(p.sq, ownKing.sq) === 1) pv += 10 * (mine ? st.guard : 1);
    v += sign * pv;
  }
  // 王の周りの敵
  for (const side of [0, 1] as const) {
    const k = kings[side];
    let near = 0;
    for (const p of s.pieces) if (p.sq >= 0 && p.side !== side && p.kind !== 'K' && chebyshev(p.sq, k.sq) <= 2) near++;
    v += side === me ? -near * 28 * st.guard : near * 28 * st.chase;
  }
  // 聖域
  const d4 = s.board[D4];
  if (d4 >= 0) {
    const p = s.pieces[d4];
    if (p.kind !== 'K') {
      const open = sanctuaryBlockers(s, p.side).length === 0;
      v += p.side === me ? (open ? 150 : 45) * st.center : -(open ? 150 : 45);
    }
  }
  // 記録と反転・残りダイス
  for (const side of [0, 1] as const) {
    const sign = side === me ? 1 : -1;
    const ps = s.players[side];
    for (const t of ps.records) if (t !== null) v += sign * (st.flatTech ? FLAT_TECH_VALUE : TECH_VALUE[t]);
    if (s.phase === 'play') {
      let left = 0;
      for (const d of ps.dice) {
        if (d.used) continue;
        left++;
        v += sign * FACE_KEEP[d.face];
      }
      if (left > 0 && !ps.flipUsed) v += sign * 22;
    }
  }
  if (opts.threats) {
    // 配札待ちなら、次のラウンドで最初に指す側
    const mover: Side = s.phase === 'play' ? currentSide(s) : roundStarter(s.config, s.round + 1);
    const waiter = (1 - mover) as Side;
    const gM = bestAttackGain(s, mover) * attackChance(s, mover);
    const gW = bestAttackGain(s, waiter) * attackChance(s, waiter) * 0.35;
    v += mover === me ? gM * 0.9 : -gM * 0.9 * st.guard;
    v += waiter === me ? gW : -gW * st.guard;
  }
  return v;
}
