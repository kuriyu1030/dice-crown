/**
 * 自動対戦の条件一式を順に実行して、まとめの Markdown を作る（端末内のみ）。
 *   node tools/sim-suite.ts [--jobs 8] [--only 名前,名前] [--out sim-out/suite.md]
 * 各条件は tools/sim.ts の記録を使うので、中断しても同じコマンドで続きから再開できる。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { addGame, newAnalysis, report } from './sim-analyze.ts';
import type { SimRecord } from './sim-core.ts';

interface Cond {
  name: string;
  title: string;
  args: string[];
}

/** 指示書12章: 標準同士2,000局 → 強さ違い・性格違い（先後交代）→ 比較用ルール（同じ種で1条件ずつ） */
export const SUITE: Cond[] = [
  { name: 'std-std', title: '標準 対 標準', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1'] },
  { name: 'adv-std', title: '上級 対 標準（先後交代）', args: ['--a', 'advanced', '--b', 'standard', '--swap', '--games', '2000', '--seed', '2'] },
  { name: 'std-beg', title: '標準 対 入門（先後交代）', args: ['--a', 'standard', '--b', 'beginner', '--swap', '--games', '2000', '--seed', '3'] },
  { name: 'adv-beg', title: '上級 対 入門（先後交代）', args: ['--a', 'advanced', '--b', 'beginner', '--swap', '--games', '1000', '--seed', '4'] },
  { name: 'adv-adv', title: '上級 対 上級', args: ['--a', 'advanced', '--b', 'advanced', '--games', '1000', '--seed', '11'] },
  { name: 'center-std', title: '中央狙い 対 標準（先後交代）', args: ['--a', 'center', '--b', 'standard', '--swap', '--games', '2000', '--seed', '5'] },
  { name: 'chase-std', title: '王を追う 対 標準（先後交代）', args: ['--a', 'chase', '--b', 'standard', '--swap', '--games', '2000', '--seed', '6'] },
  { name: 'guard-std', title: '守備優先 対 標準（先後交代）', args: ['--a', 'guard', '--b', 'standard', '--swap', '--games', '2000', '--seed', '7'] },
  { name: 'center-chase', title: '中央狙い 対 王を追う（先後交代）', args: ['--a', 'center', '--b', 'chase', '--swap', '--games', '1000', '--seed', '8'] },
  { name: 'chase-guard', title: '王を追う 対 守備優先（先後交代）', args: ['--a', 'chase', '--b', 'guard', '--swap', '--games', '1000', '--seed', '9'] },
  { name: 'guard-center', title: '守備優先 対 中央狙い（先後交代）', args: ['--a', 'guard', '--b', 'center', '--swap', '--games', '1000', '--seed', '10'] },
  { name: 'flat-flat', title: '技の価値を一律にしたCPU同士（標準同士と同じ種）', args: ['--a', 'flat', '--b', 'flat', '--games', '2000', '--seed', '1'] },
  { name: 'x-slots1', title: '比較用: 記録1枠（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'slots1'] },
  { name: 'x-slots3', title: '比較用: 記録3枠（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'slots3'] },
  { name: 'x-twoCommon', title: '比較用: 場札をすべて共通（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'twoCommon'] },
  { name: 'x-twoPersonal', title: '比較用: 場札をすべて個別（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'twoPersonal'] },
  { name: 'x-rolledFirst', title: '比較用: 第1ラウンドも出目を振る（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'rolledFirst'] },
  { name: 'x-alternate', title: '比較用: 偶数ラウンドは後手から（標準同士・同じ種）', args: ['--a', 'standard', '--b', 'standard', '--games', '2000', '--seed', '1', '--config', 'alternate'] },
  { name: 'x-adv-alternate', title: '比較用: 偶数ラウンドは後手から（上級同士・上級同士と同じ種）', args: ['--a', 'advanced', '--b', 'advanced', '--games', '1000', '--seed', '11', '--config', 'alternate'] },
];

function partFiles(file: string): string[] {
  const dir = dirname(file);
  const stem = basename(file).replace(/\.jsonl$/, '');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f === `${stem}.jsonl` || (f.startsWith(`${stem}.`) && /\.\d+-of-\d+\.jsonl$/.test(f)))
    .map((f) => join(dir, f));
}

function load(file: string): SimRecord[] {
  const byI = new Map<number, SimRecord>();
  for (const f of partFiles(file)) {
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as SimRecord;
        byI.set(r.i, r);
      } catch {
        // 書き込み途中の行
      }
    }
  }
  return [...byI.values()].sort((a, b) => a.i - b.i);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { values } = parseArgs({
    options: { jobs: { type: 'string', default: '8' }, only: { type: 'string' }, out: { type: 'string', default: 'sim-out/suite.md' }, dir: { type: 'string', default: 'sim-out' } },
  });
  const only = values.only ? new Set(values.only.split(',')) : null;
  const sim = join(dirname(fileURLToPath(import.meta.url)), 'sim.ts');
  const parts: string[] = [`# 自動対戦のまとめ（${new Date().toLocaleDateString('sv-SE')}）`, ''];
  for (const c of SUITE) {
    if (only && !only.has(c.name)) continue;
    const out = join(values.dir, `${c.name}.jsonl`);
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [sim, ...c.args, '--jobs', values.jobs, '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (r.status !== 0) {
      console.error(`${c.name}: 失敗（終了コード ${r.status}）`);
      process.exit(1);
    }
    const recs = load(out);
    const an = newAnalysis();
    for (const rec of recs) addGame(an, rec);
    const cmd = `node tools/sim.ts ${c.args.join(' ')} --jobs ${values.jobs} --out ${out}`;
    parts.push(report(an, `${c.title}（${recs.length}局）`, { spec: recs[0].spec, command: cmd }));
    console.log(`${c.name}: ${recs.length}局（${((Date.now() - t0) / 1000).toFixed(0)}秒）`);
    writeFileSync(values.out, parts.join('\n'));
  }
  console.log(`まとめ: ${values.out}`);
}
