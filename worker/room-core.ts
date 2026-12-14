/**
 * 招待ルームの規則（Cloudflare の API に依存しない純粋なロジック）。
 * Durable Object（worker/room.ts）はこの関数を呼び、保存と送信だけを行う。
 * 状態の検証・出目と配札・時計の判定はすべてここ（サーバー側）で行い、クライアントの申告を信用しない。
 */
import {
  RandomDealer,
  STANDARD_CONFIG,
  applyEvent,
  createGame,
  currentSide,
  findLegal,
  nextAutoEvent,
  type DeckSnapshot,
  type GameEvent,
  type GameState,
  type Rng,
  type Side,
} from '../src/engine/index.ts';
import {
  CLOCK_BONUS_MS,
  CLOCK_INITIAL_MS,
  cleanName,
  type ClientMsg,
  type ClockSnapshot,
  type RejectCode,
  type RoomView,
  type Seat,
  type ServerMsg,
} from '../src/shared/protocol.ts';

/** 2人目を待つ期限・無操作の期限・最長の寿命 */
export const WAIT_TTL_MS = 60 * 60_000;
export const IDLE_TTL_MS = 30 * 60_000;
export const MAX_TTL_MS = 6 * 60 * 60_000;
/** 閉じたルームの記録を消すまでの猶予（再接続した人に「閉じた」と伝えるため） */
export const CLOSED_GRACE_MS = 10 * 60_000;
const MAX_OPS = 96;

export interface SeatData {
  name: string;
  /** 席の秘密の SHA-256（秘密そのものは保存しない） */
  secretHash: string;
  ready: boolean;
  wantsRematch: boolean;
}

export interface ClockData {
  remain: [number, number];
  running: Side | null;
  /** running の側の持ち時間を数え始めたサーバー時刻 */
  turnStart: number;
}

export interface MatchData {
  matchId: string;
  game: number;
  firstSeat: Seat;
  events: GameEvent[];
  /** 未来の山（非公開。クライアントへは送らない） */
  deck: DeckSnapshot;
  clock: ClockData;
}

export interface OpRecord {
  opId: string;
  seat: Seat;
  /** 操作内容の指紋（同じ opId で別内容なら拒否） */
  key: string;
  matchId: string;
  /** 受理して追加したイベントの先頭番号。拒否なら null */
  from: number | null;
  reject?: { code: RejectCode; message: string };
}

export interface RoomData {
  code: string;
  createdAt: number;
  lastActive: number;
  expiresAt: number;
  phase: RoomView['phase'];
  closedReason?: string;
  closedAt?: number;
  seats: [SeatData | null, SeatData | null];
  match: MatchData | null;
  score: { wins: [number, number]; draws: number };
  ops: OpRecord[];
}

export type Intent =
  | { k: 'room' }
  /** to なしは全員へ。opId は操作した本人（by）にだけ付けて返す */
  | { k: 'events'; from: number; opId?: string; by?: Seat; to?: Seat }
  | { k: 'reject'; to: Seat; code: RejectCode; message: string; opId?: string }
  | { k: 'full'; to: Seat }
  | { k: 'closed'; reason: string };

export interface Ctx {
  now: number;
  /** 出目・配札・先手決めの乱数（本番は暗号論的乱数） */
  rng: Rng;
  /** 持ち時間の初期値（手元の試験だけで短くする。未指定は5分） */
  clockMs?: number;
}

// ───────── 作成・参加・認証 ─────────

export function createRoom(code: string, name: string, secretHash: string, now: number): RoomData {
  return {
    code,
    createdAt: now,
    lastActive: now,
    expiresAt: now + WAIT_TTL_MS,
    phase: 'waiting',
    seats: [{ name: cleanName(name, 'プレイヤー1'), secretHash, ready: false, wantsRematch: false }, null],
    match: null,
    score: { wins: [0, 0], draws: 0 },
    ops: [],
  };
}

