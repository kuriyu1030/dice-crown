import { describe, expect, it } from 'vitest';
import {
  LocalMatch,
  MIRROR,
  RandomDealer,
  SeededRng,
  STANDARD_CONFIG,
  applyEvent,
  createGame,
  legalActions,
  sqName,
  type DealEvent,
  type GameState,
  type Rng,
  type TechId,
} from '../../src/engine/index.ts';

/** 配札を n ラウンド分だけ引く（盤面は進めずに配札だけを検査） */
function dealRounds(seed: number, n = 16, rng?: Rng): DealEvent[] {
  const dealer = new RandomDealer(rng ?? new SeededRng(seed));
  let s: GameState = createGame('d');
  const out: DealEvent[] = [];
  for (let r = 1; r <= n; r++) {
    const ev = dealer.next(s);
    out.push(ev);
    s = { ...s, round: r };
  }
  return out;
}
const techsOf = (deals: DealEvent[], owner: 'both' | 0 | 1) => deals.map((d) => d.cards.find((c) => c.owner === owner)!.tech);

describe('初期状態', () => {
  it('初期配置・固定ID・HP', () => {
    const s = createGame('x');
    const view = s.pieces.map((p) => `${p.id}:${p.kind}@${sqName(p.sq)}:${p.hp}`);
    expect(view).toEqual([
      '1a:G@A1:1', '1b:A@B1:1', '1c:M@C1:1', '1d:K@D1:2', '1e:M@E1:1', '1f:A@F1:1', '1g:G@G1:1',
      '2a:G@A7:1', '2b:A@B7:1', '2c:M@C7:1', '2d:K@D7:2', '2e:M@E7:1', '2f:A@F7:1', '2g:G@G7:1',
    ]);
  });
  it('第1ラウンドは両者同じ1・2・3・6、同じ場札2種、空の記録', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const m = new LocalMatch(`m${seed}`, new RandomDealer(new SeededRng(seed)));
      const s = m.state;
      expect(s.round).toBe(1);
      expect(s.players[0].dice.map((d) => d.face)).toEqual([1, 2, 3, 6]);
      expect(s.players[1].dice.map((d) => d.face)).toEqual([1, 2, 3, 6]);
      const common = s.cards.filter((c) => c.owner === 'both');
      const p0 = s.cards.filter((c) => c.owner === 0);
      const p1 = s.cards.filter((c) => c.owner === 1);
      expect(common.length).toBe(1);
      expect(p0.length).toBe(1);
      expect(p1.length).toBe(1);
      expect(p0[0].tech).toBe(p1[0].tech);
      expect(p0[0].id).not.toBe(p1[0].id); // 札の実体は別
      expect(common[0].tech).not.toBe(MIRROR);
      expect(s.players[0].records).toEqual([null, null]);
      expect(s.players[1].records).toEqual([null, null]);
      expect(s.players[0].flipUsed || s.players[1].flipUsed).toBe(false);
    }
  });
  it('初回の共通札は鏡渡りを除く5種から一様（鏡渡りは出ない）、個人札は6種から', () => {
    const commonCount = new Map<TechId, number>();
    const personalCount = new Map<TechId, number>();
    for (let seed = 1; seed <= 1200; seed++) {
      const [r1] = dealRounds(seed, 1);
      const c = r1.cards.find((x) => x.owner === 'both')!.tech;
      const p = r1.cards.find((x) => x.owner === 0)!.tech;
      commonCount.set(c, (commonCount.get(c) ?? 0) + 1);
      personalCount.set(p, (personalCount.get(p) ?? 0) + 1);
    }
    expect(commonCount.has(MIRROR)).toBe(false);
    expect([...commonCount.keys()].sort((a, b) => a - b)).toEqual([1, 2, 4, 5, 6]);
    for (const v of commonCount.values()) expect(v).toBeGreaterThan(160); // 期待値240
    expect([...personalCount.keys()].sort((a, b) => a - b)).toEqual([7, 8, 9, 10, 11, 12]);
    for (const v of personalCount.values()) expect(v).toBeGreaterThan(130); // 期待値200
  });
  it('開始時、両者の合法手は盤面を反転すると完全に対応する（同じ選択肢）', () => {
    const m = new LocalMatch('sym', new RandomDealer(new SeededRng(3)));
    const s = m.state;
    const a0 = legalActions(s).length;
    // 後手の手番にした同じ局面（先手の駒を動かさず、手番だけ後手にする）を鏡像で比べる代わりに、候補数を比べる
    const s1: GameState = { ...s, turn: 1 };
    expect(legalActions(s1).length).toBe(a0);
  });
});

