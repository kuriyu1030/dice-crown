import { describe, expect, it } from 'vitest';
import {
  LocalMatch,
  RandomDealer,
  RuleError,
  SeededRng,
  applyEvent,
  currentSide,
  legalActions,
  randInt,
  replay,
  stateHash,
  type Action,
  type GameState,
} from '../../src/engine/index.ts';

function checkInvariants(s: GameState, prev: GameState | null): void {
  // 盤と駒の対応・二重配置・盤外
  const seen = new Set<number>();
  s.pieces.forEach((p, i) => {
    expect(p.hp).toBeGreaterThanOrEqual(0);
    expect(p.hp).toBeLessThanOrEqual(p.kind === 'K' ? 2 : 1);
    if (p.sq >= 0) {
      expect(p.sq).toBeLessThan(49);
      expect(seen.has(p.sq)).toBe(false);
      seen.add(p.sq);
      expect(s.board[p.sq]).toBe(i);
      if (p.kind !== 'K') expect(p.hp).toBe(1);
    } else {
      expect(p.kind).not.toBe('K');
    }
  });
  expect(s.board.filter((x) => x >= 0).length).toBe(seen.size);
  for (const side of [0, 1] as const) {
    const ps = s.players[side];
    // 記録の重複なし・使用済みの重複なし
    const recs = ps.records.filter((t) => t !== null);
    expect(new Set(recs).size).toBe(recs.length);
    expect(new Set(ps.usedTechs).size).toBe(ps.usedTechs.length);
    expect(ps.dice.length).toBe(4);
    // 同じラウンド内でダイスが復活しない
    if (prev && prev.round === s.round) {
      prev.players[side].dice.forEach((d, i) => {
        if (d.used) expect(ps.dice[i].used).toBe(true);
      });
      if (prev.players[side].flipUsed) expect(ps.flipUsed).toBe(true);
      // 使用済みが漏れない
      for (const t of prev.players[side].usedTechs) expect(ps.usedTechs).toContain(t);
    }
    const usedCount = ps.dice.filter((d) => d.used).length;
    // 手番の交互性から、各自の使用済みダイス数は決まる（先手 ceil(turn/2)、後手 floor(turn/2)）
    if (s.phase === 'play') expect(usedCount).toBe(side === 0 ? Math.ceil(s.turn / 2) : Math.floor(s.turn / 2));
  }
  expect(s.round).toBeLessThanOrEqual(16);
  expect(s.ply).toBeLessThanOrEqual(128);
}

describe('無作為な合法手の反復', () => {
  it('300局: 二重配置・負のHP・盤外・ダイスの復活・使用済みの漏れ・記録の重複・終局後の遷移がない', () => {
    let finished = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new SeededRng(seed * 31 + 7);
      const m = new LocalMatch(`f${seed}`, new RandomDealer(new SeededRng(seed)));
      let prev: GameState;
      checkInvariants(m.state, null);
      while (m.state.phase === 'play') {
        const s = m.state;
        const acts = legalActions(s);
        expect(acts.length).toBeGreaterThan(0);
        const a = acts[randInt(rng, acts.length)];
        prev = s;
        m.act(currentSide(s), a);
        checkInvariants(m.state, prev);
      }
      expect(m.state.phase).toBe('over');
      expect(m.state.result).not.toBeNull();
      // 終局後の遷移は拒否
      expect(() => applyEvent(m.state, { e: 'resign', side: 0 })).toThrow(RuleError);
      expect(legalActions(m.state)).toEqual([]);
      // 再生で同じ局面
      expect(stateHash(replay(m.state.matchId, m.events))).toBe(stateHash(m.state));
      finished++;
    }
    expect(finished).toBe(300);
  });

  it('違法手は副作用なしで拒否する', () => {
    const rng = new SeededRng(99);
    for (let seed = 1; seed <= 40; seed++) {
      const m = new LocalMatch(`i${seed}`, new RandomDealer(new SeededRng(seed + 1000)));
      for (let k = 0; k < 30 && m.state.phase === 'play'; k++) {
        const s = m.state;
        const h = stateHash(s);
        const side = currentSide(s);
        const acts = legalActions(s);
        const a = acts[randInt(rng, acts.length)];
        const bad: Action[] = [
          { ...a, die: 'nope' },
          { ...a, to: 99 },
          { ...a, piece: side === 0 ? '2a' : '1a' },
          { ...a, flip: !a.flip, kind: a.kind },
          { ...a, record: 5 },
          { ...a, tech: 12, kind: 'tech' },
        ];
        for (const b of bad) {
          const legal = acts.some((x) => JSON.stringify(x) === JSON.stringify(b));
          if (legal) continue;
          expect(() => applyEvent(s, { e: 'act', side, a: b })).toThrow(RuleError);
        }
        // 手番でない側の行動
        expect(() => applyEvent(s, { e: 'act', side: (1 - side) as 0 | 1, a })).toThrow(RuleError);
        expect(stateHash(s)).toBe(h);
        m.act(side, a);
      }
    }
  });
});
