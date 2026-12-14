import { applyEvent, nextAutoEvent } from './apply.ts';
import type { Dealer } from './dealer.ts';
import { stateHash } from './hash.ts';
import { createGame } from './state.ts';
import { STANDARD_CONFIG } from './techs.ts';
import type { Action, GameEvent, GameState, RulesConfig, Side } from './types.ts';

export type EventSink = (ev: GameEvent, after: GameState) => void;

/**
 * 人の判断が必要になるまで自動イベント（配札・自動放棄）を進める。
 * 決着後は配札も出目生成もしない。
 */
export function advance(state: GameState, dealer: Dealer, sink: EventSink): GameState {
  let s = state;
  for (let guard = 0; guard < 1000; guard++) {
    if (s.phase === 'over') return s;
    let ev: GameEvent | null;
    if (s.phase === 'deal') ev = dealer.next(s);
    else ev = nextAutoEvent(s);
    if (!ev) return s;
    s = applyEvent(s, ev);
    sink(ev, s);
  }
  throw new Error('自動進行が終わりません');
}

/** 記録済みイベント列から局面を再生する（乱数を使わない）。 */
export function replay(
  matchId: string,
  events: readonly GameEvent[],
  config: RulesConfig = STANDARD_CONFIG,
  onStep?: (s: GameState, ev: GameEvent, index: number) => void,
): GameState {
  let s = createGame(matchId, config);
  events.forEach((ev, i) => {
    s = applyEvent(s, ev);
    onStep?.(s, ev, i);
  });
  return s;
}

/** 端末内の対局（同端末・CPU・練習・自動対戦）で使う進行管理。 */
export class LocalMatch {
  state: GameState;
  readonly events: GameEvent[];
  readonly hashes: string[];
  private dealer: Dealer;

  constructor(
    matchId: string,
    dealer: Dealer,
    config: RulesConfig = STANDARD_CONFIG,
    restore?: { events: GameEvent[]; hashes?: string[] },
  ) {
    this.dealer = dealer;
    this.events = [];
    this.hashes = [];
    if (restore) {
      this.state = replay(matchId, restore.events, config, (s, ev) => {
        this.events.push(ev);
        this.hashes.push(stateHash(s));
      });
    } else {
      this.state = createGame(matchId, config);
    }
    this.settle();
  }

  private readonly sink: EventSink = (ev, after) => {
    this.events.push(ev);
    this.hashes.push(stateHash(after));
  };

  private settle(): void {
    this.state = advance(this.state, this.dealer, this.sink);
  }

  /** 行動を確定する。返り値はこの操作で追加されたイベント（自動の配札・放棄を含む）。 */
  act(side: Side, action: Action): GameEvent[] {
    const before = this.events.length;
    const ev: GameEvent = { e: 'act', side, a: action };
    this.state = applyEvent(this.state, ev);
    this.sink(ev, this.state);
    this.settle();
    return this.events.slice(before);
  }

  resign(side: Side): GameEvent[] {
    const ev: GameEvent = { e: 'resign', side };
    this.state = applyEvent(this.state, ev);
    this.sink(ev, this.state);
    return [ev];
  }
}
