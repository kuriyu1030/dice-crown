/**
 * 対局画面。縦画面では上から「相手の情報 → 手番 → 盤 → 自分のダイスと札 → 行動の予告と確定」。
 * 横長の画面では盤の右側に情報を並べる。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import {
  SIDE_NAME,
  availableTechs,
  currentSide,
  describeEvent,
  effectText,
  kingOf,
  legalActions,
  previewAction,
  recordText,
  techBlockReason,
  techName,
  type Action,
  type GameState,
  type Side,
  type Sq,
  type TechId,
} from '../../engine/index.ts';
import { audio, vibrate } from '../audio.ts';
import type { Settings } from '../storage.ts';
import { Board } from '../ui/Board.tsx';
import { DieButton, KingHp, OpponentBar, SideMark, TechCard, ClockFace } from '../ui/parts.tsx';
import { LogSheet } from '../ui/LogSheet.tsx';
import { ResultView } from '../ui/ResultView.tsx';
import { ReplayView } from '../ui/ReplayView.tsx';
import type { GameHost, TimelineEntry } from './host.ts';
import {
  EMPTY_SELECTION,
  buildCandidates,
  completeCandidates,
  defaultPay,
  effectOptions,
  filterBySelectors,
  filterCandidates,
  nextMarks,
  payHint,
  payKey,
  tapSquare,
  type Selection,
} from './selection.ts';
import { threatAgainst } from './threat.ts';

export interface GameViewProps {
  host: GameHost;
  settings: Settings;
  title: string;
  onExit(): void;
  /** 練習・遊び方で、盤の上に出す課題 */
  goal?: ComponentChildren;
  /** 練習で強調するマス */
  focus?: Sq[];
  /** 結果画面を出さない（遊び方の課題など） */
  hideResult?: boolean;
  /** 操作できないときに行動欄の代わりに出す内容（遊び方の結果とボタンなど） */
  idleBar?: ComponentChildren;
  /** 招待ルームを出る（対局中なら投了になる） */
  onLeave?(): void;
  onOpenSettings?(): void;
}

function eventSound(t: TimelineEntry): void {
  const ev = t.ev;
  if (ev.e === 'deal') return audio.play(ev.round === 1 ? 'dice' : 'round');
  if (ev.e === 'forfeit') return audio.play('forfeit');
  if (ev.e === 'resign' || ev.e === 'timeout') return;
  if (ev.e !== 'act') return;
  const a = ev.a;
  if (a.kind === 'attack' || a.kind === 'sanct') {
    const target = t.after.pieces.find((p) => p.id === a.target)!;
    if (target.kind === 'K') return audio.play('king');
    return audio.play(target.sq < 0 ? 'kill' : 'attack');
  }
  if (a.kind === 'tech') {
    audio.play('tech');
    if (a.record !== undefined && a.record >= 0) setTimeout(() => audio.play('record'), 160);
    return;
  }
  if (a.flip) audio.play('flip');
  audio.play(a.kind === 'step' ? 'step' : 'move');
}

/** 最後の行動の移動元・移動先（盤の強調用） */
function lastMoveOf(timeline: readonly TimelineEntry[]): { from: Sq[]; to: Sq[] } | null {
  for (let i = timeline.length - 1; i >= 0; i--) {
    const t = timeline[i];
    if (t.ev.e === 'deal') return null;
    if (t.ev.e !== 'act') continue;
    const from: Sq[] = [];
    const to: Sq[] = [];
    t.before.pieces.forEach((p, idx) => {
      const q = t.after.pieces[idx];
      if (p.sq >= 0 && q.sq >= 0 && p.sq !== q.sq) {
        from.push(p.sq);
        to.push(q.sq);
      } else if (p.sq >= 0 && (q.sq < 0 || q.hp < p.hp)) {
        to.push(p.sq);
      }
    });
    const a = t.ev.a;
    if (a.kind === 'attack' || a.kind === 'sanct') {
      const att = t.before.pieces.find((p) => p.id === a.piece);
      if (att) from.push(att.sq);
    }
    return { from, to };
  }
  return null;
}

