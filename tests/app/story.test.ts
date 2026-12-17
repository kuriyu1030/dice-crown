import { describe, expect, it } from 'vitest';
import { LocalGame } from '../../src/app/game/host.ts';
import { alarmFor, lastMove, recap, tellMove } from '../../src/app/game/story.ts';
import { SeededRng, applyEvent, legalActions, parseSq, rollFor, type Action, type GameState } from '../../src/engine/index.ts';
import { any, setup } from '../engine/helpers.ts';

const entry = (before: GameState, a: Action) => {
  const ev = rollFor(before, a, new SeededRng(1));
  return { ev, before, after: applyEvent(before, ev) };
};

describe('直前の手の説明', () => {
  it('取った・覚えた・玉座に着いたを言葉にする', () => {
    const cap = entry(setup({ a: { men: ['C3'] }, b: { men: ['C5', 'F6'] } }), { slot: 1, kind: 'move', piece: 1, to: parseSq('C5') });
    expect(tellMove(cap)).toBe('「直」で兵を取った');
    expect(lastMove(cap)?.fallen).toEqual({ piece: 6, sq: parseSq('C5') });
    const learn = entry(setup({ a: { men: ['A2'] }, b: { men: ['F6'] }, stones: [['A4', 4], ['G4', 5]] }), { slot: 1, kind: 'move', piece: 1, to: parseSq('A4'), take: 0 });
    expect(tellMove(learn)).toContain('「跳」を覚えた');
    expect(lastMove(learn)?.learned).toEqual({ slot: 0, tech: 4 });
    const throne = entry(setup({ a: { king: 'D3' }, b: { men: ['F6'] } }), { slot: 0, kind: 'move', piece: 0, to: parseSq('D4') });
    expect(tellMove(throne)).toContain('玉座に着いた');
  });

  it('狙われている駒と、玉座の王を知らせる', () => {
    const s = setup({ a: { king: 'D1', men: ['B3'] }, b: { king: 'D4', men: ['B5'], dice: [1, 1, 1] } });
    const x = alarmFor(s, 0);
    expect(x.foeOnThrone).toBe(true);
    expect([...x.threatened]).toEqual([1]);
    expect(x.kingInDanger).toBe(false);
  });
});

describe('結果のまとめ', () => {
  it('取った兵の数・覚えた技・最後の3枚が、局面と食い違わない', () => {
    for (let seed = 0; seed < 25; seed++) {
      const rng = new SeededRng(seed);
      const g = new LocalGame(rng, { matchId: `r${seed}` });
      while (g.state.phase === 'play') g.act(any(rng, legalActions(g.state)));
      const r = recap(g.timeline);
      expect(r.techs[0]).toEqual(g.state.hands[0].techs);
      for (const side of [0, 1] as const) {
        const men = g.state.sq.slice((1 - side) * 5 + 1, (1 - side) * 5 + 5).filter((x) => x >= 0).length;
        expect(r.taken[side]).toBe(4 - men);
        for (const t of r.techs[side]) if (t > 3) expect(r.learned[side]).toContain(t);
      }
      for (const t of r.unseen) expect([...r.learned[0], ...r.learned[1]]).not.toContain(t);
    }
  });
});
