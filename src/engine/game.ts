/**
 * 対局の進行。状態は「イベントを順に適用した結果」だけで決まる。
 * ダイスの行き先と新しい技石は進行役（端末内の乱数・サーバー）が決めてイベントに書き、ここで正しいかを確かめる。
 */
import { HOME, START_SPOTS, STONE_SPOTS, THRONE } from './board.ts';
import { KINDS, PER_SIDE, boardOf, codeKind, codePiece, codeTo, genMoves, isKing, kingOf, sideOf, type Code } from './moves.ts';
import { randInt, type Rng } from './rng.ts';
import { START_TECHS, STONE_TECHS } from './techs.ts';
import type { Action, GameEvent, GameState, Hand, PieceId, Side, Slot, Sq, Stone, TechId } from './types.ts';

export const RULES_VERSION = '3.0.0';
/** この手数に達したら引き分け */
export const MAX_PLY = 100;
/** ダイスの数 */
export const DICE = 3;
/** 盤上の技石の数 */
export const STONES = 2;

export class RuleError extends Error {}

const other = (s: Side): Side => (1 - s) as Side;

export function createGame(matchId: string): GameState {
  const row = [3, 1, 2, 4, 5]; // 王は中央、兵はその左右
  return {
    rules: RULES_VERSION,
    matchId,
    version: 0,
    phase: 'ready',
    ply: 0,
    turn: 0,
    sq: [...row.map((f) => HOME[0][f]), ...row.map((f) => HOME[1][6 - f])],
    hands: [
      // 先手の1手目はダイス1個（歩）だけ。2手目から3個になる
      { techs: [...START_TECHS], dice: [0] },
      { techs: [...START_TECHS], dice: [0, 1, 2] },
    ],
    stones: [],
    result: null,
  };
}

export function cloneState(s: GameState): GameState {
  const hand = (h: Hand): Hand => ({ techs: [...h.techs], dice: h.dice.slice() });
  return { ...s, sq: s.sq.slice(), hands: [hand(s.hands[0]), hand(s.hands[1])], stones: s.stones.map((x) => ({ ...x })), result: s.result ? { ...s.result } : null };
}

export function pieceAt(s: GameState, q: Sq): PieceId {
  return s.sq.indexOf(q);
}
export function stoneAt(s: GameState, q: Sq): Stone | null {
  return s.stones.find((x) => x.sq === q) ?? null;
}
/** いま使える枠（ダイスが乗っている枠） */
export function readySlots(h: Hand): Slot[] {
  return ([0, 1, 2] as Slot[]).filter((k) => h.dice.includes(k));
}
/** 盤に残っている兵の数 */
export function soldiers(s: GameState, side: Side): number {
  let n = 0;
  for (let p = side * PER_SIDE + 1; p < (side + 1) * PER_SIDE; p++) if (s.sq[p] >= 0) n++;
  return n;
}
/** その側の王が玉座に座っているか */
export function onThrone(s: GameState, side: Side): boolean {
  return s.sq[kingOf(side)] === THRONE;
}

// ───────── 指せる手 ─────────

/** 技石の選び方を除いた手。side を指定すると、手番でない側の「次に指せる手」も調べられる */
export function baseMoves(s: GameState, side: Side = s.turn): Action[] {
  const board = boardOf(s.sq);
  const out: Action[] = [];
  const codes: Code[] = [];
  for (const slot of readySlots(s.hands[side])) {
    codes.length = 0;
    genMoves(board, s.sq, side, s.hands[side].techs[slot], codes);
    for (const c of codes) out.push({ slot, kind: KINDS[codeKind(c)], piece: codePiece(c), to: codeTo(c) });
  }
  return out;
}

/** この手で技石を拾うなら、その石 */
export function stoneFor(s: GameState, a: Pick<Action, 'kind' | 'to'>): Stone | null {
  return a.kind === 'shoot' ? null : stoneAt(s, a.to);
}

/** 技石で入れ替える枠（覚えないなら null） */
export function learnSlot(a: Action): Slot | null {
  return a.take === undefined || a.take === -1 ? null : a.take;
}

export function legalActions(s: GameState): Action[] {
  if (s.phase !== 'play') return [];
  const out: Action[] = [];
  for (const m of baseMoves(s)) {
    if (stoneFor(s, m)) for (const take of [0, 1, 2, -1] as const) out.push({ ...m, take });
    else out.push(m);
  }
  return out;
}

