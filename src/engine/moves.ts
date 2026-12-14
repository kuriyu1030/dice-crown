import {
  D4,
  DIAG_DIRS,
  DIRS8,
  KNIGHT,
  N,
  ORTHO_DIRS,
  SANCTUARY_GUARDS,
  fileOf,
  isOrthoAdjacent,
  mirror,
  offset,
  rankOf,
  sq,
  type Sq,
} from './coords.ts';
import { availableTechs, currentSide, kingOf, other } from './state.ts';
import type { Action, Die, GameState, Piece, PieceId, PlayerState, Side, TechId } from './types.ts';

/** 技の引数（ダイス・反転・記録を除いた盤上の効果部分） */
export interface TechMove {
  piece?: PieceId;
  piece2?: PieceId;
  target?: PieceId;
  to?: Sq;
  dir?: number;
}

const occupied = (s: GameState, at: Sq) => at >= 0 && s.board[at] >= 0;
const empty = (s: GameState, at: Sq) => at >= 0 && s.board[at] < 0;
const at = (s: GameState, q: Sq): Piece | null => (q >= 0 && s.board[q] >= 0 ? s.pieces[s.board[q]] : null);

export function generalsOf(s: GameState, side: Side): Piece[] {
  const out: Piece[] = [];
  for (const p of s.pieces) if (p.side === side && p.kind !== 'K' && p.sq >= 0) out.push(p);
  return out;
}
function piecesOf(s: GameState, side: Side): Piece[] {
  const out: Piece[] = [];
  for (const p of s.pieces) if (p.side === side && p.sq >= 0) out.push(p);
  return out;
}

// ───────────────────────── 通常移動・一歩 ─────────────────────────

/** 出目1・2・3での移動先（盤内の空きマス、駒は越えない）。 */
export function moveTargets(s: GameState, p: Piece, face: number): Sq[] {
  const out: Sq[] = [];
  if (face === 1) {
    for (const [df, dr] of DIRS8) {
      const t = offset(p.sq, df, dr);
      if (empty(s, t)) out.push(t);
    }
  } else if (face === 2 || face === 3) {
    const dirs = face === 2 ? ORTHO_DIRS : DIAG_DIRS;
    for (const [df, dr] of dirs) {
      const t1 = offset(p.sq, df, dr);
      if (!empty(s, t1)) continue;
      out.push(t1);
      const t2 = offset(t1, df, dr);
      if (empty(s, t2)) out.push(t2);
    }
  }
  return out;
}

/** 一歩（上下左右の空きへ1マス）。 */
export function stepTargets(s: GameState, p: Piece): Sq[] {
  const out: Sq[] = [];
  for (const [df, dr] of ORTHO_DIRS) {
    const t = offset(p.sq, df, dr);
    if (empty(s, t)) out.push(t);
  }
  return out;
}

// ───────────────────────── 攻撃・聖域 ─────────────────────────

/** 駒 p が通常攻撃できる敵駒。王・衛士は周囲8、弓兵は縦横2〜3（隣は死角・遮蔽）、術師は斜め1〜2。 */
export function attackTargets(s: GameState, p: Piece): Piece[] {
  const out: Piece[] = [];
  const enemy = (q: Piece | null): q is Piece => q !== null && q.side !== p.side;
  if (p.kind === 'K' || p.kind === 'G') {
    for (const [df, dr] of DIRS8) {
      const q = at(s, offset(p.sq, df, dr));
      if (enemy(q)) out.push(q);
    }
  } else if (p.kind === 'A') {
    for (const [df, dr] of ORTHO_DIRS) {
      const s1 = offset(p.sq, df, dr);
      if (s1 < 0 || occupied(s, s1)) continue; // 隣は死角。隣に駒がいればその先も撃てない
      const s2 = offset(s1, df, dr);
      if (s2 < 0) continue;
      const q2 = at(s, s2);
      if (q2) {
        if (enemy(q2)) out.push(q2);
        continue; // 途中の駒より先へは通らない
      }
      const q3 = at(s, offset(s2, df, dr));
      if (enemy(q3)) out.push(q3);
    }
  } else if (p.kind === 'M') {
    for (const [df, dr] of DIAG_DIRS) {
      const s1 = offset(p.sq, df, dr);
      if (s1 < 0) continue;
      const q1 = at(s, s1);
      if (q1) {
        if (enemy(q1)) out.push(q1);
        continue;
      }
      const q2 = at(s, offset(s1, df, dr));
      if (enemy(q2)) out.push(q2);
    }
  }
  return out;
}

