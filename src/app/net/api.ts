/** 招待ルームの HTTP 呼び出し（同じオリジンの /api/ だけ。外部のサービスは使わない） */
import { normalizeCode, type ApiError, type SeatGrant } from '../../shared/protocol.ts';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; message: string };

const OFFLINE = '通信できませんでした。電波の状態を確かめてください（CPU対戦と同じ端末の対戦は通信なしで遊べます）。';

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, cache: 'no-store', credentials: 'omit' });
  } catch {
    return { ok: false, error: 'offline', message: OFFLINE };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // JSON でない応答（静的配信のみの環境など）
  }
  if (res.ok && body) return { ok: true, data: body as T };
  const e = body as ApiError | null;
  if (e && typeof e.message === 'string') return { ok: false, error: e.error, message: e.message };
  return { ok: false, error: 'unavailable', message: 'オンライン対戦は今は使えません。CPU対戦と同じ端末の対戦は使えます。' };
}

export interface Health {
  ok: boolean;
  online: boolean;
  rules: string;
  protocol: number;
}

export function health(): Promise<ApiResult<Health>> {
  return call<Health>('/api/health');
}

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function createRoom(name: string): Promise<ApiResult<SeatGrant>> {
  return call<SeatGrant>('/api/rooms', jsonPost({ name }));
}

export function joinRoom(code: string, name: string): Promise<ApiResult<SeatGrant>> {
  return call<SeatGrant>(`/api/rooms/${encodeURIComponent(normalizeCode(code))}/join`, jsonPost({ name }));
}

export function socketUrl(code: string): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/api/rooms/${encodeURIComponent(code)}/ws`;
}

/** 招待リンク（ルームコードだけを含む。席の秘密は含めない） */
export function inviteUrl(code: string): string {
  return `${location.origin}/#join=${code}`;
}

/** 招待リンクからコードを取り出す（#join=XXXXXX） */
export function codeFromHash(hash: string): string | null {
  const m = /^#join=([A-Za-z0-9]{6})$/.exec(hash.trim());
  return m ? normalizeCode(m[1]) : null;
}
