import { DIRS8, offset } from './coords.ts';
import { findLegal, hasAnyLegal } from './moves.ts';
import { cloneState, currentSide, generalsAlive, kingOf, other, pieceIndex } from './state.ts';
import { DICE_PER_PLAYER, ROUND_MOVES } from './techs.ts';
import type { Action, CardRef, DealEvent, GameEvent, GameState, Result, Side, TechId } from './types.ts';

export class RuleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'RuleError';
  }
}

/** イベントを1件適用した新しい状態を返す。違法なら RuleError（元の状態は変わらない）。 */
export function applyEvent(s: GameState, ev: GameEvent): GameState {
  switch (ev.e) {
    case 'deal':
      return applyDeal(s, ev);
    case 'act':
      return applyAct(s, ev.side, ev.a);
    case 'forfeit':
      return applyForfeit(s, ev.side, ev.die);
    case 'resign':
    case 'timeout': {
      if (s.phase === 'over') throw new RuleError('over', '対局は終了しています');
      const n = cloneState(s);
      n.result = makeResult(n, other(ev.side), ev.e);
      n.phase = 'over';
      n.version++;
      return n;
    }
  }
}

// ───────────────────────── 配札 ─────────────────────────

export function applyDeal(s: GameState, ev: DealEvent): GameState {
  if (s.phase !== 'deal') throw new RuleError('phase', '配札できる局面ではありません');
  if (ev.round !== s.round + 1) throw new RuleError('round', 'ラウンド番号が一致しません');
  for (const side of [0, 1] as const) {
    const d = ev.dice[side];
    if (!Array.isArray(d) || d.length !== DICE_PER_PLAYER || d.some((f) => !Number.isInteger(f) || f < 1 || f > 6)) {
      throw new RuleError('dice', 'ダイスの目が不正です');
    }
  }
  if (!Array.isArray(ev.cards) || ev.cards.length === 0 || ev.cards.some((c) => !validCard(c))) {
    throw new RuleError('cards', '場札が不正です');
  }
  const n = cloneState(s);
  n.round = ev.round;
  n.turn = 0;
  n.phase = 'play';
  n.cards = ev.cards.map((c) => ({ ...c }));
  for (const side of [0, 1] as const) {
    const ps = n.players[side];
    ps.dice = ev.dice[side].map((face, i) => ({ id: `r${ev.round}s${side}d${i}`, face, used: false }));
    ps.flipUsed = false;
    ps.usedTechs = [];
  }
  n.version++;
  return n;
}

function validCard(c: CardRef): boolean {
  return (
    typeof c.id === 'string' &&
    Number.isInteger(c.tech) &&
    c.tech >= 1 &&
    c.tech <= 12 &&
    (c.owner === 'both' || c.owner === 0 || c.owner === 1)
  );
}

// ───────────────────────── 行動 ─────────────────────────

export function applyAct(s: GameState, side: Side, raw: Action): GameState {
  if (s.phase !== 'play') throw new RuleError('phase', '行動できる局面ではありません');
  if (side !== currentSide(s)) throw new RuleError('turn', '手番ではありません');
  const a = findLegal(s, raw);
  if (!a) throw new RuleError('illegal', '合法手ではありません');
  return applyLegal(s, side, a);
}

/**
 * 合法と分かっている行動を適用する（CPUの探索用）。
 * 引数は legalActions / actionsForDie が返したものに限る。外部からの入力には applyAct を使う。
 */
export function applyLegal(s: GameState, side: Side, a: Action): GameState {
  const n = cloneState(s);
  const ps = n.players[side];
  const die = ps.dice.find((d) => d.id === a.die)!;
  die.used = true;
  die.flipped = a.flip;
  die.usedAs = a.flip ? 7 - die.face : die.face;
  if (a.flip) ps.flipUsed = true;

  let kingKilledBy: 'attack' | 'sanct' | null = null;
  switch (a.kind) {
    case 'move':
    case 'step':
      movePiece(n, a.piece!, a.to!);
      break;
    case 'attack':
    case 'sanct': {
      const ti = pieceIndex(n, a.target!);
      const t = n.pieces[ti];
      t.hp -= 1;
      if (t.hp <= 0) {
        t.hp = 0;
        if (t.kind === 'K') {
          kingKilledBy = a.kind;
        } else {
          n.board[t.sq] = -1;
          t.sq = -1;
        }
      }
      break;
    }
    case 'tech':
      applyTech(n, a);
      markTech(n, side, a.tech!, a.record);
      break;
  }

  n.ply++;
  n.turn++;
  n.version++;

  if (kingKilledBy) {
    n.result = { ...makeResult(n, side, 'king'), by: kingKilledBy };
    n.phase = 'over';
    return n;
  }
  if (generalsAlive(n, 0) === 0 && generalsAlive(n, 1) === 0) {
    n.result = judge(n, 'kings-only');
    n.phase = 'over';
    return n;
  }
  endOfTurn(n);
  return n;
}

