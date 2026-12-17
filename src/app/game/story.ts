/** 直前の手で何が起きたか、終局後に何を見せるか（画面から独立した計算） */
import {
  TECHS,
  STONE_TECHS,
  captures,
  isKing,
  kingOf,
  learnSlot,
  onThrone,
  pieceAt,
  pieceName,
  soldiers,
  stoneFor,
  type GameState,
  type PieceId,
  type Side,
  type Slot,
  type Sq,
  type TechId,
} from '../../engine/index.ts';
import type { TimelineEntry } from './host.ts';

export interface LastMove {
  side: Side;
  from: Sq | null;
  to: Sq;
  /** 取られた駒 */
  fallen: { piece: PieceId; sq: Sq } | null;
  tech: TechId;
  /** 行き先が決まったばかりのダイス（何番目か） */
  fresh: Set<number>;
  /** 覚えた技と、その枠 */
  learned: { slot: Slot; tech: TechId } | null;
}

export function lastMove(t: TimelineEntry | undefined): LastMove | null {
  if (!t || t.ev.e !== 'act') return null;
  const { before, after, ev } = t;
  const { a, side } = ev;
  const hit = pieceAt(before, a.to);
  const dice = before.hands[side].dice;
  const fresh = new Set<number>();
  if (after.hands[side].dice.length) {
    if (after.phase !== 'over' || after.result?.reason !== 'king') {
      fresh.add(dice.indexOf(a.slot));
      for (let i = dice.length; i < after.hands[side].dice.length; i++) fresh.add(i);
    }
  }
  const stone = stoneFor(before, a);
  const slot = learnSlot(a);
  return {
    side,
    from: a.kind === 'move' ? before.sq[a.piece] : null,
    to: a.to,
    fallen: hit >= 0 ? { piece: hit, sq: a.to } : null,
    tech: before.hands[side].techs[a.slot],
    fresh,
    learned: stone && slot !== null ? { slot, tech: stone.tech } : null,
  };
}

/** 直前の手の短い説明。例: 「直」で兵を取った */
export function tellMove(t: TimelineEntry | undefined): string | null {
  const m = lastMove(t);
  if (!m || !t || t.ev.e !== 'act') return null;
  const name = TECHS[m.tech].name;
  const parts: string[] = [];
  if (m.fallen) parts.push(t.ev.a.kind === 'shoot' ? `「${name}」で${pieceName(m.fallen.piece)}を射た` : `「${name}」で${pieceName(m.fallen.piece)}を取った`);
  if (m.learned) parts.push(`「${TECHS[m.learned.tech].name}」を覚えた`);
  if (!parts.length) parts.push(`「${name}」で${pieceName(t.ev.a.piece)}を動かした`);
  if (onThrone(t.after, m.side) && isKing(t.ev.a.piece)) parts.push('玉座に着いた');
  return parts.join('。');
}

export interface Alarm {
  /** 相手の王が玉座にいて、この番で取らないと負ける */
  foeOnThrone: boolean;
  /** 自分の王が次に取られうる */
  kingInDanger: boolean;
  /** 次に取られうる自分の駒 */
  threatened: Set<PieceId>;
}

export function alarmFor(s: GameState, side: Side): Alarm {
  const foe = (1 - side) as Side;
  if (s.phase !== 'play') return { foeOnThrone: false, kingInDanger: false, threatened: new Set() };
  const threatened = new Set(captures(s, foe).keys());
  return { foeOnThrone: onThrone(s, foe), kingInDanger: threatened.has(kingOf(side)), threatened };
}

export interface Recap {
  /** 側ごとの最後の3枚 */
  techs: [TechId[], TechId[]];
  /** 側ごとの、覚えた順の技 */
  learned: [TechId[], TechId[]];
  /** 側ごとの、取った兵の数 */
  taken: [number, number];
  /** 側ごとの、いちばん使った覚えた技 */
  favorite: [TechId | null, TechId | null];
  /** この対局で誰も覚えなかった技 */
  unseen: TechId[];
}

export function recap(timeline: readonly TimelineEntry[]): Recap {
  const end = timeline[timeline.length - 1].after;
  const learned: [TechId[], TechId[]] = [[], []];
  const count = [new Map<TechId, number>(), new Map<TechId, number>()];
  for (const t of timeline) {
    const m = lastMove(t);
    if (!m) continue;
    if (m.learned) learned[m.side].push(m.learned.tech);
    if (STONE_TECHS.includes(m.tech)) count[m.side].set(m.tech, (count[m.side].get(m.tech) ?? 0) + 1);
  }
  const favorite = count.map((c) => [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) as Recap['favorite'];
  return {
    techs: [end.hands[0].techs, end.hands[1].techs],
    learned,
    taken: [4 - soldiers(end, 1), 4 - soldiers(end, 0)],
    favorite,
    unseen: STONE_TECHS.filter((t) => !learned[0].includes(t) && !learned[1].includes(t)),
  };
}