export type JoinResult = { ok: true; seat: Seat } | { ok: false; error: 'full' | 'closed' | 'expired' };

export function joinRoom(room: RoomData, name: string, secretHash: string, now: number): JoinResult {
  if (room.phase === 'closed') return { ok: false, error: 'closed' };
  if (now >= room.expiresAt) return { ok: false, error: 'expired' };
  if (room.seats[1]) return { ok: false, error: 'full' };
  room.seats[1] = { name: cleanName(name, 'プレイヤー2'), secretHash, ready: false, wantsRematch: false };
  touch(room, now);
  return { ok: true, seat: 1 };
}

export function authenticate(room: RoomData, secretHash: string): Seat | null {
  for (const seat of [0, 1] as const) if (room.seats[seat]?.secretHash === secretHash) return seat;
  return null;
}

function touch(room: RoomData, now: number): void {
  room.lastActive = now;
  if (room.phase === 'closed') return;
  const limit = room.createdAt + MAX_TTL_MS;
  room.expiresAt = Math.min(limit, room.seats[1] ? now + IDLE_TTL_MS : room.createdAt + WAIT_TTL_MS);
}

// ───────── 表示用（秘密と山は含めない） ─────────

export function clockSnapshot(c: ClockData, now: number): ClockSnapshot {
  const remain: [number, number] = [c.remain[0], c.remain[1]];
  if (c.running !== null) remain[c.running] = Math.max(0, remain[c.running] - (now - c.turnStart));
  return { remain, running: c.running, at: now };
}

export function roomView(room: RoomData, connected: readonly [boolean, boolean], now: number): RoomView {
  const seat = (i: Seat) => {
    const s = room.seats[i];
    return { name: s?.name ?? '', joined: !!s, connected: connected[i], ready: !!s?.ready, wantsRematch: !!s?.wantsRematch };
  };
  return {
    code: room.code,
    phase: room.phase,
    seats: [seat(0), seat(1)],
    match: room.match
      ? { matchId: room.match.matchId, game: room.match.game, firstSeat: room.match.firstSeat, events: room.match.events, clock: clockSnapshot(room.match.clock, now) }
      : null,
    score: room.score,
    expiresAt: room.expiresAt,
    serverNow: now,
  };
}

/** 処理結果（intents）のうち、その席に送る通知。席の秘密や山札は含めない */
export function messagesFor(room: RoomData, intents: readonly Intent[], seat: Seat, connected: readonly [boolean, boolean], now: number): ServerMsg[] {
  const out: ServerMsg[] = [];
  for (const it of intents) {
    switch (it.k) {
      case 'room':
        out.push({ t: 'room', room: roomView(room, connected, now) });
        break;
      case 'full':
        if (it.to === seat) out.push({ t: 'room', room: roomView(room, connected, now) });
        break;
      case 'events': {
        const m = room.match;
        if (!m || (it.to !== undefined && it.to !== seat)) break;
        const base = { t: 'events' as const, matchId: m.matchId, from: it.from, events: m.events.slice(it.from), clock: clockSnapshot(m.clock, now), serverNow: now };
        // 操作番号は操作した本人にだけ返す
        out.push(seat === it.by || seat === it.to ? { ...base, opId: it.opId } : base);
        break;
      }
      case 'reject':
        if (it.to === seat) out.push({ t: 'reject', code: it.code, message: it.message, opId: it.opId });
        break;
      case 'closed':
        out.push({ t: 'closed', reason: it.reason });
        break;
    }
  }
  return out;
}

// ───────── 対局 ─────────

export function seatSide(m: MatchData, seat: Seat): Side {
  return seat === m.firstSeat ? 0 : 1;
}
export function sideSeat(m: MatchData, side: Side): Seat {
  return (side === 0 ? m.firstSeat : 1 - m.firstSeat) as Seat;
}

export function matchState(m: MatchData): GameState {
  let s = createGame(m.matchId, STANDARD_CONFIG);
  for (const ev of m.events) s = applyEvent(s, ev);
  return s;
}

