import { describe, expect, it } from 'vitest';
import {
  LocalMatch,
  RandomDealer,
  RuleError,
  SeededRng,
  applyEvent,
  buildPosition,
  card,
  currentSide,
  legalActions,
  nextAutoEvent,
  randInt,
  stateHash,
  type GameEvent,
} from '../../src/engine/index.ts';
import { act, at, findAction, pos } from './helpers.ts';

describe('反転', () => {
  it('反転は各自毎ラウンド1回。使ったら同じラウンドで二度目は出ない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'A1', '1b': 'C1' }, dice: [[1, 2, 3, 4], [1, 1, 1, 1]] });
    expect(legalActions(s).some((a) => a.flip)).toBe(true);
    const flip = findAction(s, (a) => a.flip && a.kind === 'move')!;
    const n = act(s, flip);
    expect(n.players[0].flipUsed).toBe(true);
    const n1 = act(n, legalActions(n)[0]);
    expect(legalActions(n1).some((a) => a.flip)).toBe(false);
  });
  it('反転で作った同じ効果の候補（6→1の縦横、5→2の1マス）は出さない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'D4' }, dice: [[6, 5, 4, 4], [1, 1, 1, 1]] });
    const flippedMoves = legalActions(s).filter((a) => a.flip && a.kind === 'move' && a.piece === '1a');
    const dests6 = flippedMoves.filter((a) => a.die === 'r1s0d0').map((a) => a.to).sort();
    expect(dests6).toEqual([at('C3'), at('C5'), at('E3'), at('E5')].sort());
    const dests5 = flippedMoves.filter((a) => a.die === 'r1s0d1').map((a) => a.to).sort();
    expect(dests5).toEqual([at('B4'), at('D2'), at('D6'), at('F4')].sort());
  });
  it('4を3にして斜め移動、3を4にして攻撃', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'D4', '2a': 'D5' }, dice: [[4, 3, 1, 1], [1, 1, 1, 1]] });
    expect(legalActions(s).some((a) => a.die === 'r1s0d0' && a.flip && a.kind === 'move' && a.to === at('E5'))).toBe(true);
    expect(legalActions(s).some((a) => a.die === 'r1s0d1' && a.flip && a.kind === 'attack')).toBe(true);
  });
});

describe('ダイスの個別ID', () => {
  it('同じ目の複数ダイスは別の候補。選んだIDだけを消費する', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'A1' }, dice: [[2, 2, 1, 1], [1, 1, 1, 1]] });
    const same = legalActions(s).filter((a) => a.kind === 'move' && a.piece === '1a' && a.to === at('A3') && !a.flip);
    expect(same.map((a) => a.die).sort()).toEqual(['r1s0d0', 'r1s0d1']);
    const n = act(s, same[1]);
    expect(n.players[0].dice.map((d) => d.used)).toEqual([false, true, false, false]);
  });
  it('別の目で同じ移動ができる場合も、選んだダイスだけを消費する', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'A1' }, dice: [[1, 2, 4, 4], [1, 1, 1, 1]] });
    const toA2 = legalActions(s).filter((a) => a.piece === '1a' && a.to === at('A2') && !a.flip);
    expect(toA2.map((a) => `${a.die}:${a.kind}`).sort()).toEqual(['r1s0d0:move', 'r1s0d1:move', 'r1s0d2:step', 'r1s0d3:step']);
    const n = act(s, toA2.find((a) => a.die === 'r1s0d2')!);
    expect(n.players[0].dice.filter((d) => d.used).map((d) => d.id)).toEqual(['r1s0d2']);
  });
});

describe('一歩', () => {
  it('どの目でも反転なしで上下左右の空きへ1マス。1・2では通常移動にまとめる', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'D4' }, dice: [[1, 2, 3, 6], [1, 1, 1, 1]] });
    const steps = legalActions(s).filter((a) => a.kind === 'step' && a.piece === '1a');
    expect(new Set(steps.map((a) => a.die))).toEqual(new Set(['r1s0d2', 'r1s0d3']));
    expect(steps.every((a) => !a.flip)).toBe(true);
    expect(steps.filter((a) => a.die === 'r1s0d2').map((a) => a.to).sort()).toEqual([at('C4'), at('D3'), at('D5'), at('E4')].sort());
  });
});

describe('自動放棄', () => {
  const boxed = () =>
    buildPosition({
      place: { '1d': 'A1', '2a': 'A2', '2b': 'B1', '2c': 'B2', '2d': 'G7' },
      dice: [[1, 1, 1, 1], [1, 1, 1, 1]],
      usedDice: [[0], []],
      flipUsed: [true, false],
      cards: [card('both', 1)],
    });
  it('全ダイス・一歩・反転を含め合法手がないときだけ、最も左の未使用ダイスを放棄', () => {
    const s = boxed();
    expect(legalActions(s)).toEqual([]);
    const ev = nextAutoEvent(s)!;
    expect(ev).toEqual({ e: 'forfeit', side: 0, die: 'r1s0d1' });
    const n = applyEvent(s, ev);
    expect(n.players[0].dice[1]).toMatchObject({ used: true, forfeited: true, usedAs: 0 });
    expect(currentSide(n)).toBe(1);
  });
  it('左端以外の放棄・合法手がある局面での放棄は拒否（副作用なし）', () => {
    const s = boxed();
    const h = stateHash(s);
    expect(() => applyEvent(s, { e: 'forfeit', side: 0, die: 'r1s0d2' })).toThrow(RuleError);
    expect(stateHash(s)).toBe(h);
    const free = pos({ place: { '1d': 'D1', '2d': 'D7' } });
    expect(nextAutoEvent(free)).toBeNull();
    expect(() => applyEvent(free, { e: 'forfeit', side: 0, die: 'r1s0d0' })).toThrow(RuleError);
  });
});

describe('手番とラウンド', () => {
  it('各ラウンドは先手から交互に4手ずつ計8手、ラウンドが替わっても同じ側が続けて動かない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new SeededRng(seed);
      const m = new LocalMatch(`t${seed}`, new RandomDealer(new SeededRng(seed * 7919)));
      while (m.state.phase === 'play') {
        const s = m.state;
        const side = currentSide(s);
        if (s.turn === 0) expect(side).toBe(0);
        const acts = legalActions(s);
        m.act(side, acts[randInt(rng, acts.length)]);
      }
      // 自動放棄を含めて、行動の主体が 先手→後手 と厳密に交互になっている
      const sides = m.events.filter((e): e is Extract<GameEvent, { e: 'act' | 'forfeit' }> => e.e === 'act' || e.e === 'forfeit').map((e) => e.side);
      sides.forEach((sd, i) => expect(sd).toBe(i % 2));
      expect(sides.length).toBeLessThanOrEqual(128);
      expect(m.state.round).toBeLessThanOrEqual(16);
    }
  });
});
