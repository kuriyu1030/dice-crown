import { describe, expect, it } from 'vitest';
import { CPU_LEVELS, chooseAction, think } from '../../src/ai/cpu.ts';
import { SeededRng, applyEvent, captures, findLegal, kingOf, parseSq, rollFor, stateHash } from '../../src/engine/index.ts';
import { Position } from '../../src/ai/position.ts';
import { rushScore } from '../../tools/rush.ts';
import { playGame } from '../../tools/sim-core.ts';
import { setup, start } from '../engine/helpers.ts';

describe('CPU', () => {
  it('どの強さも、渡された局面を変えずに合法手を返す', () => {
    for (const level of CPU_LEVELS) {
      const { s } = start(level);
      const before = stateHash(s);
      const a = chooseAction(s, { level, rng: new SeededRng(3), depth: level === 'advanced' ? 2 : undefined });
      expect(findLegal(s, a)).toBeTruthy();
      expect(stateHash(s)).toBe(before);
    }
  });

  it('公開された局面と自分の種だけで決まる（未来のダイスを読まない）', () => {
    const { s } = start(11);
    const pick = () => JSON.stringify(think(s, { level: 'standard', rng: new SeededRng(5) }).action);
    expect(pick()).toBe(pick());
  });

  it('王を取れるなら必ず取る（ふつう・つよい）', () => {
    const s = setup({ a: { king: 'D1', men: ['D5'] }, b: { king: 'D7', men: ['A7', 'F3'] } });
    for (const level of ['standard', 'advanced'] as const)
      for (let i = 0; i < 12; i++) expect(chooseAction(s, { level, rng: new SeededRng(i), depth: 2 }).to).toBe(parseSq('D7'));
  });

  it('つよいは、王が狙われたら必ず守る', () => {
    const s = setup({ a: { king: 'D1', men: ['A1'] }, b: { king: 'D7', men: ['D3', 'F6'], dice: [1, 1, 1] } });
    expect(captures(s, 1).has(kingOf(0))).toBe(true);
    const a = chooseAction(s, { level: 'advanced', rng: new SeededRng(1), depth: 3 });
    // 王が逃げるか、狙っている D3 の兵を取る
    expect(a.piece === kingOf(0) || a.to === parseSq('D3')).toBe(true);
  });

  it('ふつうはやさしいに大きく勝ち越す', () => {
    let win = 0;
    const games = 40;
    for (let i = 0; i < games; i++) {
      const g = playGame(`lv${i >> 1}`, i % 2 ? [{ level: 'beginner' }, { level: 'standard' }] : [{ level: 'standard' }, { level: 'beginner' }]);
      if (g.winner === i % 2) win++;
    }
    expect(win / games).toBeGreaterThan(0.75);
  });
});

describe('玉座の読み', () => {
  it('王が次に安全に玉座へ入れるかを、見えているダイスだけで判定する', () => {
    // 青の王が玉座のとなり。朱の「直」が玉座に届く／届かない
    const at = (dice: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2], men: string[]) => Position.from(setup({ a: { king: 'D3' }, b: { king: 'A7', men, dice } }));
    expect(at([1, 1, 1], ['D6']).canClaim()).toBe(false);
    expect(at([2, 2, 2], ['D6']).canClaim()).toBe(true);
    expect(at([1, 1, 1], ['G7']).canClaim()).toBe(true);
    // 離れていれば入れない
    expect(Position.from(setup({ a: { king: 'D1' }, b: { king: 'A7' } })).canClaim()).toBe(false);
  });

  it('「王を玉座へ急がせるだけ」の作戦は、ふつうには通じない', () => {
    expect((rushScore('standard', 0, 40) + rushScore('standard', 1, 40)) / 2).toBeLessThan(0.3);
  });

  it('調べたあと、局面は元のまま', () => {
    const p = Position.from(setup({ a: { king: 'D3', men: ['B2'] }, b: { king: 'A7', men: ['D4', 'D6'] } }));
    const before = JSON.stringify([[...p.sq], [...p.board], [...p.dice], p.turn]);
    expect(p.canClaim()).toBe(false);
    expect(JSON.stringify([[...p.sq], [...p.board], [...p.dice], p.turn])).toBe(before);
  });

  it('ふつうは、相手の王が玉座に入って守りきる筋を止める', () => {
    // 青の王が D3。朱は「直」のダイスを D 列に利かせれば玉座を守れる
    for (let i = 0; i < 10; i++) {
      const s = setup({ a: { king: 'D3' }, b: { king: 'A7', men: ['E6', 'G6'], dice: [0, 1, 1] }, turn: 1 });
      const a = think(s, { level: 'standard', rng: new SeededRng(i), depth: 2 }).action;
      const p = Position.from(applyEvent(s, rollFor(s, a, new SeededRng(i))));
      const king = p.sq[0];
      expect(king < 0 || !p.canClaim(), JSON.stringify(a)).toBe(true);
    }
  });
});
