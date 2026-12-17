/** 設定。変更は端末内にだけ保存する */
import { useState } from 'preact/hooks';
import { RULES_VERSION } from '../../engine/index.ts';
import { audio } from '../audio.ts';
import { eraseAll, type Settings } from '../storage.ts';
import { Page } from './Setup.tsx';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function SettingsScreen(props: { settings: Settings; onChange(s: Settings): void; onBack(): void; onErased(): void }) {
  const s = props.settings;
  const [sure, setSure] = useState(false);
  const toggle = (k: Flag, label: string, note?: string) => (
    <label class="setting switch">
      <span>
        {label}
        {note && <span class="faint small">{note}</span>}
      </span>
      <input type="checkbox" checked={s[k]} onChange={(e) => props.onChange({ ...s, [k]: (e.target as HTMLInputElement).checked })} />
    </label>
  );
  const volume = (k: 'se' | 'bgm', label: string) => (
    <div class="setting">
      <label for={k}>
        {label} {Math.round(s[k] * 100)}%
      </label>
      <input
        id={k}
        type="range"
        min="0"
        max="100"
        value={Math.round(s[k] * 100)}
        onInput={(e) => props.onChange({ ...s, [k]: Number((e.target as HTMLInputElement).value) / 100 })}
        onChange={() => {
          audio.unlock();
          if (k === 'se') audio.play('move');
        }}
      />
    </div>
  );
  return (
    <Page title="設定" onBack={props.onBack}>
      <section class="panel">
        <h2 class="sub-h">対局</h2>
        {toggle('threats', '危ない駒とマスに「！」を付ける', '次の相手の番で取られうるところが分かります')}
        {toggle('confirmMove', '指す前に確かめる', '行き先をもう一度押すと決まります')}
        {toggle('coords', '盤の座標（A〜G・1〜7）を表示')}
        {toggle('rotateHotseat', '同じ端末の対戦で、盤を手番の側に回す')}
      </section>
      <section class="panel">
        <h2 class="sub-h">音と動き</h2>
        {volume('se', '効果音')}
        {volume('bgm', 'BGM')}
        {toggle('vibration', '振動', '駒を取られたときに短く振動します（対応している端末だけ）')}
        {toggle('reduceMotion', '動きを減らす', '駒やダイスの動きをほぼ止めます')}
      </section>
      <section class="panel option-group">
        <h2 class="sub-h">端末内のデータ</h2>
        <p class="muted small">設定・途中の対局・対局履歴・招待ルームの席は、この端末のブラウザの中だけに保存されます。外部には送信しません。</p>
        {!sure ? (
          <button type="button" class="btn" onClick={() => setSure(true)}>
            この端末のデータをすべて消す
          </button>
        ) : (
          <div class="two">
            <button type="button" class="btn" onClick={() => setSure(false)}>
              やめる
            </button>
            <button
              type="button"
              class="btn btn-danger"
              onClick={() => {
                eraseAll();
                setSure(false);
                props.onErased();
              }}
            >
              消す
            </button>
          </div>
        )}
      </section>
      <p class="faint small center">
        ルールの版 {RULES_VERSION} ・{' '}
        <a href="/licenses.txt" target="_blank" rel="noopener">
          ライセンス情報
        </a>
      </p>
    </Page>
  );
}
