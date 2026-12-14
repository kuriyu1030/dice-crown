/** 乱数源。エンジンは特定の生成器に依存しない（配札は記録済みイベントから再生できる）。 */
export interface Rng {
  /** 0 以上 2^32 未満の一様な整数 */
  u32(): number;
}

/** 0..n-1 の一様な整数（棄却法で偏りなし）。 */
export function randInt(rng: Rng, n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 0x100000000) throw new Error('randInt: 範囲が不正です');
  const limit = 0x100000000 - (0x100000000 % n);
  for (;;) {
    const x = rng.u32();
    if (x < limit) return x % n;
  }
}

/** Fisher–Yates。新しい配列を返す。 */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function rollDie(rng: Rng): number {
  return randInt(rng, 6) + 1;
}

/** 再現用の擬似乱数（sfc32）。自動対戦・CPUのサンプリング・テストで使う。本番通信の配札には使わない。 */
export class SeededRng implements Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number | string | readonly number[]) {
    if (Array.isArray(seed)) {
      [this.a, this.b, this.c, this.d] = (seed as number[]).map((x) => x >>> 0);
      return;
    }
    let h = typeof seed === 'number' ? seed >>> 0 : hashString(String(seed));
    const next = () => {
      // splitmix32
      h = (h + 0x9e3779b9) >>> 0;
      let z = h;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = next();
    for (let i = 0; i < 12; i++) this.u32();
  }
  u32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) >>> 0;
    return t >>> 0;
  }
  snapshot(): number[] {
    return [this.a, this.b, this.c, this.d];
  }
}

/** 暗号学的に安全な乱数（本番通信・端末内の通常対局の配札）。 */
export class CryptoRng implements Rng {
  private buf = new Uint32Array(64);
  private pos = 64;
  u32(): number {
    if (this.pos >= this.buf.length) {
      crypto.getRandomValues(this.buf);
      this.pos = 0;
    }
    return this.buf[this.pos++];
  }
}

export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
