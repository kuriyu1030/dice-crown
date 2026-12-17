/**
 * 駒の動き。画面・CPU・サーバーが同じ関数を使う。
 * 速さのため、1つの動きを整数で表す: (種類 << 10) | (マス << 4) | 駒番号。
 */
import { LEAP, STEP } from './board.ts';
import { BOW, DIAG, LEAP_T, LINE, RUSH, SHADE, SLASH } from './techs.ts';
import type { ActionKind, PieceId, Side, Sq, TechId } from './types.ts';

export const PIECES = 10;
export const PER_SIDE = 5;

export function sideOf(p: PieceId): Side {
  return p < PER_SIDE ? 0 : 1;
}
export function isKing(p: PieceId): boolean {
  return p % PER_SIDE === 0;
}
export function kingOf(side: Side): PieceId {
  return side * PER_SIDE;
}

export const MOVE = 0;
export const SHOOT = 1;
export const KINDS: readonly ActionKind[] = ['move', 'shoot'];

export type Code = number;
export const codeOf = (kind: number, to: Sq, piece: PieceId): Code => (kind << 10) | (to << 4) | piece;
export const codePiece = (c: Code): PieceId => c & 15;
export const codeTo = (c: Code): Sq => (c >> 4) & 63;
export const codeKind = (c: Code): number => c >> 10;

/** 縦横だけ・斜めだけ・8方向 */
const ORTHO = [0, 4] as const;
const DIAGONAL = [4, 8] as const;
const ALL = [0, 8] as const;

/**
 * side がその技で指せる動きを out に足す。
 * board: マス → 駒番号（空きは -1）、sq: 駒番号 → マス（取られた駒は -1）。
 * 約束: 王はどの技でも1マスだけ。味方のいるマスには入れない。敵のいるマスに入ると取る。
 */
export function genMoves(board: ArrayLike<number>, sq: ArrayLike<number>, side: Side, tech: TechId, out: Code[]): void {
  const lo = side * PER_SIDE;
  const hi = lo + PER_SIDE;
  const own = (q: Sq) => board[q] >= lo && board[q] < hi;
  for (let p = lo; p < hi; p++) {
    const from = sq[p];
    if (from < 0) continue;
    const ride = ([d0, d1]: readonly [number, number], max: number) => {
      for (let d = d0; d < d1; d++) {
        let q = from;
        for (let k = 0; k < max; k++) {
          q = STEP[q][d];
          if (q < 0 || own(q)) break;
          out.push(codeOf(MOVE, q, p));
          if (board[q] >= 0) break;
        }
      }
    };
    if (p === lo) {
      ride(ALL, 1);
      continue;
    }
    switch (tech) {
      case LINE:
        ride(ORTHO, 2);
        break;
      case DIAG:
        ride(DIAGONAL, 2);
        break;
      case LEAP_T:
        for (const q of LEAP[from]) if (!own(q)) out.push(codeOf(MOVE, q, p));
        break;
      case RUSH:
        ride(ORTHO, 3);
        break;
      case SLASH:
        ride(DIAGONAL, 6);
        break;
      case BOW:
        ride(ALL, 1);
        for (let d = 0; d < 8; d++) {
          const mid = STEP[from][d];
          const q = mid < 0 ? -1 : STEP[mid][d];
          if (q >= 0 && board[q] >= 0 && !own(q)) out.push(codeOf(SHOOT, q, p));
        }
        break;
      case SHADE: {
        ride(ALL, 1);
        // 1マス歩く先と重なるマスは二重に数えない
        let seenLo = 0;
        let seenHi = 0;
        const mark = (q: Sq): boolean => {
          if (q < 25) {
            if (seenLo & (1 << q)) return false;
            seenLo |= 1 << q;
          } else {
            if (seenHi & (1 << (q - 25))) return false;
            seenHi |= 1 << (q - 25);
          }
          return true;
        };
        mark(from);
        for (const q of STEP[from]) if (q >= 0) mark(q);
        for (let a = lo; a < hi; a++) {
          if (a === p || sq[a] < 0) continue;
          for (const q of STEP[sq[a]]) if (q >= 0 && !own(q) && mark(q)) out.push(codeOf(MOVE, q, p));
        }
        break;
      }
      default:
        ride(ALL, 1);
    }
  }
}

/** 駒の位置から盤（マス → 駒番号）を作る */
export function boardOf(sq: ArrayLike<number>): Int8Array {
  const b = new Int8Array(49).fill(-1);
  for (let p = 0; p < sq.length; p++) if (sq[p] >= 0) b[sq[p]] = p;
  return b;
}
