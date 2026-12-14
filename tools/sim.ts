/**
 * 自動対戦（画面なし）。記録は JSON Lines で1局1行。中断しても同じコマンドで未実施分から再開する。
 *   node tools/sim.ts --a standard --b standard --games 2000 --seed 1 --out sim-out/std-std.jsonl
 * 使い方の一覧は --help。
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CPU_KINDS, CPU_VERSION } from '../src/ai/cpu.ts';
import { RULES_VERSION, applyEvent, createGame, describeEvent } from '../src/engine/index.ts';
import { SIM_CONFIGS, isCpuKind, runGame, sameSpec, verifyRecord, type SimRecord, type SimSpec } from './sim-core.ts';

const HELP = `自動対戦（画面なし・端末内のみ）
  node tools/sim.ts --a standard --b standard --games 2000 --seed 1 --out sim-out/std-std.jsonl

  --a, --b         CPUの種類: ${CPU_KINDS.join(' | ')}（--swap なしなら a が先手）
  --swap           偶数番は a が先手、奇数番は先後を入れ替える（同じ配札を両方の向きで指す）
  --games N        対局数（既定 2000）。中断後は同じコマンドで未実施分から再開する
  --seed S         乱数の種（既定 1）
  --config C       ${Object.keys(SIM_CONFIGS).join(' | ')}（standard 以外は比較実験用）
  --jobs J         J個のプロセスで分担する（記録は OUT.0-of-J.jsonl … に分かれる）
  --shard k/J      i % J == k の対局だけを行う（--jobs が内部で使う）
  --max-seconds T  T秒を過ぎたら、その局が終わったところで止める
  --out FILE       記録の出力先（JSON Lines）
  --verify FILE    記録を再生し、同じ種から打ち直して一致を確かめる（--game i で1局だけ、--quick で再生のみ）
  --show FILE --game i   1局の棋譜を表示する`;

const { values } = parseArgs({
  options: {
    a: { type: 'string', default: 'standard' },
    b: { type: 'string', default: 'standard' },
    swap: { type: 'boolean', default: false },
    games: { type: 'string', default: '2000' },
    seed: { type: 'string', default: '1' },
    config: { type: 'string', default: 'standard' },
    jobs: { type: 'string' },
    shard: { type: 'string' },
    'max-seconds': { type: 'string' },
    out: { type: 'string' },
    verify: { type: 'string' },
    show: { type: 'string' },
    game: { type: 'string' },
    quick: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function readRecords(file: string): SimRecord[] {
  if (!existsSync(file)) fail(`記録がありません: ${file}`);
  const out: SimRecord[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as SimRecord);
    } catch {
      // 書き込み途中で止まった行は数えない
    }
  }
  return out;
}

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

if (values.verify) {
  const recs = readRecords(values.verify).filter((r) => values.game === undefined || r.i === Number(values.game));
  let bad = 0;
  for (const r of recs) {
    const err = verifyRecord(r, !values.quick);
    if (err) {
      bad++;
      console.log(`#${r.i} ${r.matchId}: ${err}`);
    }
  }
  console.log(`検証 ${recs.length}局: 一致 ${recs.length - bad}・不一致 ${bad}${values.quick ? '（再生のみ）' : '（再生と打ち直し）'}`);
  process.exit(bad ? 1 : 0);
}

if (values.show) {
  const r = readRecords(values.show).find((x) => x.i === Number(values.game));
  if (!r) fail('その対局番号の記録がありません（--game i を指定）');
  console.log(`対局 #${r.i} ${r.matchId}  ルール ${r.rules}  設定 ${r.spec.config}  先手 ${r.cpu[0]} / 後手 ${r.cpu[1]}`);
  console.log(`配札の種 ${r.dealSeed}  CPUの種 ${r.cpuSeeds.join(', ')}  初期配置 ${r.setup}`);
  let ply = 0;
  let s = createGame(r.matchId, SIM_CONFIGS[r.spec.config]);
  for (const ev of r.events) {
    const line = describeEvent(s, ev);
    if (ev.e === 'act' || ev.e === 'forfeit') ply++;
    console.log(ev.e === 'deal' ? `\n${line}` : `${String(ply).padStart(3)}  ${line}`);
    s = applyEvent(s, ev);
  }
  console.log(`\n結果: ${JSON.stringify(r.result)}`);
  process.exit(0);
}

if (!values.out) fail(`--out が必要です\n\n${HELP}`);
if (!isCpuKind(values.a) || !isCpuKind(values.b)) fail(`CPUの種類は ${CPU_KINDS.join(' | ')}`);
if (!SIM_CONFIGS[values.config]) fail(`設定は ${Object.keys(SIM_CONFIGS).join(' | ')}`);
const spec: SimSpec = { a: values.a, b: values.b, seed: Number(values.seed), swap: values.swap, config: values.config };
const total = Number(values.games);
if (!Number.isInteger(total) || total <= 0) fail('--games は正の整数');
const out = values.out;

// 分担して並列に走らせる
if (values.jobs) {
  const jobs = Number(values.jobs);
  const self = fileURLToPath(import.meta.url);
  const pass = process.argv.slice(2).filter((x, i, arr) => x !== '--jobs' && arr[i - 1] !== '--jobs' && !x.startsWith('--jobs=') && x !== '--out' && arr[i - 1] !== '--out' && !x.startsWith('--out='));
  const t0 = Date.now();
  const codes = await Promise.all(
    Array.from({ length: jobs }, (_, k) => {
      const child = spawn(process.execPath, [self, ...pass, '--shard', `${k}/${jobs}`, '--out', `${out.replace(/\.jsonl$/, '')}.${k}-of-${jobs}.jsonl`], { stdio: ['ignore', 'inherit', 'inherit'] });
      return new Promise<number>((resolve) => child.on('exit', (c) => resolve(c ?? 1)));
    }),
  );
  console.log(`全プロセス終了（${((Date.now() - t0) / 1000).toFixed(1)}秒）。終了コード ${codes.join(',')}`);
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}

let shardK = 0;
let shardN = 1;
if (values.shard) {
  const m = /^(\d+)\/(\d+)$/.exec(values.shard);
  if (!m) fail('--shard は k/N の形');
  shardK = Number(m[1]);
  shardN = Number(m[2]);
}

// 条件の記録（別条件の記録に追記しない）
mkdirSync(dirname(out), { recursive: true });
const metaFile = `${out}.meta.json`;
const meta = { spec, rules: RULES_VERSION, cpuVersion: CPU_VERSION, shard: `${shardK}/${shardN}`, command: `node tools/sim.ts ${process.argv.slice(2).join(' ')}` };
if (existsSync(metaFile)) {
  const old = JSON.parse(readFileSync(metaFile, 'utf8')) as typeof meta;
  if (!sameSpec(old.spec, spec) || old.rules !== RULES_VERSION || old.cpuVersion !== CPU_VERSION || old.shard !== meta.shard)
    fail(`${out} は別の条件（ルール版・CPUの版・分担を含む）の記録です（${metaFile}）。出力先を変えてください。`);
} else {
  writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
}

// 再開: すでにある対局番号は飛ばす
const done = new Set<number>();
if (existsSync(out)) {
  const text = readFileSync(out, 'utf8');
  for (const r of readRecords(out)) done.add(r.i);
  if (text.length > 0 && !text.endsWith('\n')) appendFileSync(out, '\n');
}
const todo: number[] = [];
for (let i = 0; i < total; i++) if (i % shardN === shardK && !done.has(i)) todo.push(i);
const mine = Math.ceil((total - shardK) / shardN);
const label = shardN > 1 ? `[${shardK}/${shardN}] ` : '';
console.log(`${label}${spec.a} 対 ${spec.b}${spec.swap ? '（先後交代）' : ''} 設定 ${spec.config} 種 ${spec.seed}: 担当 ${mine}局・済み ${mine - todo.length}局・残り ${todo.length}局`);

const limitMs = values['max-seconds'] ? Number(values['max-seconds']) * 1000 : Number.POSITIVE_INFINITY;
const t0 = Date.now();
let lastLog = t0;
let n = 0;
const tally = [0, 0, 0];
for (const i of todo) {
  if (Date.now() - t0 > limitMs) {
    console.log(`${label}時間切れで中断: 今回 ${n}局、残り ${todo.length - n}局。同じコマンドで再開できます。`);
    process.exit(0);
  }
  const rec = runGame(spec, i);
  appendFileSync(out, `${JSON.stringify(rec)}\n`);
  n++;
  tally[rec.result.winner === null ? 2 : rec.result.winner]++;
  if (Date.now() - lastLog > 10000 || n === todo.length) {
    lastLog = Date.now();
    console.log(`${label}${mine - todo.length + n}/${mine}  今回の先手勝 ${tally[0]}・後手勝 ${tally[1]}・引分 ${tally[2]}（${((Date.now() - t0) / 1000).toFixed(0)}秒）`);
  }
}
console.log(`${label}完了: ${out}`);
