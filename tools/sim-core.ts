/** 自動対戦の1局と集計。結果は種だけで決まる（つよいCPUも深さ固定で読むので、実行する端末の速さに左右されない） */
import { think, type CpuLevel } from '../src/ai/cpu.ts';
import { SeededRng, TECHS, applyEvent, createGame, dealStart, learnSlot, rollFor, soldiers, type EndReason, type Side, type TechId } from '../src/engine/index.ts';

export interface Player {
  level: CpuLevel;
  depth?: number;
}
export interface GameStat {
  winner: Side | null;
  reason: EndReason;
  ply: number;
  /** 覚えた技（側, 手数） */
  learned: { side: Side; tech: TechId; ply: number }[];
  /** 使った技の回数 */
  used: Partial<Record<TechId, number>>;
  usedBy: [number, number];
  captures: number;
  branching: number;
  /** 勝った側が、途中で兵の数で負けていたときの最大の差 */
  behind: number;
  /** 終局時に両者の技の組が違うか */
  differs: boolean;
}

export function playGame(seed: string, players: [Player, Player]): GameStat {
  const rng = new SeededRng(`${seed}/deal`);
  const brain = [new SeededRng(`${seed}/a`), new SeededRng(`${seed}/b`)];
  let s = applyEvent(createGame(seed), dealStart(rng));
  const st: GameStat = { winner: null, reason: 'limit', ply: 0, learned: [], used: {}, usedBy: [0, 0], captures: 0, branching: 0, behind: 0, differs: false };
  const behind = [0, 0];
  while (s.phase === 'play') {
    const side = s.turn;
    const { level, depth } = players[side];
    const { action } = think(s, { level, depth, rng: brain[side] });
    const tech = s.hands[side].techs[action.slot];
    st.used[tech] = (st.used[tech] ?? 0) + 1;
    if (tech > 3) st.usedBy[side]++;
    const before = soldiers(s, (1 - side) as Side);
    if (learnSlot(action) !== null) st.learned.push({ side, tech: s.stones.find((x) => x.sq === action.to)!.tech, ply: s.ply + 1 });
    s = applyEvent(s, rollFor(s, action, rng));
    if (soldiers(s, (1 - side) as Side) < before) st.captures++;
    const d = soldiers(s, 0) - soldiers(s, 1);
    behind[0] = Math.max(behind[0], -d);
    behind[1] = Math.max(behind[1], d);
  }
  st.winner = s.result!.winner;
  st.reason = s.result!.reason;
  st.ply = s.ply;
  st.behind = st.winner === null ? 0 : behind[st.winner];
  st.differs = [...s.hands[0].techs].sort().join() !== [...s.hands[1].techs].sort().join();
  return st;
}

export interface Summary {
  games: number;
  firstPoint: number;
  draws: number;
  byReason: Partial<Record<EndReason, number>>;
  ply: { p10: number; median: number; p90: number; mean: number };
  stones: number;
  techMoves: number;
  bothUsedTech: number;
  differs: number;
  firstLearn: number;
  captures: number;
  comeback: number;
  techs: { tech: TechId; name: string; learned: number; winRate: number; used: number }[];
}

export function summarize(games: readonly GameStat[]): Summary {
  const n = games.length;
  const pct = (k: number, of = n) => Math.round((k / Math.max(1, of)) * 1000) / 10;
  const mean = (f: (g: GameStat) => number) => Math.round((games.reduce((a, g) => a + f(g), 0) / n) * 10) / 10;
  const ply = games.map((g) => g.ply).sort((a, b) => a - b);
  const q = (p: number) => ply[Math.floor(p * (n - 1))];
  const byReason: Summary['byReason'] = {};
  for (const g of games) byReason[g.reason] = (byReason[g.reason] ?? 0) + 1;
  const firsts = games.flatMap((g) => (g.learned.length ? [g.learned[0].ply] : []));
  return {
    games: n,
    firstPoint: pct(games.reduce((a, g) => a + (g.winner === 0 ? 1 : g.winner === null ? 0.5 : 0), 0)),
    draws: games.filter((g) => g.winner === null).length,
    byReason,
    ply: { p10: q(0.1), median: q(0.5), p90: q(0.9), mean: mean((g) => g.ply) },
    stones: mean((g) => g.learned.length),
    techMoves: mean((g) => g.usedBy[0] + g.usedBy[1]),
    bothUsedTech: pct(games.filter((g) => g.usedBy[0] > 0 && g.usedBy[1] > 0).length),
    differs: pct(games.filter((g) => g.differs).length),
    firstLearn: Math.round((firsts.reduce((a, b) => a + b, 0) / Math.max(1, firsts.length)) * 10) / 10,
    captures: mean((g) => g.captures),
    comeback: pct(games.filter((g) => g.behind > 0).length),
    techs: ([4, 5, 6, 7, 8] as TechId[]).map((tech) => {
      let held = 0;
      let won = 0;
      let learned = 0;
      let used = 0;
      for (const g of games) {
        used += g.used[tech] ?? 0;
        learned += g.learned.filter((x) => x.tech === tech).length;
        if (g.winner === null) continue;
        for (const side of [0, 1] as Side[]) {
          if (!g.learned.some((x) => x.side === side && x.tech === tech)) continue;
          held++;
          if (g.winner === side) won++;
        }
      }
      return { tech, name: TECHS[tech].name, learned, winRate: pct(won, held), used };
    }),
  };
}
