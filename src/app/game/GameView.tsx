/** 対局画面。状態はホストが持ち、ここでは「選ぶ・見せる」だけを行う */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { TECHS, baseMoves, captures, kingOf, onThrone, outlook, pieceAt, stoneAt, type PieceId, type Side, type Slot, type Sq, type TechId } from '../../engine/index.ts';
import { audio, vibrate } from '../audio.ts';
import type { SeriesInfo, Settings } from '../storage.ts';
import { MoveDiagram } from '../ui/art.tsx';
import { Board, type DestMark } from '../ui/Board.tsx';
import { MiniHand, MyHand } from '../ui/Hand.tsx';
import { LogSheet } from '../ui/LogSheet.tsx';
import { PlayerBar } from '../ui/PlayerBar.tsx';
import { ReplayView } from '../ui/ReplayView.tsx';
import { ResultView } from '../ui/ResultView.tsx';
import { Rules } from '../ui/RulesSheet.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import type { Coach } from './coach.ts';
import type { GameHost } from './host.ts';
import { EMPTY, cancel, confirm, destinations, makeContext, movable, skipStone, stageOf, tapSlot, tapSquare, type Pick, type Step } from './selection.ts';
import { alarmFor, lastMove, tellMove } from './story.ts';

interface Message {
  tone: 'plain' | 'warn' | 'good';
  title: string;
  body?: string;
  tech?: TechId;
  buttons?: { label: string; primary?: boolean; testId?: string; run(): void }[];
}

/** 調べているもの（相手の駒・技・石。手番に関係なく見られる） */
type Probe = { k: 'stone'; sq: Sq } | { k: 'piece'; piece: PieceId } | { k: 'slot'; side: Side; slot: Slot };

