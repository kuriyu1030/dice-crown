import { describe, expect, it } from 'vitest';
import {
  applyEvent,
  attackTargets,
  buildPosition,
  card,
  legalActions,
  makeDeal,
  sanctuaryAttacker,
  sanctuaryBlockers,
  sqName,
  ScriptedDealer,
  LocalMatch,
  type GameState,
} from '../../src/engine/index.ts';
import { KINGS, act, findAction, pos } from './helpers.ts';

const targets = (s: GameState, id: string) => attackTargets(s, s.pieces.find((p) => p.id === id)!).map((p) => sqName(p.sq)).sort();

describe('通常攻撃の射程', () => {
  it('王・衛士は周囲8マス', () => {
    const s = pos({ place: { '1d': 'A1', '2d': 'G7', '1a': 'D4', '2a': 'C5', '2b': 'E3', '2c': 'D6' } });
    expect(targets(s, '1a')).toEqual(['C5', 'E3']);
  });
  it('弓兵は上下左右2〜3マス。隣は死角', () => {
    const s = pos({ place: { ...KINGS, '1b': 'D4', '2a': 'D5', '2b': 'B4', '2c': 'G4' } });
    // 上: 隣D5に敵 → 死角で、その先も撃てない。左: C4空き→B4の敵。右: E4,F4空き→G4の敵（3マス）
    expect(targets(s, '1b')).toEqual(['B4', 'G4']);
  });
  it('弓兵: 隣に味方がいればその先の敵も撃てない', () => {
    const s = pos({ place: { '1d': 'A1', '2d': 'G7', '1b': 'D4', '1a': 'D3', '2a': 'D2', '1c': 'E4', '2b': 'F4' } });
    expect(targets(s, '1b')).toEqual([]);
  });
  it('弓兵: 2マス先の駒が3マス先を遮る', () => {
    const s = pos({ place: { ...KINGS, '1b': 'A4', '1a': 'C4', '2a': 'D4' } });
    expect(targets(s, '1b')).toEqual([]);
  });
  it('術師は斜め1〜2マス。間に味方がいれば先へ通らない', () => {
    const s = pos({ place: { ...KINGS, '1c': 'D4', '1a': 'E5', '2a': 'F6', '2b': 'C3', '2c': 'B6' } });
    // 右上: E5(味方)が塞ぐ。左下: C3 の敵（1マス）。左上: C5 空き→B6 の敵
    expect(targets(s, '1c')).toEqual(['B6', 'C3']);
  });
  it('攻撃側はその場に残り、一般駒は1撃で除去される', () => {
    const s = pos({ place: { ...KINGS, '1b': 'C2', '2c': 'C5' }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const a = findAction(s, (x) => x.kind === 'attack' && x.target === '2c')!;
    const n = act(s, a);
    expect(n.pieces.find((p) => p.id === '1b')!.sq).toBe(s.pieces.find((p) => p.id === '1b')!.sq);
    expect(n.pieces.find((p) => p.id === '2c')!.sq).toBe(-1);
    expect(n.board.filter((x) => x >= 0).length).toBe(3);
  });
});

describe('聖域攻撃', () => {
  it('D4の味方一般駒は、上下左右に敵がいなければ4で敵王を撃てる（距離・射線無視）', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'G7', '1a': 'D4', '2a': 'E5', '1b': 'C4' }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    expect(sanctuaryAttacker(s, 0)?.id).toBe('1a');
    const a = findAction(s, (x) => x.kind === 'sanct')!;
    const n = act(s, a);
    expect(n.pieces.find((p) => p.id === '2d')!.hp).toBe(1);
  });
  it('斜めの敵や周囲の味方は封鎖しない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'G7', '1a': 'D4', '2a': 'C5', '2b': 'E3', '1b': 'D5', '1c': 'E4' } });
    expect(sanctuaryBlockers(s, 0)).toEqual([]);
    expect(sanctuaryAttacker(s, 0)).not.toBeNull();
  });
  it('敵王も封鎖に使える', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D5', '1a': 'D4' } });
    expect(sanctuaryBlockers(s, 0).map(sqName)).toEqual(['D5']);
    expect(sanctuaryAttacker(s, 0)).toBeNull();
  });
  it('封鎖中も通常攻撃・移動・技は使える', () => {
    const s = pos({
      place: { '1d': 'D1', '2d': 'D5', '1a': 'D4' },
      dice: [[4, 1, 6, 3], [1, 1, 1, 1]],
      cards: [card('both', 4), card(0, 7), card(1, 7)],
    });
    const kinds = new Set(legalActions(s).map((a) => a.kind));
    expect(kinds.has('attack')).toBe(true);
    expect(kinds.has('move')).toBe(true);
    expect(kinds.has('tech')).toBe(true);
    expect(kinds.has('sanct')).toBe(false);
  });
  it('D4の王からは聖域攻撃できない', () => {
    const s = pos({ place: { '1d': 'D4', '2d': 'G7', '1a': 'A1' }, dice: [[4, 4, 4, 4], [1, 1, 1, 1]] });
    expect(sanctuaryAttacker(s, 0)).toBeNull();
    expect(legalActions(s).some((a) => a.kind === 'sanct')).toBe(false);
  });
  it('通常攻撃と聖域攻撃がともに可能でも、1手で与えるのは1ダメージ', () => {
    // D4の衛士が隣の敵王E5を通常攻撃でき、聖域攻撃も可能
    const s = pos({ place: { '1d': 'D1', '2d': 'E5', '1a': 'D4' }, dice: [[4, 4, 1, 1], [1, 1, 1, 1]] });
    const both = legalActions(s).filter((a) => a.die === 'r1s0d0' && (a.kind === 'sanct' || a.kind === 'attack'));
    expect(both.map((a) => a.kind).sort()).toEqual(['attack', 'sanct']);
    for (const a of both) expect(act(s, a).pieces.find((p) => p.id === '2d')!.hp).toBe(1);
  });
  it('中央に入る手と撃つ手は別。撃破で封鎖が解けても自動では撃たない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'G7', '1a': 'D4', '2a': 'E4', '1b': 'F4' }, dice: [[4, 4, 1, 1], [1, 1, 1, 1]] });
    expect(sanctuaryAttacker(s, 0)).toBeNull();
    const kill = findAction(s, (x) => x.kind === 'attack' && x.target === '2a' && x.piece === '1a')!;
    const n = act(s, kill);
    expect(n.pieces.find((p) => p.id === '2d')!.hp).toBe(2);
    expect(sanctuaryAttacker(n, 0)).not.toBeNull();
  });
});

