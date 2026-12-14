import { describe, expect, it } from 'vitest';
import { chooseAction } from '../../src/ai/cpu.ts';
import {
  LocalMatch,
  RandomDealer,
  SeededRng,
  currentSide,
  legalActions,
  pieceById,
  type GameState,
  type Sq,
} from '../../src/engine/index.ts';
import {
  EMPTY_SELECTION,
  buildCandidates,
  completeCandidates,
  effectKey,
  effectOptions,
  filterCandidates,
  nextMarks,
  tapSquare,
  type Selection,
} from '../../src/app/game/selection.ts';

/** 乱数で進めた局面をいくつか集める */
function positions(seed: number, count: number): GameState[] {
  const out: GameState[] = [];
  const m = new LocalMatch(`sel${seed}`, new RandomDealer(new SeededRng(seed)));
  const rng = new SeededRng(seed + 99);
  while (m.state.phase === 'play' && out.length < count) {
    out.push(m.state);
    const level = out.length % 3 === 0 ? 'beginner' : 'standard';
    m.act(currentSide(m.state), chooseAction(m.state, { level, rng }));
  }
  return out;
}

function tokenSq(s: GameState, t: { k: 'p'; id: string } | { k: 's'; sq: Sq }): Sq {
  return t.k === 's' ? t.sq : pieceById(s, t.id)!.sq;
}

describe('選択モデル', () => {
  it('すべての合法手が、盤のタップだけで完成候補になる', () => {
    let checked = 0;
    for (const seed of [1, 2, 3]) {
      for (const s of positions(seed, 40)) {
        const cands = buildCandidates(s, legalActions(s));
        for (const c of cands) {
          for (const seq of c.seqs) {
            let sel: Selection = EMPTY_SELECTION;
            for (const tok of seq) {
              const q = tokenSq(s, tok);
              // 押す前に、そのマスに印が出ている
              const marks = nextMarks(s, cands, sel);
              expect(marks.some((m) => m.sq === q)).toBe(true);
              sel = tapSquare(s, cands, sel, q);
            }
            const done = completeCandidates(s, cands, sel);
            expect(done.some((d) => d.effect === c.effect)).toBe(true);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('ダイスを先に選ぶと、そのダイスで払える手だけに絞られる', () => {
    const s = positions(5, 10)[9];
    const cands = buildCandidates(s, legalActions(s));
    const die = s.players[currentSide(s)].dice.find((d) => !d.used)!;
    const sel = { ...EMPTY_SELECTION, die: die.id };
    for (const c of filterCandidates(s, cands, sel)) expect(c.action.die).toBe(die.id);
  });

  it('技の札を先に選ぶと、その技の手だけに絞られる', () => {
    for (const s of positions(8, 30)) {
      const cands = buildCandidates(s, legalActions(s));
      const tech = cands.find((c) => c.action.kind === 'tech')?.action.tech;
      if (!tech) continue;
      const sel = { ...EMPTY_SELECTION, tech };
      const live = filterCandidates(s, cands, sel);
      expect(live.length).toBeGreaterThan(0);
      for (const c of live) expect(c.action.tech).toBe(tech);
    }
  });

  it('完成候補の効果ごとのまとめに、同じ効果の支払い違いが入る', () => {
    for (const s of positions(11, 20)) {
      const cands = buildCandidates(s, legalActions(s));
      for (const c of cands.slice(0, 30)) {
        let sel: Selection = EMPTY_SELECTION;
        for (const tok of c.seqs[0]) sel = tapSquare(s, cands, sel, tokenSq(s, tok));
        const opts = effectOptions(completeCandidates(s, cands, sel));
        const mine = opts.find((o) => o.effect === effectKey(c.action))!;
        expect(mine.pays.some((a) => a === c.action)).toBe(true);
      }
    }
  });
});
