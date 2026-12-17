/**
 * DICE CROWN ルール3 の型。
 * 状態はすべて JSON にできる素の値だけで持つ（保存・通信・再生で同じものを使う）。
 */

/** 0 = 先手（青）、1 = 後手（朱） */
export type Side = 0 | 1;
/** マス番号 0..48（先手から見て左下が 0） */
export type Sq = number;
/** 技の番号（techs.ts） */
export type TechId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
/** 技の枠 */
export type Slot = 0 | 1 | 2;

/**
 * 駒の番号は 0..9 で固定。0〜4 が先手、5〜9 が後手で、それぞれ先頭（0 と 5）が王、残りが兵。
 * 盤から取られた駒の位置は -1。
 */
export type PieceId = number;

export interface Hand {
  /** 覚えている3つの技 */
  techs: [TechId, TechId, TechId];
  /** 各ダイスが乗っている枠。ふだんは3個、先手の1手目だけ1個 */
  dice: Slot[];
}

/** 盤上の技石 */
export interface Stone {
  sq: Sq;
  tech: TechId;
}

export type EndReason =
  /** 王を取った */
  | 'king'
  /** 王が玉座に座り、次の自分の番まで守りきった */
  | 'throne'
  | 'resign'
  | 'timeout'
  /** 手数の上限で引き分け */
  | 'limit';

export interface Result {
  winner: Side | null;
  reason: EndReason;
  ply: number;
}

export interface GameState {
  rules: string;
  matchId: string;
  /** 適用したイベントの数 */
  version: number;
  phase: 'ready' | 'play' | 'over';
  /** 指し終えた手数 */
  ply: number;
  turn: Side;
  /** 駒番号 → マス（-1 は取られた駒） */
  sq: Sq[];
  hands: [Hand, Hand];
  stones: Stone[];
  result: Result | null;
}

export type ActionKind =
  /** 動く（敵がいれば取る） */
  | 'move'
  /** 動かずに取る（弓） */
  | 'shoot';

export interface Action {
  /** 使う技の枠（そこに乗っているダイスを1個使う） */
  slot: Slot;
  kind: ActionKind;
  piece: PieceId;
  to: Sq;
  /** 技石に入ったとき: 入れ替える枠。-1 は「取らない」。石がなければ付けない */
  take?: Slot | -1;
}

export type GameEvent =
  | { e: 'start'; stones: Stone[] }
  /** 1手。roll は振り直したダイスの行き先、stone は新しく現れた技石 */
  | { e: 'act'; side: Side; a: Action; roll: Slot[]; stone?: Stone }
  | { e: 'resign'; side: Side }
  | { e: 'timeout'; side: Side };

