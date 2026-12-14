/**
 * 盤座標。先手から見て左からA〜G（file 0..6）、下から1〜7（rank 0..6）。
 * マス番号 sq = rank * 7 + file。表示の回転は描画側で行い、座標そのものは変えない。
 */
export const N = 7;
export const SQUARES = N * N;
export type Sq = number;

export const FILES = 'ABCDEFG';

export function sq(file: number, rank: number): Sq {
  return rank * N + file;
}
export function fileOf(s: Sq): number {
  return s % N;
}
export function rankOf(s: Sq): number {
  return (s - (s % N)) / N;
}
export function inBoard(file: number, rank: number): boolean {
  return file >= 0 && file < N && rank >= 0 && rank < N;
}
export function sqName(s: Sq): string {
  return FILES[fileOf(s)] + String(rankOf(s) + 1);
}
export function parseSq(name: string): Sq {
  const m = /^([A-G])([1-7])$/.exec(name.trim().toUpperCase());
  if (!m) throw new Error(`座標の形式が不正です: ${name}`);
  return sq(FILES.indexOf(m[1]), Number(m[2]) - 1);
}
/** マスを相対移動する。盤外なら -1。 */
export function offset(s: Sq, df: number, dr: number): Sq {
  const f = fileOf(s) + df;
  const r = rankOf(s) + dr;
  return inBoard(f, r) ? sq(f, r) : -1;
}

/** 聖域 D4 */
export const D4: Sq = sq(3, 3);
/** D4の上下左右（封鎖マス）: C4, E4, D3, D5 */
export const SANCTUARY_GUARDS: readonly Sq[] = [sq(2, 3), sq(4, 3), sq(3, 2), sq(3, 4)];

/** 8方向。index 0..3 が上下左右、4..7 が斜め。[df, dr] */
export const DIRS8: readonly (readonly [number, number])[] = [
  [0, 1], // 上（7段の方向）
  [1, 0], // 右（G列の方向）
  [0, -1], // 下
  [-1, 0], // 左
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
];
export const ORTHO_DIRS = DIRS8.slice(0, 4);
export const DIAG_DIRS = DIRS8.slice(4, 8);
export const KNIGHT: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

/** 点対称（D4中心に180度）の位置。A1(0) ↔ G7(48)。 */
export function mirror(s: Sq): Sq {
  return SQUARES - 1 - s;
}

/** 2マスの差分 */
export function delta(a: Sq, b: Sq): [number, number] {
  return [fileOf(b) - fileOf(a), rankOf(b) - rankOf(a)];
}
export function chebyshev(a: Sq, b: Sq): number {
  const [df, dr] = delta(a, b);
  return Math.max(Math.abs(df), Math.abs(dr));
}
export function isOrthoAdjacent(a: Sq, b: Sq): boolean {
  const [df, dr] = delta(a, b);
  return Math.abs(df) + Math.abs(dr) === 1;
}
export function isAdjacent8(a: Sq, b: Sq): boolean {
  return a !== b && chebyshev(a, b) === 1;
}
