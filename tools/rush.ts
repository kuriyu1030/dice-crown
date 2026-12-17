/**
 * 「王を玉座へ急がせるだけ」の作戦が通じないかを確かめる。
 *   node tools/rush.ts [--games 300]
 * 次に取られる手は避ける（画面の「！」と同じ情報だけを見る）。それ以外は何も考えず、王を玉座へ近づける。
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CPU_LEVEL_NAME, think, type CpuLevel } from '../src/ai/cpu.ts';
import { SeededRng, THRONE, applyEvent, createGame, dealStart, fileOf, kingOf, legalActions, outlook, randInt, rankOf, rollFor, type Action, type GameState, type Rng, type Side } from '../src/engine/index.ts';

const toThrone = (q: number) => Math.max(Math.abs(fileOf(q) - fileOf(THRONE)), Math.abs(rankOf(q) - rankOf(THRONE)));

function rush(s: GameState, rng: Rng): Action {
  const all = legalActions(s);
  const win = all.find((a) => outlook(s, a).wins);
  if (win) return win;
  const safe = all.filter((a) => {
    const o = outlook(s, a);
    return !o.kingExposed && !o.losesToThrone;
  });
  const pool = safe.length ? safe : all;
  const king = kingOf(s.turn);
  const go = pool.find((a) => a.piece === king && a.kind === 'move' && toThrone(a.to) < toThrone(s.sq[king]));
  if (go) return go;
  const men = pool.filter((a) => a.piece !== king);
  return men.length ? men[randInt(rng, men.length)] : pool[0];
}

/** 作戦の側の得点率（0〜1） */
export function rushScore(level: CpuLevel, side: Side, games: number, depth?: number): number {
  let score = 0;
  for (let g = 0; g < games; g++) {
    const rng = new SeededRng(`rush${g}`);
    const brain = new SeededRng(`b${g}`);
    let s = applyEvent(createGame('rush'), dealStart(rng));
    while (s.phase === 'play') {
      const a = s.turn === side ? rush(s, rng) : think(s, { level, depth, rng: brain }).action;
      s = applyEvent(s, rollFor(s, a, rng));
    }
    score += s.result!.winner === side ? 1 : s.result!.winner === null ? 0.5 : 0;
  }
  return score / games;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { games: { type: 'string', default: '300' } } });
  const games = Number(values.games);
  for (const [level, depth] of [['beginner', undefined], ['standard', undefined], ['advanced', 3]] as const) {
    const [a, b] = ([0, 1] as const).map((side) => (rushScore(level, side, games, depth) * 100).toFixed(1));
    console.log(`${CPU_LEVEL_NAME[level]}${depth ? `（深さ${depth}）` : ''}: 作戦の得点率 先手 ${a}%・後手 ${b}%（各${games}局）`);
  }
}