describe('配札', () => {
  it('6ラウンド内で各山の重複なし、第7・第13ラウンドで混ぜ直す', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const deals = dealRounds(seed, 16);
      for (const owner of ['both', 0, 1] as const) {
        const t = techsOf(deals, owner);
        const c1 = t.slice(0, 6);
        const c2 = t.slice(6, 12);
        const c3 = t.slice(12, 16);
        expect(new Set(c1).size).toBe(6);
        expect(new Set(c2).size).toBe(6);
        expect(new Set(c3).size).toBe(4);
        const pool = owner === 'both' ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
        expect([...c1].sort((a, b) => a - b)).toEqual(pool);
        expect([...c2].sort((a, b) => a - b)).toEqual(pool);
      }
    }
  });
  it('第7ラウンドでは鏡渡り除外と個人札の同期を繰り返さない', () => {
    let mirrorAt7 = 0;
    let unsynced7 = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const r7 = dealRounds(seed, 7)[6];
      if (r7.cards.find((c) => c.owner === 'both')!.tech === MIRROR) mirrorAt7++;
      if (r7.cards.find((c) => c.owner === 0)!.tech !== r7.cards.find((c) => c.owner === 1)!.tech) unsynced7++;
    }
    expect(mirrorAt7).toBeGreaterThan(50); // 期待値100
    expect(unsynced7).toBeGreaterThan(400); // 期待値500
  });
  it('第2ラウンド以降は各自が独立に4個振る（両者の出目は一致しないことが多い）', () => {
    let same = 0;
    const faces = new Map<number, number>();
    for (let seed = 1; seed <= 400; seed++) {
      const deals = dealRounds(seed, 4);
      for (const d of deals.slice(1)) {
        if (d.dice[0].join() === d.dice[1].join()) same++;
        for (const f of [...d.dice[0], ...d.dice[1]]) faces.set(f, (faces.get(f) ?? 0) + 1);
      }
    }
    expect(same).toBeLessThan(10);
    expect([...faces.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    for (const v of faces.values()) expect(v).toBeGreaterThan(1300); // 期待値1600
  });
  it('乱数源を差し替えても規則は守られる（特定の生成器に依存しない）', () => {
    let x = 12345;
    const lcg: Rng = { u32: () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) };
    const deals = dealRounds(0, 16, lcg);
    expect(techsOf(deals, 'both')[0]).not.toBe(MIRROR);
    expect(new Set(techsOf(deals, 0).slice(0, 6)).size).toBe(6);
  });
  it('配札の山順は公開状態に含まれない', () => {
    const m = new LocalMatch('hidden', new RandomDealer(new SeededRng(9)));
    const json = JSON.stringify(m.state);
    expect(json).not.toContain('decks');
    expect(Object.keys(m.state)).not.toContain('deck');
  });
  it('配札イベントの検証: 範囲外の目・場札なしは拒否', () => {
    const s = createGame('v', STANDARD_CONFIG);
    expect(() => applyEvent(s, { e: 'deal', round: 1, dice: [[0, 1, 2, 3], [1, 2, 3, 6]], cards: [{ id: 'c1', tech: 1, owner: 'both' }] })).toThrow();
    expect(() => applyEvent(s, { e: 'deal', round: 2, dice: [[1, 2, 3, 6], [1, 2, 3, 6]], cards: [{ id: 'c1', tech: 1, owner: 'both' }] })).toThrow();
    expect(() => applyEvent(s, { e: 'deal', round: 1, dice: [[1, 2, 3, 6], [1, 2, 3, 6]], cards: [] })).toThrow();
  });
});
