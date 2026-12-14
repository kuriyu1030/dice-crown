import { describe, expect, it } from 'vitest';
import { card, legalActions, previewAction, sqName, techBlockReason, techMoves } from '../../src/engine/index.ts';
import { KINGS, act, at, findAction, moveDests, pos, where } from './helpers.ts';

describe('01 跳馬', () => {
  it('縦2横1・縦1横2の空きマスへ跳ぶ（間の駒は無関係）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'D4', '1b': 'D5', '1c': 'E4', '2a': 'E6' } });
    expect(moveDests(s, 0, 1, '1a')).toEqual(['B3', 'B5', 'C2', 'C6', 'E2', 'F3', 'F5'].sort());
  });
  it('角では盤外を除く', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1' } });
    expect(moveDests(s, 0, 1, '1a')).toEqual(['B3', 'C2']);
  });
  it('王は技で動かせない', () => {
    const s = pos({ place: { ...KINGS } });
    expect(techMoves(s, 0, 1)).toEqual([]);
    expect(techBlockReason(s, 0, 1)).toBe('味方の一般駒がいない');
  });
});

describe('02 疾走', () => {
  it('8方向にちょうど3マス。途中2マスが空きでないと進めない', () => {
    const s = pos({ place: { ...KINGS, '1a': 'D4', '1b': 'D5', '2a': 'F6' } });
    // 上は D5 が塞ぐ。右上 E5,F6(敵) で不可。右 E4,F4,G4 可。下 D3,D2,D1(王) 不可。左 C4,B4,A4 可。
    // 左上 C5,B6,A7 可。右下 E3,F2,G1 可。左下 C3,B2,A1 可。
    expect(moveDests(s, 0, 2, '1a')).toEqual(['A1', 'A4', 'A7', 'G1', 'G4'].sort());
  });
  it('1〜2マスでは止まれない（盤端で3マス取れない方向は不可）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'B2' } });
    expect(moveDests(s, 0, 2, '1a')).toEqual(['B5', 'E2', 'E5']);
  });
});

describe('03 鏡渡り', () => {
  it('D4中心に180度回した位置（点対称）へ跳ぶ', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1', '1b': 'C2', '1c': 'G4' } });
    expect(moveDests(s, 0, 3, '1a')).toEqual(['G7']);
    expect(moveDests(s, 0, 3, '1b')).toEqual(['E6']);
    expect(moveDests(s, 0, 3, '1c')).toEqual(['A4']);
  });
  it('着地点が埋まっていれば不可・D4からは不可', () => {
    const s = pos({ place: { ...KINGS, '1a': 'B1', '2f': 'F7', '1b': 'D4' } });
    expect(moveDests(s, 0, 3, '1a')).toEqual([]);
    expect(moveDests(s, 0, 3, '1b')).toEqual([]);
  });
  it('初期配置では着地点がすべて埋まっている', () => {
    const s = pos({
      place: { '1a': 'A1', '1b': 'B1', '1c': 'C1', '1d': 'D1', '1e': 'E1', '1f': 'F1', '1g': 'G1', '2a': 'A7', '2b': 'B7', '2c': 'C7', '2d': 'D7', '2e': 'E7', '2f': 'F7', '2g': 'G7' },
    });
    expect(techMoves(s, 0, 3)).toEqual([]);
    expect(techMoves(s, 1, 3)).toEqual([]);
  });
});

describe('04 飛越', () => {
  it('縦横斜めちょうど2マス。中間が埋まっていてもよい', () => {
    const s = pos({ place: { ...KINGS, '1a': 'D4', '1b': 'D5', '2a': 'E5', '1c': 'F6' } });
    expect(moveDests(s, 0, 4, '1a')).toEqual(['B2', 'B4', 'B6', 'D2', 'D6', 'F2', 'F4'].sort());
  });
  it('盤端・着地点の駒', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A2', '2b': 'C4' } });
    expect(moveDests(s, 0, 4, '1a')).toEqual(['A4', 'C2']);
  });
});

describe('05 回廊', () => {
  it('今いる行の左右端・列の上下端の空きへ。元と同じ位置は不可', () => {
    const s = pos({ place: { ...KINGS, '1a': 'C3', '2a': 'G3' } });
    expect(moveDests(s, 0, 5, '1a')).toEqual(['A3', 'C1', 'C7']);
  });
  it('端にいるときは同じ位置を除く（角は2方向が自分自身）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1' } });
    expect(moveDests(s, 0, 5, '1a')).toEqual(['A7', 'G1']);
  });
});

