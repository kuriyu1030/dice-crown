/**
 * 招待ルーム（招待リンク・ルームコード）の画面。
 * - 作成・コードで参加・参加中のルームへ戻る
 * - 待合室: コードとリンクの共有、2人の状態、準備OK、ルームを出る
 * - 2人そろって対局が始まったら通常の対局画面（GameView）を使う
 * 席の秘密は画面に出さない（端末内の dc.seat.* にだけ保存）。
 */
import { useEffect, useState } from 'preact/hooks';
import { NAME_MAX, isRoomCode, normalizeCode } from '../../shared/protocol.ts';
import { GameView } from '../game/GameView.tsx';
import { createRoom, health, inviteUrl, joinRoom } from '../net/api.ts';
import type { OnlineHost } from '../net/online-host.ts';
import { listSeats, loadSeat, removeSeat, saveSeat, type SeatRecord } from '../net/seats.ts';
import type { Settings } from '../storage.ts';

function clock(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function OnlineSetup(props: {
  initialCode?: string;
  name: string;
  onName(name: string): void;
  onEnter(rec: SeatRecord): void;
  onBack(): void;
}) {
  const [avail, setAvail] = useState<'checking' | 'ok' | 'down'>('checking');
  const [availMsg, setAvailMsg] = useState('');
  const [name, setName] = useState(props.name || 'プレイヤー');
  const [code, setCode] = useState(props.initialCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seats, setSeats] = useState<SeatRecord[]>(() => listSeats());

  useEffect(() => {
    let alive = true;
    void health().then((r) => {
      if (!alive) return;
      if (r.ok && r.data.online) setAvail('ok');
      else {
        setAvail('down');
        setAvailMsg(r.ok ? 'オンライン対戦は今は使えません（無料枠の上限や点検など）。' : r.message);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const cleanName = () => name.trim().slice(0, NAME_MAX) || 'プレイヤー';

  async function create(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    const n = cleanName();
    props.onName(n);
    const r = await createRoom(n);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    props.onEnter(saveSeat(r.data, n));
  }

  async function join(): Promise<void> {
    if (busy) return;
    const c = normalizeCode(code);
    if (!isRoomCode(c)) return setError('ルームコードは6文字です（英数字。0・1・I・L・O は使いません）。');
    const have = loadSeat(c);
    if (have && have.expiresAt > Date.now()) return props.onEnter(have);
    setBusy(true);
    setError(null);
    const n = cleanName();
    props.onName(n);
    const r = await joinRoom(c, n);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    props.onEnter(saveSeat(r.data, n));
  }

  const disabled = busy || avail !== 'ok';
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="戻る" onClick={props.onBack}>
            ←
          </button>
          <h1>招待リンク・ルームコード</h1>
        </div>
        {avail === 'checking' && <p class="muted">接続を確かめています…</p>}
        {avail === 'down' && (
          <div class="panel warn" role="status">
            {availMsg}
            <br />
            CPUとの対戦と、同じ端末の対戦は、通信なしで遊べます。
          </div>
        )}
        {seats.length > 0 && (
          <section class="panel option-group" aria-label="参加中のルーム">
            <h2 class="sub-h">参加中のルーム</h2>
            {seats.map((s) => (
              <div key={s.code} class="seat-row">
                <span class="room-code-sm">{s.code}</span>
                <span class="muted" style={{ fontSize: '0.8rem', flex: 1 }}>
                  {s.name}・{clock(s.expiresAt)}まで
                </span>
                <button type="button" class="btn btn-small btn-primary" onClick={() => props.onEnter(s)} data-testid="room-return">
                  戻る
                </button>
                <button
                  type="button"
                  class="btn btn-small btn-ghost"
                  aria-label={`${s.code}をこの端末から消す`}
                  onClick={() => {
                    removeSeat(s.code);
                    setSeats(listSeats());
                  }}
                >
                  消す
                </button>
              </div>
            ))}
          </section>
        )}
        <section class="panel option-group">
          <label class="muted" style={{ fontSize: '0.85rem' }}>
            あなたの名前（相手に表示されます）
            <input class="text" value={name} maxLength={NAME_MAX} onInput={(e) => setName((e.target as HTMLInputElement).value)} data-testid="online-name" />
          </label>
        </section>
        <section class="panel option-group">
          <h2 class="sub-h">ルームを作る</h2>
          <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            作ったら、リンクかルームコードを相手に送ります。登録は不要です。
          </p>
          <button type="button" class="btn btn-primary" disabled={disabled} onClick={() => void create()} data-testid="room-create">
            ルームを作る
          </button>
        </section>
        <section class="panel option-group">
          <h2 class="sub-h">コードで参加</h2>
          <input
            class="text code-input"
            value={code}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellcheck={false}
            maxLength={9}
            placeholder="例：K7M2QX"
            aria-label="ルームコード（6文字）"
            onInput={(e) => setCode(normalizeCode((e.target as HTMLInputElement).value))}
            data-testid="room-code-input"
          />
          <button type="button" class="btn" disabled={disabled || code.length !== 6} onClick={() => void join()} data-testid="room-join">
            参加する
          </button>
        </section>
        {error && (
          <div class="panel warn" role="alert">
            {error}
          </div>
        )}
        <p class="faint" style={{ fontSize: '0.75rem', margin: 0 }}>
          招待リンクにはルームコードだけが入ります。あなたの席の情報はこの端末にだけ保存され、ルームは最後の操作から一定時間で消えます。持ち時間は1人5分（1手ごとに3秒加算）で、切断中も進みます。
        </p>
      </div>
    </main>
  );
}

/** 招待ルーム: 対局が始まるまでは待合室、始まったら対局画面 */
export function RoomScreen(props: { host: OnlineHost; settings: Settings; onExit(): void; onOpenSettings(): void }) {
  const { host } = props;
  const [, bump] = useState(0);
  useEffect(() => {
    const off = host.subscribe(() => bump((x) => x + 1));
    // 描画から購読までの間に届いた応答（接続完了など）を取りこぼさない
    bump((x) => x + 1);
    return off;
  }, [host]);
  const room = host.room;

  if (room?.match) {
    return (
      <GameView
        key={room.match.matchId}
        host={host}
        settings={props.settings}
        title={`オンライン対戦・第${room.match.game}局`}
        onExit={props.onExit}
        onLeave={host.conn === 'closed' ? undefined : () => host.leave()}
        onOpenSettings={props.onOpenSettings}
      />
    );
  }
  return <Lobby host={host} onExit={props.onExit} />;
}

function Lobby({ host, onExit }: { host: OnlineHost; onExit(): void }) {
  const room = host.room;
  const [copied, setCopied] = useState<string | null>(null);
  const code = host.seat.code;
  const url = inviteUrl(code);

  async function copy(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${what}をコピーしました`);
    } catch {
      setCopied('コピーできませんでした。長押しで選んでコピーしてください。');
    }
  }
  async function share(): Promise<void> {
    try {
      await navigator.share({ title: 'DICE CROWN の招待', text: `ルームコード ${code}`, url });
    } catch {
      // 共有を取り消した
    }
  }

  const mine = room?.seats[host.seat.seat];
  const opp = room?.seats[1 - host.seat.seat];
  const closed = host.conn === 'closed';
  return (
    <main class="screen">
      <div class="screen-inner">
        <div class="topbar">
          <button type="button" class="icon-btn" aria-label="タイトルへ" onClick={onExit}>
            ←
          </button>
          <h1>招待ルーム</h1>
        </div>
        {closed ? (
          <section class="panel" role="status">
            <p style={{ marginTop: 0 }}>{host.closedReason ?? 'ルームは閉じました。'}</p>
            <button type="button" class="btn btn-primary" onClick={onExit}>
              タイトルへ
            </button>
          </section>
        ) : (
          <>
            <section class="panel option-group" aria-label="招待">
              <div class="muted" style={{ fontSize: '0.85rem' }}>
                ルームコード
              </div>
              <div class="room-code" data-testid="room-code" aria-label={`ルームコード ${code.split('').join(' ')}`}>
                {code}
              </div>
              <div class="menu-row">
                <button type="button" class="btn btn-small" onClick={() => void copy(url, '招待リンク')} data-testid="copy-link">
                  リンクをコピー
                </button>
                <button type="button" class="btn btn-small" onClick={() => void copy(code, 'ルームコード')}>
                  コードをコピー
                </button>
                {typeof navigator !== 'undefined' && 'share' in navigator && (
                  <button type="button" class="btn btn-small" onClick={() => void share()}>
                    共有…
                  </button>
                )}
              </div>
              <div class="invite-url" data-testid="invite-url">
                {url}
              </div>
              {copied && (
                <div class="muted" style={{ fontSize: '0.8rem' }} aria-live="polite">
                  {copied}
                </div>
              )}
            </section>
            <section class="panel option-group" aria-label="参加者">
              {room ? (
                ([host.seat.seat, 1 - host.seat.seat] as const).map((i) => {
                  const p = room.seats[i];
                  const me = i === host.seat.seat;
                  const state = !p.joined ? '参加を待っています' : !p.connected ? '接続していません' : p.ready ? '準備OK' : '準備中';
                  return (
                    <div key={i} class={`seat-row${p.ready ? ' ready' : ''}`} data-testid={me ? 'seat-me' : 'seat-opp'}>
                      <span class="seat-name">
                        {p.joined ? p.name : '（空き）'}
                        {me && <span class="faint">（あなた）</span>}
                      </span>
                      <span class="seat-state">{state}</span>
                    </div>
                  );
                })
              ) : (
                <p class="muted" style={{ margin: 0 }}>
                  接続しています…
                </p>
              )}
            </section>
            <button
              type="button"
              class={`btn btn-wide ${mine?.ready ? '' : 'btn-primary'}`}
              disabled={host.conn !== 'open' || !room}
              onClick={() => host.ready(!mine?.ready)}
              data-testid="ready"
            >
              {mine?.ready ? '準備を取り消す' : '準備OK'}
            </button>
            <p class="muted" style={{ margin: 0, fontSize: '0.85rem' }} aria-live="polite">
              {host.conn !== 'open'
                ? room || host.conn !== 'connecting'
                  ? (host.status() ?? '')
                  : ''
                : !opp?.joined
                  ? 'リンクかコードを相手に送ってください。'
                  : mine?.ready && opp.ready
                    ? 'まもなく始まります…'
                    : mine?.ready
                      ? `${opp.name}さんの準備を待っています。`
                      : '2人とも「準備OK」を押すと始まります（最初の先手は無作為）。'}
            </p>
            {host.conn === 'failed' && (
              <button type="button" class="btn" onClick={() => host.reconnectNow()}>
                再接続
              </button>
            )}
            <div class="menu-row">
              <button type="button" class="btn" onClick={onExit}>
                タイトルへ（あとで戻れます）
              </button>
              <button
                type="button"
                class="btn btn-ghost"
                onClick={() => {
                  host.leave();
                  onExit();
                }}
                data-testid="room-leave"
              >
                ルームを出る
              </button>
            </div>
            {room && (
              <p class="faint" style={{ fontSize: '0.75rem', margin: 0 }}>
                このルームは {clock(room.expiresAt)} まで有効です（操作があると延長）。
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
