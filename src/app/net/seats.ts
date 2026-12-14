/**
 * 招待ルームの席（端末内だけに保存）。設定（dc.settings）とは別のキー dc.seat.<ルームコード>。
 * 席の秘密はここと接続直後の hello にだけ使い、URL・履歴・画面・ログには出さない。
 */
import { isRoomCode, type Seat, type SeatGrant } from '../../shared/protocol.ts';
import { listKeys, readJson, removeKey, writeJson } from '../storage.ts';

export const SEAT_PREFIX = 'dc.seat.';
export const SEAT_VERSION = 1;

export interface SeatRecord {
  code: string;
  seat: Seat;
  secret: string;
  name: string;
  expiresAt: number;
  savedAt: number;
}

function valid(x: unknown): x is SeatRecord {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  return (
    typeof r.code === 'string' &&
    isRoomCode(r.code) &&
    (r.seat === 0 || r.seat === 1) &&
    typeof r.secret === 'string' &&
    typeof r.name === 'string' &&
    typeof r.expiresAt === 'number' &&
    typeof r.savedAt === 'number'
  );
}

export function saveSeat(g: SeatGrant, name: string, now = Date.now()): SeatRecord {
  const rec: SeatRecord = { code: g.code, seat: g.seat, secret: g.secret, name, expiresAt: g.expiresAt, savedAt: now };
  writeJson(SEAT_PREFIX + g.code, { v: SEAT_VERSION, data: rec });
  return rec;
}

export function loadSeat(code: string): SeatRecord | null {
  const raw = readJson(SEAT_PREFIX + code) as { v?: number; data?: unknown } | null;
  if (!raw || raw.v !== SEAT_VERSION || !valid(raw.data)) return null;
  return raw.data;
}

/** ルームの期限を延ばして記録する（サーバーの通知に合わせる） */
export function touchSeat(code: string, expiresAt: number): void {
  const r = loadSeat(code);
  if (r && r.expiresAt !== expiresAt) writeJson(SEAT_PREFIX + code, { v: SEAT_VERSION, data: { ...r, expiresAt } });
}

export function removeSeat(code: string): void {
  removeKey(SEAT_PREFIX + code);
}

/** 期限内の席（新しい順）。期限切れや壊れた記録は消す */
export function listSeats(now = Date.now()): SeatRecord[] {
  const out: SeatRecord[] = [];
  for (const k of listKeys(SEAT_PREFIX)) {
    const code = k.slice(SEAT_PREFIX.length);
    const r = loadSeat(code);
    if (!r || r.expiresAt <= now) {
      removeKey(k);
      continue;
    }
    out.push(r);
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}
