/**
 * 自動対戦の記録（JSON Lines）を集計して Markdown で出す。
 *   node tools/sim-report.ts sim-out/std-std.jsonl [sim-out/std-std.1-of-4.jsonl ...] [--title 見出し] [--out FILE]
 * 同じ条件の分担ファイル（*.k-of-N.jsonl）は、元の名前を渡せば自動で集める。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { addGame, newAnalysis, report } from './sim-analyze.ts';
import { sameSpec, type SimRecord } from './sim-core.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { title: { type: 'string' }, out: { type: 'string' } },
});
if (!positionals.length) {
  console.error('使い方: node tools/sim-report.ts 記録.jsonl [...] [--title 見出し] [--out 出力.md]');
  process.exit(1);
}

/** 指定名と、その分担ファイルを集める */
function expand(file: string): string[] {
  const out: string[] = [];
  if (existsSync(file)) out.push(file);
  const dir = dirname(file);
  const stem = basename(file).replace(/\.jsonl$/, '');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) if (new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.\\d+-of-\\d+\\.jsonl$`).test(f)) out.push(join(dir, f));
  }
  return out;
}

const files = positionals.flatMap(expand);
if (!files.length) {
  console.error('記録が見つかりません');
  process.exit(1);
}
const byI = new Map<number, SimRecord>();
let spec: SimRecord['spec'] | null = null;
let command: string | undefined;
for (const f of files) {
  const metaFile = `${f}.meta.json`;
  if (existsSync(metaFile) && !command) command = (JSON.parse(readFileSync(metaFile, 'utf8')) as { command: string }).command.replace(/ --shard \S+/, '').replace(/\.\d+-of-\d+\.jsonl/, '.jsonl');
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r: SimRecord;
    try {
      r = JSON.parse(line) as SimRecord;
    } catch {
      continue;
    }
    if (spec && !sameSpec(spec, r.spec)) {
      console.error(`条件の違う記録が混ざっています: ${f}`);
      process.exit(1);
    }
    spec = r.spec;
    byI.set(r.i, r);
  }
}
const an = newAnalysis();
for (const r of [...byI.values()].sort((a, b) => a.i - b.i)) addGame(an, r);
const md = report(an, values.title ?? `${spec!.a} 対 ${spec!.b}（${spec!.config}）`, { spec: spec!, command });
if (values.out) writeFileSync(values.out, md);
console.log(md);