describe('06 帰陣', () => {
  it('自分の王の周囲8マスの空きへ。王は動かない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'G7', '1b': 'C1' }, cards: [card('both', 6), card(0, 7), card(1, 7)] });
    expect(moveDests(s, 0, 6, '1a')).toEqual(['C2', 'D2', 'E1', 'E2']);
    const a = findAction(s, (x) => x.kind === 'tech' && x.tech === 6 && x.piece === '1a' && x.to === at('D2'));
    expect(a).toBeDefined();
  });
  it('王の周りに空きがなければ理由を示す', () => {
    const s = pos({ place: { '1d': 'A1', '2d': 'D7', '1a': 'A2', '1b': 'B1', '1c': 'B2', '1e': 'G7' } });
    expect(techMoves(s, 0, 6)).toEqual([]);
    expect(techBlockReason(s, 0, 6)).toBe('自分の王の周りに空きマスがない');
  });
});

describe('07 交代', () => {
  it('味方一般駒2体の位置を距離に関係なく交換する', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1', '1g': 'G6', '1b': 'B2' }, dice: [[6, 6, 6, 6], [1, 1, 1, 1]] });
    const moves = techMoves(s, 0, 7);
    expect(moves.length).toBe(3);
    const a = findAction(s, (x) => x.tech === 7 && x.piece === '1a' && x.piece2 === '1g')!;
    const n = act(s, a);
    expect(where(n, '1a')).toBe('G6');
    expect(where(n, '1g')).toBe('A1');
  });
  it('同じ兵種の交換も合法で、予告で知らせる', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1', '1g': 'G6' }, dice: [[6, 6, 6, 6], [1, 1, 1, 1]] });
    const a = findAction(s, (x) => x.tech === 7)!;
    expect(previewAction(s, 0, a).sameKindSwap).toBe(true);
    const n = act(s, a);
    expect(n.players[0].records).toContain(7);
  });
  it('一般駒が1体なら使えない（理由: 味方がもう1体必要）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1' } });
    expect(techMoves(s, 0, 7)).toEqual([]);
    expect(techBlockReason(s, 0, 7)).toBe('味方の一般駒がもう1体必要');
  });
});

