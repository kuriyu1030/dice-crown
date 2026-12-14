import { parseSq } from './coords.ts';
import { buildBoard, createGame } from './state.ts';
import { STANDARD_CONFIG } from './techs.ts';
import type { CardRef, GameState, PieceId, RulesConfig, Side, TechId } from './types.ts';

/** 任意の局面を組み立てる（テスト・練習問題用）。通常対戦は必ずイベントから作る。 */
export interface PositionSpec {
  /** 盤上に置く駒: ID → 座標名。書かなかった駒は除去済みとする（王は必須）。 */
  place: Record<PieceId, string>;
  hp?: Partial<Record<PieceId, number>>;
  round?: number;
  /** このラウンドで終わった手数（標準ルールでは手番 = turn % 2） */
  turn?: number;
  dice?: [number[], number[]];
  /** 使用済みにするダイスの位置（左から0） */
  usedDice?: [number[], number[]];
  cards?: CardRef[];
  records?: [(TechId | null)[], (TechId | null)[]];
  usedTechs?: [TechId[], TechId[]];
  flipUsed?: [boolean, boolean];
  matchId?: string;
  config?: RulesConfig;
}

export function buildPosition(spec: PositionSpec): GameState {
  const config = spec.config ?? STANDARD_CONFIG;
  const s = createGame(spec.matchId ?? 'practice', config);
  for (const p of s.pieces) {
    const name = spec.place[p.id];
    p.sq = name ? parseSq(name) : -1;
    if (!name) p.hp = 0;
    const hp = spec.hp?.[p.id];
    if (hp !== undefined) p.hp = hp;
    if (p.kind === 'K' && p.sq < 0) throw new Error(`王 ${p.id} の位置が必要です`);
  }
  for (const id of Object.keys(spec.place)) {
    if (!s.pieces.some((p) => p.id === id)) throw new Error(`不明な駒ID: ${id}`);
  }
  s.board = buildBoard(s.pieces);
  s.round = spec.round ?? 1;
  s.turn = spec.turn ?? 0;
  s.phase = 'play';
  s.cards = spec.cards ?? [];
  for (const side of [0, 1] as const) {
    const ps = s.players[side];
    const faces = spec.dice?.[side] ?? [1, 2, 3, 6];
    ps.dice = faces.map((face, i) => ({ id: `r${s.round}s${side}d${i}`, face, used: false }));
    for (const i of spec.usedDice?.[side] ?? []) {
      ps.dice[i].used = true;
      ps.dice[i].usedAs = ps.dice[i].face;
    }
    if (spec.records) {
      const r = spec.records[side].slice();
      while (r.length < config.slots) r.push(null);
      ps.records = r.slice(0, config.slots);
    }
    ps.usedTechs = (spec.usedTechs?.[side] ?? []).slice().sort((a, b) => a - b);
    ps.flipUsed = spec.flipUsed?.[side] ?? false;
  }
  return s;
}

export function card(owner: 'both' | Side, tech: TechId): CardRef {
  const prefix = owner === 'both' ? 'c' : owner === 0 ? 'f' : 's';
  return { id: `${prefix}${tech}`, tech, owner };
}
