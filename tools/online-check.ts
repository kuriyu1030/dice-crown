/**
 * 招待ルームの通し確認（2つの端末をこのスクリプトの中で再現する）。
 *   node tools/online-check.ts [--url http://127.0.0.1:8787] [--clock]
 * 確かめること: 作成・参加・満員・不明なコード・別オリジン・準備・対局・二重送信・同じ操作番号で別内容・
 * 古い版・手番違い・不正な秘密・切断の通知・端末の再起動（席の秘密で再接続）・再同期・投了・再戦（先後交代）・
 * 再戦後の旧イベント・退出。--clock は持ち時間を短くしたサーバー（wrangler dev --var CLOCK_MS:6000）で、
 * 切断中に時計が切れ、サーバーの判定で時間切れになることを確かめる。
 * 送るのはこのサーバーへの要求だけ。名前は固定の仮名を使う。
 */
import { parseArgs } from 'node:util';
import { applyEvent, createGame, legalActions, type GameEvent, type GameState } from '../src/engine/index.ts';
import { PROTOCOL_VERSION, type ClientMsg, type RoomView, type SeatGrant, type ServerMsg } from '../src/shared/protocol.ts';

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:8787' }, clock: { type: 'boolean', default: false } } });
const BASE = values.url.replace(/\/$/, '');
const ORIGIN = new URL(BASE).origin;
const WS = BASE.replace(/^http/, 'ws');