describe('08 突風', () => {
  it('味方一般駒の周囲8マスにいる敵一般駒を、上下左右の空きへ1マス', () => {
    const s = pos({ place: { ...KINGS, '1a': 'C3', '2a': 'D4', '2b': 'D5' } });
    // D4 の敵は C3 の斜め隣。D4 から上 D5(敵) 不可、右 E4、下 D3、左 C4
    expect(moveDests(s, 0, 8, '2a')).toEqual(['C4', 'D3', 'E4']);
    // D5 の敵は C3 の隣ではない
    expect(moveDests(s, 0, 8, '2b')).toEqual([]);
  });
  it('基準の味方が複数でも同じ結果は1つ', () => {
    const s = pos({ place: { ...KINGS, '1a': 'C3', '1b': 'E3', '2a': 'D4' } });
    const moves = techMoves(s, 0, 8);
    const keys = moves.map((m) => `${m.target}>${m.to}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(4);
  });
  it('敵王は動かせない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D4', '1a': 'C3' } });
    expect(techMoves(s, 0, 8)).toEqual([]);
  });
});

describe('09 鉤縄', () => {
  it('2〜3マス先の敵一般駒を味方の1マス先まで引く（斜め可）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'B2', '2a': 'B5', '2b': 'D4', '2c': 'E2' } });
    const ms = techMoves(s, 0, 9).map((m) => `${m.target}>${sqName(m.to!)}`).sort();
    expect(ms).toEqual(['2a>B3', '2b>C3', '2c>C2'].sort());
  });
  it('途中に別の駒がいればその奥は不可・隣の敵は対象外', () => {
    const s = pos({ place: { ...KINGS, '1a': 'B2', '2a': 'B3', '2b': 'B5', '1b': 'C3', '2c': 'E5', '2e': 'D2', '2f': 'E2' } });
    const ms = techMoves(s, 0, 9).filter((m) => m.piece === '1a').map((m) => m.target);
    // 上: B3 が隣で塞ぐ。右上: C3(味方) が塞ぐ。右: C2 空き→D2 の敵を C2 へ（E2は奥なので不可）
    expect(ms).toEqual(['2e']);
  });
  it('敵王は引けず、その奥も不可', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'B4', '1a': 'B2', '2a': 'B5' } });
    expect(techMoves(s, 0, 9)).toEqual([]);
  });
});

describe('10 潜入', () => {
  it('周囲8マスで隣り合う味方一般駒と敵一般駒を交換（撃破なし）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'D4', '2a': 'E5' }, cards: [card('both', 1), card(0, 10), card(1, 7)], dice: [[6, 1, 1, 1], [1, 1, 1, 1]] });
    const a = findAction(s, (x) => x.tech === 10)!;
    const n = act(s, a);
    expect(where(n, '1a')).toBe('E5');
    expect(where(n, '2a')).toBe('D4');
    expect(n.pieces.find((p) => p.id === '2a')!.hp).toBe(1);
  });
  it('離れた敵・敵王とは交換できない', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D5', '1a': 'D4', '2a': 'F6' } });
    expect(techMoves(s, 0, 10)).toEqual([]);
  });
});

describe('11 合流', () => {
  it('別の味方一般駒の上下左右の空きへ跳ぶ（斜め隣は不可）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1', '1b': 'D4', '2a': 'D5' } });
    expect(moveDests(s, 0, 11, '1a')).toEqual(['C4', 'D3', 'E4']);
    expect(moveDests(s, 0, 11, '1a')).not.toContain('C5');
  });
  it('目印は一般駒のみ（王は目印にならない）', () => {
    const s = pos({ place: { '1d': 'D1', '2d': 'D7', '1a': 'A7' } });
    expect(techMoves(s, 0, 11)).toEqual([]);
    expect(techBlockReason(s, 0, 11)).toBe('味方の一般駒がもう1体必要');
  });
});

describe('12 隊列', () => {
  it('縦横に隣り合う2体を同じ方向へ。相方の元のマスに入ってよい', () => {
    const s = pos({ place: { ...KINGS, '1b': 'B1', '1c': 'C1' }, cards: [card('both', 1), card(0, 12), card(1, 7)], dice: [[6, 1, 1, 1], [1, 1, 1, 1]] });
    const dirs = techMoves(s, 0, 12).map((m) => m.dir).sort();
    // 上・右(C1→D1は王で不可…B1→C1は可だがC1→D1が王) ・斜め右上・左上・左
    const right = techMoves(s, 0, 12).find((m) => m.dir === 1);
    expect(right).toBeUndefined();
    const left = techMoves(s, 0, 12).find((m) => m.dir === 3);
    expect(left).toBeDefined(); // C1→B1（相方の元マス）、B1→A1
    expect(dirs.length).toBe(4); // 上・左・右上・左上
    const a = findAction(s, (x) => x.tech === 12 && x.dir === 3)!;
    const n = act(s, a);
    expect(where(n, '1b')).toBe('A1');
    expect(where(n, '1c')).toBe('B1');
  });
  it('片方だけ動くことはない（片方が塞がれていれば不可）', () => {
    const s = pos({ place: { ...KINGS, '1b': 'B2', '1c': 'C2', '2a': 'C3' } });
    const up = techMoves(s, 0, 12).find((m) => m.dir === 0);
    expect(up).toBeUndefined();
  });
  it('斜めに隣り合う2体は選べない', () => {
    const s = pos({ place: { ...KINGS, '1b': 'B2', '1c': 'C3' } });
    expect(techMoves(s, 0, 12)).toEqual([]);
    expect(techBlockReason(s, 0, 12)).toBe('縦横に隣り合う味方の一般駒2体が必要');
  });
});

describe('技の共通規則', () => {
  it('王を移動・交換・押し引きする候補が一つもない', () => {
    const s = pos({
      place: { '1d': 'D4', '2d': 'E5', '1a': 'C3', '1b': 'D3', '2a': 'E4', '2b': 'F6' },
      cards: [card('both', 1), card(0, 8), card(1, 8)],
      records: [[10, 9], []],
      dice: [[6, 5, 6, 5], [1, 1, 1, 1]],
    });
    for (const a of legalActions(s).filter((x) => x.kind === 'tech')) {
      const pv = previewAction(s, 0, a);
      for (const m of pv.moved) expect(['1d', '2d']).not.toContain(m.id);
    }
  });
  it('対象のない技は候補に出ない（空打ち不可）', () => {
    const s = pos({ place: { ...KINGS, '1a': 'A1' }, cards: [card('both', 3), card(0, 7), card(1, 7)], dice: [[6, 5, 1, 1], [1, 1, 1, 1]] });
    // 鏡渡り: A1→G7 は空き → 可。交代: 1体のみ → 不可
    const techs = new Set(legalActions(s).filter((x) => x.kind === 'tech').map((x) => x.tech));
    expect(techs.has(3)).toBe(true);
    expect(techs.has(7)).toBe(false);
  });
});
