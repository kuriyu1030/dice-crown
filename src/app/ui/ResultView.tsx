/** 結果。勝敗の理由と、両者が最後に持っていた技を並べて見せる */
import { useEffect, useRef } from 'preact/hooks';
import { START_TECHS, TECHS, describeResult, type Side, type TechId } from '../../engine/index.ts';
import type { GameHost } from '../game/host.ts';
import { recap } from '../game/story.ts';
import type { SeriesInfo } from '../storage.ts';
import { CrownIcon, MoveDiagram } from './art.tsx';

function Final({ techs, name, side, won }: { techs: readonly TechId[]; name: string; side: Side; won: boolean }) {
  return (
    <div class={`final${won ? ' won' : ''}`}>
      <div class="pname">
        <span class={`side-mark s${side}`} aria-hidden="true" />
        <span class="who">{name}</span>
      </div>
      <div class="final-techs">
        {techs.map((t, i) => (
          <span key={i} class={START_TECHS.includes(t) ? 'base' : ''}>
            <b>{TECHS[t].mark}</b>
            <MoveDiagram tech={t} />
          </span>
        ))}
      </div>
    </div>
  );
}

export function ResultView(props: { host: GameHost; series?: SeriesInfo; onReplay(): void; onExit(): void; onBoard(): void }) {
  const { host } = props;
  const s = host.state;
  const r = s.result!;
  const me = host.mySide();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const head = r.winner === null ? '引き分け' : me === null ? `${host.names[r.winner]}の勝ち` : r.winner === me ? '勝ち！' : '負け…';
  const rc = recap(host.timeline);
  const bottom = host.viewSide();
  const top = (1 - bottom) as Side;
  const rematch = host.rematch();
  const fav = me === null ? null : rc.favorite[me];
  const next = rc.unseen[r.ply % (rc.unseen.length || 1)] ?? null;
  const status = host.status();
  const ser = props.series;
  return (
    <div class="result-backdrop">
      <div class={`result${me !== null && r.winner === me ? ' win' : ''}`} role="dialog" aria-modal="true" aria-label="対局結果" tabIndex={-1} ref={box}>
        {r.winner !== null && (me === null || r.winner === me) && <CrownIcon class="result-crown" />}
        <h2>{head}</h2>
        <p class="reason">{describeResult(r, host.names)}</p>
        <div class="finals">
          <Final techs={rc.techs[bottom]} name={host.names[bottom]} side={bottom} won={r.winner === bottom} />
          <Final techs={rc.techs[top]} name={host.names[top]} side={top} won={r.winner === top} />
        </div>
        <p class="result-note">
          {r.ply}手。{fav ? `いちばん使った新しい技は「${TECHS[fav].name}」。` : ''}
          {next && r.ply >= 10 && `今回は「${TECHS[next].name}」の出番がありませんでした。`}
        </p>
        {ser && ser.games > 1 && (
          <p class="faint small">
            通算 {ser.players[0]} {ser.wins[0]}勝 ／ {ser.players[1]} {ser.wins[1]}勝{ser.draws ? ` ／ 引き分け${ser.draws}` : ''}
          </p>
        )}
        {status && <p class="small">{status}</p>}
        <div class="result-actions">
          {rematch && (
            <>
              <button type="button" class="btn btn-gold btn-wide" disabled={!rematch.enabled} onClick={() => rematch.request()} data-testid="rematch">
                {rematch.label}
              </button>
              {rematch.note && <p class="faint small">{rematch.note}</p>}
            </>
          )}
          <div class="two">
            <button type="button" class="btn" onClick={props.onReplay} data-testid="open-replay">
              振り返る
            </button>
            <button type="button" class="btn" onClick={props.onBoard}>
              盤を見る
            </button>
          </div>
          <button type="button" class="btn btn-ghost" onClick={props.onExit}>
            タイトルへ
          </button>
        </div>
      </div>
    </div>
  );
}
