/**
 * 読み用の局面。指す・戻すを同じ配列の書き換えで行い、速く読めるようにする。
 * 駒の動きはエンジンと同じ genMoves を使う。
 * 振り直したダイスの行き先と新しく現れる技石は誰にも分からないので、「まだ無い」ものとして扱う（乱数はのぞかない）。
 */
import { SQUARES, THRONE } from '../engine/board.ts';
import type { GameState } from '../engine/types.ts';
import { PER_SIDE, PIECES, SHOOT, genMoves, type Code } from '../engine/moves.ts';
import type { TechId } from '../engine/types.ts';

/** 読み用の手: 動き（下位12ビット）| 枠 << 12 | (入れ替える枠 + 1) << 14。石を取らない・石がないときは 0 */
export type Ply = number;
export const plyCode = (m: Ply): Code => m & 0xfff;
export const plySlot = (m: Ply): number => (m >> 12) & 3;
export const plyTake = (m: Ply): number => ((m >> 14) & 3) - 1;

const UNKNOWN = -1;

interface Undo {
  from: number;
  captured: number;
  stone: number;
  oldTech: number;
  die: number;
  winner: number;
}

export class Position {
  sq = new Int8Array(PIECES);
  board = new Int8Array(SQUARES).fill(-1);
  stones = new Uint8Array(SQUARES);
  /** [先手の3枠, 後手の3枠] */
  techs = new Uint8Array(6);
  /** [先手の3個, 後手の3個]。行き先の分からないダイスは -1 */
  dice = new Int8Array(6).fill(UNKNOWN);
  turn: 0 | 1 = 0;
  /** 勝った側。まだなら -1 */
  winner = -1;
  private undo: Undo[] = [];
  private codes: Code[] = [];
  private probe: Ply[] = [];

  static from(s: GameState): Position {
    const p = new Position();
    s.sq.forEach((q, i) => {
      p.sq[i] = q;
      if (q >= 0) p.board[q] = i;
    });
    for (const x of s.stones) p.stones[x.sq] = x.tech;
    for (const side of [0, 1] as const) {
      s.hands[side].techs.forEach((t, i) => (p.techs[side * 3 + i] = t));
      s.hands[side].dice.forEach((d, i) => (p.dice[side * 3 + i] = d));
    }
    p.turn = s.turn;
    return p;
  }

  moves(out: Ply[]): void {
    const side = this.turn;
    let seen = 0;
    for (let i = 0; i < 3; i++) {
      const slot = this.dice[side * 3 + i];
      if (slot < 0 || seen & (1 << slot)) continue;
      seen |= 1 << slot;
      const codes = this.codes;
      codes.length = 0;
      genMoves(this.board, this.sq, side, this.techs[side * 3 + slot] as TechId, codes);
      for (const c of codes) {
        const base = c | (slot << 12);
        out.push(base);
        if (c >> 10 !== SHOOT && this.stones[(c >> 4) & 63]) for (let k = 1; k <= 3; k++) out.push(base | (k << 14));
      }
    }
  }

  /** side が、いま見えているダイスで q にいる（これから入る）敵を取れるか */
  hits(side: 0 | 1, q: number): boolean {
    const turn = this.turn;
    // 空いているマスなら、そこに相手の王が入ったものとして調べる
    const king = (1 - side) * PER_SIDE;
    const from = this.sq[king];
    const there = this.board[q];
    if (from !== q) {
      this.board[from] = -1;
      this.sq[king] = q;
      this.board[q] = king;
      if (there >= 0) this.sq[there] = -1;
    }
    this.turn = side;
    this.probe.length = 0;
    this.moves(this.probe);
    const hit = this.probe.some((m) => ((m >> 4) & 63) === q);
    this.turn = turn;
    if (from !== q) {
      this.board[q] = there;
      if (there >= 0) this.sq[there] = q;
      this.sq[king] = from;
      this.board[from] = king;
    }
    return hit;
  }

  /** 手番の側の王が、次の手で安全に玉座へ入れるか */
  canClaim(): boolean {
    const side = this.turn;
    const there = this.board[THRONE];
    const own = there >= 0 && (there < PER_SIDE ? 0 : 1) === side;
    if (own || CENTER[this.sq[side * PER_SIDE]] !== 1) return false;
    return !this.hits((1 - side) as 0 | 1, THRONE);
  }

