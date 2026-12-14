import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { DealEvent } from '../../src/engine/index.ts';
import { addGame, newAnalysis } from '../../tools/sim-analyze.ts';
import { runGame, verifyRecord, type SimSpec } from '../../tools/sim-core.ts';

const spec: SimSpec = { a: 'standard', b: 'beginner', seed: 5, swap: true, config: 'standard' };
const dir = mkdtempSync(join(tmpdir(), 'dc-sim-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('自動対戦', () => {
  it('同じ種なら同じ棋譜、番号が違えば別の対局', () => {
    const a = runGame(spec, 3);
    const b = runGame(spec, 3);
    expect(JSON.stringify(b.events)).toBe(JSON.stringify(a.events));
    expect(runGame(spec, 5).hash).not.toBe(a.hash);
  });

  it('先後交代では、同じ配札を CPU の向きだけ変えて指す', () => {
    const g0 = runGame(spec, 0);
    const g1 = runGame(spec, 1);
    expect(g0.cpu).toEqual(['standard', 'beginner']);
    expect(g1.cpu).toEqual(['beginner', 'standard']);
    expect(g1.dealSeed).toBe(g0.dealSeed);
    const deals = (r: typeof g0) => r.events.filter((e): e is DealEvent => e.e === 'deal');
    const n = Math.min(deals(g0).length, deals(g1).length);
    expect(deals(g1).slice(0, n)).toEqual(deals(g0).slice(0, n));
  });

  it('記録の検証: 再生と打ち直しが一致し、書き換えた記録は不一致になる', () => {
    const r = runGame(spec, 2);
    expect(verifyRecord(r)).toBeNull();
    const bad = structuredClone(r);
    const k = bad.events.findIndex((e) => e.e === 'deal');
    (bad.events[k] as DealEvent).dice[0][0] = (bad.events[k] as DealEvent).dice[0][0] === 6 ? 5 : 6;
    expect(verifyRecord(bad, false)).not.toBeNull();
  });

  it('集計: 勝敗の合計と得点の数が対局数に一致する', () => {
    const an = newAnalysis();
    for (let i = 0; i < 6; i++) addGame(an, runGame(spec, i));
    expect(an.games).toBe(6);
    expect(an.wins[0] + an.wins[1] + an.draws).toBe(6);
    expect(an.firstScores).toHaveLength(6);
    expect(an.aScoresAsFirst.length + an.aScoresAsSecond.length).toBe(6);
    expect(Object.values(an.reasons).reduce((a, b) => a + b, 0)).toBe(6);
  });

  it('コマンド: 中断後は未実施分から再開し、別条件の記録には追記しない', () => {
    const out = join(dir, 'x.jsonl');
    const run = (...args: string[]) => spawnSync(process.execPath, ['tools/sim.ts', ...args], { encoding: 'utf8' });
    expect(run('--a', 'standard', '--b', 'standard', '--games', '3', '--seed', '9', '--out', out).status).toBe(0);
    // 書き込み途中で止まった行をまねる
    writeFileSync(out, `${readFileSync(out, 'utf8')}{"i":99,"broken`);
    const again = run('--a', 'standard', '--b', 'standard', '--games', '5', '--seed', '9', '--out', out);
    expect(again.status).toBe(0);
    expect(again.stdout).toContain('済み 3局・残り 2局');
    const ids = readFileSync(out, 'utf8')
      .split('\n')
      .filter((l) => l.startsWith('{"i":') && l.endsWith('}'))
      .map((l) => (JSON.parse(l) as { i: number }).i);
    expect(ids.sort()).toEqual([0, 1, 2, 3, 4]);
    const other = run('--a', 'advanced', '--b', 'standard', '--games', '5', '--seed', '9', '--out', out);
    expect(other.status).not.toBe(0);
    expect(other.stderr).toContain('別の条件');
    expect(run('--verify', out).status).toBe(0);
  });
});
