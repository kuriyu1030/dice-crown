/**
 * 相手の次の1手の攻撃範囲（表示用）。
 * sure: 相手に未使用の4がある / maybe: 反転で3を4にできる / unknown: 次のラウンドの出目が未定。
 */
import {
  D4,
  DIAG_DIRS,
  DIRS8,
  ORTHO_DIRS,
  currentSide,
  kingOf,
  offset,
  sanctuaryAttacker,
  type GameState,
  type Piece,
  type Side,
  type Sq,
} from '../../engine/index.ts';

export type Danger = 'sure' | 'maybe' | 'unknown';

export interface ThreatInfo {
  level: Danger | null;
  /** 攻撃が届くマス（空きマスと side の駒のマス） */
  zone: Set<Sq>;
  /** 攻撃される side の駒のマス */
  hit: Set<Sq>;
  /** 聖域攻撃の脅威 */
  sanct: boolean;
  /** 説明 */
  text: string;
}

function zoneOf(s: GameState, p: Piece, out: Set<Sq>): void {
  const occ = (q: Sq) => q >= 0 && s.board[q] >= 0;
  const mine = (q: Sq) => q >= 0 && s.board[q] >= 0 && s.pieces[s.board[q]].side === p.side;
  if (p.kind === 'K' || p.kind === 'G') {
    for (const [df, dr] of DIRS8) {
      const t = offset(p.sq, df, dr);
      if (t >= 0 && !mine(t)) out.add(t);
    }
  } else if (p.kind === 'A') {
    for (const [df, dr] of ORTHO_DIRS) {
      const s1 = offset(p.sq, df, dr);
      if (s1 < 0 || occ(s1)) continue;
      const s2 = offset(s1, df, dr);
      if (s2 < 0) continue;
      if (!mine(s2)) out.add(s2);
      if (occ(s2)) continue;
      const s3 = offset(s2, df, dr);
      if (s3 >= 0 && !mine(s3)) out.add(s3);
    }
  } else {
    for (const [df, dr] of DIAG_DIRS) {
      const s1 = offset(p.sq, df, dr);
      if (s1 < 0) continue;
      if (!mine(s1)) out.add(s1);
      if (occ(s1)) continue;
      const s2 = offset(s1, df, dr);
      if (s2 >= 0 && !mine(s2)) out.add(s2);
    }
  }
}

/** side（守る側）から見た、相手の次の1手の攻撃範囲 */
export function threatAgainst(s: GameState, side: Side): ThreatInfo {
  const opp = (1 - side) as Side;
  const empty: ThreatInfo = { level: null, zone: new Set(), hit: new Set(), sanct: false, text: '' };
  if (s.phase === 'over') return empty;
  let level: Danger | null;
  let text: string;
  const ps = s.players[opp];
  const oppNext = s.phase === 'play' && (currentSide(s) === opp || ps.dice.some((d) => !d.used));
  if (!oppNext) {
    level = 'unknown';
    text = '相手の次の手は次のラウンド（出目は未定）';
  } else {
    const left = ps.dice.filter((d) => !d.used).map((d) => d.face);
    if (left.includes(4)) {
      level = 'sure';
      text = '相手は4で攻撃できる';
    } else if (!ps.flipUsed && left.includes(3)) {
      level = 'maybe';
      text = '相手は3を反転して4にできる';
    } else {
      return { ...empty, text: '相手の残りダイスでは攻撃できない' };
    }
  }
  const zone = new Set<Sq>();
  for (const p of s.pieces) if (p.side === opp && p.sq >= 0) zoneOf(s, p, zone);
  const hit = new Set<Sq>();
  for (const q of zone) {
    const i = s.board[q];
    if (i >= 0 && s.pieces[i].side === side) hit.add(q);
  }
  const sanct = sanctuaryAttacker(s, opp) !== null;
  if (sanct) {
    const k = kingOf(s, side);
    hit.add(k.sq);
    zone.add(D4);
  }
  return { level, zone, hit, sanct, text };
}
