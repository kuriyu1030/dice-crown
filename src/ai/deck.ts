/**
 * 公開された配札の履歴から、次のラウンドの札としてありうる候補を推定する。
 * 山の順番（非公開）は使わない。サンプリングは一様で、CPUに有利な偏りを入れない。
 */
import {
  MIRROR,
  MOVE_TECHS,
  TACTIC_TECHS,
  randInt,
  rollDie,
  sortCards,
  type CardRef,
  type DealEvent,
  type GameState,
  type Rng,
  type TechId,
} from '../engine/index.ts';

interface Pile {
  owner: 'both' | 0 | 1;
  techs: readonly TechId[];
  prefix: string;
}
const STANDARD_PILES: Pile[] = [
  { owner: 'both', techs: MOVE_TECHS, prefix: 'c' },
  { owner: 0, techs: TACTIC_TECHS, prefix: 'f' },
  { owner: 1, techs: TACTIC_TECHS, prefix: 's' },
];

/** 標準モードで、次のラウンドに出る可能性がある札（山ごと）。 */
export function remainingPiles(history: readonly DealEvent[], nextRound: number): { pile: Pile; left: TechId[] }[] {
  const reshuffle = nextRound === 1 || (nextRound - 1) % 6 === 0;
  return STANDARD_PILES.map((pile) => {
    if (reshuffle) {
      const pool = nextRound === 1 && pile.owner === 'both' ? pile.techs.filter((t) => t !== MIRROR) : pile.techs.slice();
      return { pile, left: pool };
    }
    const segStart = Math.floor((nextRound - 1) / 6) * 6 + 1;
    const seen = new Set<TechId>();
    for (const d of history) {
      if (d.round < segStart || d.round >= nextRound) continue;
      for (const c of d.cards) if (c.owner === pile.owner) seen.add(c.tech);
    }
    const left = pile.techs.filter((t) => !seen.has(t));
    return { pile, left: left.length ? left : pile.techs.slice() };
  });
}

/** 次のラウンドの配札を一様に1つ作る（探索の見込み計算用）。 */
export function sampleNextDeal(s: GameState, history: readonly DealEvent[], rng: Rng): DealEvent {
  const round = s.round + 1;
  const cards: CardRef[] = [];
  if (s.config.dealMode === 'standard') {
    for (const { pile, left } of remainingPiles(history, round)) {
      const t = left[randInt(rng, left.length)];
      cards.push({ id: `${pile.prefix}${t}`, tech: t, owner: pile.owner });
    }
  } else {
    // 比較実験の設定では、今の札をそのまま仮定する
    cards.push(...s.cards);
  }
  const roll = () => [rollDie(rng), rollDie(rng), rollDie(rng), rollDie(rng)];
  return { e: 'deal', round, dice: [roll(), roll()], cards: sortCards(cards) };
}
