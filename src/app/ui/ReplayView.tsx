/** 局面の再生（見るだけ。対局の状態は変えない）。 */
import { useEffect, useState } from 'preact/hooks';
import { SIDE_NAME, describeEvent, type Side, type Sq } from '../../engine/index.ts';
import type { TimelineEntry } from '../game/host.ts';
import type { Settings } from '../storage.ts';
import { Board } from './Board.tsx';
import { OpponentBar } from './parts.tsx';

function moveMarks(t: TimelineEntry): { from: Sq[]; to: Sq[] } | null {
  if (t.ev.e !== 'act') return null;
  const from: Sq[] = [];
  const to: Sq[] = [];
  t.before.pieces.forEach((p, i) => {
    const q = t.after.pieces[i];
    if (p.sq >= 0 && q.sq >= 0 && p.sq !== q.sq) {
      from.push(p.sq);
      to.push(q.sq);
    } else if (p.sq >= 0 && (q.sq < 0 || q.hp < p.hp)) to.push(p.sq);
  });
  return { from, to };
}

export function ReplayView(props: {
  timeline: readonly TimelineEntry[];
  index: number;
  names: [string, string];
  view: Side;
  settings: Settings;
  onClose(): void;
  title?: string;
  note?: (index: number) => string | undefined;
}) {
  const max = props.timeline.length - 1;
  const [i, setI] = useState(Math.min(Math.max(0, props.index), max));
  const t = props.timeline[i];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      if (e.key === 'ArrowRight') setI((x) => Math.min(max, x + 1));
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [max]);
  if (!t) {
    return (
      <div class="screen">
        <div class="screen-inner">
          <p>再生できる手がありません。</p>
          <button type="button" class="btn" onClick={props.onClose}>
            戻る
          </button>
        </div>
      </div>
    );
  }
  const s = t.after;
  const text = describeEvent(t.before, t.ev);
  const note = props.note?.(i);
  const top = (1 - props.view) as Side;
  return (
    <div class={`game${props.settings.reduceMotion ? ' reduce-motion' : ''}`}>
      <div class="game-head">
        <button type="button" class="icon-btn" aria-label="再生を閉じる" onClick={props.onClose}>
          ✕
        </button>
        <div class="title">{props.title ?? '再生'}</div>
        <span class="chip">
          {i + 1}/{max + 1}
        </span>
      </div>
      <div class="game-main">
        <div class="side-col">
          <OpponentBar s={s} side={top} name={props.names[top]} active={false} clock={null} />
        </div>
        <div class="board-area">
          <Board
            state={s}
            viewSide={props.view}
            marks={[]}
            tapped={[]}
            preview={null}
            lastMove={moveMarks(t)}
            threat={null}
            showZone={false}
            kanji={props.settings.kanji}
            coords={props.settings.coords}
            interactive={false}
            onTap={() => {}}
          />
        </div>
        <div class="side-col">
          <OpponentBar s={s} side={props.view} name={props.names[props.view]} active={false} clock={null} />
          <section class="actionbar" aria-live="polite">
            <div class="summary">
              {t.ev.e === 'deal' ? '' : `${SIDE_NAME[t.ev.side]}：`}
              {text.replace(/^(先手|後手) /, '')}
            </div>
            {note && <div class="detail">{note}</div>}
            <div class="row" style={{ justifyContent: 'space-between' }}>
              <button type="button" class="btn btn-small" onClick={() => setI(0)} disabled={i === 0} aria-label="最初へ">
                ⏮
              </button>
              <button type="button" class="btn btn-small" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0} aria-label="1手戻る">
                ◀ 戻る
              </button>
              <button type="button" class="btn btn-small" onClick={() => setI((x) => Math.min(max, x + 1))} disabled={i === max} aria-label="1手進む">
                進む ▶
              </button>
              <button type="button" class="btn btn-small" onClick={() => setI(max)} disabled={i === max} aria-label="最後へ">
                ⏭
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
