import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LessonHost } from '../../src/app/tutorial/lesson-host.ts';
import { LESSONS } from '../../src/app/tutorial/lessons.ts';
import { baseMoves, captures, legalActions, parseSq } from '../../src/engine/index.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** 課題で許された手を、choose の番号で選びながら最後まで進める */
function run(choose: (n: number) => number) {
  const done = vi.fn();
  const h = new LessonHost({ done, quit: () => {} });
  const steps: { title: string; moves: number; over: string | null }[] = [];
  for (let i = 0; i < 20 && !done.mock.calls.length; i++) {
    const c = h.coach();
    expect(c.next).toBeNull();
    expect(h.controls()).toBe(0);
    const moves = legalActions(h.state).filter((a) => c.allow(a));
    expect(moves.length, c.title).toBeGreaterThan(0);
    h.submit(0, moves[choose(moves.length)]);
    // 相手が続けて指す課題では、指し終えるまで先へ進めない
    vi.advanceTimersByTime(2000);
    const after = h.coach();
    expect(after.next, c.title).not.toBeNull();
    steps.push({ title: c.title, moves: moves.length, over: h.state.result?.reason ?? null });
    after.next!.go();
  }
  expect(done).toHaveBeenCalledTimes(1);
  return steps;
}

describe('遊び方', () => {
  it('許された手ならどれを選んでも、最後まで進める', () => {
    for (const choose of [() => 0, (n: number) => n - 1, (n: number) => n >> 1]) {
      const steps = run(choose);
      expect(steps).toHaveLength(6);
      // 勝ち方の2つは、本当にその勝ち方で終わる
      expect(steps.at(-2)!.over).toBe('king');
      expect(steps.at(-1)!.over).toBe('throne');
    }
  });

  it('課題の局面は、すべて実際のルールで成り立つ（許された手が、その技と石で指せる）', () => {
    for (const l of LESSONS) {
      const s = l.start;
      expect(new Set(s.sq.filter((x) => x >= 0)).size).toBe(s.sq.filter((x) => x >= 0).length);
      expect(s.stones).toHaveLength(2);
      expect(baseMoves(s).some((a) => l.turns[0].allow(s, a))).toBe(true);
    }
  });

  it('同じマスに2つの技で届く手は出さない（「どの技で？」の選択を挟まない）', () => {
    const h = new LessonHost({ done: () => {}, quit: () => {} });
    for (let i = 0; i < 6; i++) {
      const c = h.coach();
      const moves = baseMoves(h.state).filter((a) => c.allow(a));
      const techs = h.state.hands[0].techs;
      const seen = new Map<string, number>();
      for (const a of moves) {
        const k = `${a.piece}-${a.to}`;
        expect(seen.get(k) ?? techs[a.slot], `${c.title} ${k}`).toBe(techs[a.slot]);
        seen.set(k, techs[a.slot]);
      }
      h.submit(0, legalActions(h.state).filter((a) => c.allow(a))[0]);
      vi.advanceTimersByTime(2000);
      h.coach().next!.go();
    }
  });

  it('「！」の課題では、光らせた兵が本当に狙われている', () => {
    const l = LESSONS.find((x) => x.id === 'read')!;
    expect(captures(l.start, 1).has(1)).toBe(true);
    expect(l.start.sq[1]).toBe(parseSq('D4'));
  });

  it('許されていない手は受け付けない', () => {
    const h = new LessonHost({ done: () => {}, quit: () => {} });
    const c = h.coach();
    const no = legalActions(h.state).find((a) => !c.allow(a))!;
    h.submit(0, no);
    expect(h.timeline).toHaveLength(0);
  });
});
