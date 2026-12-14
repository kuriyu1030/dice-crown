/** CPU対戦・友達と対戦の開始画面 */
import { useState } from 'preact/hooks';
import { CPU_LEVEL_NAME, type CpuLevel } from '../../ai/cpu.ts';

export type SideChoice = 'random' | 'first' | 'second';

export function CpuSetup(props: { onStart(level: CpuLevel, side: SideChoice): void; onBack(): void }) {
  const [level, setLevel] = useState<CpuLevel>('beginner');
  const [side, setSide] = useState<SideChoice>('random');
  const desc: Record<CpuLevel, string> = {
    beginner: 'まず遊んでみたい人向け。ときどき甘い手を指します。',
    standard: '相手の次の攻撃を気にしながら指します。',
    advanced: 'こちらの応手まで読み、ラウンドをまたぐ出目も見積もります。',
  };
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>CPU対戦</h1>
        </div>
        <section class="panel option-group">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>強さ</h2>
          <div class="seg" role="group" aria-label="強さ">
            {(['beginner', 'standard', 'advanced'] as CpuLevel[]).map((l) => (
              <button type="button" key={l} aria-pressed={level === l} onClick={() => setLevel(l)}>
                {CPU_LEVEL_NAME[l]}
              </button>
            ))}
          </div>
          <p class="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
            {desc[level]}
          </p>
        </section>
        <section class="panel option-group">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>手番</h2>
          <div class="seg" role="group" aria-label="手番">
            {(
              [
                ['random', 'おまかせ'],
                ['first', '先手（藍）'],
                ['second', '後手（朱）'],
              ] as [SideChoice, string][]
            ).map(([k, label]) => (
              <button type="button" key={k} aria-pressed={side === k} onClick={() => setSide(k)}>
                {label}
              </button>
            ))}
          </div>
          <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            再戦では先手と後手を入れ替えます。CPUはこの端末の中だけで考えます（通信なし）。
          </p>
        </section>
        <button type="button" class="btn btn-primary btn-wide" onClick={() => props.onStart(level, side)} data-testid="start-cpu">
          対局開始
        </button>
      </div>
    </main>
  );
}

export function FriendSetup(props: {
  onHotseat(names: [string, string]): void;
  onOnline?(): void;
  onBack(): void;
}) {
  const [a, setA] = useState('プレイヤーA');
  const [b, setB] = useState('プレイヤーB');
  const clean = (x: string, d: string) => x.trim().slice(0, 12) || d;
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>友達と対戦</h1>
        </div>
        <section class="panel option-group">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>同じ端末で対戦</h2>
          <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            1台を交代で操作します。最初の先手は無作為に決まり、再戦では入れ替えます。
          </p>
          <label class="muted" style={{ fontSize: '0.85rem' }}>
            1人目の名前
            <input class="text" value={a} maxLength={12} onInput={(e) => setA((e.target as HTMLInputElement).value)} />
          </label>
          <label class="muted" style={{ fontSize: '0.85rem' }}>
            2人目の名前
            <input class="text" value={b} maxLength={12} onInput={(e) => setB((e.target as HTMLInputElement).value)} />
          </label>
          <button type="button" class="btn btn-primary" onClick={() => props.onHotseat([clean(a, 'プレイヤーA'), clean(b, 'プレイヤーB')])} data-testid="start-hotseat">
            同じ端末で始める
          </button>
        </section>
        {props.onOnline && (
          <section class="panel option-group">
            <h2 style={{ margin: 0, fontSize: '0.95rem' }}>招待リンク・ルームコードで対戦</h2>
            <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
              部屋を作ってリンクかコードを送るか、受け取ったコードで参加します。登録は不要です。
            </p>
            <button type="button" class="btn" onClick={props.onOnline}>
              部屋を作る・参加する
            </button>
          </section>
        )}
      </div>
    </main>
  );
}
