/** 遊び方の画面（一覧・課題・#41057最終問題・棋譜） */
import { useEffect, useMemo, useReducer, useState } from 'preact/hooks';
import { parseSq } from '../../engine/index.ts';
import { GameView } from '../game/GameView.tsx';
import { loadTutorial, type Settings } from '../storage.ts';
import { ReplayView } from '../ui/ReplayView.tsx';
import { record41057, recordNotes } from './final41057.ts';
import { FinalHost, LessonHost } from './hosts.ts';
import { LESSONS } from './lessons.ts';

/** 正解のあと自動で次へ進む課題数（最初の3問）と待ち時間 */
export const AUTO_NEXT_UNTIL = 3;
export const AUTO_NEXT_MS = 1800;

export function TutorialMenu(props: { onLesson(i: number): void; onFinal(): void; onRecord(): void; onCpu(): void; onBack(): void }) {
  const done = new Set(loadTutorial().done);
  const next = LESSONS.findIndex((l) => !done.has(l.id));
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>遊び方</h1>
        </div>
        <section class="panel" style={{ display: 'grid', gap: '8px' }}>
          <p style={{ margin: 0 }}>
            <b>目的</b>：相手の王に2ダメージを与える。1ラウンドは先手・後手が交互に4手ずつ。ダイス1個で1手。
          </p>
          <p class="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
            1問1テーマで、実際に盤を動かして覚えます。いつでもスキップ・戻る・CPU戦へ移れます。
          </p>
          <button type="button" class="btn btn-primary" onClick={() => props.onLesson(next < 0 ? 0 : next)} data-testid="tutorial-start">
            {next < 0 ? 'もう一度最初から' : next === 0 ? '最初から始める' : `続きから（${next + 1}. ${LESSONS[next].title}）`}
          </button>
        </section>
        <ol class="lesson-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {LESSONS.map((l, i) => (
            <li key={l.id}>
              <button type="button" class="btn btn-wide" onClick={() => props.onLesson(i)}>
                <span style={{ width: '1.6em', color: done.has(l.id) ? 'var(--mint)' : 'var(--text-faint)' }} aria-label={done.has(l.id) ? '済み' : '未'}>
                  {done.has(l.id) ? '✓' : `${i + 1}`}
                </span>
                {l.title}
              </button>
            </li>
          ))}
        </ol>
        <section class="panel option-group">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>練習：対局 #41057</h2>
          <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            記録した技を4ラウンドにわたって使い回して勝った一局。棋譜を見てから、最後の場面を自分で解きます。
          </p>
          <div class="menu-row">
            <button type="button" class="btn" onClick={props.onRecord}>
              棋譜を見る
            </button>
            <button type="button" class="btn" onClick={props.onFinal} data-testid="final-start">
              最終問題 {done.has('final41057') ? '✓' : ''}
            </button>
          </div>
        </section>
        <button type="button" class="btn btn-gold btn-wide" onClick={props.onCpu}>
          CPU対戦へ
        </button>
      </div>
    </main>
  );
}

function useHost<T extends { subscribe(fn: () => void): () => void }>(host: T): void {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const off = host.subscribe(() => force(undefined));
    force(undefined);
    return off;
  }, [host]);
}

export function LessonScreen(props: { index: number; settings: Settings; onIndex(i: number): void; onMenu(): void; onFinal(): void; onSettings(): void }) {
  const lesson = LESSONS[props.index];
  const host = useMemo(() => new LessonHost(lesson), [lesson]);
  useEffect(() => () => host.dispose(), [host]);
  useHost(host);
  const last = props.index === LESSONS.length - 1;
  const next = () => (last ? props.onFinal() : props.onIndex(props.index + 1));
  // 最初の3問は正解のあと自動で次へ（4問目の「技が残った」まで60秒以内に届くテンポにする）
  const auto = host.phase === 'solved' && props.index < AUTO_NEXT_UNTIL;
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => props.onIndex(props.index + 1), AUTO_NEXT_MS);
    return () => clearTimeout(id);
  }, [auto, props.index]);
  const goal = (
    <div>
      <div class="lesson-head">
        <b class="lesson-title">
          {props.index + 1}/{LESSONS.length} {lesson.title}
        </b>
        <span class="progress-dots" aria-hidden="true">
          {LESSONS.map((l, i) => (
            <i key={l.id} class={i === props.index ? 'on' : i < props.index ? 'done' : ''} />
          ))}
        </span>
        <button type="button" class="link-btn" disabled={props.index === 0} onClick={() => props.onIndex(props.index - 1)}>
          戻る
        </button>
        <button type="button" class="link-btn" onClick={next}>
          スキップ
        </button>
      </div>
      <p class="lesson-rule">{lesson.rule}</p>
      <p class="lesson-task">{lesson.goal}</p>
    </div>
  );
  const idle =
    host.phase === 'solved' ? (
      <>
        <div class="lesson-done">{host.message}</div>
        {auto && (
          <div class="auto-next" role="presentation">
            <i style={{ animationDuration: `${AUTO_NEXT_MS}ms` }} />
          </div>
        )}
        <div class="menu-row">
          <button type="button" class="btn" onClick={() => host.reset()}>
            もう一度
          </button>
          <button type="button" class="btn btn-primary" onClick={next} data-testid="lesson-next">
            {last ? '最終問題へ' : '次へ'}
          </button>
        </div>
      </>
    ) : host.phase === 'missed' ? (
      <>
        <div class="warn">{host.message}</div>
        <div class="menu-row">
          <button type="button" class="btn" onClick={next}>
            スキップ
          </button>
          <button type="button" class="btn btn-primary" onClick={() => host.reset()} data-testid="lesson-retry">
            やり直す
          </button>
        </div>
      </>
    ) : null;
  return (
    <GameView
      key={lesson.id}
      host={host}
      settings={props.settings}
      title={`遊び方 ${props.index + 1}/${LESSONS.length}`}
      onExit={props.onMenu}
      goal={goal}
      focus={lesson.focus?.map(parseSq)}
      hideResult
      idleBar={idle}
      onOpenSettings={props.onSettings}
    />
  );
}

