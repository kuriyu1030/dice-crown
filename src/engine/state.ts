import { FILES, SQUARES, sq, type Sq } from './coords.ts';
import { KING_HP, RULES_VERSION, STANDARD_CONFIG } from './techs.ts';
import type { GameState, Kind, Piece, PieceId, PlayerState, RulesConfig, Side, TechId } from './types.ts';

/** 初期配置の並び（A〜G） */
export const BACK_RANK: readonly Kind[] = ['G', 'A', 'M', 'K', 'M', 'A', 'G'];

export function pieceIdFor(side: Side, file: number): PieceId {
  return `${side + 1}${FILES[file].toLowerCase()}`;
}

export function initialPieces(): Piece[] {
  const pieces: Piece[] = [];
  for (const side of [0, 1] as const) {
    const rank = side === 0 ? 0 : 6;
    BACK_RANK.forEach((kind, file) => {
      pieces.push({ id: pieceIdFor(side, file), side, kind, sq: sq(file, rank), hp: kind === 'K' ? KING_HP : 1 });
    });
  }
  return pieces;
}

export function buildBoard(pieces: readonly Piece[]): number[] {
  const board = new Array<number>(SQUARES).fill(-1);
  pieces.forEach((p, i) => {
    if (p.sq >= 0) {
      if (board[p.sq] !== -1) throw new Error(`二重配置: ${p.id}`);
      board[p.sq] = i;
    }
  });
  return board;
}

function emptyPlayer(slots: number): PlayerState {
  return { dice: [], flipUsed: false, records: new Array<TechId | null>(slots).fill(null), usedTechs: [] };
}

/** 新しい対局（配札前 phase='deal', round=0）。 */
export function createGame(matchId: string, config: RulesConfig = STANDARD_CONFIG): GameState {
  const pieces = initialPieces();
  return {
    rules: RULES_VERSION,
    matchId,
    config: { ...config, firstDice: config.firstDice ? [...config.firstDice] : null },
    version: 0,
    round: 0,
    turn: 0,
    phase: 'deal',
    pieces,
    board: buildBoard(pieces),
    players: [emptyPlayer(config.slots), emptyPlayer(config.slots)],
    cards: [],
    result: null,
    ply: 0,
  };
}

/** そのラウンドで最初に指す側（標準は常に先手。比較実験の 'alternate' では偶数ラウンドが後手） */
export function roundStarter(config: RulesConfig, round: number): Side {
  return config.starter === 'alternate' && round % 2 === 0 ? 1 : 0;
}

export function currentSide(s: GameState): Side {
  return ((roundStarter(s.config, s.round) + s.turn) % 2) as Side;
}
export function other(side: Side): Side {
  return (1 - side) as Side;
}
export function pieceAt(s: GameState, at: Sq): Piece | null {
  const i = s.board[at];
  return i >= 0 ? s.pieces[i] : null;
}
export function pieceById(s: GameState, id: PieceId): Piece | null {
  for (const p of s.pieces) if (p.id === id) return p;
  return null;
}
export function pieceIndex(s: GameState, id: PieceId): number {
  for (let i = 0; i < s.pieces.length; i++) if (s.pieces[i].id === id) return i;
  return -1;
}
export function kingOf(s: GameState, side: Side): Piece {
  for (const p of s.pieces) if (p.side === side && p.kind === 'K') return p;
  throw new Error('王が見つかりません');
}
export function generalsAlive(s: GameState, side: Side): number {
  let n = 0;
  for (const p of s.pieces) if (p.side === side && p.kind !== 'K' && p.sq >= 0) n++;
  return n;
}
export function alivePieces(s: GameState, side: Side): Piece[] {
  return s.pieces.filter((p) => p.side === side && p.sq >= 0);
}

/** 状態の深いコピー（不変更新用）。 */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    config: s.config,
    pieces: s.pieces.map((p) => ({ ...p })),
    board: s.board.slice(),
    players: [clonePlayer(s.players[0]), clonePlayer(s.players[1])],
    cards: s.cards,
    result: s.result,
  };
}
function clonePlayer(p: PlayerState): PlayerState {
  return { dice: p.dice.map((d) => ({ ...d })), flipUsed: p.flipUsed, records: p.records.slice(), usedTechs: p.usedTechs.slice() };
}

/** プレイヤーが今使える技の集合（場札∪自分の個人札∪記録 − 使用済み）。順序: 共通→自分の個人札→記録。 */
export function availableTechs(s: GameState, side: Side): TechId[] {
  const out: TechId[] = [];
  const used = s.players[side].usedTechs;
  const push = (t: TechId) => {
    if (!out.includes(t) && !used.includes(t)) out.push(t);
  };
  for (const c of s.cards) if (c.owner === 'both') push(c.tech);
  for (const c of s.cards) if (c.owner === side) push(c.tech);
  for (const t of s.players[side].records) if (t !== null) push(t);
  return out;
}

/** 使用済みを除く前の、手持ちの技（表示用）。 */
export function ownedTechs(s: GameState, side: Side): TechId[] {
  const out: TechId[] = [];
  const push = (t: TechId) => {
    if (!out.includes(t)) out.push(t);
  };
  for (const c of s.cards) if (c.owner === 'both' || c.owner === side) push(c.tech);
  for (const t of s.players[side].records) if (t !== null) push(t);
  return out;
}
