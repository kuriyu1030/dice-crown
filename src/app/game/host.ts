/**
 * 対局画面に状態を渡す「ホスト」。端末内（同じ端末・CPU・遊び方）と通信対戦で同じ形にする。
 * 画面はホストの state / timeline を読み、submit で手を送るだけ。ルールの判定はエンジンが行う。
 */
import { applyEvent, createGame, dealStart, rollFor, type Action, type GameEvent, type GameState, type Rng, type Side } from '../../engine/index.ts';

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
  label: string;
  enabled: boolean;
  /** 補足（相手の同意待ちなど） */
  note?: string;
  request(): void;
}

export type HostKind = 'hotseat' | 'cpu' | 'online' | 'lesson';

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
  /** この端末の利用者の側（同じ端末の対戦は null） */
  mySide(): Side | null;
  submit(side: Side, a: Action): void;
  resign(side: Side): void;
  subscribe(fn: () => void): () => void;
  /** 画面に出す状況（CPUが考え中・接続待ちなど） */
  status(): string | null;
  clock(): ClockView | null;
  rematch(): RematchView | null;
  /** 直前の自分の手を取り消せるなら、その処理 */
  undo?(): (() => void) | null;
  dispose(): void;
}

/** 端末内の対局。手を受け取ると乱数でダイスと技石を決め、前後の局面を記録に残す */
export class LocalGame {
  state: GameState;
  timeline: TimelineEntry[] = [];
  private readonly rng: Rng;

  constructor(rng: Rng, init: { matchId: string; events?: readonly GameEvent[] }) {
    this.rng = rng;
    this.timeline = timelineFromEvents(init.matchId, init.events ?? []);
    this.state = this.timeline.at(-1)?.after ?? createGame(init.matchId);
    if (this.state.phase === 'ready') this.push(dealStart(rng));
  }

  get events(): GameEvent[] {
    return this.timeline.map((t) => t.ev);
  }

  private push(ev: GameEvent): void {
    const after = applyEvent(this.state, ev);
    this.timeline = [...this.timeline, { ev, before: this.state, after }];
    this.state = after;
  }

  /** 手を確定する。指せない手なら例外（状態は変わらない） */
  act(a: Action): void {
    this.push(rollFor(this.state, a, this.rng));
  }

  resign(side: Side): void {
    this.push({ e: 'resign', side });
  }

  /** 記録の n 番目まで戻す */
  rewind(n: number): void {
    this.timeline = this.timeline.slice(0, n);
    this.state = this.timeline[n - 1].after;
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

/** 保存済みのイベント列から再生用の記録を作る */
export function timelineFromEvents(matchId: string, events: readonly GameEvent[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  let s = createGame(matchId);
  for (const ev of events) {
    const after = applyEvent(s, ev);
    out.push({ ev, before: s, after });
    s = after;
  }
  return out;
}
