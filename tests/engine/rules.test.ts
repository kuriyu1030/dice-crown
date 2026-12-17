import { describe, expect, it } from 'vitest';
import {
  MAX_PLY,
  RuleError,
  SeededRng,
  THRONE,
  applyEvent,
  baseMoves,
  captures,
  createGame,
  findLegal,
  legalActions,
  mirror,
  outlook,
  parseSq,
  resolve,
  rollFor,
  soldiers,
  sqName,
  type Action,
  type GameState,
  type TechId,
} from '../../src/engine/index.ts';
import { act, setup, start } from './helpers.ts';

/** その技だけで、ある駒が行けるマス */
function reach(tech: TechId, opt: Parameters<typeof setup>[0], piece = 1): string[] {
  const s = setup({ ...opt, a: { ...opt.a, techs: [tech, tech, tech], dice: [0] } });
  return baseMoves(s)
    .filter((m) => m.piece === piece)
    .map((m) => (m.kind === 'move' ? '' : `${m.kind}:`) + sqName(m.to))
    .sort();
}
const sorted = (text: string) => text.split(' ').sort();

describe('始めの並び', () => {
  it('両者は180度対称で、技も同じ', () => {
    const { s } = start(1);
    for (let p = 0; p < 5; p++) expect(s.sq[p + 5]).toBe(mirror(s.sq[p]));
    expect(sqName(s.sq[0])).toBe('D1');
    expect(s.sq.slice(1, 5).map(sqName)).toEqual(['B1', 'C1', 'E1', 'F1']);
    expect(s.hands[0].techs).toEqual(s.hands[1].techs);
    expect(s.stones.map((x) => sqName(x.sq))).toEqual(['A4', 'G4']);
    expect(s.stones[0].tech).not.toBe(s.stones[1].tech);
  });

  it('先手の1手目は「歩」だけ。指したあとはダイスが3個になる', () => {
    const { s, rng } = start(2);
    expect(new Set(legalActions(s).map((a) => a.slot))).toEqual(new Set([0]));
    const t = act(s, legalActions(s)[0], rng);
    expect(t.hands[0].dice).toHaveLength(3);
    expect(t.hands[1].dice).toEqual([0, 1, 2]);
    expect(t.turn).toBe(1);
  });
});

describe('技の動き', () => {
  it('歩は8方向に1マス、直と斜は2マスまで', () => {
    expect(reach(1, { a: { men: ['D4'] } })).toEqual(sorted('C3 C4 C5 D3 D5 E3 E4 E5'));
    expect(reach(2, { a: { men: ['D4'] } })).toEqual(sorted('D5 D6 D3 D2 C4 B4 E4 F4'));
    expect(reach(3, { a: { men: ['D4'] } })).toEqual(sorted('C5 B6 E5 F6 C3 B2 E3 F2'));
  });

  it('味方の手前で止まり、敵のマスでは取って止まる', () => {
    expect(reach(2, { a: { men: ['B2', 'B4'] }, b: { men: ['C2'] } })).toEqual(sorted('B3 B1 A2 C2'));
  });

  it('跳は間の駒を跳びこえる', () => {
    expect(reach(4, { a: { men: ['B1', 'B2', 'C2', 'A2'] } })).toEqual(sorted('A3 C3 D2'));
  });

  it('突は縦横に3マスまで、閃は斜めにどこまでも', () => {
    expect(reach(5, { a: { men: ['A2'] } })).toEqual(sorted('A1 A3 A4 A5 B2 C2 D2'));
    expect(reach(6, { a: { men: ['A1'] } })).toEqual(sorted('B2 C3 D4 E5 F6 G7'));
  });

  it('弓は1マス歩くか、ちょうど2マス先の敵を動かずに取る（間に駒がいてもよい）', () => {
    const opt = { a: { men: ['B2', 'B3'] }, b: { men: ['B4', 'D4', 'C3', 'F2'] } };
    expect(reach(7, opt)).toEqual(sorted('A1 B1 C1 A2 C2 A3 C3 shoot:B4 shoot:D4'));
    const s = setup({ ...opt, a: { ...opt.a, techs: [7, 2, 3] } });
    const a: Action = { slot: 0, kind: 'shoot', piece: 1, to: parseSq('D4') };
    const { next } = resolve(s, a);
    expect(next.sq[1]).toBe(parseSq('B2'));
    expect(soldiers(next, 1)).toBe(3);
  });

  it('影は味方（王を含む）のとなりへ飛べて、敵がいれば取る', () => {
    const r = reach(8, { a: { king: 'G1', men: ['A7'] }, b: { king: 'D7', men: ['F2'] } });
    expect(r).toEqual(sorted('B7 A6 B6 F1 F2 G2'));
  });

  it('王はどの技でも1マスだけ', () => {
    for (const t of [1, 2, 3, 4, 5, 6, 7, 8] as TechId[]) {
      expect(reach(t, { a: { king: 'D4', men: ['A1'] }, b: { men: ['D6'] } }, 0)).toEqual(sorted('C3 C4 C5 D3 D5 E3 E4 E5'));
    }
  });
});