let failed = 0;
function check(ok: boolean, label: string, detail = ''): void {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? `（${detail}）` : ''}`);
  if (!ok) failed++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(path: string, body: unknown, origin = ORIGIN): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}

class Client {
  ws: WebSocket | null = null;
  msgs: ServerMsg[] = [];
  room: RoomView | null = null;
  events: GameEvent[] = [];
  matchId = '';
  seat = -1;
  readonly code: string;
  readonly secret: string;
  constructor(code: string, secret: string) {
    this.code = code;
    this.secret = secret;
  }
  connect(): Promise<boolean> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`${WS}/api/rooms/${this.code}/ws`, { headers: { Origin: ORIGIN } } as unknown as string[]);
      this.ws = ws;
      const timer = setTimeout(() => resolve(false), 4000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, secret: this.secret } satisfies ClientMsg));
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as ServerMsg;
        this.msgs.push(m);
        if (m.t === 'welcome') {
          this.seat = m.seat;
          this.apply(m.room);
          clearTimeout(timer);
          resolve(true);
        } else if (m.t === 'room') this.apply(m.room);
        else if (m.t === 'events' && m.matchId === this.matchId && m.from <= this.events.length) this.events.push(...m.events.slice(this.events.length - m.from));
        else if (m.t === 'reject' && m.code === 'bad-secret') {
          clearTimeout(timer);
          resolve(false);
        }
      };
      ws.onclose = () => {
        clearTimeout(timer);
        resolve(false);
      };
    });
  }
  apply(room: RoomView): void {
    this.room = room;
    if (room.match && (room.match.matchId !== this.matchId || room.match.events.length > this.events.length)) {
      this.matchId = room.match.matchId;
      this.events = room.match.events.slice();
    }
  }
  state(): GameState {
    let s = createGame(this.matchId);
    for (const ev of this.events) s = applyEvent(s, ev);
    return s;
  }
  mySide(): number {
    return this.room?.match ? (this.seat === this.room.match.firstSeat ? 0 : 1) : -1;
  }
  send(m: ClientMsg | string): void {
    this.ws?.send(typeof m === 'string' ? m : JSON.stringify(m));
  }
  async wait<T extends ServerMsg>(pred: (m: ServerMsg) => m is T, ms = 4000): Promise<T | null> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = this.msgs.find(pred);
      if (hit) return hit;
      await sleep(25);
    }
    return null;
  }
  clear(): void {
    this.msgs = [];
  }
  close(): void {
    this.ws?.close();
  }
}

/** 対局が終わらない手（兵を、敵のいないマスへ）を、指せる順に返す */
const quiet = (s: GameState) => legalActions(s).filter((a) => a.piece % 5 !== 0 && !s.sq.includes(a.to));

const isEvents = (opId?: string) => (m: ServerMsg): m is Extract<ServerMsg, { t: 'events' }> => m.t === 'events' && (opId === undefined || m.opId === opId);
const isReject = (opId: string) => (m: ServerMsg): m is Extract<ServerMsg, { t: 'reject' }> => m.t === 'reject' && m.opId === opId;
const isRoom = (pred: (r: RoomView) => boolean) => (m: ServerMsg): m is Extract<ServerMsg, { t: 'room' }> => m.t === 'room' && pred(m.room);

async function main(): Promise<void> {
  console.log(`対象: ${BASE}`);
  const h = (await (await fetch(`${BASE}/api/health`)).json()) as { ok: boolean; online: boolean };
  check(h.ok && h.online, '/api/health がオンライン可を返す');
  // 無いファイルに画面の HTML を 200 で返すと、公開の切り替わり中に誤った中身が端末へ長く残る
  const missing = await fetch(`${BASE}/assets/index-missing.js`);
  check(missing.status === 404 && !/immutable|max-age=[1-9]/.test(missing.headers.get('Cache-Control') ?? ''), `無いファイルは 404 で、端末に残させない（${missing.status} ${missing.headers.get('Cache-Control') ?? 'Cache-Controlなし'}）`);
  check((await post('/api/rooms', { name: 'x' }, 'https://example.invalid')).status === 403, '別オリジンからのルーム作成を拒否');

  const A = (await post('/api/rooms', { name: '確認A' })).body as unknown as SeatGrant;
  check(typeof A.code === 'string' && A.seat === 0 && typeof A.secret === 'string', 'ルームを作成', A.code);
  const B = (await post(`/api/rooms/${A.code}/join`, { name: '確認B' })).body as unknown as SeatGrant;
  check(B.seat === 1 && B.secret !== A.secret, '招待コードで参加（別の席・別の秘密）');
  check((await post(`/api/rooms/${A.code}/join`, { name: '三人目' })).status === 409, '3人目は満員で参加できない');
  check((await post('/api/rooms/ZZZZZZ/join', { name: 'x' })).status === 404, '存在しないコードは見つからない');

  const bad = new Client(A.code, 'wrong-secret');
  check(!(await bad.connect()), '不正な席の秘密では接続できない');
  bad.close();

  const a = new Client(A.code, A.secret);
  const b = new Client(A.code, B.secret);
  check((await a.connect()) && (await b.connect()), '2人とも席の秘密で接続');
  check(!JSON.stringify(a.msgs).includes(A.secret) && !JSON.stringify(a.msgs).includes(B.secret), 'サーバーの通知に席の秘密が含まれない');
  a.send({ t: 'ready', ready: true });
  b.send({ t: 'ready', ready: true });
  const started = await a.wait(isRoom((r) => r.phase === 'playing'));
  check(!!started, '2人の準備で対局開始（技石とダイスはサーバー）');
  await sleep(200);
  check(a.room!.match!.events.length === 1 && a.room!.match!.events[0].e === 'start', '始まりの通知には、まだ起きていないダイスや石の結果が含まれない');
  const initial = a.room!.match!.clock.remain[0];

  const turnClient = () => {
    const s = a.state();
    return a.mySide() === s.turn ? { me: a, other: b } : { me: b, other: a };
  };
  let op = 0;
  async function move(): Promise<boolean> {
    const { me } = turnClient();
    const s = me.state();
    const opId = `chk${++op}`;
    me.send({ t: 'act', matchId: me.matchId, version: s.version, opId, a: quiet(s)[0] });
    const ok = !!(await me.wait(isEvents(opId)));
    await sleep(80);
    return ok;
  }
  let moved = 0;
  for (let i = 0; i < 6; i++) if (await move()) moved++;
  check(moved === 6 && JSON.stringify(a.events) === JSON.stringify(b.events), '6手指して両者の局面が一致');
  const clk = a.room ? (a.msgs.filter(isEvents()).pop()?.clock ?? null) : null;
  check(!!clk && clk.remain[0] <= initial + 3 * 3000 && clk.remain[1] <= initial + 3 * 3000, '持ち時間は1手ごとに最大3秒の加算');

  // 二重送信と同じ番号の別内容
  {
    const { me, other } = turnClient();
    const s = me.state();
    const acts = quiet(s);
    check(s.phase === 'play' && acts.length > 1, '対局は続いていて、指せる手が2つ以上ある');
    other.clear();
    me.send({ t: 'act', matchId: me.matchId, version: s.version, opId: 'dup', a: acts[0] });
    const first = await me.wait(isEvents('dup'));
    me.clear();
    me.send({ t: 'act', matchId: me.matchId, version: s.version, opId: 'dup', a: acts[0] });
    const again = await me.wait(isEvents('dup'));
    await sleep(200);
    check(!!first && !!again && again.from === first.from && other.msgs.filter(isEvents()).length === 1, '同じ操作の再送は同じ結果を返し、二重に適用しない');
    me.send({ t: 'act', matchId: me.matchId, version: s.version, opId: 'dup', a: acts[1] });
    const r = await me.wait(isReject('dup'));
    check(r?.code === 'op-conflict', '同じ操作番号で内容が違えば拒否', r?.code);
    // 古い版・手番違い
    const { me: me2, other: notMe } = turnClient();
    const s2 = me2.state();
    me2.send({ t: 'act', matchId: me2.matchId, version: s2.version - 1, opId: 'old-version', a: quiet(s2)[0] });
    check((await me2.wait(isReject('old-version')))?.code === 'stale-version', '古い局面の版で送った手は拒否');
    notMe.send({ t: 'act', matchId: notMe.matchId, version: s2.version, opId: 'wrong-seat', a: quiet(s2)[0] });
    check((await notMe.wait(isReject('wrong-seat')))?.code === 'not-your-turn', '相手の手番には指せない');
  }

  // 切断・端末の再起動
  {
    const before = b.events.length;
    a.clear();
    b.close();
    const seen = await a.wait(isRoom((r) => !r.seats[1].connected));
    check(!!seen, '相手の切断が通知される');
    const b2 = new Client(A.code, B.secret);
    check(await b2.connect(), '端末の再起動後、保存した席の秘密で同じ席に戻れる');
    check(b2.events.length >= before && JSON.stringify(b2.events) === JSON.stringify(a.events), '再接続で全体（局面・時計）が届く');
    b2.clear();
    b2.send({ t: 'sync' });
    check(!!(await b2.wait(isRoom(() => true))), '再同期の要求に全体で応える');
    // 以降は b2 を使う
    Object.assign(b, { ws: b2.ws, msgs: b2.msgs, room: b2.room, events: b2.events, matchId: b2.matchId, seat: b2.seat });
    b2.ws!.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ServerMsg;
      b.msgs.push(m);
      if (m.t === 'room') b.apply(m.room);
      else if (m.t === 'events' && m.matchId === b.matchId && m.from <= b.events.length) b.events.push(...m.events.slice(b.events.length - m.from));
    };
  }

  // 投了・再戦・旧イベント
  {
    const oldMatch = a.matchId;
    const oldFirst = a.room!.match!.firstSeat;
    a.send({ t: 'resign', matchId: oldMatch, opId: 'resign1' });
    check(!!(await b.wait(isRoom((r) => r.phase === 'over'))), '投了で終局が両者に届く');
    a.send({ t: 'rematch', matchId: oldMatch, want: true });
    await sleep(150);
    check(a.room?.phase === 'over', '片方の希望だけでは再戦は始まらない');
    b.send({ t: 'rematch', matchId: oldMatch, want: true });
    const re = await a.wait(isRoom((r) => r.phase === 'playing' && r.match?.matchId !== oldMatch));
    check(!!re && re.room.match!.firstSeat === 1 - oldFirst, '2人の同意で再戦（先後交代・新しい対局番号）');
    await sleep(150);
    a.send({ t: 'act', matchId: oldMatch, version: 3, opId: 'from-old', a: { slot: 0, kind: 'move', piece: 1, to: 8 } });
    check((await a.wait(isReject('from-old')))?.code === 'stale-match', '再戦後に前の対局あての手は拒否');
    check(a.room!.match!.events.every((e) => e.e === 'start'), '前の対局の手は新しい対局に混ざらない');
  }

  // 退出
  {
    const leaver = a;
    const stayer = b;
    leaver.send({ t: 'leave' });
    const closed = await stayer.wait((m): m is Extract<ServerMsg, { t: 'closed' }> => m.t === 'closed');
    check(!!closed, '退出するとルームが閉じ、相手に知らされる', closed?.reason);
    check((await post(`/api/rooms/${A.code}/join`, { name: 'x' })).status === 410, '閉じたルームには参加できない');
  }
  a.close();
  b.close();

  // 時計（短い持ち時間のサーバーだけ）。新しいルームで、手番の側が切断したまま時計が切れるのを待つ
  if (values.clock) {
    const C = (await post('/api/rooms', { name: '時計A' })).body as unknown as SeatGrant;
    const D = (await post(`/api/rooms/${C.code}/join`, { name: '時計B' })).body as unknown as SeatGrant;
    const c = new Client(C.code, C.secret);
    const d = new Client(C.code, D.secret);
    await c.connect();
    await d.connect();
    c.send({ t: 'ready', ready: true });
    d.send({ t: 'ready', ready: true });
    await c.wait(isRoom((r) => r.phase === 'playing'));
    await sleep(200);
    const init = c.room!.match!.clock.remain[0];
    if (init > 20_000) {
      check(false, '--clock は CLOCK_MS を短くしたサーバーで実行してください', `初期 ${init}ms`);
    } else {
      const s = c.state();
      const mover = c.mySide() === s.turn ? c : d;
      const waiter = mover === c ? d : c;
      const t0 = Date.now();
      mover.close();
      const out = await waiter.wait(isRoom((r) => r.phase === 'over'), init + 10_000);
      const r = waiter.state().result;
      check(!!out && r?.reason === 'timeout' && r.winner === waiter.mySide(), '切断中も時計は進み、サーバーの判定で時間切れ負けになる', `${((Date.now() - t0) / 1000).toFixed(1)}秒`);
    }
    c.close();
    d.close();
  }
  console.log(failed ? `失敗 ${failed}件` : 'すべて成功');
  process.exit(failed ? 1 : 0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
