/** Worker の環境（wrangler.jsonc のバインディング） */
import type { GateDO } from './gate.ts';
import type { RoomDO } from './room.ts';

export interface Env {
  ROOM: DurableObjectNamespace<RoomDO>;
  GATE: DurableObjectNamespace<GateDO>;
  ASSETS: Fetcher;
  /** "on" 以外ならオンライン対戦を止める（無料枠の上限に近づいたときなど。端末内の対戦は影響しない） */
  ONLINE: string;
  /** 手元の試験専用: 持ち時間をミリ秒で短くする（wrangler dev --var CLOCK_MS:8000）。本番では設定しない */
  CLOCK_MS?: string;
}

/** CLOCK_MS を読む（1秒〜5分の範囲だけ有効） */
export function clockOverride(env: Env): number | undefined {
  const n = Number(env.CLOCK_MS);
  return env.CLOCK_MS && Number.isInteger(n) && n >= 1000 && n <= 300_000 ? n : undefined;
}

const enc = new TextEncoder();

export async function sha256hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 席の秘密（128bit）とそのハッシュ。秘密そのものは保存しない */
export async function newSecret(): Promise<{ secret: string; hash: string }> {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const secret = btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { secret, hash: await sha256hex(`seat:${secret}`) };
}

export function secretHash(secret: string): Promise<string> {
  return sha256hex(`seat:${secret}`);
}
