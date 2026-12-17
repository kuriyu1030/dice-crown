/**
 * 手を選ぶ流れ（画面から独立した計算）。
 *   駒を押す → 光ったマスを押す → 指す
 * 同じマスへ行ける技がいくつかあるときだけ「どの技で」を、技石に入るときだけ「どの技と入れ替える」を聞く。
 * 先に技を押しておけば、その技で動ける駒と行き先だけに絞られる。
 */
import { actionKey, baseMoves, outlook, pieceAt, stoneFor, type Action, type GameState, type Outlook, type PieceId, type Slot, type Sq, type Stone } from '../../engine/index.ts';

export interface Pick {
  /** 先に選んだ技の枠 */
  slot: Slot | null;
  piece: PieceId | null;
  to: Sq | null;
  /** 行き先を決めたあとに選んだ技（どの技で動くか） */
  with: Slot | null;
  take: Slot | -1 | null;
}
export const EMPTY: Pick = { slot: null, piece: null, to: null, with: null, take: null };

export interface Context {
  state: GameState;
  /** 選べる手（遊び方では絞り込んだもの） */
  moves: readonly Action[];
  /** もう一度押して確かめるべき手か */
  needsConfirm(a: Action): boolean;
}

export type Stage =
  | { k: 'idle' }
  /** 行き先を選ぶ */
  | { k: 'to' }
  /** どの技で動くかを選ぶ */
  | { k: 'tech'; options: Action[] }
  /** 技石: どの技と入れ替えるかを選ぶ */
  | { k: 'take'; stone: Stone; action: Action }
  /** 確かめる */
  | { k: 'confirm'; action: Action };

export function makeContext(state: GameState, opt: { allow?: (a: Action) => boolean; confirmAll?: boolean } = {}): Context {
  const moves = state.phase === 'play' ? baseMoves(state).filter((a) => !opt.allow || opt.allow(a)) : [];
  const cache = new Map<string, boolean>();
  const bad = (a: Action): boolean => {
    const key = actionKey({ ...a, take: undefined });
    let v = cache.get(key);
    if (v === undefined) cache.set(key, (v = isBlunder(outlook(state, a))));
    return v;
  };
  // どう指しても王が危ないときは、いちいち聞き返さない
  let trapped: boolean | null = null;
  return {
    state,
    moves,
    needsConfirm(a) {
      if (opt.confirmAll) return true;
      if (opt.allow || !bad(a)) return false;
      trapped ??= moves.every(bad);
      return !trapped;
    },
  };
}

/** 次の相手の番で負けてしまう手 */
export function isBlunder(o: Outlook): boolean {
  return !o.wins && (o.kingExposed || o.losesToThrone);
}

const usable = (c: Context, p: Pick) => c.moves.filter((a) => p.slot === null || a.slot === p.slot);

/** 動かせる駒 */
export function movable(c: Context, p: Pick): Set<PieceId> {
  return new Set(usable(c, p).map((a) => a.piece));
}

/** 選んだ駒の行き先 → 使える技の枠 */
export function destinations(c: Context, p: Pick): Map<Sq, Action[]> {
  const out = new Map<Sq, Action[]>();
  if (p.piece === null) return out;
  for (const a of usable(c, p)) {
    if (a.piece !== p.piece) continue;
    const list = out.get(a.to) ?? [];
    // 同じ技を2枠に持っているときは、どちらを使っても同じ
    if (!list.some((x) => techOf(c.state, x) === techOf(c.state, a))) list.push(a);
    out.set(a.to, list);
  }
  return out;
}
const techOf = (s: GameState, a: Action) => s.hands[s.turn].techs[a.slot];

/** いまの選び方の段階 */
export function stageOf(c: Context, p: Pick): Stage {
  if (p.piece === null) return { k: 'idle' };
  if (p.to === null) return { k: 'to' };
  const options = destinations(c, p).get(p.to) ?? [];
  const action = options.length === 1 ? options[0] : options.find((a) => a.slot === p.with);
  if (!action) return { k: 'tech', options };
  const stone = stoneFor(c.state, action);
  if (stone && p.take === null) return { k: 'take', stone, action };
  return { k: 'confirm', action: stone ? { ...action, take: p.take! } : action };
}

export interface Step {
  pick: Pick;
  /** 決まった手（あればすぐ指す） */
  submit?: Action;
}

/** 必要なことがすべて決まっていれば指す。まだなら選び途中のまま返す */
function settle(c: Context, pick: Pick): Step {
  const st = stageOf(c, pick);
  if (st.k === 'confirm' && !c.needsConfirm(st.action)) return { pick: EMPTY, submit: st.action };
  return { pick };
}

/** 盤のマスを押した */
export function tapSquare(c: Context, p: Pick, q: Sq): Step {
  const st = stageOf(c, p);
  // 確かめている手の行き先をもう一度押したら、確定
  if (st.k === 'confirm' && q === p.to) return { pick: EMPTY, submit: st.action };
  if (p.piece !== null && destinations(c, p).has(q)) return settle(c, { ...p, to: q, with: null, take: null });
  const on = pieceAt(c.state, q);
  if (on >= 0 && on !== p.piece) {
    if (movable(c, p).has(on)) return { pick: { ...EMPTY, slot: p.slot, piece: on } };
    // 選んでいる技では動けない駒でも、ほかの技で動けるなら選び直す
    if (movable(c, EMPTY).has(on)) return { pick: { ...EMPTY, piece: on } };
  }
  if (p.to !== null) return { pick: { ...EMPTY, slot: p.slot, piece: p.piece } };
  return { pick: { ...EMPTY, slot: on === p.piece ? p.slot : null } };
}

/** 自分の技の札を押した */
export function tapSlot(c: Context, p: Pick, slot: Slot): Step {
  const st = stageOf(c, p);
  if (st.k === 'take') return settle(c, { ...p, take: slot });
  if (st.k === 'tech') return st.options.some((a) => a.slot === slot) ? settle(c, { ...p, with: slot }) : { pick: p };
  if (p.slot === slot) return { pick: { ...p, slot: null, to: null, with: null, take: null } };
  if (!c.moves.some((a) => a.slot === slot)) return { pick: p };
  const next: Pick = { ...EMPTY, slot, piece: p.piece };
  return { pick: p.piece !== null && movable(c, next).has(p.piece) ? next : { ...next, piece: null } };
}

/** 技石を取らずに進む */
export function skipStone(c: Context, p: Pick): Step {
  return stageOf(c, p).k === 'take' ? settle(c, { ...p, take: -1 }) : { pick: p };
}

/** 「指す」を押した */
export function confirm(c: Context, p: Pick): Step {
  const st = stageOf(c, p);
  return st.k === 'confirm' ? { pick: EMPTY, submit: st.action } : { pick: p };
}

/** 1つ前に戻る */
export function cancel(p: Pick): Pick {
  return p.to !== null ? { ...EMPTY, slot: p.slot, piece: p.piece } : EMPTY;
}
