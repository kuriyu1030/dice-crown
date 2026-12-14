/**
 * 招待ルームの対局ホスト。状態を決めるのはサーバーで、この端末は送られてきたイベントを順に適用して表示する。
 * - 確定した手は操作番号つきで送り、応答が来るまで次の操作を受け付けない（二重送信の防止）
 * - 切断したら自動で接続し直し、応答待ちの操作は同じ番号で送り直す（サーバーは同じ結果を返す）
 * - 抜けや逆順を見つけたら全体を取り直す
 * - 時計は受け取った残り時間から表示側で減らす（毎秒の通信はしない）
 */
import { STANDARD_CONFIG, applyEvent, createGame, currentSide, type Action, type GameEvent, type GameState, type Side } from '../../engine/index.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ClockSnapshot, type RoomView, type ServerMsg } from '../../shared/protocol.ts';
import { Emitter, type ClockView, type GameHost, type RematchView, type TimelineEntry } from '../game/host.ts';
import { addHistory } from '../storage.ts';
import { socketUrl } from './api.ts';
import { removeSeat, touchSeat, type SeatRecord } from './seats.ts';

export type ConnState = 'connecting' | 'open' | 'retrying' | 'failed' | 'closed';

export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
}

const MAX_ATTEMPTS = 40;
const PING_MS = 25_000;