describe('ダイスと技石', () => {
  const stoneCase = () => setup({ a: { men: ['B3'], dice: [0, 1, 1] }, stones: [['A4', 4], ['G4', 5]] });

  it('使ったダイスだけが振り直され、残りは動かない', () => {
    const s = setup({ a: { men: ['B2'], dice: [0, 1, 1] } });
    const ev = rollFor(s, { slot: 1, kind: 'move', piece: 1, to: parseSq('B3') }, new SeededRng(5));
    if (ev.e !== 'act') throw new Error();
    const t = applyEvent(s, ev);
    expect(t.hands[0].dice).toEqual([0, ev.roll[0], 1]);
    expect(t.hands[1].dice).toEqual(s.hands[1].dice);
  });

  it('石を踏むと枠を1つ入れ替え、使ったダイスはその技に乗る（振り直さない）', () => {
    const s = stoneCase();
    const a: Action = { slot: 0, kind: 'move', piece: 1, to: parseSq('A4'), take: 2 };
    const t = applyEvent(s, rollFor(s, a, new SeededRng(1)));
    expect(t.hands[0].techs).toEqual([1, 2, 4]);
    expect(t.hands[0].dice).toEqual([2, 1, 1]);
    // 石は別のマスに別の技で補充される
    expect(t.stones).toHaveLength(2);
    const fresh = t.stones.find((x) => x.sq !== parseSq('G4'))!;
    expect([parseSq('B3'), parseSq('F5')]).toContain(fresh.sq);
    expect([4, 5]).not.toContain(fresh.tech);
  });

  it('取らないことも選べる（石は消える）', () => {
    const s = stoneCase();
    const t = applyEvent(s, rollFor(s, { slot: 0, kind: 'move', piece: 1, to: parseSq('A4'), take: -1 }, new SeededRng(1)));
    expect(t.hands[0].techs).toEqual([1, 2, 3]);
    expect(t.stones.some((x) => x.sq === parseSq('A4'))).toBe(false);
  });

  it('石に入る手は、入れ替える枠（または取らない）の指定が必要', () => {
    const s = stoneCase();
    expect(findLegal(s, { slot: 0, kind: 'move', piece: 1, to: parseSq('A4') })).toBeNull();
    expect(findLegal(s, { slot: 0, kind: 'move', piece: 1, to: parseSq('B4'), take: 0 })).toBeNull();
  });

  it('置けるマスが空いていなければ補充を待ち、空いたときに補充する', () => {
    const s = setup({ a: { men: ['A3', 'B3', 'C2'] }, b: { men: ['F5'] }, stones: [['A4', 4], ['G4', 5]] });
    const ev = rollFor(s, { slot: 0, kind: 'move', piece: 1, to: parseSq('A4'), take: 0 }, new SeededRng(3));
    if (ev.e !== 'act') throw new Error();
    expect(ev.stone).toBeUndefined();
    const t = applyEvent(s, ev);
    expect(t.stones).toHaveLength(1);
    const ev2 = rollFor(t, { slot: 0, kind: 'move', piece: 6, to: parseSq('F6') }, new SeededRng(3));
    expect(ev2.e === 'act' && ev2.stone?.sq).toBe(parseSq('F5'));
  });
});

