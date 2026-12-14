/**
 * 対局画面に状態を渡す「ホスト」。端末内（同端末・CPU・練習）と通信対戦で同じ形にする。
 * 画面はホストの state / timeline を読み、submit で行動を送るだけ。ルールの判定はエンジンが行う。
 */
import {
  advance,
  applyEvent,
  createGame,
  currentSide,
  nextAutoEvent,
  STANDARD_CONFIG,
  type Action,
  type Dealer,
  type GameEvent,
  type GameState,
  type RulesConfig,
  type Side,
} from '../../engine/index.ts';

export interface TimelineEntry {
  ev: GameEvent;
  before: GameState;
  after: GameState;
}

export interface ClockView {
  /** 各側の残り時間（ms）。基準時刻 at（performance.now()）時点の値 */
  remain: [number, number];
  /** 時計が動いている側 */
  running: Side | null;
  at: number;
}

export interface RematchView {
  /** ボタンの表示 */
  label: string;
  /** 押せるか */
  enabled: boolean;
  /** 補足（相手の同意待ちなど） */
  note?: string;
  request(): void;
}

export type HostKind = 'hotseat' | 'cpu' | 'online' | 'lesson' | 'practice';

export interface GameHost {
  readonly kind: HostKind;
  readonly state: GameState;
  readonly timeline: readonly TimelineEntry[];
  /** 側ごとの表示名 [先手, 後手] */
  readonly names: [string, string];
  /** いまこの端末で操作できる側（なければ null） */
  controls(): Side | null;
  /** 盤の下側に置く側 */
  viewSide(): Side;
  /** この端末の利用者の側（同端末対戦は null） */
  mySide(): Side | null;
  submit(side: Side, a: Action): void;
  resign(side: Side): void;
  subscribe(fn: () => void): () => void;
  /** 画面に出す状況（CPU思考中・接続待ちなど） */
  status(): string | null;
  clock(): ClockView | null;
  rematch(): RematchView | null;
  /** 確定後の取り消しを許すか（通信対戦では不可） */
  readonly allowUndo?: boolean;
  dispose(): void;
}

/** 端末内の対局の進行（配札と自動放棄を含む）。タイムラインに前後の局面を残す。 */
export class LocalGame {
  state: GameState;
  readonly timeline: TimelineEntry[] = [];
  private dealer: Dealer | null;

  constructor(dealer: Dealer | null, init: { matchId: string; config?: RulesConfig; events?: GameEvent[]; initial?: GameState }) {
    this.dealer = dealer;
    let s = init.initial ?? createGame(init.matchId, init.config ?? STANDARD_CONFIG);
    for (const ev of init.events ?? []) {
      const after = applyEvent(s, ev);
      this.timeline.push({ ev, before: s, after });
      s = after;
    }
    this.state = s;
    this.settle();
  }

  get events(): GameEvent[] {
    return this.timeline.map((t) => t.ev);
  }

  private settle(): void {
    let prev = this.state;
    const sink = (ev: GameEvent, after: GameState) => {
      this.timeline.push({ ev, before: prev, after });
      prev = after;
    };
    if (this.dealer) {
      this.state = advance(this.state, this.dealer, sink);
      return;
    }
    // 配札のない練習局面: 自動放棄だけ進める
    for (let guard = 0; guard < 16; guard++) {
      const ev = this.state.phase === 'play' ? nextAutoEvent(this.state) : null;
      if (!ev) break;
      const after = applyEvent(this.state, ev);
      sink(ev, after);
      this.state = after;
    }
  }

  /** 行動を確定する。違法なら例外（状態は変わらない）。 */
  act(side: Side, a: Action): GameEvent[] {
    if (side !== currentSide(this.state)) throw new Error('手番ではありません');
    const before = this.timeline.length;
    const ev: GameEvent = { e: 'act', side, a };
    const after = applyEvent(this.state, ev);
    this.timeline.push({ ev, before: this.state, after });
    this.state = after;
    this.settle();
    return this.timeline.slice(before).map((t) => t.ev);
  }

  resign(side: Side): void {
    const ev: GameEvent = { e: 'resign', side };
    const after = applyEvent(this.state, ev);
    this.timeline.push({ ev, before: this.state, after });
    this.state = after;
  }
}

/** 購読の小さな仕組み */
export class Emitter {
  private fns = new Set<() => void>();
  subscribe(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  emit(): void {
    for (const fn of [...this.fns]) fn();
  }
}

/** 保存済みのイベント列から再生用のタイムラインを作る */
export function timelineFromEvents(matchId: string, config: RulesConfig, events: readonly GameEvent[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  let s = createGame(matchId, config);
  for (const ev of events) {
    const after = applyEvent(s, ev);
    out.push({ ev, before: s, after });
    s = after;
  }
  return out;
}