function randomHex(rng: Rng, n: number): string {
  let out = '';
  while (out.length < n) out += rng.u32().toString(16).padStart(8, '0');
  return out.slice(0, n);
}

/** 自動のイベント（配札・自動放棄）を進め、山の状態を保存する */
function settle(m: MatchData, s: GameState, rng: Rng): GameState {
  const dealer = new RandomDealer(rng, STANDARD_CONFIG, m.deck);
  for (let guard = 0; guard < 64 && s.phase !== 'over'; guard++) {
    const ev: GameEvent | null = s.phase === 'deal' ? dealer.next(s) : nextAutoEvent(s);
    if (!ev) break;
    s = applyEvent(s, ev);
    m.events.push(ev);
  }
  m.deck = dealer.snapshot();
  return s;
}

function startMatch(room: RoomData, ctx: Ctx): void {
  const prev = room.match;
  const game = (prev?.game ?? 0) + 1;
  // 最初の対局の先手は乱数、再戦は先後を入れ替える
  const firstSeat: Seat = prev ? ((1 - prev.firstSeat) as Seat) : ((ctx.rng.u32() & 1) as Seat);
  const m: MatchData = {
    matchId: `${room.code}-${game}-${randomHex(ctx.rng, 8)}`,
    game,
    firstSeat,
    events: [],
    deck: { decks: {} },
    clock: { remain: [ctx.clockMs ?? CLOCK_INITIAL_MS, ctx.clockMs ?? CLOCK_INITIAL_MS], running: null, turnStart: ctx.now },
  };
  const s = settle(m, createGame(m.matchId, STANDARD_CONFIG), ctx.rng);
  m.clock.running = s.phase === 'play' ? currentSide(s) : null;
  m.clock.turnStart = ctx.now;
  room.match = m;
  room.phase = 'playing';
  for (const st of room.seats) if (st) st.wantsRematch = false;
  room.ops = [];
}

function finish(room: RoomData, s: GameState): void {
  if (s.phase !== 'over' || !room.match) return;
  room.phase = 'over';
  room.match.clock.running = null;
  const w = s.result!.winner;
  if (w === null) room.score.draws++;
  else room.score.wins[sideSeat(room.match, w)]++;
}

/** 持ち時間切れを判定する（受け取った時刻が期限以上なら時間切れ） */
function checkTimeout(room: RoomData, now: number): number | null {
  const m = room.match;
  if (!m || room.phase !== 'playing' || m.clock.running === null) return null;
  const side = m.clock.running;
  const deadline = m.clock.turnStart + m.clock.remain[side];
  if (now < deadline) return null;
  const from = m.events.length;
  const ev: GameEvent = { e: 'timeout', side };
  const s = applyEvent(matchState(m), ev);
  m.events.push(ev);
  m.clock.remain[side] = 0;
  m.clock.running = null;
  m.clock.turnStart = now;
  finish(room, s);
  return from;
}

export function deadline(room: RoomData): number | null {
  const m = room.match;
  if (!m || room.phase !== 'playing' || m.clock.running === null) return null;
  return m.clock.turnStart + m.clock.remain[m.clock.running];
}

/** 次に起こすべき時刻（対局中は持ち時間の期限、それ以外はルームの期限、閉じたあとは記録の削除） */
export function nextAlarm(room: RoomData): number {
  if (room.phase === 'closed') return (room.closedAt ?? room.lastActive) + CLOSED_GRACE_MS;
  if (room.phase === 'playing') return deadline(room) ?? room.expiresAt;
  return room.expiresAt;
}

function close(room: RoomData, reason: string, now: number): Intent[] {
  room.phase = 'closed';
  room.closedReason = reason;
  room.closedAt = now;
  if (room.match) room.match.clock.running = null;
  return [{ k: 'closed', reason }];
}