/** D4の聖域を封鎖している敵駒のマス（D4の駒の側から見た敵）。 */
export function sanctuaryBlockers(s: GameState, side: Side): Sq[] {
  const out: Sq[] = [];
  for (const g of SANCTUARY_GUARDS) {
    const q = at(s, g);
    if (q && q.side !== side) out.push(g);
  }
  return out;
}

/** side が聖域攻撃できるなら、D4にいるその一般駒を返す。 */
export function sanctuaryAttacker(s: GameState, side: Side): Piece | null {
  const p = at(s, D4);
  if (!p || p.side !== side || p.kind === 'K') return null;
  const enemyKing = kingOf(s, other(side));
  if (enemyKing.sq < 0 || enemyKing.hp <= 0) return null;
  if (sanctuaryBlockers(s, side).length > 0) return null;
  return p;
}

// ───────────────────────── 技 ─────────────────────────

/** 技 tech を side が使ったときの盤上の候補（結果が同じ経路はまとめる）。 */
export function techMoves(s: GameState, side: Side, tech: TechId): TechMove[] {
  const gens = generalsOf(s, side);
  const out: TechMove[] = [];
  switch (tech) {
    case 1: // 跳馬
      for (const g of gens)
        for (const [df, dr] of KNIGHT) {
          const t = offset(g.sq, df, dr);
          if (empty(s, t)) out.push({ piece: g.id, to: t });
        }
      break;
    case 2: // 疾走: ちょうど3マス、途中2マスも空き
      for (const g of gens)
        for (const [df, dr] of DIRS8) {
          const a = offset(g.sq, df, dr);
          if (!empty(s, a)) continue;
          const b = offset(a, df, dr);
          if (!empty(s, b)) continue;
          const c = offset(b, df, dr);
          if (empty(s, c)) out.push({ piece: g.id, to: c });
        }
      break;
    case 3: // 鏡渡り
      for (const g of gens) {
        if (g.sq === D4) continue;
        const t = mirror(g.sq);
        if (empty(s, t)) out.push({ piece: g.id, to: t });
      }
      break;
    case 4: // 飛越: ちょうど2マス、中間は問わない
      for (const g of gens)
        for (const [df, dr] of DIRS8) {
          const t = offset(g.sq, df * 2, dr * 2);
          if (empty(s, t)) out.push({ piece: g.id, to: t });
        }
      break;
    case 5: // 回廊: 行の左右端・列の上下端
      for (const g of gens) {
        const f = fileOf(g.sq);
        const r = rankOf(g.sq);
        const cands = [sq(0, r), sq(N - 1, r), sq(f, 0), sq(f, N - 1)];
        const seen = new Set<Sq>();
        for (const t of cands) {
          if (t === g.sq || seen.has(t)) continue;
          seen.add(t);
          if (empty(s, t)) out.push({ piece: g.id, to: t });
        }
      }
      break;
    case 6: {
      // 帰陣: 自分の王の周囲8マスの空き
      const k = kingOf(s, side);
      if (k.sq < 0) break;
      const ring: Sq[] = [];
      for (const [df, dr] of DIRS8) {
        const t = offset(k.sq, df, dr);
        if (empty(s, t)) ring.push(t);
      }
      for (const g of gens) for (const t of ring) out.push({ piece: g.id, to: t });
      break;
    }
    case 7: // 交代: 異なるIDの味方一般駒2体（順序なし）
      for (let i = 0; i < gens.length; i++)
        for (let j = i + 1; j < gens.length; j++) {
          const [a, b] = orderIds(gens[i].id, gens[j].id);
          out.push({ piece: a, piece2: b });
        }
      break;
    case 8: {
      // 突風: 味方一般駒の周囲8マスにいる敵一般駒を、上下左右の空きへ1マス
      const targets: Piece[] = [];
      for (const g of gens)
        for (const [df, dr] of DIRS8) {
          const q = at(s, offset(g.sq, df, dr));
          if (q && q.side !== side && q.kind !== 'K' && !targets.includes(q)) targets.push(q);
        }
      for (const e of targets)
        for (const [df, dr] of ORTHO_DIRS) {
          const t = offset(e.sq, df, dr);
          if (empty(s, t)) out.push({ target: e.id, to: t });
        }
      break;
    }
    case 9: // 鉤縄: 直線2〜3マス先の敵一般駒を味方の1マス先へ
      for (const g of gens)
        for (const [df, dr] of DIRS8) {
          const s1 = offset(g.sq, df, dr);
          if (!empty(s, s1)) continue;
          const s2 = offset(s1, df, dr);
          if (s2 < 0) continue;
          const q2 = at(s, s2);
          if (q2) {
            if (q2.side !== side && q2.kind !== 'K') out.push({ piece: g.id, target: q2.id, to: s1 });
            continue; // 途中に別の駒がいればその奥は不可
          }
          const q3 = at(s, offset(s2, df, dr));
          if (q3 && q3.side !== side && q3.kind !== 'K') out.push({ piece: g.id, target: q3.id, to: s1 });
        }
      break;
    case 10: // 潜入: 周囲8マスで隣り合う味方一般駒と敵一般駒を交換
      for (const g of gens)
        for (const [df, dr] of DIRS8) {
          const q = at(s, offset(g.sq, df, dr));
          if (q && q.side !== side && q.kind !== 'K') out.push({ piece: g.id, target: q.id });
        }
      break;
    case 11: // 合流: 別の味方一般駒の上下左右の空きへ
      for (const g of gens) {
        const dests = new Set<Sq>();
        for (const m of gens) {
          if (m === g) continue;
          for (const [df, dr] of ORTHO_DIRS) {
            const t = offset(m.sq, df, dr);
            if (empty(s, t)) dests.add(t);
          }
        }
        for (const t of [...dests].sort((x, y) => x - y)) out.push({ piece: g.id, to: t });
      }
      break;
    case 12: // 隊列: 縦横に隣り合う2体を同じ方向へ1マス（同時移動）
      for (let i = 0; i < gens.length; i++)
        for (let j = i + 1; j < gens.length; j++) {
          const a = gens[i];
          const b = gens[j];
          if (!isOrthoAdjacent(a.sq, b.sq)) continue;
          const [first, second] = a.id < b.id ? [a, b] : [b, a];
          for (let d = 0; d < 8; d++) {
            const [df, dr] = DIRS8[d];
            const ta = offset(first.sq, df, dr);
            const tb = offset(second.sq, df, dr);
            if (ta < 0 || tb < 0) continue;
            const okA = empty(s, ta) || ta === second.sq;
            const okB = empty(s, tb) || tb === first.sq;
            if (okA && okB) out.push({ piece: first.id, piece2: second.id, dir: d });
          }
        }
      break;
  }
  return out;
}

