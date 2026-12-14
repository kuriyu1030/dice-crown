/**
 * 選択モデル（描画から独立）。
 * 合法手それぞれに「盤をタップする順序（タップ列）」を割り当て、
 * ダイス・技・タップ済みマスで候補を絞り込む。ダイス・駒・技のどれから選んでもよい。
 * 選択中は対局の状態を一切変更しない。
 */
import {
  DIRS8,
  offset,
  pieceAt,
  type Action,
  type GameState,
  type PieceId,
  type Side,
  type Sq,
  type TechId,
} from '../../engine/index.ts';

export type Token = { k: 'p'; id: PieceId } | { k: 's'; sq: Sq };

export interface Candidate {
  action: Action;
  /** 盤上効果の識別子（ダイス・反転・記録の違いを除く） */
  effect: string;
  seqs: Token[][];
}

export type FlipPref = 'auto' | 'on' | 'off';

export interface Selection {
  die: string | null;
  flip: FlipPref;
  tech: TechId | null;
  taps: Sq[];
  /** 完成候補が複数の効果を持つときに選んだ効果 */
  effect: string | null;
  /** 支払い（ダイスと反転）の明示選択 */
  pay: string | null;
  /** 記録の選択（-1 今回だけ / 枠番号） */
  record: number | null;
}

export const EMPTY_SELECTION: Selection = { die: null, flip: 'auto', tech: null, taps: [], effect: null, pay: null, record: null };

export function effectKey(a: Action): string {
  switch (a.kind) {
    case 'move':
    case 'step':
      return `mv:${a.piece}:${a.to}`;
    case 'attack':
      return `at:${a.piece}:${a.target}`;
    case 'sanct':
      return `sa:${a.piece}`;
    case 'tech':
      return `te:${a.tech}:${a.piece ?? ''}:${a.piece2 ?? ''}:${a.target ?? ''}:${a.to ?? ''}:${a.dir ?? ''}`;
  }
}
export const payKey = (a: Action): string => `${a.die}:${a.flip ? 1 : 0}`;

const P = (id: PieceId): Token => ({ k: 'p', id });
const S = (sq: Sq): Token => ({ k: 's', sq });

export function tapSequences(s: GameState, a: Action): Token[][] {
  switch (a.kind) {
    case 'move':
    case 'step':
      return [[P(a.piece!), S(a.to!)]];
    case 'attack':
    case 'sanct':
      return [[P(a.piece!), P(a.target!)]];
    case 'tech':
      switch (a.tech) {
        case 7:
          return [
            [P(a.piece!), P(a.piece2!)],
            [P(a.piece2!), P(a.piece!)],
          ];
        case 8:
          return [[P(a.target!), S(a.to!)]];
        case 9:
          return [
            [P(a.target!), S(a.to!)],
            [P(a.piece!), P(a.target!)],
          ];
        case 10:
          return [
            [P(a.piece!), P(a.target!)],
            [P(a.target!), P(a.piece!)],
          ];
        case 12: {
          // 2体を選び、後に選んだ駒の行き先を押す（行き先が直前のマスと重ならない）
          const [df, dr] = DIRS8[a.dir!];
          const pa = s.pieces.find((p) => p.id === a.piece)!;
          const pb = s.pieces.find((p) => p.id === a.piece2)!;
          return [
            [P(a.piece!), P(a.piece2!), S(offset(pb.sq, df, dr))],
            [P(a.piece2!), P(a.piece!), S(offset(pa.sq, df, dr))],
          ];
        }
        default:
          return [[P(a.piece!), S(a.to!)]];
      }
  }
}

export function buildCandidates(s: GameState, actions: readonly Action[]): Candidate[] {
  return actions.map((action) => ({ action, effect: effectKey(action), seqs: tapSequences(s, action) }));
}

