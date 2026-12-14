import { MIRROR, MOVE_TECHS, STANDARD_CONFIG, TACTIC_TECHS } from './techs.ts';
import { randInt, rollDie, shuffle, type Rng } from './rng.ts';
import type { CardRef, DealEvent, GameState, RulesConfig, Side, TechId } from './types.ts';

/**
 * 進行役（未来の山と乱数を持つ唯一の存在）。公開状態には山順を含めない。
 * CPU・クライアントにはこのオブジェクトを渡さない。
 */
export interface Dealer {
  next(state: GameState): DealEvent;
}

/** 山の状態（非公開）。保存・復元用。 */
export interface DeckSnapshot {
  /** 山ごとの残り（先頭が次に公開される札） */
  decks: Record<string, TechId[]>;
}

interface DeckSpec {
  key: string;
  techs: readonly TechId[];
  owner: 'both' | Side;
  /** カードIDの接頭辞 */
  prefix: string;
}

function deckSpecs(config: RulesConfig): DeckSpec[] {
  switch (config.dealMode) {
    case 'twoCommon':
      return [
        { key: 'common', techs: MOVE_TECHS, owner: 'both', prefix: 'c' },
        { key: 'commonTactic', techs: TACTIC_TECHS, owner: 'both', prefix: 't' },
      ];
    case 'twoPersonal':
      return [
        { key: 'move0', techs: MOVE_TECHS, owner: 0, prefix: 'f' },
        { key: 'move1', techs: MOVE_TECHS, owner: 1, prefix: 's' },
        { key: 'tactic0', techs: TACTIC_TECHS, owner: 0, prefix: 'f' },
        { key: 'tactic1', techs: TACTIC_TECHS, owner: 1, prefix: 's' },
      ];
    default:
      return [
        { key: 'common', techs: MOVE_TECHS, owner: 'both', prefix: 'c' },
        { key: 'personal0', techs: TACTIC_TECHS, owner: 0, prefix: 'f' },
        { key: 'personal1', techs: TACTIC_TECHS, owner: 1, prefix: 's' },
      ];
  }
}

/** 標準の配札: 第1Rは共通=鏡渡り以外から1枚、個人=両者同じ1種。第7・13Rに各山を混ぜ直す。 */
export class RandomDealer implements Dealer {
  private rng: Rng;
  private config: RulesConfig;
  private decks: Record<string, TechId[]> = {};

  constructor(rng: Rng, config: RulesConfig = STANDARD_CONFIG, snapshot?: DeckSnapshot) {
    this.rng = rng;
    this.config = config;
    if (snapshot) this.decks = cloneDecks(snapshot.decks);
  }

  snapshot(): DeckSnapshot {
    return { decks: cloneDecks(this.decks) };
  }

  next(state: GameState): DealEvent {
    const round = state.round + 1;
    const specs = deckSpecs(this.config);
    const cards: CardRef[] = [];
    if (round === 1) {
      // 同じ技の組（移動札・戦術札）は両者で同期する
      const syncPick = new Map<string, TechId>();
      for (const spec of specs) {
        const group = spec.techs === MOVE_TECHS ? 'move' : 'tactic';
        let pick = syncPick.get(group);
        if (pick === undefined) {
          const pool = group === 'move' ? spec.techs.filter((t) => t !== MIRROR) : spec.techs;
          pick = pool[randInt(this.rng, pool.length)];
          syncPick.set(group, pick);
        }
        const p = pick;
        this.decks[spec.key] = shuffle(
          this.rng,
          spec.techs.filter((t) => t !== p),
        );
        cards.push({ id: `${spec.prefix}${p}`, tech: p, owner: spec.owner });
      }
    } else {
      const reshuffle = (round - 1) % 6 === 0; // 第7・第13ラウンド
      for (const spec of specs) {
        if (reshuffle || !this.decks[spec.key] || this.decks[spec.key].length === 0) {
          this.decks[spec.key] = shuffle(this.rng, spec.techs);
        }
        const t = this.decks[spec.key].shift()!;
        cards.push({ id: `${spec.prefix}${t}`, tech: t, owner: spec.owner });
      }
    }
    const dice: [number[], number[]] =
      round === 1 && this.config.firstDice
        ? [this.config.firstDice.slice(), this.config.firstDice.slice()]
        : [roll4(this.rng), roll4(this.rng)];
    return { e: 'deal', round, dice, cards: sortCards(cards) };
  }
}

function roll4(rng: Rng): number[] {
  return [rollDie(rng), rollDie(rng), rollDie(rng), rollDie(rng)];
}
function cloneDecks(d: Record<string, TechId[]>): Record<string, TechId[]> {
  const out: Record<string, TechId[]> = {};
  for (const k of Object.keys(d)) out[k] = d[k].slice();
  return out;
}
/** 表示順: 共通 → 先手 → 後手、同じ所有者内は技ID順 */
export function sortCards(cards: CardRef[]): CardRef[] {
  const rank = (c: CardRef) => (c.owner === 'both' ? 0 : c.owner === 0 ? 1 : 2);
  return cards.slice().sort((a, b) => rank(a) - rank(b) || a.tech - b.tech);
}

/** 固定配札（テスト・練習問題・記録の再生用）。本番通信では使わない。 */
export class ScriptedDealer implements Dealer {
  private deals: DealEvent[];
  constructor(deals: DealEvent[]) {
    this.deals = deals;
  }
  next(state: GameState): DealEvent {
    const d = this.deals.find((x) => x.round === state.round + 1);
    if (!d) throw new Error(`第${state.round + 1}ラウンドの配札が用意されていません`);
    return d;
  }
}

/** 標準モードの配札イベントを簡単に作る（テスト・練習用）。 */
export function makeDeal(round: number, dice: [number[], number[]], common: TechId, p0: TechId, p1: TechId): DealEvent {
  return {
    e: 'deal',
    round,
    dice,
    cards: [
      { id: `c${common}`, tech: common, owner: 'both' },
      { id: `f${p0}`, tech: p0, owner: 0 },
      { id: `s${p1}`, tech: p1, owner: 1 },
    ],
  };
}