export function orderIds(a: PieceId, b: PieceId): [PieceId, PieceId] {
  return a < b ? [a, b] : [b, a];
}

/** 技に対象がないときの理由（表示用）。対象があれば null。 */
export function techBlockReason(s: GameState, side: Side, tech: TechId): string | null {
  if (techMoves(s, side, tech).length > 0) return null;
  const gens = generalsOf(s, side);
  if (gens.length === 0) return '味方の一般駒がいない';
  switch (tech) {
    case 7:
      return '味方の一般駒がもう1体必要';
    case 11:
      return gens.length < 2 ? '味方の一般駒がもう1体必要' : '味方の縦横隣に空きがない';
    case 12:
      return '縦横に隣り合う味方の一般駒2体が必要';
    case 8:
      return '味方の一般駒の隣に、動かせる敵の一般駒がいない';
    case 9:
      return '一直線に2〜3マス先で引き寄せられる敵の一般駒がいない';
    case 10:
      return '味方の一般駒の隣に敵の一般駒がいない';
    case 6:
      return '自分の王の周りに空きマスがない';
    case 3:
      return '点対称の位置が埋まっている（D4の駒は使えない）';
    default:
      return '着地できる空きマスがない';
  }
}

// ───────────────────────── 行動の組み立て ─────────────────────────

