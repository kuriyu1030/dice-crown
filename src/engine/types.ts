import type { Sq } from './coords.ts';

/** 0 = 先手（藍の丸）、1 = 後手（朱の角）。先手は1局の間固定。 */
export type Side = 0 | 1;
/** K=王, G=衛士, A=弓兵, M=術師 */
export type Kind = 'K' | 'G' | 'A' | 'M';
/** 固定ID。先手 1a〜1g、後手 2a〜2g（英字は初期の列）。 */
export type PieceId = string;
/** 技ID 1〜12。1〜6 共通の移動札、7〜12 各自の戦術札。 */
export type TechId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export interface Piece {
  id: PieceId;
  side: Side;
  kind: Kind;
  /** 盤上のマス。除去済みは -1。 */
  sq: Sq;
  hp: number;
}

export interface Die {
  /** 対局内で一意のID（例: r3s1d2 = 第3ラウンド・後手・左から3個目） */
  id: string;
  /** 元の目 1〜6 */
  face: number;
  used: boolean;
  /** 使ったときの実際の目（反転後）。自動放棄は 0。 */
  usedAs?: number;
  flipped?: boolean;
  forfeited?: boolean;
}

export interface PlayerState {
  /** 元の並び順のダイス4個 */
  dice: Die[];
  /** このラウンドで反転を使ったか */
  flipUsed: boolean;
  /** 覚えた技の枠（標準2枠）。空きは null。 */
  records: (TechId | null)[];
  /** このラウンドで使った技ID（昇順・重複なし） */
  usedTechs: TechId[];
}

/** 場札の実体。owner='both' は共通、0/1 はその側の個人札。 */
export interface CardRef {
  /** 札の実体ID（例: c4 = 共通山の飛越、f12 = 先手の山の隊列、s10 = 後手の山の潜入） */
  id: string;
  tech: TechId;
  owner: 'both' | Side;
}

export type Phase = 'deal' | 'play' | 'over';

export type ResultReason = 'king' | 'judge' | 'resign' | 'timeout';

export interface Result {
  /** null は引き分け */
  winner: Side | null;
  reason: ResultReason;
  /** reason='king' のときの決め手 */
  by?: 'attack' | 'sanct';
  /** reason='judge' のときの判定基準 */
  judgeBy?: 'hp' | 'generals' | 'draw';
  /** reason='judge' のきっかけ */
  judgeAt?: 'kings-only' | 'final-round';
  kingHp: [number, number];
  generals: [number, number];
  /** 決着時の通算手数 */
  atPly: number;
  round: number;
}

/** 比較実験用の設定。通常対戦は STANDARD_CONFIG のみ。 */
export interface RulesConfig {
  /** 記録枠の数（標準 2） */
  slots: number;
  /** 第1ラウンドの出目（標準 [1,2,3,6]）。null なら第1ラウンドも各自振る。 */
  firstDice: number[] | null;
  /** 第2ラウンド以降の配り方 */
  dealMode: 'standard' | 'twoCommon' | 'twoPersonal';
  maxRounds: number;
  /**
   * 比較実験用（メニューには出さない）。各ラウンドの最初の手番。
   * 'first' または未指定 = 標準（常に先手から）、'alternate' = 偶数ラウンドは後手から。
   */
  starter?: 'first' | 'alternate';
}

export interface GameState {
  rules: string;
  matchId: string;
  config: RulesConfig;
  /** 局面版。イベントを1件適用するごとに +1 */
  version: number;
  /** 現在のラウンド（配札前は 0） */
  round: number;
  /** このラウンドで終わった手数 0..8。手番は currentSide()（標準では turn % 2） */
  turn: number;
  phase: Phase;
  /** 固定順 14体（先手7・後手7） */
  pieces: Piece[];
  /** 49マス → pieces の index、空きは -1 */
  board: number[];
  players: [PlayerState, PlayerState];
  /** このラウンドの公開場札 */
  cards: CardRef[];
  result: Result | null;
  /** 通算手数（自動放棄を含む） */
  ply: number;
}

export type ActionKind = 'move' | 'step' | 'attack' | 'sanct' | 'tech';

/**
 * 1手の行動。盤上効果・ダイス消費・使用済み・反転・記録更新を一度に確定する。
 * - move/step: piece, to
 * - attack: piece（攻撃側）, target
 * - sanct: piece（D4の一般駒）, target（敵王）
 * - tech: tech と技ごとの引数（techs.ts 参照）、record
 */
export interface Action {
  die: string;
  flip: boolean;
  kind: ActionKind;
  piece?: PieceId;
  piece2?: PieceId;
  target?: PieceId;
  to?: Sq;
  dir?: number;
  tech?: TechId;
  /** 未記録の技のとき: 書き込む枠の番号、-1 は「今回は使うだけ」。既記録なら undefined。 */
  record?: number;
}

export interface DealEvent {
  e: 'deal';
  round: number;
  /** 各自のダイスの元の目（左から順） */
  dice: [number[], number[]];
  cards: CardRef[];
}
export interface ActEvent {
  e: 'act';
  side: Side;
  a: Action;
}
export interface ForfeitEvent {
  e: 'forfeit';
  side: Side;
  die: string;
}
export interface ResignEvent {
  e: 'resign';
  side: Side;
}
export interface TimeoutEvent {
  e: 'timeout';
  side: Side;
}
export type GameEvent = DealEvent | ActEvent | ForfeitEvent | ResignEvent | TimeoutEvent;
