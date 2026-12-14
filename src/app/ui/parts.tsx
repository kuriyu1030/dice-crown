/** 対局画面の小さな部品（ダイス・技の札・プレイヤー情報・時計） */
import { useEffect, useState } from 'preact/hooks';
import {
  KING_HP,
  SIDE_NAME,
  generalsAlive,
  kingOf,
  techDef,
  type CardRef,
  type Die,
  type GameState,
  type Side,
  type TechId,
} from '../../engine/index.ts';
import type { ClockView } from '../game/host.ts';
import { CrownIcon, DieFace, TechIcon } from './art.tsx';

export function SideMark({ side }: { side: Side }) {
  return <span class={`side-mark s${side}`} role="img" aria-label={side === 0 ? '先手（藍の丸）' : '後手（朱の角）'} />;
}

export function KingHp({ hp }: { hp: number }) {
  return (
    <span class="hp" aria-label={`王のHP ${hp}/${KING_HP}`}>
      {Array.from({ length: KING_HP }, (_, i) => (
        <CrownIcon key={i} class={i < hp ? '' : 'lost'} muted={i >= hp} />
      ))}
    </span>
  );
}

export function DieButton(props: {
  die: Die;
  selected: boolean;
  flipped: boolean;
  disabled: boolean;
  dim?: boolean;
  onClick(): void;
}) {
  const { die } = props;
  const shown = die.used ? (die.usedAs ?? die.face) : props.flipped ? 7 - die.face : die.face;
  const label = die.used
    ? die.forfeited
      ? `ダイス ${die.face}（放棄済み）`
      : `ダイス ${die.face}（使用済み${die.flipped ? `、${die.usedAs}に反転して使用` : ''}）`
    : `ダイス ${die.face}${props.flipped ? `（反転して${7 - die.face}）` : ''}${props.selected ? '、選択中' : ''}`;
  const cls = ['die', props.selected && 'sel', (props.flipped || die.flipped) && 'flipped', die.used && 'used', props.dim && 'dim'].filter(Boolean).join(' ');
  return (
    <button type="button" class={cls} aria-label={label} aria-pressed={props.selected} disabled={die.used || props.disabled} onClick={props.onClick} data-die={die.id}>
      {die.forfeited ? <span style={{ fontSize: '0.7rem', fontWeight: 800 }}>放棄</span> : <DieFace face={shown} />}
      {(props.flipped || die.flipped) && !die.forfeited && <span class="back">{die.face}</span>}
    </button>
  );
}

export function MiniDice({ dice, side }: { dice: Die[]; side: Side }) {
  return (
    <span class="mini-dice" aria-label={`残りダイス ${dice.filter((d) => !d.used).map((d) => d.face).join('・') || 'なし'}`}>
      {dice.map((d) => (
        <span key={d.id} class={`die-mini s${side}${d.used ? ' used' : ''}`}>
          <DieFace face={d.used ? (d.usedAs || d.face) : d.face} />
        </span>
      ))}
    </span>
  );
}

export type CardKind = 'common' | 'own' | 'record' | 'empty';

export function TechCard(props: {
  tech: TechId | null;
  kind: CardKind;
  side: Side;
  slot?: number;
  used?: boolean;
  selected?: boolean;
  blocked?: string | null;
  learned?: boolean;
  disabled?: boolean;
  onClick?(): void;
}) {
  if (props.tech === null) {
    return (
      <div class="tcard empty" aria-label={`記録${(props.slot ?? 0) + 1}枠目（空き）`}>
        <span>{(props.slot ?? 0) + 1}枠目 空き</span>
      </div>
    );
  }
  const def = techDef(props.tech);
  const cap = props.kind === 'common' ? '共通' : props.kind === 'own' ? (props.side === 0 ? '先手' : '後手') : `覚えた技 ${(props.slot ?? 0) + 1}`;
  const cls = [
    'tcard',
    props.kind === 'common' ? 'common' : props.kind === 'own' ? `own${props.side}` : 'record',
    props.used && 'used',
    props.selected && 'sel',
    props.blocked && !props.used && 'blocked',
    props.learned && 'learned',
  ]
    .filter(Boolean)
    .join(' ');
  const state = props.used ? '、このラウンドは使用済み' : props.blocked ? `、今は使えない: ${props.blocked}` : '';
  return (
    <button
      type="button"
      class={cls}
      aria-pressed={!!props.selected}
      aria-label={`${cap}の札 ${def.name}（${def.short}）${state}`}
      title={def.desc}
      disabled={props.disabled}
      onClick={props.onClick}
      data-tech={props.tech}
    >
      <span class="cap">
        <span class="cap-l">{cap}</span>
        <span class="cap-no">{String(def.id).padStart(2, '0')}</span>
      </span>
      <span class="body">
        <TechIcon tech={props.tech} class="ticon" />
        <span class="tname">{def.name}</span>
        {!props.used && props.blocked ? <span class="why">{props.blocked}</span> : <span class="tshort">{def.short}</span>}
      </span>
      {props.used && <span class="stamp">使用済</span>}
    </button>
  );
}

