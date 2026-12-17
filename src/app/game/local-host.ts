/** 同じ端末の対戦と CPU 戦のホスト。1手ごとに端末内へ保存し、途中から再開できる。 */
import type { CpuLevel } from '../../ai/cpu.ts';
import { CryptoRng, RULES_VERSION, type Action, type Side } from '../../engine/index.ts';
import { addHistory, clearSave, writeSave, type SavedGame, type SeriesInfo } from '../storage.ts';
import { CpuClient } from './cpu-client.ts';
import { Emitter, LocalGame, type ClockView, type GameHost, type RematchView } from './host.ts';

export interface LocalInit {
  mode: 'hotseat' | 'cpu';
  series: SeriesInfo;
  level?: CpuLevel;
  resume?: SavedGame;
  /** 同じ端末の対戦で、手番の側を盤の下にするか */
  rotate?: () => boolean;
  onRematch?: (next: SeriesInfo) => void;
}

/** CPUが指すまでに最低限おく間（前の手の動きを見終える時間） */
const CPU_PAUSE_MS = 1100;

export function newMatchId(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return `L${Date.now().toString(36)}${a[0].toString(36)}${a[1].toString(36)}`.slice(0, 20);
}

export function newSeries(players: [string, string], first?: 0 | 1): SeriesInfo {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return { players, first: first ?? ((a[0] & 1) as 0 | 1), games: 1, wins: [0, 0], draws: 0 };
}

export class LocalHost implements GameHost {
  readonly kind: 'hotseat' | 'cpu';
  readonly game: LocalGame;
  readonly names: [string, string];
  readonly series: SeriesInfo;
  readonly level?: CpuLevel;
  /** CPU戦で人が持つ側 */
  readonly human: Side | null;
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
    this.names = [init.series.players[init.series.first], init.series.players[1 - init.series.first]];
    // CPU戦は players[0] が人。first=0 なら人が先手
    this.human = init.mode === 'cpu' ? (init.series.first as Side) : null;
    this.game = new LocalGame(new CryptoRng(), init.resume ? { matchId: init.resume.matchId, events: init.resume.events } : { matchId: newMatchId() });
    if (init.mode === 'cpu') this.cpu = new CpuClient();
    this.afterChange();
  }

  get state() {
    return this.game.state;
  }
  get timeline() {
    return this.game.timeline;
  }

  controls(): Side | null {
    const s = this.game.state;
    if (s.phase !== 'play' || (this.kind === 'cpu' && s.turn !== this.human)) return null;
    return s.turn;
  }
  viewSide(): Side {
    if (this.kind === 'cpu') return this.human!;
    return this.rotate() && this.game.state.phase === 'play' ? this.game.state.turn : 0;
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
    this.game.act(a);
    this.afterChange();
  }

  resign(side: Side): void {
    if (this.game.state.phase === 'over' || (this.kind === 'cpu' && side !== this.human)) return;
    this.cpu?.cancel();
    this.game.resign(side);
    this.afterChange();
  }

  /** 待った: CPU戦では自分の直前の手の前まで、同じ端末では1手戻す */
  undo(): (() => void) | null {
    const s = this.game.state;
    if (s.phase !== 'play' || this.statusText) return null;
    const tl = this.game.timeline;
    let n = tl.length;
    do n--;
    while (n > 0 && this.kind === 'cpu' && !(tl[n].ev.e === 'act' && tl[n].before.turn === this.human));
    if (n < 1) return null;
    return () => {
      this.thinkingFor = -1;
      this.game.rewind(n);
      this.afterChange();
    };
  }

  rematch(): RematchView | null {
    if (this.game.state.phase !== 'over' || !this.onRematch) return null;
    const next: SeriesInfo = { ...this.series, first: (1 - this.series.first) as 0 | 1, games: this.series.games + 1 };
    return { label: 'もう一局（先後を入れ替え）', enabled: true, request: () => this.onRematch?.(next) };
  }

  private afterChange(): void {
    const s = this.game.state;
    if (s.phase !== 'over') this.save();
    else if (!this.finished) {
      this.finished = true;
      this.statusText = null;
      clearSave();
      const w = s.result!.winner;
      if (w === null) this.series.draws++;
      else this.series.wins[w === 0 ? this.series.first : 1 - this.series.first]++;
      addHistory({
        matchId: s.matchId,
        mode: this.kind,
        endedAt: Date.now(),
        names: this.names,
        result: s.result!,
        rules: s.rules,
        events: this.game.events,
        mySide: this.human,
        level: this.level,
      });
    }
    this.em.emit();
    this.askCpu();
  }

  private save(): void {
    writeSave({
      mode: this.kind,
      matchId: this.game.state.matchId,
      rules: RULES_VERSION,
      events: this.game.events,
      level: this.level,
      series: this.series,
      savedAt: Date.now(),
    });
  }

  private askCpu(): void {
    const s = this.game.state;
    if (!this.cpu || this.disposed || s.phase !== 'play' || s.turn === this.human || this.thinkingFor === s.version) return;
    this.thinkingFor = s.version;
    this.statusText = 'CPUが考えています';
    this.em.emit();
    const started = performance.now();
    const same = () => !this.disposed && this.game.state === s;
    this.cpu
      .request(s, this.level ?? 'beginner')
      .then((a) => {
        if (!same()) return; // 古い局面への答えは捨てる
        this.timer = setTimeout(
          () => {
            this.timer = null;
            if (!same()) return;
            this.statusText = null;
            this.game.act(a);
            this.afterChange();
          },
          Math.max(0, CPU_PAUSE_MS - (performance.now() - started)),
        );
      })
      .catch((e: Error) => {
        if (!same() || e.message === 'cancelled') return;
        this.thinkingFor = -1;
        this.statusText = 'CPUの考えが止まりました。やり直しています';
        this.em.emit();
        this.timer = setTimeout(() => this.askCpu(), 800);
      });
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.cpu?.dispose();
  }
}