/** 時刻による処理（時間切れ・期限切れ）。アラームと各メッセージの前に呼ぶ。 */
export function tick(room: RoomData, now: number): { intents: Intent[]; changed: boolean; purge: boolean } {
  if (room.phase === 'closed') return { intents: [], changed: false, purge: now >= (room.closedAt ?? now) + CLOSED_GRACE_MS };
  const intents: Intent[] = [];
  let changed = false;
  const from = checkTimeout(room, now);
  if (from !== null) {
    intents.push({ k: 'events', from }, { k: 'room' });
    changed = true;
  }
  if (now >= room.expiresAt && room.phase !== 'playing') {
    intents.push(...close(room, '期限が過ぎたため、このルームは閉じました。', now));
    changed = true;
  }
  return { intents, changed, purge: false };
}

function opKey(msg: ClientMsg): string {
  return JSON.stringify(msg.t === 'act' ? [msg.t, msg.matchId, msg.version, msg.a] : msg.t === 'resign' ? [msg.t, msg.matchId] : [msg.t]);
}

function rememberOp(room: RoomData, op: OpRecord): void {
  room.ops.push(op);
  if (room.ops.length > MAX_OPS) room.ops.splice(0, room.ops.length - MAX_OPS);
}

const REJECT_TEXT: Record<RejectCode, string> = {
  'bad-message': '通信の形式が正しくありません。',
  'not-authed': '席の確認ができていません。',
  'bad-secret': 'この端末はこのルームの席を持っていません。',
  'not-playing': '対局は始まっていません。',
  'stale-match': '前の対局への操作です。',
  'stale-version': '盤面が更新されています。最新の状態に合わせました。',
  'not-your-turn': '相手の手番です。',
  illegal: 'その行動は今はできません。',
  'op-conflict': '同じ操作番号で別の内容が送られました。',
  'game-over': 'この対局はもう終わっています。',
  'in-progress': '対局中は再戦を申し込めません。',
  'too-large': '通信が大きすぎます。',
};

function reject(to: Seat, code: RejectCode, opId?: string): Intent {
  return { k: 'reject', to, code, message: REJECT_TEXT[code], opId };
}