export function GameView(props: { host: GameHost; settings: Settings; title: string; coach?: Coach; series?: SeriesInfo; onExit(): void; onLeave?(): void; onOpenSettings(): void }) {
  const { host, settings, coach } = props;
  const [, bump] = useState(0);
  useEffect(() => {
    const off = host.subscribe(() => bump((x) => x + 1));
    bump((x) => x + 1);
    return off;
  }, [host]);

  const s = host.state;
  const tl = host.timeline;
  const view = host.viewSide();
  const me = host.mySide();
  // 下に札を並べる側。同じ端末の対戦では、盤の向きにかかわらず今指す人の札を下に出す
  const own = me === null && s.phase === 'play' ? s.turn : view;
  const foe = (1 - own) as Side;
  const turn = host.controls();
  const mine = turn !== null && !coach?.next;

  const [pick, setPick] = useState<Pick>(EMPTY);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [sheet, setSheet] = useState<'menu' | 'rules' | 'log' | 'resign' | 'leave' | null>(null);
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const [showResult, setShowResult] = useState(false);

  // 局面が変わったら、選び途中のものは捨てる
  const key = `${s.matchId}:${s.version}:${coach?.step ?? ''}`;
  const seenKey = useRef(key);
  const fresh = seenKey.current === key;
  const p = fresh ? pick : EMPTY;
  useEffect(() => {
    seenKey.current = key;
    setPick(EMPTY);
    setProbe(null);
  }, [key]);

  const ctx = useMemo(() => makeContext(s, { allow: coach?.allow, confirmAll: settings.confirmMove && !coach }), [key, settings.confirmMove]);
  const stage = mine ? stageOf(ctx, p) : ({ k: 'idle' } as const);
  const last = tl.at(-1);
  const move = lastMove(last);
  const alarm = useMemo(() => (mine ? alarmFor(s, s.turn) : null), [key, mine]);

  // ───── 音と振動（新しい手が届いたとき） ─────
  const heard = useRef({ match: s.matchId, n: tl.length });
  useEffect(() => {
    const h = heard.current;
    const added = h.match === s.matchId && tl.length === h.n + 1;
    heard.current = { match: s.matchId, n: tl.length };
    if (!added || !last) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    if (move) {
      audio.play(move.fallen ? 'kill' : 'move');
      if (move.fallen && me !== null && move.side !== me) vibrate(settings.vibration, 40);
      if (move.learned) later(160, () => audio.play('record'));
      else if (move.fresh.size) later(260, () => audio.play('dice'));
      if (s.phase === 'play' && onThrone(s, move.side)) later(420, () => audio.play('tech'));
      else if (s.phase === 'play' && captures(s, move.side).has(kingOf((1 - move.side) as Side))) later(420, () => audio.play('turn'));
    }
    if (s.phase === 'over') {
      const w = s.result!.winner;
      later(650, () => audio.play(w === null ? 'draw' : me === null || w === me ? 'win' : 'lose'));
    }
    return () => timers.forEach(clearTimeout);
  }, [s.matchId, tl.length]);

  // 決まり手を見せてから結果を出す
  const over = s.phase === 'over' && host.kind !== 'lesson';
  useEffect(() => {
    if (!over) return setShowResult(false);
    const id = setTimeout(() => setShowResult(true), settings.reduceMotion ? 200 : 950);
    return () => clearTimeout(id);
  }, [over]);

  // ───── 操作 ─────
  const run = (step: Step) => {
    setProbe(null);
    setPick(step.pick);
    if (step.submit) host.submit(s.turn, step.submit);
    else if (step.pick.piece !== p.piece || step.pick.slot !== p.slot || step.pick.to !== p.to) audio.play('select');
  };
  const onSquare = (q: Sq) => {
    audio.unlock();
    if (mine) {
      const step = tapSquare(ctx, p, q);
      const acted = step.submit || step.pick.piece !== null;
      if (acted || coach) return run(step);
      setPick(step.pick);
    }
    // 何も選ばれなかったときは、そこにあるものを調べる
    const on = pieceAt(s, q);
    const next: Probe | null = on >= 0 ? { k: 'piece', piece: on } : stoneAt(s, q) ? { k: 'stone', sq: q } : null;
    setProbe(JSON.stringify(next) === JSON.stringify(probe) ? null : next);
  };
  const onMySlot = (slot: Slot) => {
    audio.unlock();
    if (mine) {
      const step = tapSlot(ctx, p, slot);
      if (step.submit || step.pick !== p) return run(step);
    }
    if (!coach) setProbe(probe?.k === 'slot' && probe.side === own && probe.slot === slot ? null : { k: 'slot', side: own, slot });
  };
  const onFoeSlot = (slot: Slot) => setProbe(probe?.k === 'slot' && probe.side === foe && probe.slot === slot ? null : { k: 'slot', side: foe, slot });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheet || replayAt !== null || showResult || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        setPick(cancel(p));
        setProbe(null);
      } else if (['1', '2', '3'].includes(e.key)) onMySlot((Number(e.key) - 1) as Slot);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ───── 盤に出す印 ─────
  // 遊び方では、「！」を説明する課題まで出さない
  const warn = settings.threats && (!coach || !!coach.foeHand);
  const dests = new Map<Sq, DestMark>();
  if (mine && p.piece !== null) {
    for (const [q, list] of destinations(ctx, p)) {
      const o = outlook(s, list[0]);
      dests.set(q, { techs: list.map((a) => s.hands[s.turn].techs[a.slot]), capture: o.captured >= 0, risky: warn && !o.wins && (o.exposed || o.kingExposed) });
    }
  }
  let reach: Set<Sq> | null = null;
  if (probe && probe.k !== 'stone' && s.phase === 'play') {
    const side = probe.k === 'slot' ? probe.side : ((probe.piece < 5 ? 0 : 1) as Side);
    reach = new Set(
      baseMoves(s, side)
        .filter((a) => (probe.k === 'slot' ? a.slot === probe.slot : a.piece === probe.piece))
        .map((a) => a.to),
    );
  }

  const msg = message();
  function message(): Message {
    const give = { label: 'やめる', run: () => setPick(cancel(p)) };
    if (stage.k === 'take') {
      const t = TECHS[stage.stone.tech];
      return {
        tone: 'good',
        title: `「${t.name}」を覚える`,
        body: '手放す技を、下の3枚から選ぶ',
        tech: t.id,
        buttons: coach ? undefined : [{ label: '覚えない', testId: 'skip-stone', run: () => run(skipStone(ctx, p)) }, give],
      };
    }
    if (stage.k === 'tech') return { tone: 'plain', title: 'どの技で動かす？', body: '使った技のダイスが振り直されます', buttons: [give] };
    if (stage.k === 'confirm') {
      const o = outlook(s, stage.action);
      const go = { label: '指す', primary: true, testId: 'confirm', run: () => run(confirm(ctx, p)) };
      if (o.losesToThrone && !o.wins) return { tone: 'warn', title: 'このままだと負けます', body: '相手の王が玉座を守りきります', buttons: [give, go] };
      if (o.kingExposed && !o.wins) return { tone: 'warn', title: '王が取られます', body: 'この手のあと、相手は王を取れます', buttons: [give, go] };
      return { tone: 'plain', title: 'ここでよい？', body: '同じマスをもう一度押しても決まります', buttons: [give, go] };
    }
    if (coach) return { tone: coach.next ? 'good' : 'plain', title: coach.title, body: coach.text, buttons: coach.next ? [{ label: coach.next.label, primary: true, testId: 'coach-next', run: coach.next.go }] : undefined };
    if (probe) return probeMessage(probe);
    if (s.phase === 'over') return { tone: 'plain', title: '対局は終わりました', buttons: [{ label: '結果を見る', primary: true, run: () => setShowResult(true) }] };
    const status = host.status();
    if (!mine) {
      const chasing = last && move ? captures(s, move.side).has(kingOf(s.turn)) : false;
      const told = tellMove(last);
      return { tone: 'plain', title: status ?? `${host.names[s.turn]}の番です`, body: move && me !== null && move.side === me && told ? `${told}${chasing ? '。王を狙っています' : ''}` : undefined };
    }
    if (stage.k === 'to') {
      const risky = [...dests.values()].some((d) => d.risky);
      const t = p.slot !== null ? TECHS[s.hands[s.turn].techs[p.slot]] : null;
      return { tone: 'plain', title: '行き先を押す', body: t ? `「${t.name}」${t.short}` : risky ? '「！」は次に取られるマスです' : '文字は、そこへ行く技です', tech: t?.id, buttons: [give] };
    }
    if (status) return { tone: 'warn', title: status };
    if (alarm?.foeOnThrone) return { tone: 'warn', title: '相手の王が玉座に！', body: 'この番で取らないと負けです' };
    if (alarm?.kingInDanger) return { tone: 'warn', title: 'あなたの王が狙われています', body: '逃げるか、狙っている駒を取る' };
    if (p.slot !== null) {
      const t = TECHS[s.hands[s.turn].techs[p.slot]];
      return { tone: 'plain', title: `「${t.name}」${t.short}`, body: '動かす駒を押す', tech: t.id };
    }
    if (s.ply === 0) return { tone: 'plain', title: '光っている駒を押す', body: '先手の最初の1手は「歩」だけ' };
    const told = move && move.side !== s.turn ? tellMove(last) : null;
    if (told && s.ply > 2) return { tone: 'plain', title: `${host.names[move!.side]}：${told}`, body: alarm?.threatened.size && settings.threats ? '「！」の駒が狙われています' : `${me === null ? `${host.names[s.turn]}の` : 'あなたの'}番です` };
    return { tone: 'plain', title: '光っている駒を押す', body: '使える技と行き先が、盤に出ます' };
  }
  function probeMessage(x: Probe): Message {
    if (x.k === 'piece') {
      const side = (x.piece < 5 ? 0 : 1) as Side;
      const who = host.names[side];
      return { tone: 'plain', title: `${who}の${x.piece % 5 === 0 ? '王' : '兵'}`, body: s.phase !== 'play' ? undefined : side === s.turn ? '今、行けるマスを表示しています' : '次の番に行けるマスを表示しています' };
    }
    const t = TECHS[x.k === 'stone' ? stoneAt(s, x.sq)!.tech : s.hands[x.side].techs[x.slot]];
    const head = `「${t.name}」${t.short}`;
    if (x.k === 'stone') return { tone: 'plain', title: `技石${head}`, body: t.tip, tech: t.id };
    return { tone: 'plain', title: head, body: s.hands[x.side].dice.includes(x.slot) ? t.tip : '今はダイスが乗っていないので使えない', tech: t.id };
  }

  const undo = mine && !coach ? (host.undo?.() ?? null) : null;
  const ask = stage.k === 'take' ? new Set<Slot>([0, 1, 2]) : stage.k === 'tech' ? new Set(stage.options.map((a) => a.slot)) : undefined;
  const moved = move && last ? move : null;
  const banner = s.phase === 'over' ? '終局' : me !== null ? (s.turn === me ? 'あなたの番' : '相手の番') : `${host.names[s.turn]}の番`;

  if (replayAt !== null) return <ReplayView timeline={tl} index={replayAt} names={host.names} view={view} onClose={() => setReplayAt(null)} />;

  return (
    <div class={`game${coach ? ' lesson' : ''}`} data-ply={s.ply} data-turn={s.turn}>
      <header class="game-head">
        {coach ? (
          <button type="button" class="icon-btn" aria-label="遊び方をやめる" onClick={coach.quit}>
            ✕
          </button>
        ) : (
          <button type="button" class="icon-btn" aria-label="メニュー" onClick={() => setSheet('menu')}>
            ☰
          </button>
        )}
        {coach ? (
          <h1 class="turn-banner">
            遊び方
            <span class="steps" role="img" aria-label={`${coach.total}つのうち${coach.step}つ目`}>
              {Array.from({ length: coach.total }, (_, i) => (
                <i key={i} class={i + 1 < coach.step ? 'done' : i + 1 === coach.step ? 'on' : ''} />
              ))}
            </span>
          </h1>
        ) : (
          <h1 class={`turn-banner${turn !== null ? ' me' : ''}`} data-testid="turn">
            {banner}
          </h1>
        )}
        {!coach && <span class="chip">{s.ply + (s.phase === 'over' ? 0 : 1)}手目</span>}
        {!coach && (
          <button type="button" class="icon-btn" aria-label="ルール" onClick={() => setSheet('rules')}>
            ？
          </button>
        )}
      </header>

      <div class="foe-area">
        <PlayerBar state={s} side={foe} name={host.names[foe]} active={s.phase === 'play' && s.turn === foe} clock={host.clock()} testId="foe">
          <MiniHand hand={s.hands[foe]} who={host.names[foe]} fresh={moved?.side === foe ? moved.fresh : undefined} stamp={s.version} selected={probe?.k === 'slot' && probe.side === foe ? probe.slot : null} spot={coach?.foeHand} onSlot={coach ? undefined : onFoeSlot} />
        </PlayerBar>
      </div>

      <div class="board-area">
        <Board
          state={s}
          view={view}
          last={move}
          fallen={move?.fallen ?? null}
          movable={mine && (p.piece === null || p.to === null) ? movable(ctx, p) : undefined}
          selected={mine ? p.piece : null}
          dests={dests}
          chosen={p.to}
          threatened={warn ? alarm?.threatened : undefined}
          reach={reach}
          probe={probe?.k === 'stone' ? probe.sq : probe?.k === 'piece' ? s.sq[probe.piece] : null}
          spot={coach && !coach.next && p.piece === null ? coach.spot : undefined}
          coords={settings.coords}
          label={props.title}
          onTap={onSquare}
        />
      </div>

      <div class="me-area">
        <section class={`message ${msg.tone}${coach ? ' coach' : ''}`} aria-live="polite" data-testid="message">
          {msg.tech && <MoveDiagram tech={msg.tech} />}
          <div class="msg-text">
            <b>{msg.title}</b>
            {msg.body && <span>{msg.body}</span>}
          </div>
          {msg.buttons && (
            <div class="msg-buttons">
              {msg.buttons.map((b) => (
                <button key={b.label} type="button" class={`btn btn-small${b.primary ? ' btn-gold' : ''}`} data-testid={b.testId} onClick={b.run}>
                  {b.label}
                </button>
              ))}
            </div>
          )}
        </section>
        <PlayerBar state={s} side={own} name={host.names[own]} active={s.phase === 'play' && s.turn === own} clock={host.clock()} testId="me">
          {host.undo && !coach && (
            <button type="button" class="btn btn-small undo" disabled={!undo} onClick={() => undo?.()} data-testid="undo">
              待った
            </button>
          )}
        </PlayerBar>
        <MyHand
          who={host.names[own]}
          hand={s.hands[own]}
          fresh={moved?.side === own ? moved.fresh : undefined}
          stamp={s.version}
          selected={probe?.k === 'slot' && probe.side === own ? probe.slot : mine ? p.slot : null}
          ask={ask}
          learned={moved?.side === own ? (moved.learned?.slot ?? null) : null}
          spot={coach && !coach.next && stage.k === 'idle' ? (coach.slot ?? null) : null}
          onSlot={onMySlot}
        />
      </div>

      {sheet === 'menu' && (
        <Sheet title={props.title} onClose={() => setSheet(null)}>
          <div class="menu">
            <button type="button" class="btn btn-primary" onClick={() => setSheet(null)}>
              対局に戻る
            </button>
            <button type="button" class="btn" onClick={() => setSheet('rules')}>
              ルールと技の一覧
            </button>
            <button type="button" class="btn" onClick={() => setSheet('log')}>
              対局の記録
            </button>
            <button type="button" class="btn" onClick={props.onOpenSettings}>
              設定
            </button>
            <button type="button" class="btn" onClick={props.onExit}>
              {s.phase === 'over' ? 'タイトルへ' : host.kind === 'online' ? 'タイトルへ（あとで戻れます）' : '中断してタイトルへ（続きから再開できます）'}
            </button>
            {s.phase === 'play' && (me === null ? turn !== null : true) && (
              <button type="button" class="btn btn-ghost" onClick={() => setSheet('resign')}>
                投了する
              </button>
            )}
            {props.onLeave && (
              <button type="button" class="btn btn-ghost" onClick={() => setSheet('leave')}>
                ルームを出る
              </button>
            )}
          </div>
        </Sheet>
      )}
      {sheet === 'rules' && (
        <Sheet title="ルール" onClose={() => setSheet(null)}>
          <Rules />
        </Sheet>
      )}
      {sheet === 'log' && <LogSheet timeline={tl} names={host.names} onClose={() => setSheet(null)} onReplay={(i) => (setSheet(null), setReplayAt(i))} />}
      {(sheet === 'resign' || sheet === 'leave') && (
        <Sheet title={sheet === 'resign' ? '投了しますか？' : 'ルームを出ますか？'} onClose={() => setSheet(null)}>
          <p>{sheet === 'resign' ? `この対局は${me === null ? `${host.names[s.turn]}の` : 'あなたの'}負けになります。` : s.phase === 'play' ? '対局中なので、あなたの負けになります。ルームは閉じます。' : 'ルームは閉じ、再戦はできなくなります。'}</p>
          <div class="two">
            <button type="button" class="btn" onClick={() => setSheet(null)}>
              やめる
            </button>
            <button
              type="button"
              class="btn btn-danger"
              data-testid="sure"
              onClick={() => {
                setSheet(null);
                if (sheet === 'resign') host.resign(me ?? s.turn);
                else {
                  props.onLeave?.();
                  props.onExit();
                }
              }}
            >
              {sheet === 'resign' ? '投了する' : '出る'}
            </button>
          </div>
        </Sheet>
      )}
      {over && showResult && <ResultView host={host} series={props.series} onReplay={() => setReplayAt(0)} onBoard={() => setShowResult(false)} onExit={props.onExit} />}
    </div>
  );
}
