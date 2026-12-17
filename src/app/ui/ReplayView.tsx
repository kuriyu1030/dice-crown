/** 対局を振り返る（見るだけ。対局の状態は変えない） */
import { useEffect, useState } from 'preact/hooks';
import { SIDE_NAME, describeEvent, type Side } from '../../engine/index.ts';
import type { TimelineEntry } from '../game/host.ts';
import { lastMove } from '../game/story.ts';
import { Board } from './Board.tsx';
import { MiniHand } from './Hand.tsx';
import { PlayerBar } from './PlayerBar.tsx';

export function ReplayView(props: { timeline: readonly TimelineEntry[]; index: number; names: readonly [string, string]; view: Side; onClose(): void }) {
  const max = props.timeline.length - 1;
  const [i, setI] = useState(Math.min(Math.max(0, props.index), max));
  const go = (n: number) => setI(Math.min(max, Math.max(0, n)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      if (e.key === 'ArrowRight') setI((x) => Math.min(max, x + 1));
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [max]);
  const t = props.timeline[i];
  const s = t.after;
  const m = lastMove(t);
  const bar = (side: Side) => (
    <PlayerBar state={s} side={side} name={props.names[side]} active={m?.side === side} clock={null}>
      <MiniHand hand={s.hands[side]} who={props.names[side]} fresh={m?.side === side ? m.fresh : undefined} stamp={i} />
    </PlayerBar>
  );
  return (
    <div class="game replay">
      <header class="game-head">
        <button type="button" class="icon-btn" aria-label="振り返りを閉じる" onClick={props.onClose}>
          ←
        </button>
        <h1 class="turn-banner">対局を振り返る</h1>
        <span class="chip">
          {s.ply}手 / {props.timeline[max].after.ply}手
        </span>
      </header>
      <div class="foe-area">{bar((1 - props.view) as Side)}</div>
      <div class="board-area">
        <Board state={s} view={props.view} last={m} fallen={m?.fallen ?? null} coords label="対局の盤" />
      </div>
      <div class="me-area">
        {bar(props.view)}
        <section class="message" aria-live="polite">
          <div class="msg-text">
            <b>{t.ev.e === 'start' ? describeEvent(t.before, t.ev) : `${SIDE_NAME[t.ev.side]}：${describeEvent(t.before, t.ev)}`}</b>
          </div>
        </section>
        <div class="replay-ctl">
          <button type="button" class="btn" onClick={() => go(0)} disabled={i === 0}>
            最初
          </button>
          <button type="button" class="btn btn-gold" onClick={() => go(i - 1)} disabled={i === 0} data-testid="replay-prev">
            ← 前の手
          </button>
          <button type="button" class="btn btn-gold" onClick={() => go(i + 1)} disabled={i === max} data-testid="replay-next">
            次の手 →
          </button>
          <button type="button" class="btn" onClick={() => go(max)} disabled={i === max}>
            最後
          </button>
        </div>
      </div>
    </div>
  );
}