  play(m: Ply): void {
    const side = this.turn;
    const c = plyCode(m);
    const piece = c & 15;
    const to = (c >> 4) & 63;
    const kind = c >> 10;
    const slot = plySlot(m);
    const take = plyTake(m);
    const d0 = side * 3;
    const die = this.dice[d0] === slot ? 0 : this.dice[d0 + 1] === slot ? 1 : 2;
    const u: Undo = { from: this.sq[piece], captured: -1, stone: 0, oldTech: 0, die, winner: this.winner };
    const hit = this.board[to];
    if (hit >= 0) {
      u.captured = hit;
      this.sq[hit] = -1;
      this.board[to] = -1;
      if (hit % PER_SIDE === 0) this.winner = side;
    }
    if (kind !== SHOOT) {
      this.board[u.from] = -1;
      this.sq[piece] = to;
      this.board[to] = piece;
      if (this.stones[to]) {
        u.stone = this.stones[to];
        this.stones[to] = 0;
      }
    }
    if (take >= 0) {
      u.oldTech = this.techs[d0 + take];
      this.techs[d0 + take] = u.stone;
      this.dice[d0 + die] = take;
    } else this.dice[d0 + die] = UNKNOWN;
    this.turn = (1 - side) as 0 | 1;
    if (this.winner < 0 && this.sq[this.turn * PER_SIDE] === THRONE) this.winner = this.turn;
    this.undo.push(u);
  }

  back(m: Ply): void {
    const u = this.undo.pop()!;
    const side = (1 - this.turn) as 0 | 1;
    this.turn = side;
    this.winner = u.winner;
    const c = plyCode(m);
    const piece = c & 15;
    const to = (c >> 4) & 63;
    const kind = c >> 10;
    const take = plyTake(m);
    const d0 = side * 3;
    if (take >= 0) this.techs[d0 + take] = u.oldTech;
    this.dice[d0 + u.die] = plySlot(m);
    if (kind !== SHOOT) {
      if (u.stone) this.stones[to] = u.stone;
      this.board[to] = -1;
      this.sq[piece] = u.from;
      this.board[u.from] = piece;
    }
    if (u.captured >= 0) {
      this.sq[u.captured] = to;
      this.board[to] = u.captured;
    }
  }
}

// ───────── 形勢 ─────────

const CENTER = new Uint8Array(SQUARES);
const DIST = Array.from({ length: SQUARES }, () => new Uint8Array(SQUARES));
for (let a = 0; a < SQUARES; a++) {
  for (let b = 0; b < SQUARES; b++) DIST[a][b] = Math.max(Math.abs((a % 7) - (b % 7)), Math.abs(Math.floor(a / 7) - Math.floor(b / 7)));
  CENTER[a] = DIST[a][THRONE];
}

/** 技の値打ち（1兵 = 100） */
export const TECH_VALUE: readonly number[] = [0, 8, 16, 16, 40, 38, 36, 38, 34];
export const WIN = 100_000;

/** side から見た形勢 */
export function evaluate(p: Position, side: 0 | 1): number {
  let v = 0;
  const kings = [p.sq[0], p.sq[PER_SIDE]];
  for (let i = 0; i < PIECES; i++) {
    const q = p.sq[i];
    if (q < 0) continue;
    const s = i < PER_SIDE ? 0 : 1;
    const x = i % PER_SIDE === 0 ? -CENTER[q] * 8 : 100 - CENTER[q] * 4 - DIST[q][kings[1 - s]] * 4;
    v += s === 0 ? x : -x;
  }
  for (let i = 0; i < 3; i++) {
    v += TECH_VALUE[p.techs[i]] - TECH_VALUE[p.techs[3 + i]];
    if (p.dice[i] >= 0) v += TECH_VALUE[p.techs[p.dice[i]]] * 0.3;
    if (p.dice[3 + i] >= 0) v -= TECH_VALUE[p.techs[3 + p.dice[3 + i]]] * 0.3;
  }
  return side === 0 ? v : -v;
}

