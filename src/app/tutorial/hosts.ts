/** 遊び方の課題と #41057 最終問題のホスト（判定・やり直し）。 */
import { CryptoRng, applyEvent, currentSide, describeAction, type Action, type GameEvent, type GameState, type Side } from '../../engine/index.ts';
import { Emitter, type ClockView, type GameHost, type RematchView, type TimelineEntry } from '../game/host.ts';
import { markLesson } from '../storage.ts';
import { forcesKill, pickResponse, record41057, responseKinds } from './final41057.ts';
import type { Lesson } from './lessons.ts';

export type LessonPhase = 'try' | 'solved' | 'missed' | 'waiting';

abstract class PracticeBase implements GameHost {
  abstract readonly kind: 'lesson' | 'practice';
  readonly names: [string, string] = ['あなた', '相手'];
  state!: GameState;
  timeline: TimelineEntry[] = [];
  phase: LessonPhase = 'try';
  message: string | null = null;
  protected em = new Emitter();
  protected timer: ReturnType<typeof setTimeout> | null = null;
  protected readonly side: Side = 0;

  controls(): Side | null {
    if (this.phase !== 'try' || this.state.phase !== 'play') return null;
    return currentSide(this.state) === this.side ? this.side : null;
  }
  viewSide(): Side {
    return this.side;
  }
  mySide(): Side | null {
    return this.side;
  }
  status(): string | null {
    return this.message;
  }
  clock(): ClockView | null {
    return null;
  }
  rematch(): RematchView | null {
    return null;
  }
  subscribe(fn: () => void): () => void {
    return this.em.subscribe(fn);
  }
  resign(): void {}
  protected push(ev: GameEvent): GameState {
    const after = applyEvent(this.state, ev);
    this.timeline.push({ ev, before: this.state, after });
    this.state = after;
    return after;
  }
  abstract submit(side: Side, a: Action): void;
  abstract reset(): void;
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}

export class LessonHost extends PracticeBase {
  readonly kind = 'lesson' as const;
  readonly lesson: Lesson;
  constructor(lesson: Lesson) {
    super();
    this.lesson = lesson;
    this.reset();
  }
  reset(): void {
    this.state = this.lesson.build();
    this.timeline = [];
    this.phase = 'try';
    this.message = null;
    this.em.emit();
  }
  submit(side: Side, a: Action): void {
    if (this.controls() !== side) return;
    const before = this.state;
    const after = this.push({ e: 'act', side, a });
    if (this.lesson.check(before, a, after)) {
      this.phase = 'solved';
      this.message = this.lesson.success;
      markLesson(this.lesson.id);
    } else {
      this.phase = 'missed';
      this.message = this.lesson.miss(before, a, after);
    }
    this.em.emit();
  }
}

/** #41057 最終問題。前半: 後手がどう応じても王を倒せる形を作る。後半: 応手のあとで王を倒す。 */
export class FinalHost extends PracticeBase {
  readonly kind = 'practice' as const;
  stage: 'setup' | 'kill' = 'setup';
  /** 直前の応手の候補数（駒の位置だけで区別した数） */
  kinds = 0;
  private rng = new CryptoRng();
  private startAt: 'setup' | 'kill';
  private killStart: GameState | null = null;

  constructor(startAt: 'setup' | 'kill' = 'setup') {
    super();
    this.startAt = startAt;
    this.reset();
  }

  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.phase = 'try';
    this.message = null;
    if (this.startAt === 'setup') {
      const g = record41057(24);
      this.state = g.state;
      this.timeline = g.timeline.slice();
      this.stage = 'setup';
    } else {
      const g = record41057(25);
      this.state = g.state;
      this.timeline = g.timeline.slice();
      this.respond();
    }
    this.em.emit();
  }

  /** 後半だけをもう一度（同じ応手のあとから） */
  retryKill(): void {
    if (!this.killStart) return this.reset();
    this.state = this.killStart;
    while (this.timeline.length && this.timeline[this.timeline.length - 1].after !== this.killStart) this.timeline.pop();
    this.phase = 'try';
    this.message = 'もう一度。王を倒す手があります。';
    this.em.emit();
  }

  private respond(prefix?: string): void {
    this.stage = 'kill';
    this.phase = 'waiting';
    this.message = prefix ? `${prefix} 後手が応じます…` : '後手が応じます…';
    this.kinds = responseKinds(this.state);
    this.em.emit();
    this.timer = setTimeout(() => {
      const r = pickResponse(this.state, this.rng);
      const desc = describeAction(this.state, 1, r);
      this.push({ e: 'act', side: 1, a: r });
      this.killStart = this.state;
      this.phase = 'try';
      this.message = `後手は「${desc}」と応じた。王を倒そう！`;
      this.em.emit();
    }, prefix ? 1600 : 900);
  }

  submit(side: Side, a: Action): void {
    if (this.controls() !== side) return;
    const before = this.state;
    const after = this.push({ e: 'act', side, a });
    if (this.stage === 'setup') {
      if (after.result?.winner === 0) {
        this.phase = 'solved';
        this.message = 'いきなり王を倒した！';
        markLesson('final41057');
      } else {
        const r = forcesKill(after, 0);
        if (r.ok) {
          this.respond('よい形！ 後手のどの応手にも、王を倒す手が残る。');
          return;
        }
        this.phase = 'missed';
        this.message = r.counter
          ? `この形だと、後手が「${describeAction(after, 1, r.counter)}」と応じたとき王を倒せない。`
          : 'この形では王を倒しきれない。';
      }
    } else if (after.result?.winner === 0) {
      this.phase = 'solved';
      this.message = `王を倒した！ 後手の応手は駒の位置で数えて${this.kinds}通り。どれにも勝ち筋が残っていた。`;
      markLesson('final41057');
    } else {
      this.phase = 'missed';
      this.message = `その手（${describeAction(before, 0, a)}）では王を倒せない。`;
    }
    this.em.emit();
  }
}
