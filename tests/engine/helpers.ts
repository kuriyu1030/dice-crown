import { SeededRng, STONE_TECHS, applyEvent, createGame, dealStart, parseSq, randInt, rollFor, type Action, type GameState, type Hand, type Side, type TechId } from '../../src/engine/index.ts';

/** 駒を自由に置いた局面を作る。例: { king: 'D1', men: ['B3'] } */
export function setup(opt: {
  a?: { king?: string; men?: string[]; techs?: [TechId, TechId, TechId]; dice?: Hand['dice'] };
  b?: { king?: string; men?: string[]; techs?: [TechId, TechId, TechId]; dice?: Hand['dice'] };
  turn?: Side;
  stones?: [string, TechId][];
  ply?: number;
}): GameState {
  const s = createGame('test');
  s.phase = 'play';
  s.version = 1;
  s.turn = opt.turn ?? 0;
  s.ply = opt.ply ?? 10;
  s.sq = s.sq.map(() => -1);
  ([opt.a ?? {}, opt.b ?? {}] as const).forEach((p, side) => {
    s.sq[side * 5] = parseSq(p.king ?? (side === 0 ? 'D1' : 'D7'));
    (p.men ?? []).forEach((m, i) => (s.sq[side * 5 + 1 + i] = parseSq(m)));
    s.hands[side] = { techs: p.techs ?? [1, 2, 3], dice: p.dice ?? [0, 1, 2] };
  });
  s.stones = (opt.stones ?? []).map(([q, tech]) => ({ sq: parseSq(q), tech }));
  return s;
}

export function start(seed: number | string): { s: GameState; rng: SeededRng } {
  const rng = new SeededRng(seed);
  return { s: applyEvent(createGame(`g${seed}`), dealStart(rng)), rng };
}

export function act(s: GameState, a: Action, rng: SeededRng): GameState {
  return applyEvent(s, rollFor(s, a, rng));
}

export const any = <T>(rng: SeededRng, xs: readonly T[]): T => xs[randInt(rng, xs.length)];
export const ALL_TECHS: TechId[] = [1, 2, 3, ...STONE_TECHS];
