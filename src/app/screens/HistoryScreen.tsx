/** 対局履歴（この端末で終えた対局）。押すと最初から再生できる。 */
import { CPU_LEVEL_NAME } from '../../ai/cpu.ts';
import { resultReason } from '../game/analysis.ts';
import type { HistoryItem } from '../storage.ts';

export function HistoryScreen(props: { items: HistoryItem[]; onOpen(item: HistoryItem): void; onBack(): void }) {
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>対局履歴</h1>
        </div>
        {props.items.length === 0 && <p class="muted">まだ終わった対局はありません。</p>}
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '8px' }}>
          {props.items.map((h) => {
            const r = h.result;
            const date = new Date(h.endedAt);
            const when = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
            const mode = h.mode === 'cpu' ? `CPU（${CPU_LEVEL_NAME[h.level ?? 'standard']}）` : h.mode === 'online' ? '通信対戦' : '同じ端末';
            const head =
              r.winner === null
                ? '引き分け'
                : h.mySide === null
                  ? `${h.names[r.winner]}の勝ち`
                  : r.winner === h.mySide
                    ? '勝ち'
                    : '負け';
            return (
              <li key={h.matchId}>
                <button type="button" class="btn btn-wide" style={{ justifyContent: 'space-between', textAlign: 'left' }} onClick={() => props.onOpen(h)}>
                  <span>
                    <strong>{head}</strong>
                    <span class="faint" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 400 }}>
                      {resultReason(r, h.names)}
                    </span>
                  </span>
                  <span class="faint" style={{ fontSize: '0.75rem', fontWeight: 400, textAlign: 'right' }}>
                    {when}
                    <br />
                    {mode}・R{r.round}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