function movePiece(n: GameState, id: string, to: number): void {
  const i = pieceIndex(n, id);
  const p = n.pieces[i];
  n.board[p.sq] = -1;
  p.sq = to;
  n.board[to] = i;
}

function swapPieces(n: GameState, a: string, b: string): void {
  const ia = pieceIndex(n, a);
  const ib = pieceIndex(n, b);
  const pa = n.pieces[ia];
  const pb = n.pieces[ib];
  const sa = pa.sq;
  pa.sq = pb.sq;
  pb.sq = sa;
  n.board[pa.sq] = ia;
  n.board[pb.sq] = ib;
}

function applyTech(n: GameState, a: Action): void {
  switch (a.tech) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 11:
      movePiece(n, a.piece!, a.to!);
      break;
    case 7:
      swapPieces(n, a.piece!, a.piece2!);
      break;
    case 8:
    case 9:
      movePiece(n, a.target!, a.to!);
      break;
    case 10:
      swapPieces(n, a.piece!, a.target!);
      break;
    case 12: {
      // 元の2マスを同時に空けてから置く
      const [df, dr] = DIRS8[a.dir!];
      const ia = pieceIndex(n, a.piece!);
      const ib = pieceIndex(n, a.piece2!);
      const pa = n.pieces[ia];
      const pb = n.pieces[ib];
      const ta = offset(pa.sq, df, dr);
      const tb = offset(pb.sq, df, dr);
      n.board[pa.sq] = -1;
      n.board[pb.sq] = -1;
      pa.sq = ta;
      pb.sq = tb;
      n.board[ta] = ia;
      n.board[tb] = ib;
      break;
    }
  }
}

/** 使用済みに加え、記録を更新する（record: 枠番号 / -1 今回だけ / undefined 既記録）。 */
function markTech(n: GameState, side: Side, tech: TechId, record: number | undefined): void {
  const ps = n.players[side];
  if (!ps.usedTechs.includes(tech)) {
    ps.usedTechs.push(tech);
    ps.usedTechs.sort((x, y) => x - y);
  }
  if (record !== undefined && record >= 0) ps.records[record] = tech;
}

// ───────────────────────── 自動放棄・ラウンド終了 ─────────────────────────

export function applyForfeit(s: GameState, side: Side, dieId: string): GameState {
  if (s.phase !== 'play') throw new RuleError('phase', '行動できる局面ではありません');
  if (side !== currentSide(s)) throw new RuleError('turn', '手番ではありません');
  if (hasAnyLegal(s)) throw new RuleError('has-legal', '合法手があるため放棄できません');
  const ps = s.players[side];
  const leftmost = ps.dice.find((d) => !d.used);
  if (!leftmost || leftmost.id !== dieId) throw new RuleError('die', '放棄できるのは最も左の未使用ダイスだけです');
  const n = cloneState(s);
  const d = n.players[side].dice.find((x) => x.id === dieId)!;
  d.used = true;
  d.usedAs = 0;
  d.forfeited = true;
  n.ply++;
  n.turn++;
  n.version++;
  endOfTurn(n);
  return n;
}

function endOfTurn(n: GameState): void {
  if (n.turn >= ROUND_MOVES) {
    if (n.round >= n.config.maxRounds) {
      n.result = judge(n, 'final-round');
      n.phase = 'over';
    } else {
      n.phase = 'deal';
    }
  }
}

/** 合法手がないときに自動で行う放棄イベント。必要なければ null。 */
export function nextAutoEvent(s: GameState): GameEvent | null {
  if (s.phase !== 'play') return null;
  if (hasAnyLegal(s)) return null;
  const side = currentSide(s);
  const d = s.players[side].dice.find((x) => !x.used);
  if (!d) return null;
  return { e: 'forfeit', side, die: d.id };
}

// ───────────────────────── 勝敗 ─────────────────────────

function makeResult(n: GameState, winner: Side | null, reason: Result['reason']): Result {
  return {
    winner,
    reason,
    kingHp: [kingOf(n, 0).hp, kingOf(n, 1).hp],
    generals: [generalsAlive(n, 0), generalsAlive(n, 1)],
    atPly: n.ply,
    round: n.round,
  };
}

/** 判定: 王のHP → 残った一般駒数 → 引き分け */
export function judge(n: GameState, at: 'kings-only' | 'final-round'): Result {
  const hp: [number, number] = [kingOf(n, 0).hp, kingOf(n, 1).hp];
  const gens: [number, number] = [generalsAlive(n, 0), generalsAlive(n, 1)];
  let winner: Side | null = null;
  let judgeBy: Result['judgeBy'] = 'draw';
  if (hp[0] !== hp[1]) {
    winner = hp[0] > hp[1] ? 0 : 1;
    judgeBy = 'hp';
  } else if (gens[0] !== gens[1]) {
    winner = gens[0] > gens[1] ? 0 : 1;
    judgeBy = 'generals';
  }
  return { winner, reason: 'judge', judgeBy, judgeAt: at, kingHp: hp, generals: gens, atPly: n.ply, round: n.round };
}
