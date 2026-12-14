import { describe, expect, it } from 'vitest';
import {
  GAME_41057,
  LocalMatch,
  ScriptedDealer,
  applyEvent,
  currentSide,
  legalActions,
  parseSq,
  replay,
  resolveMove,
  sqName,
  stateHash,
  techName,
  type GameState,
} from '../../src/engine/index.ts';

function playRecord(upto = GAME_41057.moves.length): LocalMatch {
  const m = new LocalMatch('m41057', new ScriptedDealer(GAME_41057.deals));
  for (let i = 0; i < upto; i++) {
    const s = m.state;
    const a = resolveMove(s, GAME_41057.moves[i]);
    m.act(currentSide(s), a);
  }
  return m;
}

function positions(s: GameState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of s.pieces) if (p.sq >= 0) out[p.id] = sqName(p.sq);
  return out;
}
const recNames = (s: GameState, side: 0 | 1) => s.players[side].records.map((t) => (t ? techName(t) : null));

describe('対局 #41057 の再現', () => {
  it('27手で先手が勝つ', () => {
    const m = playRecord();
    const s = m.state;
    expect(s.phase).toBe('over');
    expect(s.result?.winner).toBe(0);
    expect(s.result?.reason).toBe('king');
    expect(s.result?.by).toBe('attack');
    expect(s.ply).toBe(27);
    expect(s.round).toBe(4);
  });

  it('各ラウンド終了時の記録が棋譜どおり', () => {
    expect(recNames(playRecord(8).state, 0)).toEqual(['隊列', '飛越']);
    expect(recNames(playRecord(8).state, 1)).toEqual(['飛越', null]);
    expect(recNames(playRecord(16).state, 0)).toEqual(['隊列', '飛越']);
    expect(recNames(playRecord(16).state, 1)).toEqual(['飛越', '潜入']);
    const r3 = playRecord(24).state;
    expect(recNames(r3, 0)).toEqual(['合流', '飛越']);
    expect(recNames(r3, 1)).toEqual(['飛越', '潜入']);
    const r4 = playRecord(26).state;
    expect(recNames(r4, 1)).toEqual(['鏡渡り', '潜入']);
  });

  it('第4ラウンド開始時の局面が棋譜の説明と一致する', () => {
    const s = playRecord(24).state;
    expect(s.round).toBe(4);
    expect(s.turn).toBe(0);
    expect(positions(s)).toEqual({ '1a': 'A1', '1b': 'C2', '1d': 'D1', '1e': 'E1', '1f': 'D4', '2b': 'B7', '2d': 'D5', '2g': 'G7' });
    expect(s.pieces.find((p) => p.id === '1d')!.hp).toBe(2);
    expect(s.pieces.find((p) => p.id === '2d')!.hp).toBe(1);
    expect(s.players[0].flipUsed).toBe(false);
    expect(s.players[1].flipUsed).toBe(false);
  });

  it('行動ログからの再生で各局面のハッシュが一致する', () => {
    const m = playRecord();
    const hashes: string[] = [];
    const s = replay('m41057', m.events, undefined, (st) => hashes.push(stateHash(st)));
    expect(hashes).toEqual(m.hashes);
    expect(stateHash(s)).toBe(stateHash(m.state));
    // イベントはJSONにしても同じ結果になる（保存・通信の往復）
    const roundTrip = JSON.parse(JSON.stringify(m.events));
    expect(stateHash(replay('m41057', roundTrip))).toBe(stateHash(m.state));
  });

  it('決着後は新しい配札や出目生成をしない', () => {
    const m = playRecord();
    const deals = m.events.filter((e) => e.e === 'deal');
    expect(deals.map((d) => (d.e === 'deal' ? d.round : 0))).toEqual([1, 2, 3, 4]);
    expect(() => applyEvent(m.state, GAME_41057.deals[3])).toThrow();
  });
});

describe('最終問題: 先手の合流直後', () => {
  const afterJoin = () => playRecord(25).state;

  it('後手は4を作れない（攻撃の候補がない）', () => {
    const s = afterJoin();
    expect(currentSide(s)).toBe(1);
    expect(s.players[1].dice.map((d) => d.face)).toEqual([1, 2, 6, 1]);
    expect(legalActions(s).some((a) => a.kind === 'attack' || a.kind === 'sanct')).toBe(false);
  });

  it('後手の合法な応手を盤上の各駒の位置だけで重複排除すると24種類', () => {
    const s = afterJoin();
    const all = legalActions(s);
    const keys = new Set<string>();
    for (const a of all) {
      const n = applyEvent(s, { e: 'act', side: 1, a });
      keys.add(JSON.stringify(positions(n)));
    }
    expect(keys.size).toBe(24);
    // 完全な状態（ダイス残数・記録・使用済みを含む）の数は、位置だけの数より多い
    const full = new Set(all.map((a) => stateHash(applyEvent(s, { e: 'act', side: 1, a }))));
    expect(full.size).toBeGreaterThan(24);
  });

  it('どの応手にも、先手に王を倒す手がある（答えをハードコードしない）', () => {
    const s = afterJoin();
    for (const a of legalActions(s)) {
      const n = applyEvent(s, { e: 'act', side: 1, a });
      expect(n.phase).toBe('play');
      expect(currentSide(n)).toBe(0);
      const wins = legalActions(n).filter((b) => applyEvent(n, { e: 'act', side: 0, a: b }).result?.winner === 0);
      expect(wins.length, `応手 ${JSON.stringify(a)} に対する勝ち手`).toBeGreaterThan(0);
    }
  });

  it('王がC4へ逃げるとC2の弓兵がちょうど2マス先を狙える', () => {
    const s = afterJoin();
    const flee = legalActions(s).find((a) => a.piece === '2d' && a.to === parseSq('C4'))!;
    const n = applyEvent(s, { e: 'act', side: 1, a: flee });
    const shots = legalActions(n).filter((b) => b.kind === 'attack' && b.target === '2d');
    expect(shots.some((b) => b.piece === '1b')).toBe(true);
  });

  it('実戦の応手（鏡渡り 弓B7→F1）の後、E4の術師で王を倒せる', () => {
    const m = playRecord(26);
    const s = m.state;
    const win = legalActions(s).filter((b) => b.kind === 'attack' && b.piece === '1e' && b.target === '2d');
    expect(win.length).toBeGreaterThan(0);
  });
});
