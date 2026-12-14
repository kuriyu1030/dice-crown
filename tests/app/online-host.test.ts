/**
 * 招待ルームの端末側（OnlineHost）を、サーバーと同じ規則（worker/room-core.ts）と偽の通信路でつないで確かめる。
 * 二重送信・逆順到着・再同期・切断と再送・別の席・再戦後の旧イベントを扱う。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SeededRng, currentSide, legalActions } from '../../src/engine/index.ts';
import { OnlineHost, type SocketLike } from '../../src/app/net/online-host.ts';
import type { SeatRecord } from '../../src/app/net/seats.ts';
import type { ClientMsg, Seat, ServerMsg } from '../../src/shared/protocol.ts';
import * as core from '../../worker/room-core.ts';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }
  recv(m: ServerMsg): void {
    this.onmessage?.({ data: JSON.stringify(m) } as MessageEvent);
  }
  take(): ClientMsg[] {
    const out = this.sent.filter((x) => x !== 'ping').map((x) => JSON.parse(x) as ClientMsg);
    this.sent = [];
    return out;
  }
}

/** room-core を使う小さなサーバー。席ごとに1本の偽ソケットへ通知を配る */
class MiniServer {
  now = 1_000_000;
  rng = new SeededRng(7);
  room = core.createRoom('ABCDEF', 'あお', 'hash0', this.now);
  socks: [FakeSocket | null, FakeSocket | null] = [null, null];
  constructor() {
    core.joinRoom(this.room, 'あか', 'hash1', this.now);
  }
  connected(): [boolean, boolean] {
    return [this.socks[0]?.readyState === 1, this.socks[1]?.readyState === 1];
  }
  /** 端末が送ったものを処理して、全席へ配る。hold=true なら配らずに返す */
  pump(seat: Seat, hold = false): ServerMsg[][] {
    const sock = this.socks[seat]!;
    const held: ServerMsg[][] = [[], []];
    for (const msg of sock.take()) {
      if (msg.t === 'hello') {
        sock.recv({ t: 'welcome', seat, room: core.roomView(this.room, this.connected(), this.now) });
      }
      const r = core.handle(this.room, seat, msg, { now: this.now, rng: this.rng }, this.connected());
      const intents = msg.t === 'hello' ? r.intents.filter((i) => i.k !== 'full') : r.intents;
      for (const s of [0, 1] as Seat[]) {
        const ms = core.messagesFor(this.room, intents, s, this.connected(), this.now);
        if (hold) held[s].push(...ms);
        else for (const m of ms) this.socks[s]?.recv(m);
      }
    }
    return held;
  }
}

function seatRec(seat: Seat): SeatRecord {
  return { code: 'ABCDEF', seat, secret: `s${seat}`, name: seat === 0 ? 'あお' : 'あか', expiresAt: Date.now() + 3_600_000, savedAt: Date.now() };
}