export function GameView(props: GameViewProps) {
  const { host, settings } = props;
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const off = host.subscribe(() => force(undefined));
    // 描画から購読までの間に届いた更新（通信対戦の応答など）を取りこぼさない
    force(undefined);
    return off;
  }, [host]);
  const s = host.state;
  const me = host.controls();
  const view = host.viewSide();
  const traySide: Side = me ?? (host.mySide() ?? (s.phase === 'play' ? currentSide(s) : view));
  const topSide = (1 - traySide) as Side;

  // 選択は局面の版と組で持ち、局面が進んだら古い選択はその場で無効にする
  const [selBox, setSelBox] = useState<{ v: number; sel: Selection }>({ v: s.version, sel: EMPTY_SELECTION });
  const sel = selBox.v === s.version ? selBox.sel : EMPTY_SELECTION;
  const setSel = (next: Selection | ((x: Selection) => Selection)) =>
    setSelBox((box) => {
      const cur = box.v === s.version ? box.sel : EMPTY_SELECTION;
      return { v: s.version, sel: typeof next === 'function' ? next(cur) : next };
    });
  const [sheet, setSheet] = useState<'none' | 'log' | 'menu' | 'resign' | 'leave'>('none');
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  const [learned, setLearned] = useState<number | null>(null);
  const [zoneOn, setZoneOn] = useState(settings.showDanger);
  const [shake, setShake] = useState(0);
  const [hitIds, setHitIds] = useState<string[]>([]);
  const [resultHidden, setResultHidden] = useState(false);
  const [live, setLive] = useState('');
  const busy = useRef(-1);

  // 局面が進んだら選択を解除し、新しいイベントの音と演出を出す
  const seen = useRef(host.timeline.length);
  useEffect(() => {
    const tl = host.timeline;
    const fresh = tl.slice(seen.current);
    seen.current = tl.length;
    if (fresh.length === 0) return;
    const texts: string[] = [];
    let delay = 0;
    for (const t of fresh) {
      const ev = t.ev;
      texts.push(describeEvent(t.before, ev));
      const d = delay;
      setTimeout(() => eventSound(t), d);
      delay += ev.e === 'deal' ? 0 : 120;
      if (ev.e === 'deal') {
        setBanner({ text: `第${ev.round}ラウンド`, key: Date.now() });
      } else if (ev.e === 'forfeit') {
        const d0 = t.before.players[ev.side].dice.find((x) => x.id === ev.die);
        setBanner({ text: `${SIDE_NAME[ev.side]}は動かせる手がなく ${d0?.face ?? ''} を放棄`, key: Date.now() });
      } else if (ev.e === 'act') {
        const a = ev.a;
        if (a.kind === 'tech' && a.record !== undefined && a.record >= 0 && ev.side === traySide) setLearned(a.record);
        if (a.kind === 'attack' || a.kind === 'sanct') {
          setHitIds([a.target!]);
          const target = t.after.pieces.find((p) => p.id === a.target)!;
          if (target.side === host.mySide()) vibrate(settings.vibration, [30, 40, 30]);
        }
      }
    }
    setLive(texts.join('。'));
    const last = fresh[fresh.length - 1];
    if (last.after.phase === 'over') {
      const r = last.after.result!;
      const my = host.mySide();
      setTimeout(() => audio.play(r.winner === null ? 'draw' : my === null || r.winner === my ? 'win' : 'lose'), 380);
      setResultHidden(false);
    } else if (host.controls() !== null && fresh.some((t) => t.ev.e !== 'deal')) {
      setTimeout(() => audio.play('turn'), 260);
    }
    const id = setTimeout(() => {
      setLearned(null);
      setHitIds([]);
    }, 700);
    return () => clearTimeout(id);
  }, [s.version, host.timeline.length]);

  // 候補の計算（手番の側だけ）
  const actions = useMemo(() => (me !== null ? legalActions(s) : []), [s, me]);
  const cands = useMemo(() => buildCandidates(s, actions), [s, actions]);
  const selectorCands = filterBySelectors(cands, sel);
  const live2 = filterCandidates(s, cands, sel);
  const complete = completeCandidates(s, cands, sel);
  const marks = me !== null ? nextMarks(s, cands, sel) : [];
  const effects = effectOptions(complete);
  const effect = effects.find((e) => e.effect === sel.effect) ?? effects[0] ?? null;
  const payGroups = new Map<string, Action[]>();
  for (const a of effect?.pays ?? []) {
    const k = payKey(a);
    payGroups.set(k, [...(payGroups.get(k) ?? []), a]);
  }
  const payOptions = [...payGroups.values()].map((g) => g[0]);
  const defaultP = effect && me !== null ? defaultPay(s, me, payOptions) : null;
  const chosenPayKey = sel.pay && payGroups.has(sel.pay) ? sel.pay : defaultP ? payKey(defaultP) : null;
  const variants = chosenPayKey ? payGroups.get(chosenPayKey)! : [];
  const finalAction: Action | null =
    variants.length === 0 ? null : (variants.find((v) => v.record === (sel.record ?? -1)) ?? variants.find((v) => v.record === -1) ?? variants[0]);
  const preview = useMemo(() => (finalAction && me !== null ? previewAction(s, me, finalAction) : null), [s, me, finalAction && JSON.stringify(finalAction)]);
  // 小さい画面で予告が画面外に出たら、確定ボタンが見える位置まで送る（必要なときだけ）
  const previewKey = finalAction ? `${s.version}:${JSON.stringify(finalAction)}` : '';
  const autoScrolled = useRef(false);
  useEffect(() => {
    const behavior: ScrollBehavior = settings.reduceMotion ? 'auto' : 'smooth';
    if (!previewKey) {
      // 確定・取り消しのあとは元の位置（手番や相手の情報が見える位置）へ戻す
      if (autoScrolled.current) document.querySelector<HTMLElement>('.game')?.scrollTo({ top: 0, behavior });
      autoScrolled.current = false;
      return;
    }
    const btn = document.querySelector<HTMLElement>('.game [data-testid="confirm"]');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    if (r.bottom > window.innerHeight || r.top < 0) {
      btn.scrollIntoView({ block: 'nearest', behavior });
      autoScrolled.current = true;
    }
  }, [previewKey]);

  const shown: GameState = preview ? preview.after : s;
  const threat = s.phase !== 'over' ? threatAgainst(shown, traySide) : null;

  const tap = (q: Sq) => {
    if (me === null) return;
    audio.unlock();
    const next = tapSquare(s, cands, sel, q);
    if (next.taps.length === 0 && sel.taps.length === 0) {
      audio.play('error');
      setShake((x) => x + 1);
    } else audio.play('select');
    setSel(next);
  };
  const pickDie = (id: string) => {
    audio.unlock();
    audio.play('select');
    setSel((x) => ({ ...x, die: x.die === id ? null : id, pay: null, record: null }));
  };
  const pickTech = (t: TechId) => {
    audio.unlock();
    audio.play('select');
    setSel((x) => ({ ...x, tech: x.tech === t ? null : t, effect: null, pay: null, record: null }));
  };
  const toggleFlip = () => {
    audio.unlock();
    audio.play('select');
    setSel((x) => ({ ...x, flip: x.flip === 'on' ? 'auto' : 'on', pay: null, record: null }));
  };
  const confirm = () => {
    if (!finalAction || me === null) return;
    if (busy.current === s.version) return; // 二重押し防止
    busy.current = s.version;
    audio.unlock();
    vibrate(settings.vibration, 12);
    host.submit(me, finalAction);
  };

  // 技の札の状態
  const ps = s.players[traySide];
  const avail = availableTechs(s, traySide);
  const techState = (t: TechId): { used: boolean; blocked: string | null } => {
    if (ps.usedTechs.includes(t)) return { used: true, blocked: null };
    if (me === null || s.phase !== 'play') return { used: false, blocked: null };
    if (!avail.includes(t)) return { used: false, blocked: null };
    const reason = techBlockReason(s, traySide, t);
    if (reason) return { used: false, blocked: reason };
    if (!cands.some((c) => c.action.kind === 'tech' && c.action.tech === t)) {
      return { used: false, blocked: '5か6のダイスが必要（1・2は反転で6・5）' };
    }
    return { used: false, blocked: null };
  };
  const common = s.cards.filter((c) => c.owner === 'both');
  const own = s.cards.filter((c) => c.owner === traySide);

  // 案内文
  const hint = (() => {
    if (s.phase === 'over') return '対局は終わりました';
    if (me === null) return host.status() ?? `${host.names[currentSide(s)]}（${SIDE_NAME[currentSide(s)]}）の番です`;
    if (sel.tech !== null && selectorCands.length === 0) {
      const st = techState(sel.tech);
      return st.used ? `${techName(sel.tech)}はこのラウンド使用済み` : `${techName(sel.tech)}は今は使えない：${st.blocked ?? '対象がない'}`;
    }
    if (sel.die && selectorCands.length === 0) return 'このダイスで動かせる手がありません';
    if (sel.taps.length === 0) {
      if (sel.tech !== null) return `${techName(sel.tech)}：光っている駒を選んでください`;
      if (sel.die) return '動かす駒（または技の札）を選んでください';
      return 'ダイス・駒・技の札のどれから選んでもかまいません';
    }
    if (complete.length > 0) return '';
    const kinds = new Set(marks.flatMap((m) => m.kinds));
    if (live2.length === 0) return '選び直してください';
    if (sel.taps.length === 2 && live2.every((c) => c.action.kind === 'tech' && c.action.tech === 12)) {
      return '隊列：後に選んだ駒の行き先を選んでください（2体が同じ向きに1マス動きます）';
    }
    const dest = kinds.has('move') || kinds.has('step') || kinds.has('tech') || kinds.has('sanct');
    if (kinds.has('attack') && !dest && !kinds.has('partner')) return '攻撃する相手を選んでください';
    if (kinds.has('partner') && dest) return '行き先か、一緒に動かす・入れ替える味方を選んでください';
    if (kinds.has('partner')) return '一緒に動かす・入れ替える駒を選んでください';
    if (kinds.has('attack')) return '行き先か、攻撃する相手を選んでください';
    return '行き先を選んでください';
  })();

  const lastMove = lastMoveOf(host.timeline);
  const clock = host.clock();
  const rematch = host.rematch();
  const over = s.phase === 'over' && !props.hideResult;

  if (replayAt !== null) {
    return (
      <ReplayView
        timeline={host.timeline}
        index={replayAt}
        names={host.names}
        view={view}
        settings={settings}
        onClose={() => setReplayAt(null)}
      />
    );
  }

  const myKing = kingOf(s, traySide);

  return (
    <div class={`game${settings.reduceMotion ? ' reduce-motion' : ''}${host.kind === 'lesson' || host.kind === 'practice' ? ' lesson-mode' : ''}`}>
      <div class="game-head">
        <button type="button" class="icon-btn" aria-label="メニュー" onClick={() => setSheet('menu')}>
          ☰
        </button>
        <div class="title">{props.title}</div>
        <span class="chip" aria-label={`第${s.round}ラウンド、${Math.min(s.turn + 1, 8)}手目`}>
          R{s.round}・{Math.min(s.turn + 1, 8)}/8
        </span>
        {s.phase === 'play' && (
          <span class={`turn-banner ${me !== null ? 'me' : 'them'}`} aria-live="polite">
            {me !== null ? (host.kind === 'hotseat' ? `${SIDE_NAME[me]}の番` : 'あなたの番') : `${SIDE_NAME[currentSide(s)]}の番`}
          </span>
        )}
        {s.phase !== 'over' && (
          <button type="button" class="zone-btn" aria-pressed={zoneOn} aria-label="相手の攻撃範囲を表示" title={threat?.text} onClick={() => setZoneOn((x) => !x)}>
            範囲
          </button>
        )}
        <button type="button" class="icon-btn" aria-label="対局ログ" onClick={() => setSheet('log')}>
          ≡
        </button>
      </div>

      <div class="game-main">
        <div class="side-col top-col">
          <OpponentBar
            s={s}
            side={topSide}
            name={host.names[topSide]}
            active={s.phase === 'play' && currentSide(s) === topSide}
            clock={clock}
            status={me === null && s.phase === 'play' ? host.status() : null}
          />
          {props.goal && <div class="lesson-goal">{props.goal}</div>}
        </div>

        <div class="board-area">
          <Board
            state={s}
            viewSide={view}
            marks={marks}
            tapped={sel.taps}
            preview={preview}
            lastMove={preview ? null : lastMove}
            threat={threat}
            showZone={zoneOn}
            kanji={settings.kanji}
            coords={settings.coords}
            interactive={me !== null}
            onTap={tap}
            focus={props.focus}
            hitIds={hitIds}
            shake={shake}
          />
          {banner && (
            <div class="banner" key={banner.key} onAnimationEnd={() => setBanner(null)}>
              {banner.text}
            </div>
          )}
        </div>

        <div class="side-col bottom-col">
          <section class={`pbar me${s.phase === 'play' && currentSide(s) === traySide ? ' active' : ''}`} aria-label={`${host.names[traySide]}（${SIDE_NAME[traySide]}）の手持ち`}>
            <div class="dice-tray">
              {ps.dice.map((d) => (
                <DieButton
                  key={d.id}
                  die={d}
                  selected={sel.die === d.id || (!!finalAction && finalAction.die === d.id)}
                  flipped={!d.used && ((sel.die === d.id && sel.flip === 'on') || (!!finalAction && finalAction.die === d.id && finalAction.flip))}
                  disabled={me === null}
                  dim={me !== null && !cands.some((c) => c.action.die === d.id)}
                  onClick={() => pickDie(d.id)}
                />
              ))}
              <button
                type="button"
                class="flip-btn"
                aria-pressed={sel.flip === 'on'}
                disabled={me === null || ps.flipUsed}
                onClick={toggleFlip}
                title="ラウンドに1回、ダイスを裏の目（7−目）にできる"
              >
                {ps.flipUsed ? '反転 済' : sel.flip === 'on' ? '反転する' : '反転'}
              </button>
              <span class="tray-end">
                <KingHp hp={myKing.hp} />
                {clock && <ClockFace clock={clock} side={traySide} />}
              </span>
            </div>
            <div class="hand-label">
              <span class="pname" style={{ fontSize: '0.72rem' }}>
                <SideMark side={traySide} />
                <span class="who">{host.names[traySide]}</span>
                <span class="nowrap">（{SIDE_NAME[traySide]}）の札</span>
              </span>
              <span class="nowrap">覚えた技 {ps.records.filter(Boolean).length}/{ps.records.length}</span>
            </div>
            <div class="hand">
              {common.map((c) => {
                const st = techState(c.tech);
                return (
                  <TechCard
                    key={c.id}
                    tech={c.tech}
                    kind="common"
                    side={traySide}
                    used={st.used}
                    blocked={st.blocked}
                    selected={sel.tech === c.tech}
                    disabled={me === null}
                    onClick={() => pickTech(c.tech)}
                  />
                );
              })}
              {own.map((c) => {
                const st = techState(c.tech);
                return (
                  <TechCard
                    key={c.id}
                    tech={c.tech}
                    kind="own"
                    side={traySide}
                    used={st.used}
                    blocked={st.blocked}
                    selected={sel.tech === c.tech}
                    disabled={me === null}
                    onClick={() => pickTech(c.tech)}
                  />
                );
              })}
              {ps.records.map((t, i) => {
                const st = t ? techState(t) : { used: false, blocked: null };
                return (
                  <TechCard
                    key={`r${i}-${t ?? 'x'}`}
                    tech={t}
                    kind="record"
                    side={traySide}
                    slot={i}
                    used={st.used}
                    blocked={st.blocked}
                    selected={t !== null && sel.tech === t}
                    learned={learned === i}
                    disabled={me === null}
                    onClick={() => t && pickTech(t)}
                  />
                );
              })}
            </div>
          </section>

          {props.idleBar && me === null ? (
            <section class="actionbar lesson-bar" aria-live="polite">
              {props.idleBar}
            </section>
          ) : (
          <ActionBar
            s={s}
            me={me}
            hint={hint}
            sel={sel}
            setSel={setSel}
            effects={effects.map((e) => ({ effect: e.effect, label: effectLabel(s, me, e.sample) }))}
            effect={effect?.effect ?? null}
            pays={payOptions}
            payKey={chosenPayKey}
            variants={variants}
            finalAction={finalAction}
            preview={preview}
            onConfirm={confirm}
            threatText={threat?.level && host.kind !== 'lesson' ? threat.text : ''}
          />
          )}
        </div>
      </div>

      <div class="sr-only" aria-live="polite">
        {live}
      </div>

      {sheet === 'log' && (
        <LogSheet
          timeline={host.timeline}
          names={host.names}
          onClose={() => setSheet('none')}
          onReplay={(i) => {
            setSheet('none');
            setReplayAt(i);
          }}
        />
      )}
      {sheet === 'menu' && (
        <div class="sheet-backdrop" onClick={() => setSheet('none')}>
          <div class="sheet" role="dialog" aria-label="メニュー" onClick={(e) => e.stopPropagation()}>
            <h3>メニュー</h3>
            <div class="menu">
              <button type="button" class="btn" onClick={() => setSheet('log')}>
                対局ログ
              </button>
              <button
                type="button"
                class="btn"
                disabled={host.timeline.length === 0}
                onClick={() => {
                  setSheet('none');
                  setReplayAt(Math.max(0, host.timeline.length - 6));
                }}
              >
                直近の手を再生
              </button>
              {props.onOpenSettings && (
                <button type="button" class="btn" onClick={props.onOpenSettings}>
                  設定（音・表示）
                </button>
              )}
              {s.phase === 'play' && host.kind !== 'lesson' && host.kind !== 'practice' && (
                <button type="button" class="btn" onClick={() => setSheet('resign')}>
                  投了する
                </button>
              )}
              <button type="button" class="btn" onClick={props.onExit}>
                {host.kind === 'hotseat' || host.kind === 'cpu'
                  ? '中断してタイトルへ（続きから再開できます）'
                  : host.kind === 'lesson' || host.kind === 'practice'
                    ? '遊び方の一覧へ'
                    : host.kind === 'online'
                      ? 'タイトルへ（ルームには戻れます・時計は進みます）'
                      : 'タイトルへ'}
              </button>
              {props.onLeave && (
                <button type="button" class="btn btn-ghost" onClick={() => setSheet('leave')}>
                  ルームを出る
                </button>
              )}
              <button type="button" class="btn btn-ghost" onClick={() => setSheet('none')}>
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
      {sheet === 'resign' && (
        <div class="sheet-backdrop" onClick={() => setSheet('none')}>
          <div class="sheet" role="alertdialog" aria-label="投了の確認" onClick={(e) => e.stopPropagation()}>
            <h3>投了しますか？</h3>
            <p class="muted">投了すると、この対局は負けになります。</p>
            <div class="menu-row">
              <button type="button" class="btn" onClick={() => setSheet('none')}>
                続ける
              </button>
              <button
                type="button"
                class="btn btn-gold"
                onClick={() => {
                  setSheet('none');
                  const side = host.mySide() ?? (s.phase === 'play' ? currentSide(s) : 0);
                  host.resign(side);
                }}
              >
                投了する
              </button>
            </div>
          </div>
        </div>
      )}
      {sheet === 'leave' && props.onLeave && (
        <div class="sheet-backdrop" onClick={() => setSheet('none')}>
          <div class="sheet" role="alertdialog" aria-label="ルームを出る確認" onClick={(e) => e.stopPropagation()}>
            <h3>ルームを出ますか？</h3>
            <p class="muted">{s.phase === 'play' ? '対局中に出ると投了になり、ルームは閉じます。' : 'ルームは閉じ、再戦はできなくなります。'}</p>
            <div class="menu-row">
              <button type="button" class="btn" onClick={() => setSheet('none')}>
                やめる
              </button>
              <button
                type="button"
                class="btn btn-gold"
                onClick={() => {
                  setSheet('none');
                  props.onLeave?.();
                  props.onExit();
                }}
              >
                出る
              </button>
            </div>
          </div>
        </div>
      )}
      {over && !resultHidden && (
        <ResultView
          host={host}
          onReplay={(i) => setReplayAt(i)}
          onHide={() => setResultHidden(true)}
          onExit={props.onExit}
          onLeave={props.onLeave ? () => setSheet('leave') : undefined}
          rematch={rematch}
        />
      )}
      {over && resultHidden && (
        <button type="button" class="btn btn-gold" style={{ position: 'fixed', right: '12px', bottom: 'calc(12px + var(--safe-bottom))', zIndex: 30 }} onClick={() => setResultHidden(false)}>
          結果を表示
        </button>
      )}
    </div>
  );
}

function effectLabel(s: GameState, me: Side | null, a: Action): string {
  if (me === null) return '';
  const base = effectText(s, me, a);
  switch (a.kind) {
    case 'move':
      return `移動：${base}`;
    case 'step':
      return `一歩：${base}`;
    case 'attack':
      return `攻撃：${base}`;
    case 'sanct':
      return `聖域攻撃`;
    case 'tech':
      return `${techName(a.tech!)}：${base}`;
  }
}

function ActionBar(props: {
  s: GameState;
  me: Side | null;
  hint: string;
  sel: Selection;
  setSel: (f: (x: Selection) => Selection) => void;
  effects: { effect: string; label: string }[];
  effect: string | null;
  pays: Action[];
  payKey: string | null;
  variants: Action[];
  finalAction: Action | null;
  preview: ReturnType<typeof previewAction> | null;
  onConfirm(): void;
  threatText: string;
}) {
  const { s, me, finalAction: a, preview } = props;
  const reset = () => props.setSel(() => EMPTY_SELECTION);
  if (me === null || !a || !preview) {
    const selecting = props.sel.die || props.sel.tech !== null || props.sel.taps.length > 0 || props.sel.flip === 'on';
    return (
      <section class="actionbar" aria-label="行動">
        <div class="hint" aria-live="polite">
          {props.hint}
        </div>
        {props.threatText && me !== null && <div class="detail">{props.threatText}</div>}
        {selecting && (
          <div class="row">
            <button type="button" class="btn btn-small btn-ghost" onClick={reset}>
              選択を解除
            </button>
          </div>
        )}
      </section>
    );
  }
  const ps = s.players[me];
  const die = ps.dice.find((d) => d.id === a.die)!;
  const rec = recordText(s, me, a);
  const full = props.variants.length > 1;
  const details: string[] = [];
  details.push(a.flip ? `${die.face}を反転して${7 - die.face}で使う` : `${die.face}を使う`);
  if (rec) details.push(rec);
  if (preview.sameKindSwap) details.push('同じ兵種どうしなので盤の見た目は変わらない');
  for (const r of preview.removed) {
    const p = s.pieces.find((x) => x.id === r)!;
    details.push(`${SIDE_NAME[p.side]}の${{ K: '王', G: '衛士', A: '弓兵', M: '術師' }[p.kind]}を撃破`);
  }
  for (const d of preview.damaged) {
    const p = s.pieces.find((x) => x.id === d.id)!;
    if (p.kind === 'K') details.push(`王のHP ${p.hp}→${d.hp}`);
  }
  if (preview.mySanct[0] !== preview.mySanct[1]) details.push(preview.mySanct[1] ? 'D4から聖域攻撃できるようになる' : '自分の聖域攻撃の形がくずれる');
  if (preview.theirSanct[0] !== preview.theirSanct[1]) details.push(preview.theirSanct[1] ? '相手が聖域攻撃できるようになる' : '相手の聖域攻撃を封じる');
  const win = preview.winner === me;
  const hint = props.pays.length > 1 || a.flip ? payHint(s, me, a) : '';
  return (
    <section class="actionbar" aria-label="行動の予告と確定">
      {props.effects.length > 1 && (
        <div class="row" role="radiogroup" aria-label="効果を選ぶ">
          {props.effects.map((e) => (
            <button
              type="button"
              key={e.effect}
              class="opt"
              role="radio"
              aria-checked={e.effect === props.effect}
              aria-pressed={e.effect === props.effect}
              onClick={() => props.setSel((x) => ({ ...x, effect: e.effect, pay: null, record: null }))}
            >
              {e.label}
            </button>
          ))}
        </div>
      )}
      <div class="summary">{win ? `この手で勝利：${effectLabel(s, me, a)}` : effectLabel(s, me, a)}</div>
      <div class="detail">
        {details.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      {props.pays.length > 1 && (
        <div class="row" role="radiogroup" aria-label="払うダイス">
          {props.pays.map((p) => {
            const d = ps.dice.find((x) => x.id === p.die)!;
            const k = payKey(p);
            return (
              <button
                type="button"
                key={k}
                class="opt"
                role="radio"
                aria-checked={k === props.payKey}
                aria-pressed={k === props.payKey}
                onClick={() => props.setSel((x) => ({ ...x, pay: k, record: null }))}
              >
                {p.flip ? `${d.face}→${7 - d.face}（反転）` : `${d.face}`}
              </button>
            );
          })}
        </div>
      )}
      {hint && <div class="detail warn">{hint}</div>}
      {full && (
        <div class="rec-opts" role="radiogroup" aria-label="記録の選択（記録は2枠まで）">
          {props.variants
            .slice()
            // 「1枠目と入れ替える」「2枠目と入れ替える」「今回は使うだけ」の順（既定は今回だけ）
            .sort((x, y) => ((x.record ?? -1) < 0 ? 9 : x.record!) - ((y.record ?? -1) < 0 ? 9 : y.record!))
            .map((v) => {
              const r = v.record ?? -1;
              const label = r < 0 ? '今回は使うだけ' : `${r + 1}枠目（${techName(ps.records[r]!)}）と入れ替える`;
              return (
                <button
                  type="button"
                  key={r}
                  class="opt"
                  role="radio"
                  aria-label={label}
                  aria-checked={a.record === r}
                  aria-pressed={a.record === r}
                  onClick={() => props.setSel((x) => ({ ...x, record: r }))}
                >
                  {r < 0 ? (
                    '今回は使うだけ'
                  ) : (
                    <>
                      {r + 1}枠目（{techName(ps.records[r]!)}）と<wbr />
                      入れ替える
                    </>
                  )}
                </button>
              );
            })}
        </div>
      )}
      <div class="buttons">
        <button type="button" class="btn btn-small btn-ghost" onClick={reset}>
          取り消す
        </button>
        <span />
        <button type="button" class={`btn ${win ? 'btn-gold' : 'btn-primary'}`} onClick={props.onConfirm} data-testid="confirm">
          {win ? '確定して勝利' : '確定する'}
        </button>
      </div>
    </section>
  );
}