export function actionKey(a: Action): string {
  return `${a.slot}:${a.kind}:${a.piece}:${a.to}:${a.take ?? ''}`;
}

/** 受け取った手が合法なら、余計な項目を除いた形で返す */
export function findLegal(s: GameState, a: Action): Action | null {
  if (s.phase !== 'play') return null;
  const key = actionKey(a);
  return legalActions(s).find((x) => actionKey(x) === key) ?? null;
}

// ───────── 適用 ─────────

/** 進行役が決める必要のあるもの */
export interface ChanceNeed {
  /** 行き先を振るダイスの数 */
  roll: number;
  /** 新しい技石を置けるマス（不要なら空） */
  spots: Sq[];
  /** 現れうる技 */
  techs: TechId[];
}

/**
 * 乱数を除いた1手の結果。使ったダイスは、技石を覚えたときだけ行き先が決まり、それ以外は need.roll で決める。
 * 画面の「この手のあと」の下見にも使う（相手のダイスは変わらないので、相手の次の手は正確に分かる）。
 */
export function resolve(s: GameState, a: Action): { next: GameState; need: ChanceNeed; captured: PieceId; got: Stone | null } {
  const side = s.turn;
  const t = cloneState(s);
  const hand = t.hands[side];
  const die = hand.dice.indexOf(a.slot);
  if (die < 0) throw new RuleError('その技に乗っているダイスがありません');
  const captured = pieceAt(t, a.to);
  if (captured >= 0) t.sq[captured] = -1;
  if (a.kind !== 'shoot') t.sq[a.piece] = a.to;
  const got = stoneFor(s, a);
  if (got) t.stones = t.stones.filter((x) => x.sq !== a.to);
  t.ply++;
  t.turn = other(side);
  const none: ChanceNeed = { roll: 0, spots: [], techs: [] };
  if (captured >= 0 && isKing(captured)) {
    t.phase = 'over';
    t.result = { winner: side, reason: 'king', ply: t.ply };
    return { next: t, need: none, captured, got };
  }
  hand.dice.splice(die, 1);
  const learn = learnSlot(a);
  if (got && learn !== null) {
    hand.techs[learn] = got.tech;
    hand.dice.splice(die, 0, learn);
  }
  const need: ChanceNeed = { roll: DICE - hand.dice.length, spots: [], techs: [] };
  if (t.stones.length < STONES) {
    need.spots = STONE_SPOTS.filter((q) => !stoneAt(t, q) && pieceAt(t, q) < 0);
    need.techs = STONE_TECHS.filter((x) => x !== got?.tech && !t.stones.some((y) => y.tech === x));
  }
  return { next: t, need, captured, got };
}

/** 使ったダイスの位置を保って、振った結果を入れる */
function fillDice(before: GameState, a: Action, next: GameState, roll: readonly Slot[]): void {
  if (!roll.length) return;
  const side = before.turn;
  const die = before.hands[side].dice.indexOf(a.slot);
  const dice = next.hands[side].dice;
  const kept = dice.length === before.hands[side].dice.length;
  const rest = roll.slice();
  if (!kept) dice.splice(die, 0, rest.shift()!);
  dice.push(...rest);
}

function finishTurn(t: GameState): void {
  if (t.phase === 'over') return;
  if (onThrone(t, t.turn)) {
    t.phase = 'over';
    t.result = { winner: t.turn, reason: 'throne', ply: t.ply };
  } else if (t.ply >= MAX_PLY) {
    t.phase = 'over';
    t.result = { winner: null, reason: 'limit', ply: t.ply };
  }
}

const isSlot = (x: unknown): x is Slot => x === 0 || x === 1 || x === 2;

