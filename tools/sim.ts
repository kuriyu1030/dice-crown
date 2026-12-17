/**
 * CPU同士の自動対戦（ルールとCPUの強さの確認用）。
 *   node tools/sim.ts --a standard --b advanced --games 400 [--depthA 4 --depthB 4] [--seed 名前] [--swap] [--json]
 * --swap を付けると先後を入れ替えた対局も同じ数だけ行い、A の得点率を出す。
 * つよい（advanced）は時間で打ち切るCPUなので、深さを指定しないときは深さ4に固定する。
 */
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { CPU_LEVELS, CPU_LEVEL_NAME, CPU_VERSION, type CpuLevel } from '../src/ai/cpu.ts';
import { RULES_VERSION } from '../src/engine/index.ts';
import { playGame, summarize, type GameStat, type Player } from './sim-core.ts';

interface Job {
  i: number;
  seed: string;
  players: [Player, Player];
}

if (!isMainThread) {
  parentPort!.on('message', (j: Job) => parentPort!.postMessage({ i: j.i, stat: playGame(j.seed, j.players) }));
} else {
  const { values } = parseArgs({
    options: {
      a: { type: 'string', default: 'standard' },
      b: { type: 'string', default: 'standard' },
      depthA: { type: 'string' },
      depthB: { type: 'string' },
      games: { type: 'string', default: '400' },
      seed: { type: 'string', default: 'v3' },
      swap: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
  });
  const player = (level: string, depth?: string): Player => {
    if (!CPU_LEVELS.includes(level as CpuLevel)) throw new Error(`CPUの強さは ${CPU_LEVELS.join(' / ')} から選んでください`);
    return { level: level as CpuLevel, depth: depth ? Number(depth) : level === 'advanced' ? 4 : undefined };
  };
  const A = player(values.a, values.depthA);
  const B = player(values.b, values.depthB);
  const n = Number(values.games);
  const jobs: Job[] = [];
  for (let i = 0; i < n; i++) jobs.push({ i, seed: `${values.seed}-${i}`, players: [A, B] });
  if (values.swap) for (let i = 0; i < n; i++) jobs.push({ i: n + i, seed: `${values.seed}-s${i}`, players: [B, A] });
  const t0 = performance.now();
  const stats: GameStat[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism() - 2) }, () => {
      return new Promise<void>((done, fail) => {
        const w = new Worker(fileURLToPath(import.meta.url));
        const give = () => {
          if (next < jobs.length) w.postMessage(jobs[next++]);
          else void w.terminate().then(() => done());
        };
        w.on('message', (m: { i: number; stat: GameStat }) => {
          stats[m.i] = m.stat;
          give();
        });
        w.on('error', fail);
        give();
      });
    }),
  );
  const sum = summarize(stats);
  const name = (p: Player) => CPU_LEVEL_NAME[p.level] + (p.depth ? `(深さ${p.depth})` : '');
  const aPoint = values.swap ? (stats.reduce((x, g, i) => x + (g.winner === null ? 0.5 : (g.winner === 0) === i < n ? 1 : 0), 0) / stats.length) * 100 : null;
  if (values.json) console.log(JSON.stringify({ rules: RULES_VERSION, cpu: CPU_VERSION, a: A, b: B, seed: values.seed, swap: values.swap, aPoint, ...sum }));
  else {
    console.log(`ルール ${RULES_VERSION} ／ CPU ${CPU_VERSION} ／ ${name(A)} 対 ${name(B)} ／ ${stats.length}局（${((performance.now() - t0) / 1000).toFixed(0)}秒）`);
    if (aPoint !== null) console.log(`  ${name(A)} の得点率 ${aPoint.toFixed(1)}%（先後を入れ替えて同数）`);
    console.log(`  先手の得点率 ${sum.firstPoint}% ／ 引き分け ${sum.draws}局 ／ 決着 ${JSON.stringify(sum.byReason)}`);
    console.log(`  手数 中央値 ${sum.ply.median}（10%点 ${sum.ply.p10}、90%点 ${sum.ply.p90}）／ 取った兵 ${sum.captures}体`);
    console.log(`  覚えた技 ${sum.stones}回（最初は${sum.firstLearn}手目）／ 覚えた技で指した手 ${sum.techMoves} ／ 両者が使った ${sum.bothUsedTech}% ／ 終局時に技の組が違う ${sum.differs}%`);
    console.log(`  兵の数で負けていた側の逆転 ${sum.comeback}%`);
    console.log(`  技: ${sum.techs.map((t) => `${t.name} 習得${t.learned} 使用${t.used} 覚えた側の勝率${t.winRate}%`).join(' ／ ')}`);
  }
}
