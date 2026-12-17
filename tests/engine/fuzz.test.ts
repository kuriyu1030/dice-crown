/** 無作為な対局で、どの局面でも成り立つはずのことを確かめる */
import { describe, expect, it } from 'vitest';
import { Position, plyCode, plySlot, plyTake, type Ply } from '../../src/ai/position.ts';
import {
  KINDS,
  SeededRng,
  THRONE,
  actionKey,
  applyEvent,
  boardOf,
  createGame,
  dealStart,
  genMoves,
  kingOf,
  legalActions,
  randInt,
  replay,
  resolve,
  rollFor,
  stateHash,
  type Action,
  type GameEvent,
  type GameState,
} from '../../src/engine/index.ts';
import { ALL_TECHS, any } from './helpers.ts';

function check(s: GameState): void {
  const live = s.sq.filter((q) => q >= 0);
  expect(new Set(live).size).toBe(live.length);
  for (const side of [0, 1] as const) {
    expect(s.hands[side].dice.length).toBe(s.ply > side || side === 1 ? 3 : 1);
    for (const d of s.hands[side].dice) expect([0, 1, 2]).toContain(d);
  }
  expect(new Set(s.stones.map((x) => x.sq)).size).toBe(s.stones.length);
  expect(new Set(s.stones.map((x) => x.tech)).size).toBe(s.stones.length);
  for (const x of s.stones) expect(live).not.toContain(x.sq);
  if (s.phase === 'play') {
    for (const side of [0, 1] as const) expect(s.sq[kingOf(side)]).toBeGreaterThanOrEqual(0);
    // 手番の王が玉座にいたら、もう勝っているはず
    expect(s.sq[kingOf(s.turn)]).not.toBe(THRONE);
  }
}

const plyKey = (s: GameState, m: Ply): string => {
  const c = plyCode(m);
  const a: Action = { slot: plySlot(m) as 0, kind: KINDS[c >> 10], piece: c & 15, to: (c >> 4) & 63 };
  if (a.kind !== 'shoot' && s.stones.some((x) => x.sq === a.to)) a.take = plyTake(m) as 0;
  return actionKey(a);
};

describe('無作為な対局', () => {
  it('600局: 局面の約束が守られ、必ず終わり、記録から同じ局面を再生できる', () => {
    const reasons: Record<string, number> = {};
    for (let g = 0; g < 600; g++) {
      const rng = new SeededRng(1000 + g);
      let s = createGame(`f${g}`);
      const events: GameEvent[] = [dealStart(rng)];
      s = applyEvent(s, events[0]);
      while (s.phase === 'play') {
        check(s);
        const legal = legalActions(s);
        expect(legal.length).toBeGreaterThan(0);
        expect(new Set(legal.map(actionKey)).size).toBe(legal.length);
        const ev = rollFor(s, any(rng, legal), rng);
        s = applyEvent(s, ev);
        events.push(ev);
      }
      reasons[s.result!.reason] = (reasons[s.result!.reason] ?? 0) + 1;
      expect(stateHash(replay(`f${g}`, JSON.parse(JSON.stringify(events))))).toBe(stateHash(s));
    }
    expect(reasons.king).toBeGreaterThan(100);
    expect(reasons.throne).toBeGreaterThan(10);
  });

  it('CPUの読みは、指せる手も指した結果もエンジンと一致し、戻すと元どおりになる', () => {
    for (let g = 0; g < 80; g++) {
      const rng = new SeededRng(50_000 + g);
      let s = applyEvent(createGame(`p${g}`), dealStart(rng));
      while (s.phase === 'play') {
        const p = Position.from(s);
        const snap = () => JSON.stringify([p.sq, p.board, p.stones, p.techs, p.dice, p.turn, p.winner]);
        const before = snap();
        const list: Ply[] = [];
        p.moves(list);
        expect(list.map((m) => plyKey(s, m)).sort()).toEqual(legalActions(s).map(actionKey).sort());
        for (const m of list) {
          p.play(m);
          const a = legalActions(s).find((x) => actionKey(x) === plyKey(s, m))!;
          const { next } = resolve(s, a);
          expect([...p.sq]).toEqual(next.sq);
          expect([...p.board]).toEqual([...boardOf(next.sq)]);
          expect([...p.techs]).toEqual([...next.hands[0].techs, ...next.hands[1].techs]);
          p.back(m);
        }
        expect(snap()).toBe(before);
        s = applyEvent(s, rollFor(s, any(rng, legalActions(s)), rng));
      }
    }
  });

  it('どの技でも、指せる手が1つもない配置はできない（王と兵0〜4体を無作為に3万通り）', () => {
    const rng = new SeededRng(77);
    for (let n = 0; n < 30_000; n++) {
      const sq = Array.from({ length: 10 }, () => -1);
      const men = randInt(rng, 5);
      for (let p = 0; p <= men; p++) {
        // 隅に固まった配置を多めに試す
        const pick = () => (n % 2 ? randInt(rng, 49) : any(rng, [0, 1, 2, 7, 8, 9, 14, 15, 16]));
        let q = pick();
        while (sq.includes(q)) q = pick();
        sq[p] = q;
      }
      for (const tech of ALL_TECHS) {
        const out: number[] = [];
        genMoves(boardOf(sq), sq, 0, tech, out);
        expect(out.length, `${tech} ${sq}`).toBeGreaterThan(0);
      }
    }
  });
});