function newOpId(): string {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export class OnlineHost implements GameHost {
  readonly kind = 'online' as const;
  readonly allowUndo = false;
  readonly seat: SeatRecord;
  room: RoomView | null = null;
  conn: ConnState = 'connecting';
  closedReason: string | null = null;
  timeline: TimelineEntry[] = [];
  state: GameState = createGame('waiting', STANDARD_CONFIG);
  private notice: string | null = null;
  private matchId = '';
  private events: GameEvent[] = [];
  private clockView: ClockView | null = null;
  private pending: Extract<ClientMsg, { opId: string }> | null = null;
  private ws: SocketLike | null = null;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private em = new Emitter();
  private factory: (url: string) => SocketLike;

  constructor(seat: SeatRecord, factory: (url: string) => SocketLike = (u) => new WebSocket(u) as unknown as SocketLike) {
    this.seat = seat;
    this.factory = factory;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wake);
      document.addEventListener('visibilitychange', this.wake);
    }
    this.connect();
  }

  // ───────── 接続 ─────────

  private readonly wake = () => {
    if (this.disposed || this.conn === 'closed' || this.conn === 'open' || this.conn === 'connecting') return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.reconnectNow();
  };

  reconnectNow(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempts = 0;
    this.connect();
  }

  private connect(): void {
    if (this.disposed || this.conn === 'closed') return;
    this.conn = this.attempts === 0 ? 'connecting' : 'retrying';
    this.em.emit();
    let ws: SocketLike;
    try {
      ws = this.factory(socketUrl(this.seat.code));
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, secret: this.seat.secret } satisfies ClientMsg));
    ws.onmessage = (e) => this.onMessage(e.data);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      if (this.disposed || this.conn === 'closed') return;
      this.scheduleRetry();
    };
    ws.onerror = () => {
      // onclose で扱う
    };
  }

  private scheduleRetry(): void {
    this.attempts++;
    if (this.attempts > MAX_ATTEMPTS) {
      this.conn = 'failed';
      this.em.emit();
      return;
    }
    this.conn = 'retrying';
    this.em.emit();
    const delay = Math.min(15_000, 500 * 2 ** Math.min(this.attempts - 1, 5));
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      try {
        this.ws?.send('ping');
      } catch {
        // 次の onclose で扱う
      }
    }, PING_MS);
  }
  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private send(msg: ClientMsg): void {
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // 再接続後に送り直す
      }
    }
  }

  // ───────── 受信 ─────────

  private onMessage(data: unknown): void {
    if (typeof data !== 'string' || data === 'pong') return;
    let m: ServerMsg;
    try {
      m = JSON.parse(data) as ServerMsg;
    } catch {
      return;
    }
    switch (m.t) {
      case 'welcome':
        this.conn = 'open';
        this.attempts = 0;
        this.startPing();
        this.applyRoom(m.room);
        // 応答を受け取れなかった操作は同じ番号で送り直す（サーバーは同じ結果を返すだけ）
        if (this.pending) this.send(this.pending);
        break;
      case 'room':
        this.applyRoom(m.room);
        break;
      case 'events':
        this.applyEvents(m);
        break;
      case 'reject':
        if (m.opId && this.pending?.opId === m.opId) this.pending = null;
        if (m.code === 'bad-secret') {
          this.conn = 'closed';
          this.closedReason = m.message;
          removeSeat(this.seat.code);
        } else if (m.code !== 'stale-version') {
          this.notice = m.message;
        }
        break;
      case 'closed':
        this.conn = 'closed';
        this.closedReason = m.reason;
        this.pending = null;
        this.stopPing();
        removeSeat(this.seat.code);
        break;
    }
    this.em.emit();
  }

  private applyRoom(room: RoomView): void {
    this.room = room;
    touchSeat(this.seat.code, room.expiresAt);
    const m = room.match;
    if (m) {
      if (m.matchId !== this.matchId || m.events.length > this.events.length) this.rebuild(m.matchId, m.events);
      this.setClock(m.clock, room.serverNow);
      if (this.pending && this.pending.matchId !== m.matchId) this.pending = null;
    }
    if (room.phase === 'closed' && this.conn !== 'closed') {
      this.conn = 'closed';
      this.closedReason = this.closedReason ?? 'ルームは閉じました。';
    }
    this.afterChange();
  }

  private applyEvents(m: Extract<ServerMsg, { t: 'events' }>): void {
    if (m.matchId !== this.matchId || m.from > this.events.length) {
      // 別の対局の通知・抜けがある（逆順に届いたなど）: 全体を取り直す
      this.send({ t: 'sync' });
      return;
    }
    for (const ev of m.events.slice(this.events.length - m.from)) this.push(ev);
    this.setClock(m.clock, m.serverNow);
    if (m.opId && this.pending?.opId === m.opId) this.pending = null;
    this.afterChange();
  }

  private rebuild(matchId: string, events: readonly GameEvent[]): void {
    const fresh = matchId !== this.matchId;
    this.matchId = matchId;
    this.events = [];
    this.timeline = [];
    this.state = createGame(matchId, STANDARD_CONFIG);
    for (const ev of events) this.push(ev);
    if (fresh) this.notice = null;
  }

  private push(ev: GameEvent): void {
    const after = applyEvent(this.state, ev);
    this.timeline.push({ ev, before: this.state, after });
    this.state = after;
    this.events.push(ev);
  }

  private setClock(c: ClockSnapshot, serverNow: number): void {
    const remain: [number, number] = [c.remain[0], c.remain[1]];
    if (c.running !== null) remain[c.running] = Math.max(0, remain[c.running] - Math.max(0, serverNow - c.at));
    this.clockView = { remain, running: this.state.phase === 'play' ? c.running : null, at: performance.now() };
  }

  /** 終局したら端末内の履歴に残す（この端末だけ。送信はしない） */
  private afterChange(): void {
    if (this.state.phase !== 'over' || !this.state.result || !this.room?.match) return;
    addHistory({
      matchId: this.matchId,
      mode: 'online',
      endedAt: Date.now(),
      names: this.names,
      result: this.state.result,
      rules: this.state.rules,
      config: this.state.config,
      events: this.events.slice(),
      mySide: this.mySide(),
    });
  }

  // ───────── GameHost ─────────

  get names(): [string, string] {
    const r = this.room;
    if (!r?.match) return ['先手', '後手'];
    const f = r.match.firstSeat;
    return [r.seats[f].name, r.seats[1 - f].name];
  }

  mySide(): Side | null {
    const m = this.room?.match;
    return m ? (this.seat.seat === m.firstSeat ? 0 : 1) : null;
  }

  viewSide(): Side {
    return this.mySide() ?? 0;
  }

  controls(): Side | null {
    const me = this.mySide();
    if (me === null || this.conn !== 'open' || this.pending || this.room?.phase !== 'playing' || this.state.phase !== 'play') return null;
    return currentSide(this.state) === me ? me : null;
  }

  submit(side: Side, a: Action): void {
    if (this.controls() !== side) return;
    this.pending = { t: 'act', matchId: this.matchId, version: this.state.version, opId: newOpId(), a };
    this.notice = null;
    this.send(this.pending);
    this.em.emit();
  }

  resign(side: Side): void {
    if (this.mySide() !== side || this.state.phase !== 'play') return;
    this.pending = { t: 'resign', matchId: this.matchId, opId: newOpId() };
    this.send(this.pending);
    this.em.emit();
  }

  /** 準備OK（2人そろうと始まる） */
  ready(v: boolean): void {
    this.send({ t: 'ready', ready: v });
  }

  /** ルームを出る（対局中なら投了になる） */
  leave(): void {
    this.send({ t: 'leave' });
    removeSeat(this.seat.code);
    this.conn = 'closed';
    this.closedReason = 'ルームを出ました。';
    this.pending = null;
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    setTimeout(() => ws?.close(1000, 'leave'), 300);
    this.em.emit();
  }

  status(): string | null {
    const clockNote = this.room?.phase === 'playing' ? '（時計は進みます）' : '';
    if (this.conn === 'closed') return this.closedReason ?? 'ルームは閉じました。';
    if (this.conn === 'failed') return `接続できません。「再接続」を押してください${clockNote}。`;
    if (this.conn === 'connecting') return '接続しています…';
    if (this.conn !== 'open') return `接続し直しています…${clockNote}`;
    if (this.pending) return '送信中…';
    const opp = this.room?.seats[1 - this.seat.seat];
    if (opp?.joined && !opp.connected) return `${opp.name}さんの接続が切れています（時計は進みます）`;
    return this.notice;
  }

  /** 送信中か（画面の二重操作の防止に使う） */
  busy(): boolean {
    return this.pending !== null;
  }

  clock(): ClockView | null {
    return this.room?.match ? this.clockView : null;
  }

  rematch(): RematchView | null {
    const r = this.room;
    if (!r?.match) return null;
    if (r.phase === 'closed' || this.conn === 'closed') return { label: '再戦できません', enabled: false, note: this.closedReason ?? 'ルームは閉じました。', request: () => {} };
    if (r.phase !== 'over') return null;
    const mine = r.seats[this.seat.seat];
    const opp = r.seats[1 - this.seat.seat];
    if (mine.wantsRematch) return { label: '再戦を申し込みました', enabled: false, note: `${opp.name}さんの同意を待っています`, request: () => {} };
    return {
      label: opp.wantsRematch ? '再戦に応じる（先後を入れ替え）' : '再戦を申し込む（先後を入れ替え）',
      enabled: this.conn === 'open',
      note: opp.wantsRematch ? `${opp.name}さんが再戦を希望しています` : '2人とも押すと、先後を入れ替えて始まります',
      request: () => this.send({ t: 'rematch', matchId: this.matchId, want: true }),
    };
  }

  subscribe(fn: () => void): () => void {
    return this.em.subscribe(fn);
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.stopPing();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.wake);
      document.removeEventListener('visibilitychange', this.wake);
    }
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close(1000, 'bye');
    } catch {
      // すでに閉じている
    }
  }
}