export function formatClock(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

export function ClockFace({ clock, side }: { clock: ClockView; side: Side }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (clock.running !== side) return;
    const id = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(id);
  }, [clock, side]);
  const running = clock.running === side;
  const remain = clock.remain[side] - (running ? performance.now() - clock.at : 0);
  const low = remain < 30000;
  return (
    <span class={`clock${running ? ' running' : ''}${low ? ' low' : ''}`} role="timer" aria-label={`${SIDE_NAME[side]}の残り時間 ${formatClock(remain)}`}>
      {formatClock(remain)}
    </span>
  );
}

/** 相手（または見ている側でない方）の情報 */
export function OpponentBar(props: { s: GameState; side: Side; name: string; active: boolean; clock: ClockView | null; status?: string | null }) {
  const { s, side } = props;
  const ps = s.players[side];
  const k = kingOf(s, side);
  const own = s.cards.filter((c) => c.owner === side);
  return (
    <section class={`pbar${props.active ? ' active' : ''}`} aria-label={`${props.name}（${SIDE_NAME[side]}）の情報`}>
      <div class="pbar-row">
        <span class="pname">
          <SideMark side={side} />
          <span class="who">{props.name}</span>
          <span class="faint" style={{ fontSize: '0.72rem', fontWeight: 600 }}>
            {SIDE_NAME[side]}
          </span>
        </span>
        <KingHp hp={k.hp} />
        <span class="chip" aria-label={`一般駒 残り${generalsAlive(s, side)}体`}>
          駒 {generalsAlive(s, side)}
        </span>
        <span class={`flipstat${ps.flipUsed ? ' used' : ''}`}>{ps.flipUsed ? '反転 済' : '反転 可'}</span>
        {s.phase !== 'deal' && ps.dice.length > 0 && <MiniDice dice={ps.dice} side={side} />}
        {props.clock && <ClockFace clock={props.clock} side={side} />}
      </div>
      <div class="pbar-row mini-techs">
        {own.map((c) => (
          <MiniTech key={c.id} card={c} label="個人" used={ps.usedTechs.includes(c.tech)} />
        ))}
        {ps.records.map((t, i) =>
          t ? (
            <span key={i} class={`mini-tech${ps.usedTechs.includes(t) ? ' used' : ''}`}>
              <span class="lbl">記{i + 1}</span>
              <TechIcon tech={t} class="mini-icon" />
              {techDef(t).name}
            </span>
          ) : (
            <span key={i} class="mini-tech" style={{ opacity: 0.5 }}>
              <span class="lbl">記{i + 1}</span>空き
            </span>
          ),
        )}
        {props.status && <span class="muted" style={{ fontSize: '0.74rem' }}>{props.status}</span>}
      </div>
    </section>
  );
}

function MiniTech({ card, label, used }: { card: CardRef; label: string; used: boolean }) {
  return (
    <span class={`mini-tech${used ? ' used' : ''}`}>
      <span class="lbl">{label}</span>
      <TechIcon tech={card.tech} class="mini-icon" />
      {techDef(card.tech).name}
    </span>
  );
}
