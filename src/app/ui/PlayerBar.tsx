/** 名前・残りの兵・時計 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { soldiers, type GameState, type Side } from '../../engine/index.ts';
import type { ClockView } from '../game/host.ts';
import { PieceArt } from './art.tsx';

function Clock({ clock, side }: { clock: ClockView; side: Side }) {
  const [, tick] = useState(0);
  const running = clock.running === side;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(id);
  }, [running, clock]);
  const ms = Math.max(0, clock.remain[side] - (running ? performance.now() - clock.at : 0));
  const sec = Math.ceil(ms / 1000);
  return (
    <span class={`clock${running ? ' running' : ''}${sec <= 30 ? ' low' : ''}`} role="timer" aria-label={`残り${Math.floor(sec / 60)}分${sec % 60}秒`}>
      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
    </span>
  );
}

export function PlayerBar(props: { state: GameState; side: Side; name: string; active: boolean; clock: ClockView | null; testId?: string; children?: ComponentChildren }) {
  const n = soldiers(props.state, props.side);
  return (
    <div class={`pbar${props.active ? ' active' : ''}`} data-testid={props.testId} data-side={props.side}>
      <span class="pname">
        <span class={`side-mark s${props.side}`} aria-hidden="true" />
        <span class="who">{props.name}</span>
      </span>
      <span class="men" role="img" aria-label={`兵 残り${n}体`}>
        {/* 時計が並ぶときは場所が足りないので、駒1つと数で表す */}
        {(props.clock ? [0] : [0, 1, 2, 3]).map((i) => (
          <span key={i} class={i < n ? '' : 'gone'}>
            <PieceArt side={props.side} king={false} />
          </span>
        ))}
        {props.clock && <b>{n}</b>}
      </span>
      {props.clock && <Clock clock={props.clock} side={props.side} />}
      {props.children}
    </div>
  );
}
