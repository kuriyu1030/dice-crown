import { describe, expect, it } from 'vitest';
import { EMPTY, cancel, confirm, destinations, makeContext, movable, skipStone, stageOf, tapSlot, tapSquare, type Context, type Pick } from '../../src/app/game/selection.ts';
import { SeededRng, baseMoves, findLegal, legalActions, parseSq, type Slot } from '../../src/engine/index.ts';
import { act, any, setup, start } from '../engine/helpers.ts';

const q = parseSq;

describe('手を選ぶ流れ', () => {
  it('駒→マスの2回で指せる（届く技が1つだけのとき）', () => {
    const c = makeContext(setup({ a: { men: ['B3'] }, b: { men: ['F6'] } }));
    const one = tapSquare(c, EMPTY, q('B3'));
    expect(one.submit).toBeUndefined();
    expect(stageOf(c, one.pick).k).toBe('to');
    const two = tapSquare(c, one.pick, q('B5'));
    expect(two.submit).toEqual({ slot: 1, kind: 'move', piece: 1, to: q('B5') });
    expect(two.pick).toEqual(EMPTY);
  });

  it('同じマスに2つの技で届くときだけ、どちらで動くかを聞く', () => {
    const c = makeContext(setup({ a: { men: ['B3'] }, b: { men: ['F6'] } }));
    const p = tapSquare(c, tapSquare(c, EMPTY, q('B3')).pick, q('B4'));
    expect(p.submit).toBeUndefined();
    const st = stageOf(c, p.pick);
    expect(st.k === 'tech' && st.options.map((a) => a.slot).sort()).toEqual([0, 1]);
    // 届かない技を押しても何も起きない
    expect(tapSlot(c, p.pick, 2)).toEqual({ pick: p.pick });
    expect(tapSlot(c, p.pick, 1).submit?.slot).toBe(1);
  });

  it('同じ技を2枠に持っているときは聞かない', () => {
    const c = makeContext(setup({ a: { men: ['B3'], techs: [2, 2, 3] }, b: { men: ['F6'] } }));
    expect(tapSquare(c, tapSquare(c, EMPTY, q('B3')).pick, q('B5')).submit).toBeDefined();
  });

  it('先に技を押すと、その技の行き先だけに絞られて聞かれない', () => {
    const c = makeContext(setup({ a: { men: ['B3'] }, b: { men: ['F6'] } }));
    let p = tapSlot(c, EMPTY, 0).pick;
    p = tapSquare(c, p, q('B3')).pick;
    expect([...destinations(c, p).values()].every((l) => l.every((a) => a.slot === 0))).toBe(true);
    expect(tapSquare(c, p, q('B4')).submit?.slot).toBe(0);
    // もう一度押すと絞り込みをやめる
    expect(tapSlot(c, p, 0).pick.slot).toBeNull();
  });

  it('ダイスの乗っていない技は選べない', () => {
    const c = makeContext(setup({ a: { men: ['B3'], dice: [0, 0, 1] }, b: { men: ['F6'] } }));
    expect(tapSlot(c, EMPTY, 2).pick).toEqual(EMPTY);
  });

  it('技石に入るときは、入れ替える技か「覚えない」を選ぶまで指さない', () => {
    const c = makeContext(setup({ a: { men: ['A2'] }, b: { men: ['F6'] }, stones: [['A4', 4]] }));
    const p = tapSquare(c, tapSquare(c, EMPTY, q('A2')).pick, q('A4'));
    expect(p.submit).toBeUndefined();
    expect(stageOf(c, p.pick).k).toBe('take');
    expect(tapSlot(c, p.pick, 2).submit).toMatchObject({ to: q('A4'), take: 2 });
    expect(skipStone(c, p.pick).submit).toMatchObject({ to: q('A4'), take: -1 });
    // 1つ戻ると行き先を選び直せる
    expect(stageOf(c, cancel(p.pick)).k).toBe('to');
  });

  it('王が取られる手だけ確かめる。もう一度同じマスを押しても指せる', () => {
    // E列の「直」に王が入ると取られる
    const c = makeContext(setup({ a: { king: 'D1', men: ['A1'] }, b: { king: 'A7', men: ['E3'], dice: [1, 1, 1] } }));
    const king = tapSquare(c, EMPTY, q('D1')).pick;
    const bad = tapSquare(c, king, q('E1'));
    const picked = bad.submit ? bad : tapSlot(c, bad.pick, 0);
    expect(picked.submit).toBeUndefined();
    expect(stageOf(c, picked.pick).k).toBe('confirm');
    expect(confirm(c, picked.pick).submit).toMatchObject({ piece: 0, to: q('E1') });
    expect(tapSquare(c, picked.pick, q('E1')).submit).toMatchObject({ piece: 0, to: q('E1') });
  });

  it('設定で「確かめる」にすると、どの手も確かめてから指す', () => {
    const c = makeContext(setup({ a: { men: ['B3'] }, b: { men: ['F6'] } }), { confirmAll: true });
    const p = tapSquare(c, tapSquare(c, EMPTY, q('B3')).pick, q('B5'));
    expect(p.submit).toBeUndefined();
    expect(stageOf(c, p.pick).k).toBe('confirm');
  });

  it('別の駒を押すと選び直し、何もないマスを押すとやめる', () => {
    const c = makeContext(setup({ a: { men: ['B3', 'F2'] }, b: { men: ['F6'] } }));
    const p = tapSquare(c, EMPTY, q('B3')).pick;
    expect(tapSquare(c, p, q('F2')).pick.piece).toBe(2);
    expect(tapSquare(c, p, q('G7')).pick).toEqual(EMPTY);
  });

  it('どの局面でも、画面の操作だけですべての合法手を選べる', () => {
    const rng = new SeededRng(77);
    for (let g = 0; g < 6; g++) {
      let { s } = start(g);
      for (let n = 0; n < 30 && s.phase === 'play'; n++) {
        const c = makeContext(s);
        expect([...movable(c, EMPTY)].sort()).toEqual([...new Set(baseMoves(s).map((a) => a.piece))].sort());
        for (const a of legalActions(s)) {
          const got = reach(c, a.slot, s.sq[a.piece], a.to, a.take);
          expect(got && findLegal(s, got)).toMatchObject({ piece: a.piece, to: a.to, kind: a.kind });
          expect(got!.take).toBe(a.take);
          expect(s.hands[s.turn].techs[got!.slot]).toBe(s.hands[s.turn].techs[a.slot]);
        }
        s = act(s, any(rng, legalActions(s)), rng);
      }
    }
  });
});

function reach(c: Context, slot: Slot, from: number, to: number, take: Slot | -1 | undefined) {
  let step: { pick: Pick; submit?: ReturnType<typeof confirm>['submit'] } = tapSlot(c, EMPTY, slot);
  step = tapSquare(c, step.pick, from);
  step = tapSquare(c, step.pick, to);
  if (!step.submit && stageOf(c, step.pick).k === 'take') step = take === -1 ? skipStone(c, step.pick) : tapSlot(c, step.pick, take!);
  if (!step.submit && stageOf(c, step.pick).k === 'confirm') step = confirm(c, step.pick);
  return step.submit;
}