/** 偽ソケットを返す接続口。作るたびに記録する */
function socketFactory(list: FakeSocket[]) {
  return () => {
    const s = new FakeSocket();
    list.push(s);
    return s;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { protocol: 'http:', host: 'localhost', origin: 'http://localhost' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function connect(server: MiniServer, seat: Seat): { host: OnlineHost; socks: FakeSocket[] } {
  const socks: FakeSocket[] = [];
  const host = new OnlineHost(seatRec(seat), socketFactory(socks));
  server.socks[seat] = socks[0];
  socks[0].open();
  server.pump(seat);
  return { host, socks };
}

function startGame(): { server: MiniServer; a: OnlineHost; b: OnlineHost; aSocks: FakeSocket[]; bSocks: FakeSocket[] } {
  const server = new MiniServer();
  const A = connect(server, 0);
  const B = connect(server, 1);
  A.host.ready(true);
  server.pump(0);
  B.host.ready(true);
  server.pump(1);
  return { server, a: A.host, b: B.host, aSocks: A.socks, bSocks: B.socks };
}

/** 手番の側のホストと席 */
function mover(g: ReturnType<typeof startGame>): { host: OnlineHost; seat: Seat; other: OnlineHost } {
  const side = currentSide(g.a.state);
  return g.a.mySide() === side ? { host: g.a, seat: 0, other: g.b } : { host: g.b, seat: 1, other: g.a };
}

describe('招待ルームの端末側', () => {
  it('2人そろうと始まり、手を送ると両方の局面がそろう（席の秘密は hello にだけ使う）', () => {
    const g = startGame();
    expect(g.a.room?.phase).toBe('playing');
    expect(g.a.state.version).toBe(g.b.state.version);
    expect(g.a.mySide()).not.toBe(g.b.mySide());
    for (let k = 0; k < 6; k++) {
      const m = mover(g);
      const side = currentSide(m.host.state);
      expect(m.host.controls()).toBe(side);
      expect(m.other.controls()).toBeNull();
      m.host.submit(side, legalActions(m.host.state)[0]);
      // 応答が来るまで次の操作はできない（二重送信の防止）
      expect(m.host.controls()).toBeNull();
      expect(m.host.status()).toBe('送信中…');
      g.server.pump(m.seat);
    }
    expect(g.a.state.version).toBe(g.b.state.version);
    expect(g.a.timeline.length).toBe(g.server.room.match!.events.length);
    // 秘密は hello 以外の送信に含まれない
    const all = [...g.aSocks, ...g.bSocks].flatMap((s) => s.sent);
    expect(all.join('\n')).not.toContain('s0');
  });

  it('応答を受け取れずに切断したら、再接続後に同じ操作番号で送り直し、二重には適用されない', () => {
    const g = startGame();
    const m = mover(g);
    const side = currentSide(m.host.state);
    const before = g.server.room.match!.events.length;
    m.host.submit(side, legalActions(m.host.state)[0]);
    const sock = m.seat === 0 ? g.aSocks : g.bSocks;
    const firstAct = JSON.parse(sock[0].sent.find((x) => x.includes('"act"'))!) as Extract<ClientMsg, { t: 'act' }>;
    // サーバーは処理したが、応答が届く前に切れた
    const held = g.server.pump(m.seat, true);
    const applied = g.server.room.match!.events.length;
    expect(applied).toBeGreaterThan(before);
    sock[0].close();
    expect(m.host.status()).toMatch(/接続し直しています/);
    expect(m.host.controls()).toBeNull();
    // 相手には届いている
    for (const msg of held[1 - m.seat]) (m.seat === 0 ? g.bSocks : g.aSocks)[0].recv(msg);
    // 少し待つと自動で接続し直す
    vi.advanceTimersByTime(600);
    expect(sock.length).toBe(2);
    g.server.socks[m.seat] = sock[1];
    sock[1].open();
    g.server.pump(m.seat);
    // welcome で全体がそろい、応答待ちの操作は同じ opId・同じ内容で送り直す
    const resent = sock[1].sent.filter((x) => x !== 'ping').map((x) => JSON.parse(x) as ClientMsg);
    expect(resent).toEqual([firstAct]);
    expect(m.host.state.version).toBe(m.other.state.version);
    g.server.pump(m.seat);
    // サーバーは同じ結果を返すだけで、二重には適用しない
    expect(g.server.room.match!.events.length).toBe(applied);
    expect(m.host.busy()).toBe(false);
    expect(m.host.state.version).toBe(m.other.state.version);
    expect(m.host.status()).toBeNull();
  });

  it('抜けのある通知（逆順に届いた）を受けたら全体を取り直し、古い通知や重複は無視する', () => {
    const g = startGame();
    const room = g.server.room;
    const stale = JSON.parse(JSON.stringify(core.roomView(room, [true, true], g.server.now))) as ReturnType<typeof core.roomView>;
    const marks = [room.match!.events.length];
    for (let k = 0; k < 2; k++) {
      const m = mover(g);
      m.host.submit(currentSide(m.host.state), legalActions(m.host.state)[0]);
      g.server.pump(m.seat);
      marks.push(room.match!.events.length);
    }
    const msg = (from: number, to: number): ServerMsg => ({
      t: 'events',
      matchId: room.match!.matchId,
      from,
      events: room.match!.events.slice(from, to),
      clock: core.clockSnapshot(room.match!.clock, g.server.now),
      serverNow: g.server.now,
    });
    const first = msg(marks[0], marks[1]);
    const second = msg(marks[1], marks[2]);
    // 端末を開き直した席 1。古い全体を受け取った直後に、2つ目の通知が先に届く
    const socks: FakeSocket[] = [];
    const c = new OnlineHost(seatRec(1), socketFactory(socks));
    socks[0].open();
    socks[0].take();
    socks[0].recv({ t: 'welcome', seat: 1, room: stale });
    expect(c.timeline.length).toBe(marks[0]);
    socks[0].recv(second);
    // 抜けがあるので適用せず、全体の取り直しを求める
    expect(c.timeline.length).toBe(marks[0]);
    const asked = socks[0].take();
    expect(asked).toEqual([{ t: 'sync' }]);
    g.server.socks[1] = socks[0];
    socks[0].sent = [JSON.stringify(asked[0])];
    g.server.pump(1);
    expect(c.timeline.length).toBe(marks[2]);
    expect(c.state.version).toBe(g.a.state.version);
    // 遅れて届いた1つ目と、2つ目の重複は無視する
    socks[0].recv(first);
    socks[0].recv(second);
    expect(c.timeline.length).toBe(marks[2]);
    expect(c.state.version).toBe(g.a.state.version);
    c.dispose();
  });

  it('別の席の手番では送れず、サーバーも受け付けない', () => {
    const g = startGame();
    const m = mover(g);
    const side = currentSide(m.other.state);
    const a = legalActions(m.other.state)[0];
    m.other.submit(side, a);
    expect(m.other.busy()).toBe(false);
    // 画面を通さずに送っても、サーバーは手番違いとして退ける
    const otherSeat = (1 - m.seat) as Seat;
    const r = core.handle(g.server.room, otherSeat, { t: 'act', matchId: g.server.room.match!.matchId, version: m.other.state.version, opId: 'x1', a }, { now: g.server.now, rng: g.server.rng }, [true, true]);
    expect(r.intents.some((i) => i.k === 'reject' && i.code === 'not-your-turn')).toBe(true);
  });

  it('再戦は2人の同意で始まり、先後が入れ替わる。前の対局の通知は無視する', () => {
    const g = startGame();
    const firstSeat = g.server.room.match!.firstSeat;
    const oldMatch = g.server.room.match!.matchId;
    const staleEvents: ServerMsg[] = [];
    // 1手指して、その通知を保存しておく
    const m = mover(g);
    m.host.submit(currentSide(m.host.state), legalActions(m.host.state)[0]);
    const held = g.server.pump(m.seat, true);
    for (const s of [0, 1] as Seat[]) for (const msg of held[s]) (s === 0 ? g.aSocks : g.bSocks)[0].recv(msg);
    staleEvents.push(...held[0].filter((x) => x.t === 'events'));
    // 投了で終局
    g.a.resign(g.a.mySide()!);
    g.server.pump(0);
    expect(g.a.state.phase).toBe('over');
    expect(g.a.rematch()?.label).toMatch(/再戦を申し込む/);
    g.a.rematch()!.request();
    g.server.pump(0);
    expect(g.a.rematch()?.label).toBe('再戦を申し込みました');
    expect(g.b.rematch()?.label).toMatch(/再戦に応じる/);
    g.b.rematch()!.request();
    g.server.pump(1);
    const next = g.server.room.match!;
    expect(next.matchId).not.toBe(oldMatch);
    expect(next.firstSeat).toBe(1 - firstSeat);
    expect(g.a.state.matchId).toBe(next.matchId);
    expect(g.a.state.players[0].records).toEqual([null, null]);
    // 前の対局の通知が今さら届いても、今の対局には混ぜない（取り直しを求めるだけ）
    const v = g.a.state.version;
    g.aSocks[0].take();
    for (const e of staleEvents) g.aSocks[0].recv(e);
    expect(g.a.state.version).toBe(v);
    expect(g.a.state.matchId).toBe(next.matchId);
  });

  it('席の秘密が通らなければ、この端末の席情報を消して閉じる', () => {
    const socks: FakeSocket[] = [];
    const host = new OnlineHost(seatRec(0), socketFactory(socks));
    socks[0].open();
    socks[0].recv({ t: 'reject', code: 'bad-secret', message: 'この端末はこのルームの席を持っていません。' });
    expect(host.conn).toBe('closed');
    expect(host.status()).toMatch(/席を持っていません/);
    host.dispose();
  });

  it('相手が退出したらルームは閉じ、再戦はできない', () => {
    const g = startGame();
    g.b.leave();
    g.server.pump(1);
    expect(g.a.state.phase).toBe('over');
    expect(g.a.conn).toBe('closed');
    expect(g.a.status()).toMatch(/あかさんがルームを出ました/);
    expect(g.a.rematch()?.enabled).toBe(false);
  });
});
