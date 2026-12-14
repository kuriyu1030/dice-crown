/**
 * 招待ルーム1つ = Durable Object 1つ（SQLite に保存、WebSocket は休止対応）。
 * 規則は room-core.ts に任せ、ここでは保存・送信・アラームだけを行う。
 * 休止から戻ったときは SQLite から状態を読み直す。毎秒の通信やタイマーは使わない（時計の期限はアラーム）。
 */
import { DurableObject } from 'cloudflare:workers';
import { CryptoRng } from '../src/engine/index.ts';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION, parseClientMsg, type ApiError, type Seat, type SeatGrant, type ServerMsg } from '../src/shared/protocol.ts';
import { clockOverride, newSecret, secretHash, type Env } from './env.ts';
import * as core from './room-core.ts';

interface Attachment {
  seat: Seat | null;
}

const OPEN = 1;

export class RoomDO extends DurableObject<Env> {
  private room: core.RoomData | null = null;
  private rng = new CryptoRng();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.ensureTable();
      const rows = ctx.storage.sql.exec<{ data: string }>('SELECT data FROM room WHERE id = 1').toArray();
      this.room = rows.length ? (JSON.parse(rows[0].data) as core.RoomData) : null;
    });
    // 接続維持の ping には休止したまま自動で応える（Durable Object を起こさない）
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private ensureTable(): void {
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  }

  private save(): void {
    if (!this.room) return;
    this.ensureTable();
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO room (id, data) VALUES (1, ?)', JSON.stringify(this.room));
  }

  private async schedule(): Promise<void> {
    if (this.room) await this.ctx.storage.setAlarm(core.nextAlarm(this.room));
  }

  private sockets(): { ws: WebSocket; seat: Seat | null }[] {
    return this.ctx.getWebSockets().map((ws) => ({ ws, seat: (ws.deserializeAttachment() as Attachment | null)?.seat ?? null }));
  }

  private connected(): [boolean, boolean] {
    const c: [boolean, boolean] = [false, false];
    for (const { ws, seat } of this.sockets()) if (seat !== null && ws.readyState === OPEN) c[seat] = true;
    return c;
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // 切れかけの接続には送れなくてよい（再接続時に全体を送り直す）
    }
  }

  private deliver(intents: core.Intent[], now: number): void {
    const room = this.room;
    if (!room || intents.length === 0) return;
    const connected = this.connected();
    const closed = intents.find((i): i is Extract<core.Intent, { k: 'closed' }> => i.k === 'closed');
    for (const s of this.sockets()) {
      if (s.seat !== null) for (const m of core.messagesFor(room, intents, s.seat, connected, now)) this.send(s.ws, m);
      else if (closed) this.send(s.ws, { t: 'closed', reason: closed.reason });
    }
    if (closed) {
      for (const s of this.sockets()) {
        try {
          s.ws.close(4010, 'closed');
        } catch {
          // すでに閉じている
        }
      }
    }
  }

  // ───────── Worker から呼ぶ（RPC） ─────────

  async init(code: string, name: string): Promise<SeatGrant | null> {
    if (this.room) return null;
    const { secret, hash } = await newSecret();
    this.room = core.createRoom(code, name, hash, Date.now());
    this.save();
    await this.schedule();
    return { code, seat: 0, secret, expiresAt: this.room.expiresAt };
  }

  async join(name: string): Promise<SeatGrant | ApiError> {
    const now = Date.now();
    if (!this.room) return { error: 'not-found', message: 'ルームが見つかりません。コードを確かめてください。' };
    const t = core.tick(this.room, now);
    if (t.changed) this.save();
    this.deliver(t.intents, now);
    const { secret, hash } = await newSecret();
    const r = core.joinRoom(this.room, name, hash, now);
    if (!r.ok) {
      const message = r.error === 'full' ? 'このルームはもう2人そろっています。' : r.error === 'expired' ? 'このルームは期限が過ぎています。' : 'このルームは閉じています。';
      return { error: r.error, message };
    }
    this.save();
    await this.schedule();
    this.deliver([{ k: 'room' }], now);
    return { code: this.room.code, seat: r.seat, secret, expiresAt: this.room.expiresAt };
  }

  // ───────── WebSocket ─────────

  override async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
    if (!this.room) return Response.json({ error: 'not-found', message: 'ルームが見つかりません。' } satisfies ApiError, { status: 404 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ seat: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_BYTES) {
      this.send(ws, { t: 'reject', code: 'too-large', message: '通信が大きすぎます。' });
      return;
    }
    const msg = parseClientMsg(message);
    if (!msg) {
      this.send(ws, { t: 'reject', code: 'bad-message', message: '通信の形式が正しくありません。' });
      return;
    }
    const room = this.room;
    if (!room) {
      this.send(ws, { t: 'closed', reason: 'ルームが見つかりません。' });
      ws.close(4004, 'not found');
      return;
    }
    let seat = (ws.deserializeAttachment() as Attachment | null)?.seat ?? null;
    if (seat === null) {
      if (msg.t !== 'hello') {
        this.send(ws, { t: 'reject', code: 'not-authed', message: '席の確認ができていません。' });
        return;
      }
      if (msg.v !== PROTOCOL_VERSION) {
        this.send(ws, { t: 'closed', reason: 'アプリを更新してください（通信の版が違います）。' });
        ws.close(4009, 'version');
        return;
      }
      const s = core.authenticate(room, await secretHash(msg.secret));
      if (s === null) {
        this.send(ws, { t: 'reject', code: 'bad-secret', message: 'この端末はこのルームの席を持っていません。' });
        ws.close(4003, 'bad secret');
        return;
      }
      // 同じ席の古い接続（別のタブなど）は閉じる
      for (const o of this.sockets()) {
        if (o.ws !== ws && o.seat === s) {
          this.send(o.ws, { t: 'closed', reason: '別の画面でこの席に接続しました。' });
          try {
            o.ws.close(4000, 'replaced');
          } catch {
            // すでに閉じている
          }
        }
      }
      ws.serializeAttachment({ seat: s } satisfies Attachment);
      seat = s;
      const t = core.tick(room, now);
      if (t.changed) this.save();
      this.send(ws, { t: 'welcome', seat, room: core.roomView(room, this.connected(), now) });
      this.deliver(t.intents, now);
    }
    const res = core.handle(room, seat, msg, { now, rng: this.rng, clockMs: clockOverride(this.env) }, this.connected());
    if (res.changed) this.save();
    // hello の全体はすでに welcome で送った。ほかの人には接続状態の変化を知らせる
    const intents = msg.t === 'hello' ? res.intents.filter((i) => i.k !== 'full') : res.intents;
    if (msg.t === 'hello' && !intents.some((i) => i.k === 'room')) intents.push({ k: 'room' });
    this.deliver(intents, now);
    await this.schedule();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close(1000, 'bye');
    } catch {
      // すでに閉じている
    }
    if (this.room && this.room.phase !== 'closed') this.deliver([{ k: 'room' }], Date.now());
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  override async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const r = core.tick(room, now);
    if (r.purge) {
      for (const s of this.sockets()) {
        try {
          s.ws.close(4010, 'closed');
        } catch {
          // すでに閉じている
        }
      }
      this.room = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    if (r.changed) this.save();
    this.deliver(r.intents, now);
    await this.schedule();
  }
}