export function FinalScreen(props: { settings: Settings; onMenu(): void; onRecord(): void; onCpu(): void; onSettings(): void }) {
  const [startAt, setStartAt] = useState<'setup' | 'kill'>('setup');
  const host = useMemo(() => new FinalHost(startAt), [startAt]);
  const [hint, setHint] = useState(false);
  useEffect(() => () => host.dispose(), [host]);
  useHost(host);
  const goal = (
    <div>
      <b class="lesson-title">最終問題（対局 #41057 第4ラウンド）</b>
      <p class="lesson-rule">
        {host.stage === 'setup'
          ? 'あなたは先手。後手の王はHP1で、後手のダイス1・2・6・1からは4（攻撃）が作れない。'
          : `後手が応じた（応手は駒の位置で数えて${host.kinds}通り。どれにも勝ち筋がある）。`}
      </p>
      <p class="lesson-task">
        {host.stage === 'setup' ? '後手がどう応じても、次の手で王を倒せる形を作ろう' : 'この局面で、後手の王を倒そう'}
      </p>
      {host.phase === 'try' && host.message && <p class="lesson-rule good">{host.message}</p>}
      {hint && (
        <p class="lesson-rule">
          ヒント：王がD5ならE4の術師（斜め）。D4の封鎖が解けたら聖域攻撃。王がC4へ逃げたらC2の弓兵がちょうど2マス先。
        </p>
      )}
    </div>
  );
  const idle =
    host.phase === 'waiting' ? (
      <div class="hint">{host.message}</div>
    ) : host.phase === 'solved' ? (
      <>
        <div class="lesson-done">{host.message}</div>
        <div class="menu-row">
          <button type="button" class="btn" onClick={() => (startAt === 'kill' ? host.reset() : setStartAt('kill'))}>
            別の応手で後半だけ
          </button>
          <button type="button" class="btn btn-gold" onClick={props.onCpu}>
            CPU対戦へ
          </button>
        </div>
        <button type="button" class="btn btn-small btn-ghost" onClick={props.onRecord}>
          棋譜を見る
        </button>
      </>
    ) : host.phase === 'missed' ? (
      <>
        <div class="warn">{host.message}</div>
        <div class="menu-row">
          {host.stage === 'kill' ? (
            <>
              <button type="button" class="btn" onClick={() => host.reset()}>
                {startAt === 'setup' ? '前半から' : '別の応手で'}
              </button>
              <button type="button" class="btn btn-primary" onClick={() => host.retryKill()} data-testid="final-retry">
                同じ応手でやり直す
              </button>
            </>
          ) : (
            <>
              <button type="button" class="btn" onClick={() => setStartAt('kill')}>
                合流の後から
              </button>
              <button type="button" class="btn btn-primary" onClick={() => host.reset()} data-testid="final-retry">
                やり直す
              </button>
            </>
          )}
        </div>
        {!hint && (
          <button type="button" class="btn btn-small btn-ghost" onClick={() => setHint(true)}>
            ヒントを見る
          </button>
        )}
      </>
    ) : null;
  return (
    <GameView
      key={`final-${startAt}`}
      host={host}
      settings={props.settings}
      title="最終問題 #41057"
      onExit={props.onMenu}
      goal={goal}
      hideResult
      idleBar={idle}
      onOpenSettings={props.onSettings}
    />
  );
}

export function RecordScreen(props: { settings: Settings; onClose(): void }) {
  const tl = useMemo(() => record41057().timeline, []);
  const notes = useMemo(() => recordNotes(tl), [tl]);
  return (
    <ReplayView
      timeline={tl}
      index={0}
      names={['先手', '後手']}
      view={0}
      settings={props.settings}
      title="棋譜 #41057"
      note={(i) => notes[i]}
      onClose={props.onClose}
    />
  );
}
