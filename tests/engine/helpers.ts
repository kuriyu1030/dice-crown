import {
  applyEvent,
  buildPosition,
  card,
  currentSide,
  legalActions,
  parseSq,
  sqName,
  techMoves,
  type Action,
  type GameState,
  type PositionSpec,
  type Side,
  type TechId,
} from '../../src/engine/index.ts';

/** 先手の手番・技カード付きの局面を作る */
export function pos(spec: Partial<PositionSpec> & { place: PositionSpec['place'] }): GameState {
  return buildPosition({
    cards: [card('both', 1), card(0, 7), card(1, 7)],
    ...spec,
  });
}

/** 最小限の王の配置（技テスト用） */
export const KINGS = { '1d': 'D1', '2d': 'D7' } as const;

export function moveDests(s: GameState, side: Side, tech: TechId, pieceId?: string): string[] {
  return techMoves(s, side, tech)
    .filter((m) => !pieceId || m.piece === pieceId || m.target === pieceId)
    .map((m) => (m.to !== undefined ? sqName(m.to) : ''))
    .sort();
}

export function act(s: GameState, a: Action): GameState {
  return applyEvent(s, { e: 'act', side: currentSide(s), a });
}

export function findAction(s: GameState, pred: (a: Action) => boolean): Action | undefined {
  return legalActions(s).find(pred);
}

export function where(s: GameState, id: string): string {
  const p = s.pieces.find((x) => x.id === id)!;
  return p.sq >= 0 ? sqName(p.sq) : '--';
}

export function at(name: string): number {
  return parseSq(name);
}
