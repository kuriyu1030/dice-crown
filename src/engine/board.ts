/**
 * 盤。先手から見て左から A〜G、手前から 1〜7。マス番号 = 段 * 7 + 列。
 * 画面で盤を回すのは表示側だけで、番号は変えない。
 */
import type { Sq } from './types.ts';

export const N = 7;
export const SQUARES = N * N;
export const FILES = 'ABCDEFG';

export function at(file: number, rank: number): Sq {
  return file >= 0 && file < N && rank >= 0 && rank < N ? rank * N + file : -1;
}
export function fileOf(q: Sq): number {
  return q % N;
}
export function rankOf(q: Sq): number {
  return (q - (q % N)) / N;
}
export function sqName(q: Sq): string {
  return FILES[fileOf(q)] + String(rankOf(q) + 1);
}
export function parseSq(name: string): Sq {
  const m = /^([A-G])([1-7])$/.exec(name.trim().toUpperCase());
  if (!m) throw new Error(`マスの書き方が正しくありません: ${name}`);
  return at(FILES.indexOf(m[1]), Number(m[2]) - 1);
}
/** 盤の中心で180度回した位置 */
export function mirror(q: Sq): Sq {
  return SQUARES - 1 - q;
}
/** 2マスの間の歩数（斜めも1歩） */
export function steps(a: Sq, b: Sq): number {
  return Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
}

/** 中央の玉座 D4 */
export const THRONE: Sq = at(3, 3);
/** 技石が現れるマス（左右の端と、それぞれの陣の手前） */
export const STONE_SPOTS: readonly Sq[] = [at(0, 3), at(6, 3), at(1, 2), at(5, 4)];
/** 対局の始めに石を置くマス */
export const START_SPOTS: readonly Sq[] = [STONE_SPOTS[0], STONE_SPOTS[1]];

/** 8方向。0..3 が縦横、4..7 が斜め */
const DIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
];
const LEAPS: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
/** STEP[マス][方向] = となりのマス（盤の外は -1） */
export const STEP: readonly (readonly Sq[])[] = Array.from({ length: SQUARES }, (_, q) => DIRS.map(([f, r]) => at(fileOf(q) + f, rankOf(q) + r)));
/** LEAP[マス] = 桂馬跳びで届くマス */
export const LEAP: readonly (readonly Sq[])[] = Array.from({ length: SQUARES }, (_, q) => LEAPS.map(([f, r]) => at(fileOf(q) + f, rankOf(q) + r)).filter((x) => x >= 0));

/** 自分の陣（いちばん手前の段） */
export const HOME: readonly [readonly Sq[], readonly Sq[]] = [
  Array.from({ length: N }, (_, f) => at(f, 0)),
  Array.from({ length: N }, (_, f) => at(f, N - 1)),
];
