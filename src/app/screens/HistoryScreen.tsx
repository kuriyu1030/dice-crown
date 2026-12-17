/** 対局履歴（この端末で終えた対局）。押すと最初から振り返れる */
import { CPU_LEVEL_NAME } from '../../ai/cpu.ts';
import { describeResult } from '../../engine/index.ts';
import { canReplay, type HistoryItem } from '../storage.ts';
import { Page } from './Setup.tsx';

export function HistoryScreen(props: { items: HistoryItem[]; onOpen(item: HistoryItem): void; onBack(): void }) {
  return (
    <Page title="対局履歴" onBack={props.onBack}>
      {props.items.length === 0 && <p class="muted">まだ終わった対局はありません。</p>}
      <ul class="history">
        {props.items.map((h) => {
          const d = new Date(h.endedAt);
          const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          const mode = h.mode === 'cpu' ? `CPU（${CPU_LEVEL_NAME[h.level ?? 'beginner']}）` : h.mode === 'online' ? '通信対戦' : '同じ端末';
          const w = h.result.winner;
          const head = w === null ? '引き分け' : h.mySide === null ? `${h.names[w]}の勝ち` : w === h.mySide ? '勝ち' : '負け';
          const ok = canReplay(h);
          return (
            <li key={h.matchId}>
              <button type="button" class="btn" disabled={!ok} onClick={() => props.onOpen(h)}>
                <span>
                  <b>{head}</b>
                  <span class="faint small">{ok ? describeResult(h.result, h.names) : '前のルールの対局（振り返りはできません）'}</span>
                </span>
                <span class="faint small right">
                  {when}
                  <br />
                  {mode}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}