/** 認証済みの席からのメッセージを処理する */
export function handle(room: RoomData, seat: Seat, msg: ClientMsg, ctx: Ctx, connected: readonly [boolean, boolean]): { intents: Intent[]; changed: boolean } {
  const pre = tick(room, ctx.now);
  const intents = [...pre.intents];
  let changed = pre.changed;
  if (room.phase === 'closed') return { intents: [...intents, { k: 'closed', reason: room.closedReason ?? 'ルームは閉じています。' }], changed };

  const bothReady = () => room.phase === 'waiting' && room.seats.every((s) => s?.ready) && connected[0] && connected[1];
  switch (msg.t) {
    case 'hello':
    case 'sync':
      // 2人とも準備済みで、遅れていた側がつながった時点で始める
      if (msg.t === 'hello' && bothReady()) {
        startMatch(room, ctx);
        touch(room, ctx.now);
        return { intents: [...intents, { k: 'room' }], changed: true };
      }
      intents.push({ k: 'full', to: seat });
      return { intents, changed };

    case 'ready': {
      if (room.phase !== 'waiting') return { intents: [...intents, { k: 'full', to: seat }], changed };
      room.seats[seat]!.ready = msg.ready;
      touch(room, ctx.now);
      changed = true;
      if (bothReady()) startMatch(room, ctx);
      intents.push({ k: 'room' });
      return { intents, changed };
    }

    case 'rematch': {
      const m = room.match;
      if (!m || msg.matchId !== m.matchId) return { intents: [...intents, reject(seat, 'stale-match')], changed };
      if (room.phase !== 'over') return { intents: [...intents, reject(seat, 'in-progress')], changed };
      room.seats[seat]!.wantsRematch = msg.want;
      touch(room, ctx.now);
      changed = true;
      if (room.seats.every((s) => s?.wantsRematch)) startMatch(room, ctx);
      intents.push({ k: 'room' });
      return { intents, changed };
    }

    case 'leave': {
      const m = room.match;
      if (room.phase === 'playing' && m) {
        const from = m.events.length;
        const ev: GameEvent = { e: 'resign', side: seatSide(m, seat) };
        const s = applyEvent(matchState(m), ev);
        m.events.push(ev);
        finish(room, s);
        intents.push({ k: 'events', from });
      }
      intents.push(...close(room, `${room.seats[seat]?.name ?? '相手'}さんがルームを出ました。`, ctx.now));
      return { intents, changed: true };
    }

    case 'act':
    case 'resign': {
      const m = room.match;
      // 同じ操作番号の再送: 同じ内容なら同じ結果を返し、別内容なら拒否
      const prev = room.ops.find((o) => o.opId === msg.opId && o.seat === seat);
      if (prev) {
        if (prev.key !== opKey(msg)) return { intents: [...intents, reject(seat, 'op-conflict', msg.opId)], changed };
        if (prev.from === null) return { intents: [...intents, { k: 'reject', to: seat, code: prev.reject!.code, message: prev.reject!.message, opId: msg.opId }], changed };
        return { intents: [...intents, { k: 'events', from: prev.from, opId: msg.opId, to: seat }], changed };
      }
      if (!m || (room.phase !== 'playing' && room.phase !== 'over')) return { intents: [...intents, reject(seat, 'not-playing', msg.opId)], changed };
      if (msg.matchId !== m.matchId) return { intents: [...intents, reject(seat, 'stale-match', msg.opId)], changed };
      if (room.phase === 'over') return { intents: [...intents, reject(seat, 'game-over', msg.opId)], changed };
      let s = matchState(m);
      const side = seatSide(m, seat);
      const from = m.events.length;
      if (msg.t === 'resign') {
        s = applyEvent(s, { e: 'resign', side });
        m.events.push({ e: 'resign', side });
        finish(room, s);
        rememberOp(room, { opId: msg.opId, seat, key: opKey(msg), matchId: m.matchId, from });
        touch(room, ctx.now);
        return { intents: [...intents, { k: 'events', from, opId: msg.opId, by: seat }, { k: 'room' }], changed: true };
      }
      const fail = (code: RejectCode): { intents: Intent[]; changed: boolean } => {
        // 盤面ずれの拒否は記録しない（最新に合わせてから同じ操作を新しい番号で送り直せるように）
        if (code !== 'stale-version') rememberOp(room, { opId: msg.opId, seat, key: opKey(msg), matchId: m.matchId, from: null, reject: { code, message: REJECT_TEXT[code] } });
        const out: Intent[] = [...intents, reject(seat, code, msg.opId)];
        if (code === 'stale-version' || code === 'not-your-turn') out.push({ k: 'full', to: seat });
        return { intents: out, changed: true };
      };
      if (s.phase !== 'play' || currentSide(s) !== side) return fail('not-your-turn');
      if (msg.version !== s.version) return fail('stale-version');
      const legal = findLegal(s, msg.a);
      if (!legal) return fail('illegal');
      // 時計: 使った時間を引き、時間内に確定した合法手なので +3秒
      const c = m.clock;
      c.remain[side] = Math.max(0, c.remain[side] - (ctx.now - c.turnStart)) + CLOCK_BONUS_MS;
      const ev: GameEvent = { e: 'act', side, a: legal };
      s = applyEvent(s, ev);
      m.events.push(ev);
      s = settle(m, s, ctx.rng);
      c.running = s.phase === 'play' ? currentSide(s) : null;
      c.turnStart = ctx.now;
      finish(room, s);
      rememberOp(room, { opId: msg.opId, seat, key: opKey(msg), matchId: m.matchId, from });
      touch(room, ctx.now);
      intents.push({ k: 'events', from, opId: msg.opId, by: seat });
      if (s.phase === 'over') intents.push({ k: 'room' });
      return { intents, changed: true };
    }
  }
}
