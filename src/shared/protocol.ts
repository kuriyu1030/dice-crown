/**
 * 招待ルームの通信（クライアントとサーバーで共有する型と定数）。
 * - 招待に使うのはルームコードだけ。席の秘密（secret）は席を取ったときの応答と、接続直後の hello にだけ載せる。
 * - サーバーが状態を検証し、出目と配札はサーバーの乱数で作る。クライアントは結果を受け取るだけ。
 * - 毎秒の通信はしない。時計は「残り時間とその計測時刻」を送り、表示側で減らして見せる。
 */
import type { Action, GameEvent, Side } from '../engine/index.ts';

export const PROTOCOL_VERSION = 1;
/** 紛らわしい 0・O・1・I・L を除いた文字 */
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 6;
export const NAME_MAX = 12;
/** 持ち時間 5分、確定した合法手ごとに +3秒（時間内に指した手だけ） */
export const CLOCK_INITIAL_MS = 5 * 60_000;
export const CLOCK_BONUS_MS = 3_000;
/** 1通の上限（これを超える通信は受け付けない） */
export const MAX_MESSAGE_BYTES = 4096;

/** 席。ルームを作った人が 0。先手・後手とは別で、対局ごとに firstSeat が先手になる。 */
export type Seat = 0 | 1;

/** 入力されたコードを整える（全角→半角、小文字→大文字、空白・ハイフンを除く） */
export function normalizeCode(raw: string): string {
  return raw
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-ー－]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}
export function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}
/** 表示名: 制御文字を除き、前後の空白を詰めて最大12文字 */
export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const s = [...raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim()].slice(0, NAME_MAX).join('');
  return s || fallback;
}

// ───────── HTTP ─────────

export interface SeatGrant {
  code: string;
  seat: Seat;
  /** 席の秘密。端末内（dc.seat.*）にだけ保存し、URL・ログ・相手には出さない */
  secret: string;
  expiresAt: number;
}
export interface ApiError {
  error: ErrorCode;
  message: string;
}
export type ErrorCode =
  | 'bad-request'
  | 'forbidden-origin'
  | 'rate-limited'
  | 'not-found'
  | 'full'
  | 'expired'
  | 'closed'
  | 'unavailable'
  | 'internal';

// ───────── WebSocket ─────────

export type ClientMsg =
  | { t: 'hello'; v: number; secret: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'act'; matchId: string; version: number; opId: string; a: Action }
  | { t: 'resign'; matchId: string; opId: string }
  | { t: 'rematch'; matchId: string; want: boolean }
  | { t: 'leave' }
  | { t: 'sync' };

export interface SeatView {
  name: string;
  joined: boolean;
  connected: boolean;
  ready: boolean;
  wantsRematch: boolean;
}

export interface ClockSnapshot {
  /** 先手・後手の残り（ms）。running の側は at の時点の値 */
  remain: [number, number];
  running: Side | null;
  /** remain を計った時刻（サーバー時刻 ms） */
  at: number;
}

export interface MatchView {
  matchId: string;
  /** 何局目か（1から） */
  game: number;
  /** この対局で先手になった席 */
  firstSeat: Seat;
  events: GameEvent[];
  clock: ClockSnapshot;
}

export interface RoomView {
  code: string;
  phase: 'waiting' | 'playing' | 'over' | 'closed';
  seats: [SeatView, SeatView];
  match: MatchView | null;
  /** 席ごとの勝ち数と引分（連戦の成績） */
  score: { wins: [number, number]; draws: number };
  expiresAt: number;
  /** この通知を作ったときのサーバー時刻（時計の表示合わせに使う） */
  serverNow: number;
}

export type RejectCode =
  | 'bad-message'
  | 'not-authed'
  | 'bad-secret'
  | 'not-playing'
  | 'stale-match'
  | 'stale-version'
  | 'not-your-turn'
  | 'illegal'
  | 'op-conflict'
  | 'game-over'
  | 'in-progress'
  | 'too-large';

export type ServerMsg =
  | { t: 'welcome'; seat: Seat; room: RoomView }
  | { t: 'room'; room: RoomView }
  /** 対局の追加イベント。from は先頭イベントの通し番号。opId はこの追加を起こした操作（送った本人への確認） */
  | { t: 'events'; matchId: string; from: number; events: GameEvent[]; clock: ClockSnapshot; serverNow: number; opId?: string }
  | { t: 'reject'; code: RejectCode; message: string; opId?: string }
  | { t: 'closed'; reason: string };

/** サーバー側: 受け取った文字列を ClientMsg として検証する（形が違えば null） */
export function parseClientMsg(text: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  const str = (k: string, max = 200) => typeof o[k] === 'string' && (o[k] as string).length > 0 && (o[k] as string).length <= max;
  switch (o.t) {
    case 'hello':
      return typeof o.v === 'number' && str('secret', 100) ? { t: 'hello', v: o.v, secret: o.secret as string } : null;
    case 'ready':
      return typeof o.ready === 'boolean' ? { t: 'ready', ready: o.ready } : null;
    case 'act':
      return str('matchId', 80) && str('opId', 80) && Number.isInteger(o.version) && isActionShape(o.a)
        ? { t: 'act', matchId: o.matchId as string, version: o.version as number, opId: o.opId as string, a: o.a as Action }
        : null;
    case 'resign':
      return str('matchId', 80) && str('opId', 80) ? { t: 'resign', matchId: o.matchId as string, opId: o.opId as string } : null;
    case 'rematch':
      return str('matchId', 80) && typeof o.want === 'boolean' ? { t: 'rematch', matchId: o.matchId as string, want: o.want } : null;
    case 'leave':
      return { t: 'leave' };
    case 'sync':
      return { t: 'sync' };
    default:
      return null;
  }
}

/** 行動の形だけを確かめる（合法かどうかはエンジンが決める） */
function isActionShape(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false;
  const a = x as Record<string, unknown>;
  const okStr = (k: string) => a[k] === undefined || (typeof a[k] === 'string' && (a[k] as string).length <= 16);
  const okInt = (k: string, lo: number, hi: number) => a[k] === undefined || (Number.isInteger(a[k]) && (a[k] as number) >= lo && (a[k] as number) <= hi);
  return (
    typeof a.die === 'string' &&
    (a.die as string).length <= 16 &&
    typeof a.flip === 'boolean' &&
    ['move', 'step', 'attack', 'sanct', 'tech'].includes(a.kind as string) &&
    okStr('piece') &&
    okStr('piece2') &&
    okStr('target') &&
    okInt('to', 0, 48) &&
    okInt('dir', 0, 7) &&
    okInt('tech', 1, 12) &&
    okInt('record', -1, 2) &&
    Object.keys(a).every((k) => ['die', 'flip', 'kind', 'piece', 'piece2', 'target', 'to', 'dir', 'tech', 'record'].includes(k))
  );
}
