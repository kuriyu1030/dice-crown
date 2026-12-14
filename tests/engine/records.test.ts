import { describe, expect, it } from 'vitest';
import {
  LocalMatch,
  ScriptedDealer,
  availableTechs,
  buildPosition,
  card,
  legalActions,
  makeDeal,
  previewAction,
  stateHash,
  type Action,
  type GameState,
} from '../../src/engine/index.ts';
import { act, findAction } from './helpers.ts';

const place = { '1d': 'D1', '2d': 'D7', '1a': 'A1', '1b': 'B1', '1c': 'C3', '2a': 'A7', '2b': 'B6' };

function mk(over: Partial<Parameters<typeof buildPosition>[0]> = {}): GameState {
  return buildPosition({
    place,
    cards: [card('both', 4), card(0, 12), card(1, 10)],
    dice: [[6, 5, 6, 1], [6, 5, 1, 1]],
    ...over,
  });
}
const techOf = (s: GameState, tech: number, pred: (a: Action) => boolean = () => true) =>
  legalActions(s).filter((a) => a.kind === 'tech' && a.tech === tech && pred(a));

describe('記録2枠', () => {
  it('新しい技を使うと空き枠へ自動で記録（選択肢は出ない）', () => {
    const s = mk();
    const cands = techOf(s, 4);
    expect(new Set(cands.map((a) => a.record))).toEqual(new Set([0]));
    const n = act(s, cands[0]);
    expect(n.players[0].records).toEqual([4, null]);
    expect(n.players[0].usedTechs).toEqual([4]);
  });

  it('満枠なら「今回は使うだけ」「1枠目と入れ替える」「2枠目と入れ替える」の三択。初期は今回だけ', () => {
    const s = mk({ records: [[1, 2], []] });
    const cands = techOf(s, 4, (a) => a.die === 'r1s0d0' && a.piece === '1a' && a.to === 14);
    expect(cands.map((a) => a.record)).toEqual([-1, 0, 1]);
    expect(act(s, cands[0]).players[0].records).toEqual([1, 2]);
    expect(act(s, cands[1]).players[0].records).toEqual([4, 2]);
    expect(act(s, cands[2]).players[0].records).toEqual([1, 4]);
    // どの選択でも盤上の効果は同じ
    const boards = cands.map((a) => act(s, a).board.join(','));
    expect(new Set(boards).size).toBe(1);
  });

  it('選択中（候補列挙・予告）は状態を一切変えない', () => {
    const s = mk({ records: [[1, 2], []] });
    const h = stateHash(s);
    for (const a of legalActions(s).slice(0, 40)) previewAction(s, 0, a);
    expect(stateHash(s)).toBe(h);
  });

  it('場札と記録が同名でも1種類として扱い、1ラウンド1回だけ', () => {
    const s = mk({ records: [[4, null], []] });
    expect(availableTechs(s, 0).filter((t) => t === 4).length).toBe(1);
    const a = techOf(s, 4)[0];
    expect(a.record).toBeUndefined(); // 既に記録済み → 枠は変わらない
    const n = act(s, a);
    expect(n.players[0].records).toEqual([4, null]);
    // 相手の手番を挟んで、同じラウンド中はもう使えない
    const n2 = act(n, legalActions(n)[0]);
    expect(techOf(n2, 4)).toEqual([]);
  });

  it('覚えた瞬間にもう一度は使えない', () => {
    const s = mk();
    const n = act(s, techOf(s, 12)[0]);
    expect(n.players[0].records).toContain(12);
    const n2 = act(n, legalActions(n)[0]);
    expect(techOf(n2, 12)).toEqual([]);
  });

  it('忘れた後に同名の札が場に残っていても、使用済みなら再使用できない', () => {
    const s = mk({ records: [[4, 2], []] });
    // 共通札の飛越(4)を使う → 既記録
    const n = act(s, techOf(s, 4, (a) => a.piece === '1c')[0]);
    const n1 = act(n, legalActions(n)[0]);
    // 個人札の隊列(12)を使い、飛越の枠(0)と入れ替える
    const swap = techOf(n1, 12, (a) => a.record === 0)[0];
    const n2 = act(n1, swap);
    expect(n2.players[0].records).toEqual([12, 2]);
    const n3 = act(n2, legalActions(n2)[0]);
    // 場に飛越の札が残っているが使用済み
    expect(n3.cards.some((c) => c.tech === 4)).toBe(true);
    expect(techOf(n3, 4)).toEqual([]);
  });

  it('使用済みは枠番号ではなく技IDに紐づく', () => {
    const s = mk({ records: [[2, 4], []] });
    const n = act(s, techOf(s, 4, (a) => a.piece === '1c')[0]); // 2枠目の飛越を使う
    expect(n.players[0].usedTechs).toEqual([4]);
    const n1 = act(n, legalActions(n)[0]);
    const n2 = act(n1, techOf(n1, 12, (a) => a.record === 0)[0]); // 1枠目を隊列に
    expect(n2.players[0].records).toEqual([12, 4]);
    expect(n2.players[0].usedTechs).toEqual([4, 12]);
  });

  it('覚えた駒が倒されても技は消えず、次のラウンドで別の駒が使える', () => {
    const deals = [
      makeDeal(1, [[6, 4, 1, 1], [4, 1, 1, 1]], 4, 12, 12),
      makeDeal(2, [[5, 1, 1, 1], [1, 1, 1, 1]], 1, 7, 8),
    ];
    const m = new LocalMatch('rec', new ScriptedDealer(deals));
    // 先手: 飛越で弓B1→B3 を覚える
    const jump = legalActions(m.state).find((a) => a.kind === 'tech' && a.tech === 4 && a.piece === '1b' && a.to === 15)!;
    m.act(0, jump);
    expect(m.state.players[0].records).toEqual([4, null]);
    // 残りは適当に進める（第1ラウンド終了まで）
    while (m.state.round === 1 && m.state.phase === 'play') {
      const side = (m.state.turn % 2) as 0 | 1;
      const cands = legalActions(m.state).filter((a) => a.kind !== 'tech');
      m.act(side, cands[0] ?? legalActions(m.state)[0]);
    }
    expect(m.state.round).toBe(2);
    expect(m.state.cards.some((c) => c.tech === 4)).toBe(false);
    expect(m.state.players[0].records).toContain(4);
    // 記録の飛越を別の駒で使える
    const reuse = legalActions(m.state).filter((a) => a.kind === 'tech' && a.tech === 4 && a.piece !== '1b');
    expect(reuse.length).toBeGreaterThan(0);
    expect(reuse.every((a) => a.record === undefined)).toBe(true);
  });

  it('相手が共通札を先に使っても自分の分はなくならない', () => {
    const s = mk({ turn: 1, dice: [[6, 5, 6, 1], [6, 5, 1, 1]], usedDice: [[3], []] });
    const n = act(s, techOf(s, 4)[0]); // 後手が飛越
    expect(techOf(n, 4).length).toBeGreaterThan(0); // 先手もまだ使える
  });

  it('相手だけの個人札は使えない（自分の場札か記録にあれば使える）', () => {
    const s = mk();
    expect(techOf(s, 10)).toEqual([]); // 後手の個人札・潜入
    expect(availableTechs(s, 0)).not.toContain(10);
    const s2 = mk({ records: [[10, null], []], place: { ...place, '2c': 'B3' } });
    expect(techOf(s2, 10).length).toBeGreaterThan(0);
  });

  it('新ラウンドで使用済みだけが解除され、記録は残る', () => {
    const deals = [makeDeal(1, [[6, 1, 1, 1], [1, 1, 1, 1]], 4, 12, 12), makeDeal(2, [[6, 1, 1, 1], [1, 1, 1, 1]], 4, 7, 7)];
    const m = new LocalMatch('r', new ScriptedDealer(deals));
    m.act(0, legalActions(m.state).find((a) => a.kind === 'tech' && a.tech === 4)!);
    while (m.state.round === 1) {
      const side = (m.state.turn % 2) as 0 | 1;
      m.act(side, legalActions(m.state).filter((a) => a.kind !== 'tech')[0] ?? legalActions(m.state)[0]);
    }
    expect(m.state.players[0].usedTechs).toEqual([]);
    expect(m.state.players[0].records[0]).toBe(4);
    expect(m.state.players[0].flipUsed).toBe(false);
  });

  it('再戦（新しい対局）では記録と履歴を取り違えない', () => {
    const d = [makeDeal(1, [[6, 1, 1, 1], [1, 1, 1, 1]], 4, 12, 12)];
    const m1 = new LocalMatch('a', new ScriptedDealer(d));
    m1.act(0, legalActions(m1.state).find((a) => a.kind === 'tech')!);
    const m2 = new LocalMatch('b', new ScriptedDealer(d));
    expect(m2.state.players[0].records).toEqual([null, null]);
    expect(m2.events.length).toBe(1);
    expect(m1.state.players[0].records.some((t) => t !== null)).toBe(true);
    expect(m2.state.matchId).toBe('b');
  });

  it('既に記録した技をもう一度使っても追加枠を使わず、自動で入れ替えない', () => {
    const s = mk({ records: [[4, 1], []] });
    const n = act(s, techOf(s, 4)[0]);
    expect(n.players[0].records).toEqual([4, 1]);
  });
});

describe('原子的な確定', () => {
  it('技の手で、盤上効果・ダイス消費・反転・使用済み・記録が一度に変わる', () => {
    const s = mk({ dice: [[1, 2, 3, 4], [1, 1, 1, 1]] });
    const a = findAction(s, (x) => x.kind === 'tech' && x.flip && x.tech === 12)!;
    const n = act(s, a);
    const die = n.players[0].dice.find((d) => d.id === a.die)!;
    expect(die).toMatchObject({ used: true, flipped: true });
    expect(die.usedAs).toBe(7 - die.face);
    expect(n.players[0].flipUsed).toBe(true);
    expect(n.players[0].usedTechs).toEqual([12]);
    expect(n.players[0].records).toEqual([12, null]);
    expect(n.turn).toBe(1);
    expect(n.version).toBe(s.version + 1);
  });
});
