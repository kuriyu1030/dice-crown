/** 同じ端末の対戦と CPU 戦のホスト。1手ごとに端末内へ保存し、途中から再開できる。 */
import { CPU_LEVEL_NAME, type CpuLevel } from '../../ai/cpu.ts';
import {
  CryptoRng,
  RandomDealer,
  RULES_VERSION,
  STANDARD_CONFIG,
  currentSide,
  type Action,
  type DealEvent,
  type Side,
} from '../../engine/index.ts';
import { addHistory, clearSave, writeSave, type SavedGame, type SeriesInfo } from '../storage.ts';
import { CpuClient } from './cpu-client.ts';
import { Emitter, LocalGame, type ClockView, type GameHost, type RematchView } from './host.ts';

export interface LocalInit {
  mode: 'hotseat' | 'cpu';
  series: SeriesInfo;
  level?: CpuLevel;
  resume?: SavedGame;
  rotate?: () => boolean;
  onRematch?: (next: SeriesInfo) => void;
}

export function newMatchId(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return `L${Date.now().toString(36)}${a[0].toString(36)}${a[1].toString(36)}`.slice(0, 20);
}

export function newSeries(players: [string, string]): SeriesInfo {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  // 最初の対局の先手は無作為
  return { players, first: (a[0] & 1) as 0 | 1, games: 1, wins: [0, 0], draws: 0 };
}

export class LocalHost implements GameHost {
  readonly kind: 'hotseat' | 'cpu';
  readonly game: LocalGame;
  readonly names: [string, string];
  readonly series: SeriesInfo;
  readonly level?: CpuLevel;
  /** CPU戦で人が持つ側 */
  readonly human: Side | null;
  private dealer: RandomDealer;
  private em = new Emitter();
  private cpu: CpuClient | null = null;
  private thinkingFor = -1;
  private statusText: string | null = null;
  private disposed = false;
  private finished = false;
  private rotate: () => boolean;
  private onRematch?: (next: SeriesInfo) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(init: LocalInit) {
    this.kind = init.mode;
    this.series = init.series;
    this.level = init.level;
    this.rotate = init.rotate ?? (() => false);
    this.onRematch = init.onRematch;
    const firstName = init.series.players[init.series.first];
    const secondName = init.series.players[1 - init.series.first];
    this.names = [firstName, secondName];
    // CPU戦は players[0] が人。first=0 なら人が先手
    this.human = init.mode === 'cpu' ? (init.series.first as Side) : null;
    if (init.resume) {
      this.dealer = new RandomDealer(new CryptoRng(), init.resume.config, init.resume.deck);
      this.game = new LocalGame(this.dealer, { matchId: init.resume.matchId, config: init.resume.config, events: init.resume.events });
    } else {
      this.dealer = new RandomDealer(new CryptoRng(), STANDARD_CONFIG);
      this.game = new LocalGame(this.dealer, { matchId: newMatchId(), config: STANDARD_CONFIG });
    }
    if (init.mode === 'cpu') this.cpu = new CpuClient();
    this.afterChange(false);
  }

  get state() {
    return this.game.state;
  }
  get timeline() {
    return this.game.timeline;
  }

  controls(): Side | null {
    const s = this.game.state;
    if (s.phase !== 'play') return null;
    const side = currentSide(s);
    if (this.kind === 'cpu' && side !== this.human) return null;
    return side;
  }
  viewSide(): Side {
    if (this.kind === 'cpu') return this.human!;
    return this.rotate() && this.game.state.phase === 'play' ? currentSide(this.game.state) : 0;
  }
  mySide(): Side | null {
    return this.human;
  }
  status(): string | null {
    return this.statusText;
  }
  clock(): ClockView | null {
    return null;
  }
  subscribe(fn: () => void): () => void {
    return this.em.subscribe(fn);
  }

  submit(side: Side, a: Action): void {
    if (this.controls() !== side) return;
    this.game.act(side, a);
    this.afterChange(true);
  }

  resign(side: Side): void {
    if (this.game.state.phase === 'over') return;
    if (this.kind === 'cpu' && side !== this.human) return;
    this.cpu?.cancel();
    this.game.resign(side);
    this.afterChange(true);
  }

  rematch(): RematchView | null {
    if (this.game.state.phase !== 'over' || !this.onRematch) return null;
    const next: SeriesInfo = { ...this.series, first: (1 - this.series.first) as 0 | 1, games: this.series.games + 1 };
    return {
      label: '先後を入れ替えて再戦',
      enabled: true,
      request: () => this.onRematch?.(next),
    };
  }

  private history(): DealEvent[] {
    return this.game.events.filter((e): e is DealEvent => e.e === 'deal');
  }

  private afterChange(emit: boolean): void {
    const s = this.game.state;
    if (s.phase === 'over') {
      if (!this.finished) {
        this.finished = true;
        this.statusText = null;
        clearSave();
        const r = s.result!;
        if (r.winner === null) this.series.draws++;
        else {
          const playerIdx = r.winner === 0 ? this.series.first : 1 - this.series.first;
          this.series.wins[playerIdx]++;
        }
        addHistory({
          matchId: s.matchId,
          mode: this.kind,
          endedAt: Date.now(),
          names: this.names,
          result: r,
          rules: s.rules,
          config: s.config,
          events: this.game.events,
          mySide: this.human,
          level: this.level,
        });
      }
    } else {
      this.save();
    }
    if (emit) this.em.emit();
    this.maybeCpu();
  }

  private save(): void {
    const s = this.game.state;
    writeSave({
      mode: this.kind,
      matchId: s.matchId,
      rules: RULES_VERSION,
      config: s.config,
      events: this.game.events,
      deck: this.dealer.snapshot(),
      names: this.names,
      human: this.human ?? undefined,
      level: this.level,
      series: this.series,
      savedAt: Date.now(),
    });
  }

  private maybeCpu(): void {
    const s = this.game.state;
    if (!this.cpu || this.disposed || s.phase !== 'play') return;
    const side = currentSide(s);
    if (side === this.human) return;
    if (this.thinkingFor === s.version) return;
    this.thinkingFor = s.version;
    this.statusText = `CPU（${CPU_LEVEL_NAME[this.level ?? 'standard']}）が考えています…`;
    this.em.emit();
    const started = performance.now();
    const version = s.version;
    this.cpu
      .request(s, this.level ?? 'standard', this.history())
      .then((a) => {
        if (this.disposed || this.game.state.version !== version) return; // 古い局面の思考は捨てる
        const wait = Math.max(0, 650 - (performance.now() - started));
        this.timer = setTimeout(() => {
          this.timer = null;
          if (this.disposed || this.game.state.version !== version) return;
          this.statusText = null;
          try {
            this.game.act(side, a);
          } catch {
            this.statusText = 'CPUの手を適用できませんでした。';
          }
          this.afterChange(true);
        }, wait);
      })
      .catch((e: Error) => {
        if (this.disposed || e.message === 'cancelled') return;
        this.thinkingFor = -1;
        this.statusText = 'CPUの思考に失敗しました。もう一度試します…';
        this.em.emit();
        this.timer = setTimeout(() => this.maybeCpu(), 800);
      });
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.cpu?.dispose();
  }
}
