/** 対局の記録。行を押すと、その手の局面を見られる */
import { SIDE_NAME, describeEvent } from '../../engine/index.ts';
import type { TimelineEntry } from '../game/host.ts';
import { Sheet } from './Sheet.tsx';

export function LogSheet(props: { timeline: readonly TimelineEntry[]; names: readonly [string, string]; onClose(): void; onReplay(i: number): void }) {
  const rows = props.timeline.map((t, i) => ({ t, i })).reverse();
  return (
    <Sheet title="対局の記録" onClose={props.onClose}>
      <p class="faint small">新しい順です。行を押すと、その局面を見られます。</p>
      <ol class="log-list" reversed>
        {rows.map(({ t, i }) => (
          <li key={i}>
            <button type="button" onClick={() => props.onReplay(i)}>
              <span class="log-no">{t.ev.e === 'act' ? t.after.ply : ''}</span>
              {t.ev.e !== 'start' && <span class={`side-mark s${t.ev.side}`} role="img" aria-label={SIDE_NAME[t.ev.side]} />}
              <span>{describeEvent(t.before, t.ev)}</span>
            </button>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
