/**
 * 接続元ごとの回数制限（ルーム作成・参加・接続）。
 * 接続元は IP をハッシュにした名前で分け、IP そのものは保存しない。数はメモリ上だけで持つ（追い出されたら数え直し）。
 */
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.ts';

export class GateDO extends DurableObject<Env> {
  private hits = new Map<string, number[]>();

  /** 許可するなら true。windowMs の間に limit 回まで */
  async hit(bucket: string, limit: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    const list = (this.hits.get(bucket) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= limit) {
      this.hits.set(bucket, list);
      return false;
    }
    list.push(now);
    this.hits.set(bucket, list);
    return true;
  }
}
