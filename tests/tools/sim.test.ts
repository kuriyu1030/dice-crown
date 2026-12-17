import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { playGame, summarize } from '../../tools/sim-core.ts';

describe('自動対戦の道具', () => {
  it('同じ種なら同じ結果になり、集計は対局数と一致する', () => {
    const p = [{ level: 'beginner' }, { level: 'beginner' }] as const;
    const games = Array.from({ length: 8 }, (_, i) => playGame(`t${i}`, [...p]));
    expect(playGame('t3', [...p])).toEqual(games[3]);
    const s = summarize(games);
    expect(s.games).toBe(8);
    expect(Object.values(s.byReason).reduce((a, b) => a + b, 0)).toBe(8);
  });

  it('コマンドとして動く', () => {
    const r = spawnSync(process.execPath, ['tools/sim.ts', '--a', 'beginner', '--b', 'beginner', '--games', '10', '--json'], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ rules: '3.0.0', games: 10 });
  });
});
