/** 遊び方のホスト。決まった局面から始め、決まった結果（ダイス・石・相手の手）で進める */
import { applyEvent, parseSq, type Action, type GameEvent, type GameState, type Side } from '../../engine/index.ts';
import type { Coach } from '../game/coach.ts';
import { Emitter, type GameHost, type TimelineEntry } from '../game/host.ts';
import { LESSONS, spotSquares } from './lessons.ts';

/** 相手が指すまでの間（ms） */
const REPLY_MS = 800;

export class LessonHost implements GameHost {
  readonly kind = 'lesson' as const;
  readonly names: [string, string] = ['あなた', '相手'];
  state: GameState;
  timeline: TimelineEntry[] = [];
  private lesson = 0;
  private turn = 0;
  private solved = false;
  private em = new Emitter();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly onDone: () => void;
  private readonly onQuit: () => void;

  constructor(on: { done(): void; quit(): void }) {
    this.onDone = on.done;
    this.onQuit = on.quit;
    this.state = this.opening();
  }

  private opening(): GameState {
    return { ...LESSONS[this.lesson].start, matchId: `lesson${this.lesson}` };
  }
  private push(ev: GameEvent): void {
    const after = applyEvent(this.state, ev);
    this.timeline = [...this.timeline, { ev, before: this.state, after }];
    this.state = after;
  }

  coach(): Coach {
    const t = LESSONS[this.lesson].turns[this.turn];
    const s = this.state;
    const total = LESSONS.reduce((n, l) => n + l.turns.length, 0);
    const step = LESSONS.slice(0, this.lesson).reduce((n, l) => n + l.turns.length, 0) + this.turn + 1;
    const last = step === total;
    return {
      step,
      total,
      ...(this.solved ? t.done : { title: t.title, text: t.text }),
      spot: spotSquares(t.spot),
      slot: t.slot,
      foeHand: t.foeHand,
      // 技石は必ず覚える（課題の筋書きを1つにするため）
      allow: (a) => a.take !== -1 && t.allow(s, a),
      next: this.solved && !this.timer ? { label: last ? '対局へ' : '次へ', go: () => this.next() } : null,
      quit: this.onQuit,
    };
  }

  private next(): void {
    const l = LESSONS[this.lesson];
    if (this.turn + 1 < l.turns.length) this.turn++;
    else if (this.lesson + 1 < LESSONS.length) {
      this.lesson++;
      this.turn = 0;
      this.timeline = [];
      this.state = this.opening();
    } else return this.onDone();
    this.solved = false;
    this.em.emit();
  }

  controls(): Side | null {
    return this.state.phase === 'play' && this.state.turn === 0 && !this.solved ? 0 : null;
  }
  submit(side: Side, a: Action): void {
    const t = LESSONS[this.lesson].turns[this.turn];
    if (this.controls() !== side || !this.coach().allow(a)) return;
    this.push({ e: 'act', side, a, roll: t.roll, ...(t.stone ? { stone: { sq: parseSq(t.stone[0]), tech: t.stone[1] } } : {}) });
    this.solved = true;
    if (t.reply) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.push(t.reply!);
        this.em.emit();
      }, REPLY_MS);
    }
    this.em.emit();
  }

  viewSide(): Side {
    return 0;
  }
  mySide(): Side {
    return 0;
  }
  resign(): void {}
  status(): string | null {
    return null;
  }
  clock(): null {
    return null;
  }
  rematch(): null {
    return null;
  }
  subscribe(fn: () => void): () => void {
    return this.em.subscribe(fn);
  }
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
