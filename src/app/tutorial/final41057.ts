/**
 * 対局 #41057 の練習。棋譜はエンジンの固定イベントから再生する（tests/engine/game41057.test.ts と同じデータ）。
 * 最終問題の正解は埋め込まず、エンジンで「後手のどの応手にも先手の王撃破が残るか」を調べて判定する。
 */
import {
  GAME_41057,
  ScriptedDealer,
  applyEvent,
  currentSide,
  legalActions,
  nextAutoEvent,
  resolveMove,
  sqName,
  type Action,
  type GameState,
  type Rng,
  type Side,
} from '../../engine/index.ts';
import { LocalGame, type TimelineEntry } from '../game/host.ts';

/** 棋譜を moves 手目まで進めた対局 */
export function record41057(moves = GAME_41057.moves.length): LocalGame {
  const g = new LocalGame(new ScriptedDealer(GAME_41057.deals), { matchId: 'm41057' });
  for (let i = 0; i < moves; i++) {
    const s = g.state;
    g.act(currentSide(s), resolveMove(s, GAME_41057.moves[i]));
  }
  return g;
}

/** タイムラインの位置ごとの棋譜の注記 */
export function recordNotes(timeline: readonly TimelineEntry[]): (string | undefined)[] {
  let k = 0;
  return timeline.map((t) => {
    if (t.ev.e !== 'act') return undefined;
    const note = GAME_41057.moves[k]?.note;
    k++;
    return note;
  });
}

/** side がこの手番で王を倒せる手 */
export function killMoves(s: GameState, side: Side): Action[] {
  if (s.phase !== 'play' || currentSide(s) !== side) return [];
  return legalActions(s).filter((a) => applyEvent(s, { e: 'act', side, a }).result?.winner === side);
}

/** 相手の手番の局面で、相手がどう応じても side に王撃破が残るか。残らない応手があれば返す。 */
export function forcesKill(s: GameState, side: Side): { ok: boolean; counter?: Action } {
  if (s.result) return { ok: s.result.winner === side };
  if (s.phase !== 'play') return { ok: false };
  const opp = currentSide(s);
  if (opp === side) return { ok: killMoves(s, side).length > 0 };
  const replies = legalActions(s);
  if (replies.length === 0) {
    const ev = nextAutoEvent(s);
    const n = ev ? applyEvent(s, ev) : s;
    return { ok: killMoves(n, side).length > 0 };
  }
  for (const r of replies) {
    const n = applyEvent(s, { e: 'act', side: opp, a: r });
    if (n.result) {
      if (n.result.winner !== side) return { ok: false, counter: r };
      continue;
    }
    if (killMoves(n, side).length === 0) return { ok: false, counter: r };
  }
  return { ok: true };
}

/** 駒の位置で区別した応手の種類 */
export function positionKey(s: GameState): string {
  return s.pieces
    .filter((p) => p.sq >= 0)
    .map((p) => `${p.id}${sqName(p.sq)}`)
    .join(',');
}

/** 応手を、盤の形の種類ごとに一様に選ぶ */
export function pickResponse(s: GameState, rng: Rng): Action {
  const side = currentSide(s);
  const groups = new Map<string, Action[]>();
  for (const a of legalActions(s)) {
    const key = positionKey(applyEvent(s, { e: 'act', side, a }));
    const g = groups.get(key) ?? [];
    g.push(a);
    groups.set(key, g);
  }
  const list = [...groups.values()];
  const g = list[rng.u32() % list.length];
  return g[0];
}

export function responseKinds(s: GameState): number {
  const side = currentSide(s);
  return new Set(legalActions(s).map((a) => positionKey(applyEvent(s, { e: 'act', side, a })))).size;
}
