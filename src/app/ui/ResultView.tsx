/** 結果画面: 理由・最後の3手・決め手の技の局面・ワンタップ再戦。記録は次の対局に持ち越さない。 */
import { SIDE_NAME } from '../../engine/index.ts';
import { decisiveLink, lastMoves, resultReason, resultTitle } from '../game/analysis.ts';
import type { GameHost, RematchView } from '../game/host.ts';
import { CrownIcon } from './art.tsx';

export function ResultView(props: {
  host: GameHost;
  rematch: RematchView | null;
  onReplay(i: number): void;
  onHide(): void;
  onExit(): void;
  /** 招待ルームを出る */
  onLeave?(): void;
}) {
  const { host } = props;
  const s = host.state;
  const r = s.result!;
  const my = host.mySide();
  const title = resultTitle(r, my, host.names);
  const reason = resultReason(r, host.names, s);
  const moves = lastMoves(host.timeline, 3);
  const link = decisiveLink(host.timeline, r);
  const lost = my !== null && r.winner !== null && r.winner !== my;
  return (
    <div class="result" role="dialog" aria-modal="true" aria-label="対局結果">
      <div class="result-card">
        <CrownIcon class="result-crown" muted={lost || r.winner === null} />
        <h2>{title}</h2>
        <div class="reason">{reason}</div>
        <div class="muted" style={{ textAlign: 'center', fontSize: '0.82rem' }}>
          第{r.round}ラウンド・通算{r.atPly}手 ／ 王のHP 先手{r.kingHp[0]}・後手{r.kingHp[1]}
        </div>
        {moves.length > 0 && (
          <div class="moves">
            <div class="faint" style={{ background: 'none', padding: 0, fontSize: '0.78rem' }}>
              最後の{moves.length}手（押すと再生）
            </div>
            {moves.map((m) => (
              <button type="button" key={m.index} class="btn btn-small btn-ghost" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => props.onReplay(m.index)}>
                {SIDE_NAME[m.side]}：{m.text.replace(/^(先手|後手) /, '')}
              </button>
            ))}
          </div>
        )}
        {link && (
          <button type="button" class="btn" onClick={() => props.onReplay(link.index)}>
            {link.label}を見る
          </button>
        )}
        <p class="faint" style={{ fontSize: '0.78rem', margin: 0, textAlign: 'center' }}>
          覚えた技は次の対局に持ち越しません。
        </p>
        {props.rematch && (
          <button type="button" class="btn btn-gold btn-wide" disabled={!props.rematch.enabled} onClick={props.rematch.request} data-testid="rematch">
            {props.rematch.label}
          </button>
        )}
        {props.rematch?.note && (
          <div class="muted" style={{ textAlign: 'center', fontSize: '0.85rem' }} aria-live="polite">
            {props.rematch.note}
          </div>
        )}
        <div class="menu-row">
          <button type="button" class="btn" onClick={props.onHide}>
            盤面を見る
          </button>
          <button type="button" class="btn" onClick={props.onExit}>
            タイトルへ
          </button>
        </div>
        {props.onLeave && (
          <button type="button" class="btn btn-ghost btn-small" onClick={props.onLeave}>
            ルームを出る
          </button>
        )}
      </div>
    </div>
  );
}
