import { parseSq } from './coords.ts';
import { makeDeal } from './dealer.ts';
import { legalActions } from './moves.ts';
import { previewAction } from './preview.ts';
import { currentSide } from './state.ts';
import type { Action, ActionKind, DealEvent, GameState, TechId } from './types.ts';

/** 人が読める形の1手（移動元→移動先は、動いた全駒を列挙する）。 */
export interface MoveSpec {
  /** 元の目 */
  face: number;
  flip?: boolean;
  kind: ActionKind;
  tech?: TechId;
  /** 動いた駒の [移動元, 移動先]（敵駒も含む） */
  moves?: [string, string][];
  /** 攻撃の対象マス */
  hit?: string;
  /** 満枠時の記録選択（0/1 は入れ替える枠、-1 は今回だけ）。未指定は自動 */
  record?: number;
  note?: string;
}

/** 読みやすい指定に一致する合法手を探す（同じ目のダイスが複数あれば左を選ぶ）。 */
export function resolveMove(s: GameState, spec: MoveSpec): Action {
  const side = currentSide(s);
  const dice = s.players[side].dice;
  const want = new Set((spec.moves ?? []).map(([f, t]) => `${parseSq(f)}>${parseSq(t)}`));
  const candidates = legalActions(s).filter((a) => {
    const d = dice.find((x) => x.id === a.die)!;
    if (d.face !== spec.face || a.flip !== !!spec.flip || a.kind !== spec.kind) return false;
    if (spec.tech !== undefined && a.tech !== spec.tech) return false;
    if (spec.record !== undefined) {
      if (a.record !== spec.record) return false;
    } else if (a.record !== undefined && a.record < 0) {
      return false;
    }
    if (spec.hit !== undefined) {
      const t = s.pieces.find((p) => p.id === a.target);
      if (!t || t.sq !== parseSq(spec.hit)) return false;
    }
    if (spec.moves) {
      const pv = previewAction(s, side, a);
      const got = new Set(pv.moved.map((m) => `${m.from}>${m.to}`));
      if (got.size !== want.size || [...want].some((k) => !got.has(k))) return false;
    }
    return true;
  });
  if (candidates.length === 0) throw new Error(`該当する合法手がありません: ${JSON.stringify(spec)}`);
  const order = (a: Action) => dice.findIndex((d) => d.id === a.die);
  candidates.sort((x, y) => order(x) - order(y));
  return candidates[0];
}

/** 設計時の簡易CPU同士の対局 #41057（先手勝ち、通算27手）。 */
export const GAME_41057: { id: string; deals: DealEvent[]; moves: MoveSpec[] } = {
  id: '41057',
  deals: [
    makeDeal(1, [[1, 2, 3, 6], [1, 2, 3, 6]], 4, 12, 12),
    makeDeal(2, [[4, 4, 2, 5], [6, 2, 4, 3]], 6, 8, 10),
    makeDeal(3, [[6, 4, 4, 4], [2, 4, 2, 2]], 5, 11, 8),
    makeDeal(4, [[4, 4, 5, 4], [1, 2, 6, 1]], 3, 10, 7),
  ],
  moves: [
    // R1 共通=飛越、個人=両者隊列
    { face: 6, kind: 'tech', tech: 12, moves: [['B1', 'C2'], ['C1', 'D2']], note: '弓兵と術師を一緒に前へ' },
    { face: 6, kind: 'tech', tech: 4, moves: [['F7', 'D5']], note: '弓兵を中央の上へ跳ばす' },
    { face: 2, kind: 'move', moves: [['D2', 'D4']] },
    { face: 1, kind: 'move', moves: [['D5', 'E4']] },
    { face: 3, kind: 'move', moves: [['G1', 'E3']] },
    { face: 2, kind: 'move', moves: [['C7', 'C5']] },
    { face: 1, flip: true, kind: 'tech', tech: 4, moves: [['F1', 'D3']], note: '1を6にして飛越も覚える' },
    { face: 3, flip: true, kind: 'attack', hit: 'D4', note: '3を4にしてD4の術師を撃破' },
    // R2 共通=帰陣、先手=突風、後手=潜入
    { face: 4, kind: 'attack', hit: 'C5' },
    { face: 2, kind: 'move', moves: [['E4', 'E5']] },
    { face: 5, kind: 'tech', tech: 12, moves: [['D3', 'D4'], ['E3', 'E4']], note: '記録の隊列を別の2体で' },
    { face: 6, kind: 'tech', tech: 10, moves: [['E5', 'D4'], ['D4', 'E5']], note: '潜入で弓兵どうしを入れ替える' },
    { face: 4, kind: 'attack', hit: 'D4' },
    { face: 3, kind: 'move', moves: [['E7', 'D6']] },
    { face: 2, kind: 'move', moves: [['E5', 'D5']] },
    { face: 4, kind: 'step', moves: [['A7', 'A6']], note: '4を一歩に使う' },
    // R3 共通=回廊、先手=合流、後手=突風
    { face: 6, kind: 'tech', tech: 11, moves: [['D5', 'D4']], record: 0, note: '隊列を忘れて合流を残す' },
    { face: 2, flip: true, kind: 'tech', tech: 4, moves: [['A6', 'C4']], note: '記録の飛越' },
    { face: 4, kind: 'attack', hit: 'C4' },
    { face: 2, kind: 'move', moves: [['D6', 'D5']] },
    { face: 4, kind: 'attack', hit: 'D5' },
    { face: 2, kind: 'move', moves: [['D7', 'D5']] },
    { face: 4, kind: 'attack', hit: 'D5', note: '王に1ダメージ' },
    { face: 4, kind: 'attack', hit: 'E4' },
    // R4 共通=鏡渡り、先手=潜入、後手=交代
    { face: 5, kind: 'tech', tech: 11, moves: [['E1', 'E4']], note: '前に残した合流で術師を呼ぶ' },
    { face: 6, kind: 'tech', tech: 3, moves: [['B7', 'F1']], record: 0, note: '飛越を忘れて鏡渡りを残す' },
    { face: 4, kind: 'attack', hit: 'D5', note: '王を倒す' },
  ],
};