/** イベントを1つ適用した新しい状態を返す。正しくないイベントは RuleError（元の状態は変えない） */
export function applyEvent(s: GameState, ev: GameEvent): GameState {
  if (s.phase === 'over') throw new RuleError('対局は終わっています');
  switch (ev.e) {
    case 'start': {
      if (s.phase !== 'ready') throw new RuleError('すでに始まっています');
      if (ev.stones.length !== START_SPOTS.length || ev.stones.some((x, i) => x.sq !== START_SPOTS[i] || !STONE_TECHS.includes(x.tech))) throw new RuleError('最初の技石が正しくありません');
      if (ev.stones[0].tech === ev.stones[1].tech) throw new RuleError('最初の技石が重なっています');
      return { ...cloneState(s), version: s.version + 1, phase: 'play', stones: ev.stones.map((x) => ({ sq: x.sq, tech: x.tech })) };
    }
    case 'act': {
      if (s.phase !== 'play') throw new RuleError('まだ始まっていません');
      if (ev.side !== s.turn) throw new RuleError('手番が違います');
      const a = findLegal(s, ev.a);
      if (!a) throw new RuleError('指せない手です');
      const { next, need } = resolve(s, a);
      if (ev.roll.length !== need.roll || !ev.roll.every(isSlot)) throw new RuleError('ダイスの結果が正しくありません');
      if (need.spots.length > 0 !== !!ev.stone) throw new RuleError('技石の補充が正しくありません');
      fillDice(s, a, next, ev.roll);
      if (ev.stone) {
        if (!need.spots.includes(ev.stone.sq) || !need.techs.includes(ev.stone.tech)) throw new RuleError('技石の補充が正しくありません');
        next.stones.push({ sq: ev.stone.sq, tech: ev.stone.tech });
      }
      next.version = s.version + 1;
      finishTurn(next);
      return next;
    }
    case 'resign':
    case 'timeout': {
      if (s.phase !== 'play') throw new RuleError('まだ始まっていません');
      const t = cloneState(s);
      t.version++;
      t.phase = 'over';
      t.result = { winner: other(ev.side), reason: ev.e, ply: s.ply };
      return t;
    }
  }
}

export function replay(matchId: string, events: readonly GameEvent[]): GameState {
  let s = createGame(matchId);
  for (const ev of events) s = applyEvent(s, ev);
  return s;
}

// ───────── 進行役（乱数） ─────────

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[randInt(rng, xs.length)];

/** 対局の始め: 2つの技石を選ぶ */
export function dealStart(rng: Rng): GameEvent {
  const first = pick(rng, STONE_TECHS);
  const second = pick(
    rng,
    STONE_TECHS.filter((x) => x !== first),
  );
  return { e: 'start', stones: [first, second].map((tech, i) => ({ sq: START_SPOTS[i], tech })) };
}

/** 手に、ダイスと技石の結果を付けてイベントにする */
export function rollFor(s: GameState, a: Action, rng: Rng): GameEvent {
  const { need } = resolve(s, a);
  const roll = Array.from({ length: need.roll }, () => randInt(rng, 3) as Slot);
  const ev: GameEvent = { e: 'act', side: s.turn, a, roll };
  return need.spots.length ? { ...ev, stone: { sq: pick(rng, need.spots), tech: pick(rng, need.techs) } } : ev;
}

// ───────── 読み（公開情報だけで分かること） ─────────

/** side が次の番に取れる駒（駒番号 → その手） */
export function captures(s: GameState, side: Side): Map<PieceId, Action[]> {
  const out = new Map<PieceId, Action[]>();
  for (const m of baseMoves(s, side)) {
    const p = pieceAt(s, m.to);
    if (p < 0 || sideOf(p) === side) continue;
    const list = out.get(p);
    if (list) list.push(m);
    else out.set(p, [m]);
  }
  return out;
}

export interface Outlook {
  /** 取る駒（なければ -1） */
  captured: PieceId;
  /** この手で決着するか */
  wins: boolean;
  /** 指したあと、動かした駒が相手に取られうる */
  exposed: boolean;
  /** 指したあと、自分の王が相手に取られうる */
  kingExposed: boolean;
  /** 指したあと、自分の王が玉座にいる */
  throne: boolean;
  /** 相手の王が玉座にいるのに止められていない（次に負ける） */
  losesToThrone: boolean;
}

/** この手を指した直後に何が起こりうるか。相手のダイスは公開されているので、すべて確定した事実 */
export function outlook(s: GameState, a: Action): Outlook {
  const side = s.turn;
  const { next, captured } = resolve(s, stoneFor(s, a) && a.take === undefined ? { ...a, take: -1 } : a);
  const wins = next.phase === 'over';
  const foe = wins ? new Map<PieceId, Action[]>() : captures(next, other(side));
  return {
    captured,
    wins,
    exposed: foe.has(a.piece),
    kingExposed: foe.has(kingOf(side)),
    throne: onThrone(next, side),
    losesToThrone: !wins && onThrone(next, other(side)),
  };
}
