/** 対局ログ（全手）。行を押すとその手の局面を再生する。 */
import { useEffect, useRef } from 'preact/hooks';
import { SIDE_NAME, describeEvent } from '../../engine/index.ts';
import type { TimelineEntry } from '../game/host.ts';

export function LogSheet(props: { timeline: readonly TimelineEntry[]; names: [string, string]; onClose(): void; onReplay(i: number): void }) {
  const endRef = useRef<HTMLLIElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), []);
  const items = props.timeline.map((t, i) => {
    const ev = t.ev;
    if (ev.e === 'deal') {
      return (
        <li key={i} class="round">
          <span>R{ev.round}</span>
          <span>
            出目 先手 {ev.dice[0].join('・')} ／ 後手 {ev.dice[1].join('・')}
          </span>
        </li>
      );
    }
    const text = describeEvent(t.before, ev).replace(/^(先手|後手) /, '');
    return (
      <li key={i} class={`s${ev.side}`}>
        <span class="who">{SIDE_NAME[ev.side]}</span>
        <button type="button" class="btn-ghost" style={{ textAlign: 'left', border: 0, background: 'none', padding: 0 }} onClick={() => props.onReplay(i)}>
          {text}
        </button>
      </li>
    );
  });
  return (
    <div class="sheet-backdrop" onClick={props.onClose}>
      <div class="sheet" role="dialog" aria-label="対局ログ" onClick={(e) => e.stopPropagation()}>
        <div class="topbar">
          <h3 style={{ flex: 1, margin: 0 }}>対局ログ</h3>
          <button type="button" class="btn btn-small" onClick={props.onClose}>
            閉じる
          </button>
        </div>
        <p class="faint" style={{ fontSize: '0.78rem', margin: '4px 0 8px' }}>
          {props.names[0]}（先手） 対 {props.names[1]}（後手）。行を押すとその局面を再生します。
        </p>
        <ol class="log-list">
          {items}
          <li ref={endRef} />
        </ol>
      </div>
    </div>
  );
}
