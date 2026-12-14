import { applyAct } from './apply.ts';
import { D4, type Sq } from './coords.ts';
import { sanctuaryAttacker, sanctuaryBlockers } from './moves.ts';
import { kingOf, other } from './state.ts';
import type { Action, GameState, PieceId, Side, TechId } from './types.ts';

export interface Preview {
  after: GameState;
  moved: { id: PieceId; from: Sq; to: Sq }[];
  removed: PieceId[];
  damaged: { id: PieceId; hp: number }[];
  /** 記録の変化。null は変化なし */
  record: { slot: number; from: TechId | null; to: TechId } | null;
  /** 満枠で「今回だけ使う」 */
  useOnly: boolean;
  dieFace: number;
  usedAs: number;
  flipUsed: boolean;
  /** 自分の聖域攻撃が可能か（前→後） */
  mySanct: [boolean, boolean];
  /** 相手の聖域攻撃が可能か（前→後） */
  theirSanct: [boolean, boolean];
  /** 同兵種の交代（盤の見た目は変わらない） */
  sameKindSwap: boolean;
  winner: Side | null | undefined;
}

/** 確定前の予告。状態は変更しない（新しい状態を計算するだけ）。 */
export function previewAction(s: GameState, side: Side, a: Action): Preview {
  const after = applyAct(s, side, a);
  const moved: Preview['moved'] = [];
  const removed: PieceId[] = [];
  const damaged: Preview['damaged'] = [];
  s.pieces.forEach((p, i) => {
    const q = after.pieces[i];
    if (p.sq >= 0 && q.sq < 0) removed.push(p.id);
    else if (p.sq !== q.sq) moved.push({ id: p.id, from: p.sq, to: q.sq });
    if (q.hp < p.hp && q.sq >= 0) damaged.push({ id: p.id, hp: q.hp });
  });
  const ps = s.players[side];
  let record: Preview['record'] = null;
  let useOnly = false;
  if (a.kind === 'tech' && a.record !== undefined) {
    if (a.record < 0) useOnly = true;
    else record = { slot: a.record, from: ps.records[a.record], to: a.tech! };
  }
  const die = ps.dice.find((d) => d.id === a.die)!;
  let sameKindSwap = false;
  if (a.kind === 'tech' && a.tech === 7) {
    const p1 = s.pieces.find((p) => p.id === a.piece);
    const p2 = s.pieces.find((p) => p.id === a.piece2);
    sameKindSwap = !!p1 && !!p2 && p1.kind === p2.kind;
  }
  const sanctNow = (st: GameState, sd: Side) => sanctuaryAttacker(st, sd) !== null;
  return {
    after,
    moved,
    removed,
    damaged,
    record,
    useOnly,
    dieFace: die.face,
    usedAs: a.flip ? 7 - die.face : die.face,
    flipUsed: a.flip,
    mySanct: [sanctNow(s, side), after.phase !== 'over' && sanctNow(after, side)],
    theirSanct: [sanctNow(s, other(side)), after.phase !== 'over' && sanctNow(after, other(side))],
    sameKindSwap,
    winner: after.result ? after.result.winner : undefined,
  };
}

/** D4 の封鎖状態（表示用）: D4の駒の陣営から見た敵の封鎖マス。 */
export function sanctuaryState(s: GameState): { occupant: Side | null; occupantIsKing: boolean; blockers: Sq[] } {
  const i = s.board[D4];
  if (i < 0) return { occupant: null, occupantIsKing: false, blockers: [] };
  const p = s.pieces[i];
  return { occupant: p.side, occupantIsKing: p.kind === 'K', blockers: sanctuaryBlockers(s, p.side) };
}

export function kingHp(s: GameState, side: Side): number {
  return kingOf(s, side).hp;
}