function recordOptions(ps: PlayerState, tech: TechId): (number | undefined)[] {
  if (ps.records.includes(tech)) return [undefined];
  const emptySlot = ps.records.indexOf(null);
  if (emptySlot >= 0) return [emptySlot];
  // 満枠: 「今回は使うだけ」(-1) を初期選択として先頭に置く
  return [-1, ...ps.records.map((_, i) => i)];
}

/** 同じ局面・同じ手番での計算を共有するためのキャッシュ。 */
export class GenContext {
  readonly s: GameState;
  readonly side: Side;
  private moveCache = new Map<number, { p: Piece; t: Sq }[]>();
  private stepCache: { p: Piece; t: Sq }[] | null = null;
  private attackCache: Action[] | null = null;
  private techCache: { tech: TechId; moves: TechMove[] }[] | null = null;

  constructor(s: GameState, side: Side) {
    this.s = s;
    this.side = side;
  }
  moves(face: number): { p: Piece; t: Sq }[] {
    let v = this.moveCache.get(face);
    if (!v) {
      v = [];
      for (const p of piecesOf(this.s, this.side)) for (const t of moveTargets(this.s, p, face)) v.push({ p, t });
      this.moveCache.set(face, v);
    }
    return v;
  }
  steps(): { p: Piece; t: Sq }[] {
    if (!this.stepCache) {
      const v: { p: Piece; t: Sq }[] = [];
      for (const p of piecesOf(this.s, this.side)) for (const t of stepTargets(this.s, p)) v.push({ p, t });
      this.stepCache = v;
    }
    return this.stepCache;
  }
  /** die/flip を空にした攻撃候補の雛形 */
  attacks(): Action[] {
    if (!this.attackCache) {
      const v: Action[] = [];
      for (const p of piecesOf(this.s, this.side))
        for (const q of attackTargets(this.s, p)) v.push({ die: '', flip: false, kind: 'attack', piece: p.id, target: q.id });
      const sa = sanctuaryAttacker(this.s, this.side);
      if (sa) v.push({ die: '', flip: false, kind: 'sanct', piece: sa.id, target: kingOf(this.s, other(this.side)).id });
      this.attackCache = v;
    }
    return this.attackCache;
  }
  techs(): { tech: TechId; moves: TechMove[] }[] {
    if (!this.techCache) {
      this.techCache = availableTechs(this.s, this.side)
        .map((tech) => ({ tech, moves: techMoves(this.s, this.side, tech) }))
        .filter((x) => x.moves.length > 0);
    }
    return this.techCache;
  }
}