function tokenMatches(s: GameState, t: Token, sq: Sq): boolean {
  if (t.k === 's') return t.sq === sq;
  const p = pieceAt(s, sq);
  return !!p && p.id === t.id;
}
function prefixMatch(s: GameState, seq: Token[], taps: readonly Sq[]): boolean {
  if (taps.length > seq.length) return false;
  for (let i = 0; i < taps.length; i++) if (!tokenMatches(s, seq[i], taps[i])) return false;
  return true;
}

/** ダイス・反転・技の条件だけで絞る（タップ前） */
export function filterBySelectors(cands: readonly Candidate[], sel: Selection): Candidate[] {
  return cands.filter(
    (c) =>
      (!sel.die || c.action.die === sel.die) &&
      (sel.flip === 'auto' || (sel.flip === 'on') === c.action.flip) &&
      (sel.tech === null || (c.action.kind === 'tech' && c.action.tech === sel.tech)),
  );
}

export function filterCandidates(s: GameState, cands: readonly Candidate[], sel: Selection): Candidate[] {
  return filterBySelectors(cands, sel).filter((c) => c.seqs.some((seq) => prefixMatch(s, seq, sel.taps)));
}

/** タップ列が完全に一致した候補 */
export function completeCandidates(s: GameState, cands: readonly Candidate[], sel: Selection): Candidate[] {
  if (sel.taps.length === 0) return [];
  return filterBySelectors(cands, sel).filter((c) =>
    c.seqs.some((seq) => seq.length === sel.taps.length && prefixMatch(s, seq, sel.taps)),
  );
}

export type MarkKind = 'move' | 'step' | 'attack' | 'sanct' | 'tech' | 'actor' | 'partner';

export interface Mark {
  sq: Sq;
  kinds: MarkKind[];
  /** すべての候補が反転を必要とする */
  flipOnly: boolean;
  techs: TechId[];
}

/** 次にタップできるマスと、その意味（記号・線種の切り替えに使う） */
export function nextMarks(s: GameState, cands: readonly Candidate[], sel: Selection): Mark[] {
  const live = filterCandidates(s, cands, sel);
  const byS = new Map<Sq, { kinds: Set<MarkKind>; flipAll: boolean; techs: Set<TechId> }>();
  for (const c of live) {
    for (const seq of c.seqs) {
      if (seq.length <= sel.taps.length || !prefixMatch(s, seq, sel.taps)) continue;
      const tok = seq[sel.taps.length];
      const sq = tok.k === 's' ? tok.sq : s.pieces.find((p) => p.id === tok.id)!.sq;
      let kind: MarkKind;
      const last = sel.taps.length + 1 === seq.length;
      if (!last) kind = sel.taps.length === 0 ? 'actor' : 'partner';
      else if (c.action.kind === 'move') kind = 'move';
      else if (c.action.kind === 'step') kind = 'step';
      else if (c.action.kind === 'attack') kind = 'attack';
      else if (c.action.kind === 'sanct') kind = 'sanct';
      else kind = 'tech';
      let e = byS.get(sq);
      if (!e) {
        e = { kinds: new Set(), flipAll: true, techs: new Set() };
        byS.set(sq, e);
      }
      e.kinds.add(kind);
      if (!c.action.flip) e.flipAll = false;
      if (c.action.tech) e.techs.add(c.action.tech);
    }
  }
  return [...byS.entries()].map(([sq, e]) => ({ sq, kinds: [...e.kinds], flipOnly: e.flipAll, techs: [...e.techs] }));
}

/** マスをタップしたときの新しい選択。続きにならなければ、そのマスから選び直す。 */
export function tapSquare(s: GameState, cands: readonly Candidate[], sel: Selection, sq: Sq): Selection {
  // 選択済みの最後のマスをもう一度タップ → 1つ戻す
  if (sel.taps.length > 0 && sel.taps[sel.taps.length - 1] === sq) {
    return { ...sel, taps: sel.taps.slice(0, -1), effect: null, pay: null, record: null };
  }
  const extended = { ...sel, taps: [...sel.taps, sq], effect: null, pay: null, record: null };
  if (filterCandidates(s, cands, extended).length > 0) return extended;
  const restart = { ...sel, taps: [sq], effect: null, pay: null, record: null };
  if (filterCandidates(s, cands, restart).length > 0) return restart;
  // 技・ダイスの条件では始められない駒 → 条件を外して駒から選び直す
  const free = { ...EMPTY_SELECTION, taps: [sq] };
  if (filterCandidates(s, cands, free).length > 0) return free;
  return { ...sel, taps: [], effect: null, pay: null, record: null };
}