describe('決着', () => {
  it('王を取ると勝ち。ダイスは振らない', () => {
    const s = setup({ a: { men: ['D5'] }, b: { king: 'D7' } });
    const a = legalActions(s).find((x) => x.to === parseSq('D7'))!;
    const ev = rollFor(s, a, new SeededRng(1));
    expect(ev.e === 'act' && ev.roll).toEqual([]);
    expect(applyEvent(s, ev).result).toEqual({ winner: 0, reason: 'king', ply: 11 });
  });

  it('玉座に座った王が取られずに次の番を迎えると勝ち', () => {
    const s = setup({ a: { king: 'D3' }, b: { men: ['A7'] } });
    const rng = new SeededRng(1);
    const t = act(s, legalActions(s).find((x) => x.to === THRONE)!, rng);
    expect(t.phase).toBe('play');
    const u = act(t, legalActions(t).find((x) => x.to !== THRONE)!, rng);
    expect(u.result).toEqual({ winner: 0, reason: 'throne', ply: 12 });
  });

  it('玉座の王は取られれば負け', () => {
    const s = setup({ a: { king: 'D3' }, b: { men: ['D6'] } });
    const rng = new SeededRng(1);
    const t = act(s, legalActions(s).find((x) => x.to === THRONE)!, rng);
    const u = act(t, legalActions(t).find((x) => x.to === THRONE)!, rng);
    expect(u.result).toMatchObject({ winner: 1, reason: 'king' });
  });

  it('上限の手数で引き分け。投了と時間切れは相手の勝ち', () => {
    const s = setup({ ply: MAX_PLY - 1 });
    expect(act(s, legalActions(s)[0], new SeededRng(1)).result).toMatchObject({ winner: null, reason: 'limit' });
    expect(applyEvent(setup({}), { e: 'resign', side: 1 }).result).toMatchObject({ winner: 0, reason: 'resign' });
    expect(applyEvent(setup({}), { e: 'timeout', side: 0 }).result).toMatchObject({ winner: 1, reason: 'timeout' });
  });
});

describe('正しくないイベントは受け付けない', () => {
  const bad = (s: GameState, change: (ev: { roll: unknown; stone?: unknown; a: Action; side: number }) => void) => {
    const ev = JSON.parse(JSON.stringify(rollFor(s, legalActions(s)[0], new SeededRng(9))));
    change(ev);
    const before = JSON.stringify(s);
    expect(() => applyEvent(s, ev)).toThrow(RuleError);
    expect(JSON.stringify(s)).toBe(before);
  };
  it('ダイスや石の結果・手番・手の中身', () => {
    const { s } = start(4);
    bad(s, (e) => (e.roll = []));
    bad(s, (e) => (e.roll = [0, 1, 3]));
    bad(s, (e) => (e.stone = { sq: 24, tech: 4 }));
    bad(s, (e) => (e.side = 1));
    bad(s, (e) => (e.a.to = 48));
    bad(s, (e) => (e.a.slot = 1));
    expect(() => applyEvent(createGame('x'), { e: 'act', side: 0, a: legalActions(s)[0], roll: [0, 0, 0] })).toThrow(RuleError);
    expect(() => applyEvent(createGame('x'), { e: 'start', stones: [] })).toThrow(RuleError);
  });
});

describe('読み（相手の次の手は公開情報で決まる）', () => {
  it('取られうる駒と、指したあとの危険が分かる', () => {
    const s = setup({ a: { king: 'D1', men: ['B4'] }, b: { king: 'D7', men: ['B6'], dice: [1, 1, 1] } });
    expect([...captures(s, 1).keys()]).toEqual([1]);
    const to = (q: string, slot: 0 | 1 | 2) => outlook(s, { slot, kind: 'move', piece: 1, to: parseSq(q) });
    expect(to('C4', 0).exposed).toBe(false);
    expect(to('B5', 0).exposed).toBe(true);
    expect(to('B6', 1)).toMatchObject({ captured: 6, exposed: false, wins: false });
  });
  it('相手の王が玉座にいるのを放っておくと負けると分かる', () => {
    const s = setup({ a: { king: 'A1', men: ['D2'] }, b: { king: 'D4' } });
    expect(outlook(s, { slot: 0, kind: 'move', piece: 0, to: parseSq('A2') }).losesToThrone).toBe(true);
    expect(outlook(s, { slot: 1, kind: 'move', piece: 1, to: THRONE }).wins).toBe(true);
  });
});
