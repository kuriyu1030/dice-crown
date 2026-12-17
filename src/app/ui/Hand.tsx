/** 技の札とダイス */
import { TECHS, type Hand, type Slot, type TechId } from '../../engine/index.ts';
import { MoveDiagram } from './art.tsx';

/** 象牙のダイス。面には、いま乗っている技が出ている */
export function Die({ tech, delay, fresh }: { tech: TechId; fresh?: boolean; delay?: number }) {
  return (
    <span class={`die${fresh ? ' fresh' : ''}`} style={fresh ? { animationDelay: `${delay ?? 0}ms` } : undefined}>
      {TECHS[tech].mark}
    </span>
  );
}

export interface HandProps {
  hand: Hand;
  /** 振り直されたばかりのダイス（何番目か）と、動きのやり直しに使う番号 */
  fresh?: ReadonlySet<number>;
  stamp?: number;
}

/** 自分の3枚。ダイスが乗っている札を使える */
export function MyHand(
  p: HandProps & {
    selected: Slot | null;
    /** 選んでもらいたい札（どの技で・どれと入れ替える） */
    ask?: ReadonlySet<Slot>;
    /** 覚えたばかりの枠 */
    learned?: Slot | null;
    spot?: Slot | null;
    who: string;
    onSlot(slot: Slot): void;
  },
) {
  return (
    <div class="hand" role="group" aria-label={`${p.who}の技`}>
      {([0, 1, 2] as const).map((slot) => {
        const tech = TECHS[p.hand.techs[slot]];
        const dice = p.hand.dice.map((d, i) => ({ d, i })).filter((x) => x.d === slot);
        const cls = ['card'];
        if (!dice.length) cls.push('idle');
        if (p.selected === slot) cls.push('sel');
        if (p.ask?.has(slot)) cls.push('ask');
        if (p.learned === slot) cls.push('learned');
        if (p.spot === slot) cls.push('spot');
        return (
          <button
            key={`${slot}.${tech.id}`}
            type="button"
            class={cls.join(' ')}
            data-slot={slot}
            aria-pressed={p.selected === slot}
            aria-label={`技「${tech.name}」。${tech.short}。${dice.length ? `ダイス${dice.length}個` : 'ダイスなし'}`}
            onClick={() => p.onSlot(slot)}
          >
            <span class="card-top">
              <span class="card-name">{tech.mark}</span>
              <MoveDiagram tech={tech.id} />
            </span>
            <span class="card-short">{tech.short}</span>
            <span class="card-dice">
              {dice.length ? dice.map((x, k) => <Die key={`${x.i}.${p.fresh?.has(x.i) ? p.stamp : ''}`} tech={tech.id} fresh={p.fresh?.has(x.i)} delay={260 + k * 70} />) : <span class="no-die">ダイスなし</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 相手の3枚（小さい札）。押すと、その技で届くマスが盤に出る */
export function MiniHand(p: HandProps & { selected?: Slot | null; spot?: boolean; onSlot?(slot: Slot): void; who: string }) {
  return (
    <div class={`mini-hand${p.spot ? ' spot' : ''}`} role="group" aria-label={`${p.who}の技`}>
      {([0, 1, 2] as const).map((slot) => {
        const tech = TECHS[p.hand.techs[slot]];
        const n = p.hand.dice.filter((d) => d === slot).length;
        return (
          <button
            key={`${slot}.${tech.id}`}
            type="button"
            class={`mini${n ? '' : ' idle'}${p.selected === slot ? ' sel' : ''}`}
            aria-pressed={p.selected === slot}
            aria-label={`${p.who}の技「${tech.name}」。${n ? `ダイス${n}個` : 'ダイスなし'}。押すと届くマスを表示`}
            disabled={!p.onSlot}
            onClick={() => p.onSlot?.(slot)}
          >
            <b>{tech.mark}</b>
            <span class="pips" aria-hidden="true">
              {p.hand.dice.map((d, i) => (d === slot ? <i key={`${i}.${p.fresh?.has(i) ? p.stamp : ''}`} class={p.fresh?.has(i) ? 'fresh' : ''} /> : null))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