describe('勝敗', () => {
  it('王HP0で即勝利（決着後は手番が進まない）', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D2', '1a': 'A1' }, hp: { '2d': 1 }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const n = act(s, findAction(s, (x) => x.kind === 'attack' && x.target === '2d')!);
    expect(n.phase).toBe('over');
    expect(n.result).toMatchObject({ winner: 0, reason: 'king', by: 'attack' });
    expect(legalActions(n)).toEqual([]);
    expect(() => applyEvent(n, { e: 'act', side: 1, a: { die: 'r1s1d0', flip: false, kind: 'step', piece: '2d', to: 0 } })).toThrow();
  });
  it('聖域攻撃での勝利', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'G7', '1a': 'D4' }, hp: { '2d': 1 }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const n = act(s, findAction(s, (x) => x.kind === 'sanct')!);
    expect(n.result).toMatchObject({ winner: 0, reason: 'king', by: 'sanct' });
  });
  it('両者が王だけになった瞬間に判定（王HP→一般駒数→引き分け）', () => {
    const s = pos({ place: { '1d': 'A1', '2d': 'G7', '2a': 'A2' }, hp: { '1d': 1 }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const n = act(s, findAction(s, (x) => x.kind === 'attack' && x.target === '2a')!);
    expect(n.phase).toBe('over');
    expect(n.result).toMatchObject({ winner: 1, reason: 'judge', judgeBy: 'hp', judgeAt: 'kings-only' });
  });
  it('両者王のみ・同HPなら引き分け', () => {
    const s = pos({ place: { '1d': 'A1', '2d': 'G7', '2a': 'A2' }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const n = act(s, findAction(s, (x) => x.kind === 'attack' && x.target === '2a')!);
    expect(n.result).toMatchObject({ winner: null, reason: 'judge', judgeBy: 'draw' });
  });
  it('片側だけ王になった場合は続行する', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'G7', '1a': 'A1', '1b': 'B1', '2a': 'A2' }, dice: [[4, 1, 1, 1], [1, 1, 1, 1]] });
    const n = act(s, findAction(s, (x) => x.kind === 'attack' && x.target === '2a')!);
    expect(n.phase).toBe('play');
    expect(n.result).toBeNull();
  });
  it('第16ラウンド後手4手目の後に判定: HP差 → 一般駒数 → 引き分け', () => {
    const base = { '1d': 'A1', '2d': 'G7' };
    const mk = (place: Record<string, string>, hp: Record<string, number> = {}) =>
      buildPosition({ place, hp, round: 16, turn: 7, dice: [[1, 1, 1, 1], [1, 1, 1, 1]], usedDice: [[0, 1, 2, 3], [0, 1, 2]], cards: [card('both', 1)] });
    const last = (s: GameState) => act(s, findAction(s, () => true)!);
    expect(last(mk({ ...base, '1a': 'C3', '2a': 'E5' }, { '1d': 1 })).result).toMatchObject({ winner: 1, judgeBy: 'hp', judgeAt: 'final-round' });
    expect(last(mk({ ...base, '1a': 'C3' })).result).toMatchObject({ winner: 0, judgeBy: 'generals' });
    expect(last(mk({ ...base, '1a': 'C3', '2a': 'E5' })).result).toMatchObject({ winner: null, judgeBy: 'draw' });
  });
  it('最終手で王を倒した場合は判定より王HP0の決着が優先', () => {
    const s = buildPosition({
      place: { '1d': 'D1', '2d': 'D2', '2a': 'A7', '2b': 'B7' },
      hp: { '2d': 1, '1d': 1 },
      round: 16,
      turn: 7,
      dice: [[1, 1, 1, 1], [4, 1, 1, 1]],
      usedDice: [[0, 1, 2, 3], [1, 2, 3]],
      cards: [card('both', 1)],
    });
    const n = act(s, findAction(s, (x) => x.kind === 'attack' && x.target === '1d')!);
    expect(n.result).toMatchObject({ winner: 1, reason: 'king' });
  });
  it('投了・時間切れは敗北', () => {
    const m = new LocalMatch('x', new ScriptedDealer([makeDeal(1, [[1, 2, 3, 6], [1, 2, 3, 6]], 4, 12, 12)]));
    expect(applyEvent(m.state, { e: 'resign', side: 0 }).result).toMatchObject({ winner: 1, reason: 'resign' });
    expect(applyEvent(m.state, { e: 'timeout', side: 1 }).result).toMatchObject({ winner: 0, reason: 'timeout' });
  });
});

describe('第1ラウンドで王は倒れない', () => {
  it('攻撃できるのは3を4に反転した1回だけ', () => {
    const m = new LocalMatch('x', new ScriptedDealer([makeDeal(1, [[1, 2, 3, 6], [1, 2, 3, 6]], 4, 12, 12)]));
    const attacks = legalActions(m.state).filter((a) => a.kind === 'attack' || a.kind === 'sanct');
    expect(attacks.every((a) => a.flip)).toBe(true);
  });
});