// ───────────────────────── 確定候補の整理 ─────────────────────────

export interface EffectOption {
  effect: string;
  sample: Action;
  pays: Action[];
}

/** 完成候補を効果ごとにまとめる（並び: 移動 → 攻撃 → 聖域 → 技） */
export function effectOptions(complete: readonly Candidate[]): EffectOption[] {
  const map = new Map<string, Action[]>();
  for (const c of complete) {
    const list = map.get(c.effect) ?? [];
    list.push(c.action);
    map.set(c.effect, list);
  }
  const rank = (a: Action) => ({ move: 0, step: 0, attack: 1, sanct: 2, tech: 3 })[a.kind];
  return [...map.entries()]
    .map(([effect, acts]) => ({ effect, sample: acts[0], pays: acts }))
    .sort((x, y) => rank(x.sample) - rank(y.sample) || (x.sample.tech ?? 0) - (y.sample.tech ?? 0));
}

const FACE_VALUE: Record<number, number> = { 1: 1.0, 2: 1.6, 3: 2.2, 4: 3.4, 5: 2.6, 6: 2.6 };

/** 支払いの既定: 反転なしを優先し、目の本来の用途に合うダイス・失っても痛くないダイス（同じ目が他にもあるもの）を選ぶ */
export function defaultPay(s: GameState, side: Side, options: readonly Action[]): Action {
  const dice = s.players[side].dice;
  const unused = dice.filter((x) => !x.used);
  const cost = (a: Action) => {
    const d = dice.find((x) => x.id === a.die)!;
    const face = a.flip ? 7 - d.face : d.face;
    const natural =
      (a.kind === 'move' && face <= 3) || (a.kind === 'attack' && face === 4) || (a.kind === 'sanct' && face === 4) || (a.kind === 'tech' && face >= 5);
    let c = FACE_VALUE[d.face] + (a.flip ? 2.5 : 0) - (natural ? 0.8 : 0);
    if (a.kind === 'step') c += 0.2;
    // その目が最後の1個なら、払うとその目でできることが消える
    if (!unused.some((x) => x.id !== d.id && x.face === d.face)) c += 0.9;
    return c;
  };
  return options.slice().sort((a, b) => cost(a) - cost(b) || dice.findIndex((d) => d.id === a.die) - dice.findIndex((d) => d.id === b.die))[0];
}

/** 支払いごとの説明（どの目が残るか・何ができなくなるか） */
export function payHint(s: GameState, side: Side, a: Action): string {
  const ps = s.players[side];
  const d = ps.dice.find((x) => x.id === a.die)!;
  const rest = ps.dice.filter((x) => !x.used && x.id !== d.id);
  const restText = rest.length ? `残り ${rest.map((x) => x.face).join('・')}` : '残りなし';
  if (a.flip) {
    const others = rest.map((x) => x.face);
    const lost = others.includes(3)
      ? '今の3はもう4にできない'
      : others.includes(4)
        ? '今の4はもう3にできない'
        : others.length
          ? `${others[0]}はもう${7 - others[0]}にできない`
          : 'このラウンドの反転を使い切る';
    return `${d.face}を${7 - d.face}に変えると、${lost}（${restText}）`;
  }
  if (!ps.flipUsed) {
    const verb = a.kind === 'step' ? `${d.face}を一歩に使うと` : `${d.face}を使うと`;
    return `${verb}${7 - d.face}${d.face > 7 - d.face ? 'に戻せない' : 'にはできない'}（${restText}）`;
  }
  return restText;
}
