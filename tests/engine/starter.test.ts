import { describe, expect, it } from 'vitest';
import { LocalMatch, RandomDealer, STANDARD_CONFIG, SeededRng, currentSide, legalActions, roundStarter, type GameEvent } from '../../src/engine/index.ts';

/** 各ラウンドの最初の手（行動・放棄）を打った側 */
function startersOf(events: readonly GameEvent[]): number[] {
  const out: number[] = [];
  let fresh = false;
  for (const ev of events) {
    if (ev.e === 'deal') fresh = true;
    else if (fresh && (ev.e === 'act' || ev.e === 'forfeit')) {
      out.push(ev.side);
      fresh = false;
    }
  }
  return out;
}

function play(config = STANDARD_CONFIG, seed = 5): LocalMatch {
  const m = new LocalMatch(`st${seed}`, new RandomDealer(new SeededRng(seed)), config);
  const rng = new SeededRng(seed + 99);
  while (m.state.phase === 'play' && m.state.round <= 6) {
    const acts = legalActions(m.state);
    m.act(currentSide(m.state), acts[rng.u32() % acts.length]);
  }
  return m;
}

describe('ラウンドの最初の手番', () => {
  it('標準ルールでは、どのラウンドも先手から指す', () => {
    expect([1, 2, 3, 4].map((r) => roundStarter(STANDARD_CONFIG, r))).toEqual([0, 0, 0, 0]);
    const starters = startersOf(play().events);
    expect(starters.length).toBeGreaterThan(3);
    expect(new Set(starters)).toEqual(new Set([0]));
  });

  it('比較実験の alternate では、偶数ラウンドだけ後手から指す', () => {
    const config = { ...STANDARD_CONFIG, starter: 'alternate' as const };
    expect([1, 2, 3, 4].map((r) => roundStarter(config, r))).toEqual([0, 1, 0, 1]);
    const starters = startersOf(play(config, 8).events);
    expect(starters.length).toBeGreaterThan(3);
    starters.forEach((side, i) => expect(side).toBe(i % 2));
  });
});
