/** 設定（音量・振動・動きを減らす・表示）。変更は端末内にだけ保存する。 */
import { useState } from 'preact/hooks';
import { RULES_VERSION } from '../../engine/index.ts';
import { audio } from '../audio.ts';
import { eraseAll, type Settings } from '../storage.ts';

export function SettingsScreen(props: { settings: Settings; onChange(s: Settings): void; onBack(): void; onErased(): void }) {
  const s = props.settings;
  const [confirmErase, setConfirmErase] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => props.onChange({ ...s, [k]: v });
  const toggle = (k: keyof Settings, label: string, note?: string) => (
    <div class="setting">
      <label class="switch">
        <span>
          {label}
          {note && (
            <span class="faint" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 400 }}>
              {note}
            </span>
          )}
        </span>
        <input type="checkbox" checked={s[k] as boolean} onChange={(e) => set(k, (e.target as HTMLInputElement).checked as never)} />
      </label>
    </div>
  );
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>設定</h1>
        </div>
        <section class="panel">
          <div class="setting">
            <label for="se">効果音 {Math.round(s.se * 100)}%</label>
            <input
              id="se"
              type="range"
              min="0"
              max="100"
              value={Math.round(s.se * 100)}
              onInput={(e) => set('se', Number((e.target as HTMLInputElement).value) / 100)}
              onChange={() => {
                audio.unlock();
                audio.play('move');
              }}
            />
          </div>
          <div class="setting">
            <label for="bgm">BGM {Math.round(s.bgm * 100)}%</label>
            <input id="bgm" type="range" min="0" max="100" value={Math.round(s.bgm * 100)} onInput={(e) => set('bgm', Number((e.target as HTMLInputElement).value) / 100)} />
          </div>
          {toggle('vibration', '振動', '対応している端末で、確定や被弾のときに短く振動します')}
          {toggle('reduceMotion', '動きを減らす', '駒の移動や札の演出をほぼ止めます')}
          {toggle('kanji', '駒を漢字で表示', '王・衛・弓・術')}
          {toggle('coords', '盤の座標（A〜G・1〜7）を表示')}
          {toggle('showDanger', '相手の攻撃範囲を最初から表示', '対局中のボタンでも切り替えられます')}
          {toggle('rotateHotseat', '同じ端末の対戦で盤を手番の側に回す')}
        </section>
        <section class="panel option-group">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>端末内のデータ</h2>
          <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            設定・中断した対局・対局履歴・遊び方の進み具合・通信対戦の席情報は、この端末のブラウザ内だけに保存されます。外部には送信しません。
          </p>
          {!confirmErase ? (
            <button type="button" class="btn" onClick={() => setConfirmErase(true)}>
              この端末のデータをすべて消す
            </button>
          ) : (
            <div class="menu-row">
              <button type="button" class="btn" onClick={() => setConfirmErase(false)}>
                やめる
              </button>
              <button
                type="button"
                class="btn btn-gold"
                onClick={() => {
                  eraseAll();
                  setConfirmErase(false);
                  props.onErased();
                }}
              >
                消す
              </button>
            </div>
          )}
        </section>
        <p class="faint" style={{ fontSize: '0.75rem', margin: 0, textAlign: 'center' }}>
          ルールの版 {RULES_VERSION} ・{' '}
          <a href="/licenses.txt" target="_blank" rel="noopener" style={{ color: 'inherit' }}>
            ライセンス情報
          </a>
        </p>
      </div>
    </main>
  );
}