/** ダイス1個（反転の有無を指定）で可能な行動。反転を浪費する同効果の候補は含めない。 */
export function actionsForDie(s: GameState, side: Side, die: Die, flip: boolean, ctx?: GenContext): Action[] {
  const out: Action[] = [];
  if (die.used) return out;
  const ps = s.players[side];
  if (flip && ps.flipUsed) return out;
  const c = ctx ?? new GenContext(s, side);
  const face = flip ? 7 - die.face : die.face;
  const dieId = die.id;

  if (face === 1 || face === 2 || face === 3) {
    for (const { p, t } of c.moves(face)) {
      // 反転で作った1・2の縦横1マスは、同じダイスの「一歩」と同じ効果なので出さない
      if (flip && (face === 1 || face === 2) && isOrthoAdjacent(p.sq, t)) continue;
      out.push({ die: dieId, flip, kind: 'move', piece: p.id, to: t });
    }
  }
  // 一歩: 反転なし。1・2では通常移動にまとめる
  if (!flip && face !== 1 && face !== 2) {
    for (const { p, t } of c.steps()) out.push({ die: dieId, flip, kind: 'step', piece: p.id, to: t });
  }
  if (face === 4) {
    for (const a of c.attacks()) out.push({ ...a, die: dieId, flip });
  }
  if (face === 5 || face === 6) {
    for (const { tech, moves } of c.techs()) {
      const recs = recordOptions(ps, tech);
      for (const m of moves)
        for (const r of recs) {
          const a: Action = { die: dieId, flip, kind: 'tech', tech, ...m };
          if (r !== undefined) a.record = r;
          out.push(a);
        }
    }
  }
  return out;
}

/** 現在の手番側の全合法手。ダイス・反転・記録の違いは別の候補として区別する。 */
export function legalActions(s: GameState): Action[] {
  if (s.phase !== 'play') return [];
  const side = currentSide(s);
  const ps = s.players[side];
  const ctx = new GenContext(s, side);
  const out: Action[] = [];
  for (const d of ps.dice) {
    if (d.used) continue;
    out.push(...actionsForDie(s, side, d, false, ctx));
    if (!ps.flipUsed) out.push(...actionsForDie(s, side, d, true, ctx));
  }
  return out;
}

/** 合法手が1つでもあるか（自動放棄の判定用、早期終了）。 */
export function hasAnyLegal(s: GameState): boolean {
  if (s.phase !== 'play') return false;
  const side = currentSide(s);
  const ps = s.players[side];
  const ctx = new GenContext(s, side);
  for (const d of ps.dice) {
    if (d.used) continue;
    if (actionsForDie(s, side, d, false, ctx).length > 0) return true;
    if (!ps.flipUsed && actionsForDie(s, side, d, true, ctx).length > 0) return true;
  }
  return false;
}

/** 交代・隊列の駒の順序を正規化する。 */
export function normalizeAction(a: Action): Action {
  if (a.kind === 'tech' && (a.tech === 7 || a.tech === 12) && a.piece && a.piece2 && a.piece > a.piece2) {
    return { ...a, piece: a.piece2, piece2: a.piece };
  }
  return a;
}

/** 行動の比較キー（フィールド順固定）。 */
export function actionKey(a: Action): string {
  return [
    a.die,
    a.flip ? 1 : 0,
    a.kind,
    a.tech ?? '',
    a.piece ?? '',
    a.piece2 ?? '',
    a.target ?? '',
    a.to ?? '',
    a.dir ?? '',
    a.record ?? '',
  ].join('|');
}

/** 合法手かどうか（該当ダイスのみ生成して照合）。 */
export function findLegal(s: GameState, raw: Action): Action | null {
  if (s.phase !== 'play') return null;
  const a = normalizeAction(raw);
  const side = currentSide(s);
  const die = s.players[side].dice.find((d) => d.id === a.die);
  if (!die || die.used) return null;
  const key = actionKey(a);
  for (const c of actionsForDie(s, side, die, !!a.flip)) if (actionKey(c) === key) return c;
  return null;
}

/** 合流の目印になりうる味方（表示用）。 */
export function joinMarkers(s: GameState, side: Side, mover: PieceId, to: Sq): Piece[] {
  return generalsOf(s, side).filter((g) => g.id !== mover && isOrthoAdjacent(g.sq, to));
}
/** 突風の基準になりうる味方（表示用）。 */
export function gustBases(s: GameState, side: Side, target: PieceId): Piece[] {
  const e = s.pieces.find((p) => p.id === target);
  if (!e) return [];
  return generalsOf(s, side).filter((g) => Math.max(Math.abs(fileOf(g.sq) - fileOf(e.sq)), Math.abs(rankOf(g.sq) - rankOf(e.sq))) === 1);
}
