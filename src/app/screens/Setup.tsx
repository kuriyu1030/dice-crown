/** 対局の準備（CPU・友だち） */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { CPU_LEVELS, CPU_LEVEL_NAME, type CpuLevel } from '../../ai/cpu.ts';
import { NAME_MAX } from '../../shared/protocol.ts';

export type SideChoice = 'first' | 'second' | 'random';

export function Page(props: { title: string; onBack(): void; children: ComponentChildren }) {
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>{props.title}</h1>
        </div>
        {props.children}
      </div>
    </main>
  );
}

const ABOUT: Record<CpuLevel, string> = {
  beginner: '目の前の駒だけを見て指す。はじめての対局に。',
  standard: 'あなたの返し手まで読む。ときどき読み落とす。',
  advanced: '時間の許すかぎり先まで読む。',
};

export function CpuSetup(props: { onStart(level: CpuLevel, side: SideChoice): void; onBack(): void }) {
  const [level, setLevel] = useState<CpuLevel>('beginner');
  const [side, setSide] = useState<SideChoice>('random');
  return (
    <Page title="CPUと対戦" onBack={props.onBack}>
      <section class="panel option-group" role="radiogroup" aria-label="強さ">
        <h2 class="sub-h">強さ</h2>
        {CPU_LEVELS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={level === l} class="choice" onClick={() => setLevel(l)} data-testid={`level-${l}`}>
            <b>{CPU_LEVEL_NAME[l]}</b>
            <span>{ABOUT[l]}</span>
          </button>
        ))}
      </section>
      <section class="panel option-group">
        <h2 class="sub-h">先手・後手</h2>
        <div class="seg" role="radiogroup" aria-label="先手・後手">
          {(
            [
              ['first', '先手（青）'],
              ['second', '後手（朱）'],
              ['random', 'おまかせ'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={side === k} onClick={() => setSide(k)}>
              {label}
            </button>
          ))}
        </div>
      </section>
      <button type="button" class="btn btn-gold btn-big" onClick={() => props.onStart(level, side)} data-testid="start-cpu">
        <b>対局開始</b>
      </button>
    </Page>
  );
}

export function FriendSetup(props: { onHotseat(names: [string, string]): void; onOnline(): void; onBack(): void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const clean = (x: string, or: string) => x.trim().slice(0, NAME_MAX) || or;
  return (
    <Page title="友だちと対戦" onBack={props.onBack}>
      <section class="panel option-group">
        <h2 class="sub-h">同じ端末で交代して指す</h2>
        <p class="muted small">最初の先手はおまかせで決まります。名前は空のままでもかまいません。</p>
        <div class="two">
          <input class="text" value={a} maxLength={NAME_MAX} placeholder="1人目の名前" aria-label="1人目の名前" onInput={(e) => setA((e.target as HTMLInputElement).value)} />
          <input class="text" value={b} maxLength={NAME_MAX} placeholder="2人目の名前" aria-label="2人目の名前" onInput={(e) => setB((e.target as HTMLInputElement).value)} />
        </div>
        <button type="button" class="btn btn-gold" onClick={() => props.onHotseat([clean(a, '1人目'), clean(b, '2人目')])} data-testid="start-hotseat">
          対局開始
        </button>
      </section>
      <section class="panel option-group">
        <h2 class="sub-h">離れた相手と指す</h2>
        <p class="muted small">ルームを作り、招待リンクか6文字のコードを送ります。登録は不要です。</p>
        <button type="button" class="btn" onClick={props.onOnline} data-testid="open-online">
          ルームを作る・参加する
        </button>
      </section>
    </Page>
  );
}
