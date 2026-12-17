import { describe, expect, it } from 'vitest';
import { SeededRng, START_TECHS, legalActions, type Action, type Slot } from '../../src/engine/index.ts';
import { CLOCK_BONUS_MS, CLOCK_INITIAL_MS, type ClientMsg, type Seat } from '../../src/shared/protocol.ts';
import {
  CLOSED_GRACE_MS,
  IDLE_TTL_MS,
  WAIT_TTL_MS,
  authenticate,
  createRoom,
  deadline,
  handle,
  joinRoom,
  matchState,
  nextAlarm,
  roomView,
  seatSide,
  sideSeat,
  tick,
  type Intent,
  type RoomData,
} from '../../worker/room-core.ts';

const BOTH: [boolean, boolean] = [true, true];
let T = 1_000_000;
const rng = new SeededRng(42);
const ctx = (dt = 0) => ({ now: (T += dt), rng });
let opSeq = 0;
const op = () => `op${++opSeq}`;

function readyRoom(): RoomData {
  const room = createRoom('ABC234', 'あい', 'h0', T);
  expect(joinRoom(room, 'うえ', 'h1', T).ok).toBe(true);
  handle(room, 0, { t: 'ready', ready: true }, ctx(), BOTH);
  const r = handle(room, 1, { t: 'ready', ready: true }, ctx(), BOTH);
  expect(r.intents).toContainEqual({ k: 'room' });
  expect(room.phase).toBe('playing');
  return room;
}

/** 手番の席と、その席の最初の合法手 */
function nextMove(room: RoomData): { seat: Seat; a: Action; version: number } {
  const m = room.match!;
  const s = matchState(m);
  const seat = sideSeat(m, s.turn);
  return { seat, a: legalActions(s)[0], version: s.version };
}

function act(room: RoomData, seat: Seat, a: Action, version: number, opId = op(), dt = 1000) {
  const msg: ClientMsg = { t: 'act', matchId: room.match!.matchId, version, opId, a };
  return handle(room, seat, msg, ctx(dt), BOTH);
}

const kinds = (xs: Intent[]) => xs.map((x) => (x.k === 'reject' ? `reject:${x.code}` : x.k));

describe('招待ルームの規則', () => {
  it('作成・参加・満員・認証（席の秘密は表示用の情報に含めない）', () => {
    const room = createRoom('ABC234', '  名前\u0007が長すぎる人の名前です  ', 'secret-hash-0', T);
    expect(room.seats[0]!.name).toBe('名前が長すぎる人の名前です'.slice(0, 12));
    expect(joinRoom(room, '', 'secret-hash-1', T)).toEqual({ ok: true, seat: 1 });
    expect(room.seats[1]!.name).toBe('プレイヤー2');
    expect(joinRoom(room, 'x', 'h2', T)).toEqual({ ok: false, error: 'full' });
    expect(authenticate(room, 'secret-hash-1')).toBe(1);
    expect(authenticate(room, 'nope')).toBeNull();
    const view = JSON.stringify(roomView(room, [true, false], T));
    expect(view).not.toContain('secret-hash');
  });

  it('2人とも準備すると始まり、ダイスと技石はサーバーが決める', () => {
    const room = readyRoom();
    const m = room.match!;
    expect(m.events[0].e).toBe('start');
    expect(m.clock.remain).toEqual([CLOCK_INITIAL_MS, CLOCK_INITIAL_MS]);
    expect(m.clock.running).toBe(0);
    const view = roomView(room, BOTH, T);
    expect(view.match!.events).toHaveLength(m.events.length);
  });

  it('片方が切断中なら準備がそろっても始めず、つながった時点で始める', () => {
    const room = createRoom('ABC234', 'a', 'h0', T);
    joinRoom(room, 'b', 'h1', T);
    handle(room, 0, { t: 'ready', ready: true }, ctx(), [true, false]);
    handle(room, 1, { t: 'ready', ready: true }, ctx(), [false, true]);
    expect(room.phase).toBe('waiting');
    const r = handle(room, 0, { t: 'hello', v: 2, secret: 'x' }, ctx(), BOTH);
    expect(room.phase).toBe('playing');
    expect(kinds(r.intents)).toContain('room');
  });

  it('合法手は受理して全員へ配り、時計は使った時間を引いて +3秒', () => {
    const room = readyRoom();
    const { seat, a, version } = nextMove(room);
    const before = room.match!.events.length;
    const r = act(room, seat, a, version, 'first', 10_000);
    expect(r.intents[0]).toEqual({ k: 'events', from: before, opId: 'first', by: seat });
    const side = seatSide(room.match!, seat);
    expect(room.match!.clock.remain[side]).toBe(CLOCK_INITIAL_MS - 10_000 + CLOCK_BONUS_MS);
  });

  it('二重送信: 同じ操作番号・同じ内容は同じ結果を本人にだけ返し、別内容なら拒否', () => {
    const room = readyRoom();
    const { seat, a, version } = nextMove(room);
    const r1 = act(room, seat, a, version, 'dup');
    const n = room.match!.events.length;
    const r2 = act(room, seat, a, version, 'dup');
    expect(room.match!.events.length).toBe(n);
    expect(r2.intents).toEqual([{ k: 'events', from: (r1.intents[0] as { from: number }).from, opId: 'dup', to: seat }]);
    const other = { ...a, to: a.to + 1 };
    const r3 = act(room, seat, other, version, 'dup');
    expect(kinds(r3.intents)).toEqual(['reject:op-conflict']);
  });

  it('古い局面版・手番違い・違法手は副作用なしで拒否し、最新の状態を送り直す', () => {
    const room = readyRoom();
    const { seat, a, version } = nextMove(room);
    const snapshot = JSON.stringify(room.match!.events);
    expect(kinds(act(room, seat, a, version - 1).intents)).toEqual(['reject:stale-version', 'full']);
    expect(kinds(act(room, (1 - seat) as Seat, a, version).intents)).toEqual(['reject:not-your-turn', 'full']);
    expect(kinds(act(room, seat, { ...a, slot: 2 as Slot, to: 48 }, version).intents)).toEqual(['reject:illegal']);
    expect(JSON.stringify(room.match!.events)).toBe(snapshot);
  });

  it('逆順到着: 先の手が受理されたあとに届いた古い手は拒否される', () => {
    const room = readyRoom();
    const m1 = nextMove(room);
    act(room, m1.seat, m1.a, m1.version);
    // 同じ席が古い版のまま別の手を送ってきた（遅れて届いた）
    const late = act(room, m1.seat, m1.a, m1.version, op());
    expect(kinds(late.intents)[0]).toMatch(/reject:(stale-version|not-your-turn)/);
  });

  it('時計の境界: 期限の1ms前は間に合い、期限ちょうどは時間切れ', () => {
    const room = readyRoom();
    const { seat, a, version } = nextMove(room);
    const d = deadline(room)!;
    T = d - 1;
    const ok = handle(room, seat, { t: 'act', matchId: room.match!.matchId, version, opId: op(), a }, { now: T, rng }, BOTH);
    expect(kinds(ok.intents)).toContain('events');
    expect(room.phase).toBe('playing');
    const n2 = nextMove(room);
    T = deadline(room)!;
    const late = handle(room, n2.seat, { t: 'act', matchId: room.match!.matchId, version: n2.version, opId: op(), a: n2.a }, { now: T, rng }, BOTH);
    expect(kinds(late.intents)).toEqual(['events', 'room', 'reject:game-over']);
    expect(room.phase).toBe('over');
    expect(matchState(room.match!).result).toMatchObject({ reason: 'timeout', winner: (1 - seatSide(room.match!, n2.seat)) as 0 | 1 });
  });

  it('切断中も時計は進み、アラームで時間切れになる', () => {
    const room = readyRoom();
    const at = nextAlarm(room);
    expect(at).toBe(deadline(room));
    const r = tick(room, at);
    expect(r.changed).toBe(true);
    expect(room.phase).toBe('over');
  });

  it('端末の再起動: 同じ席の秘密でつなぎ直すと全体を受け取り、続きを指せる', () => {
    const room = readyRoom();
    const m1 = nextMove(room);
    act(room, m1.seat, m1.a, m1.version);
    expect(authenticate(room, m1.seat === 0 ? 'h0' : 'h1')).toBe(m1.seat);
    const r = handle(room, m1.seat, { t: 'hello', v: 2, secret: 'x' }, ctx(), BOTH);
    expect(r.intents).toEqual([{ k: 'full', to: m1.seat }]);
    const view = roomView(room, BOTH, T);
    expect(view.match!.events.length).toBe(room.match!.events.length);
    const m2 = nextMove(room);
    expect(kinds(act(room, m2.seat, m2.a, m2.version).intents)).toContain('events');
  });

  it('再戦は双方の同意で始まり、先後が入れ替わる。前の対局への操作は拒否する', () => {
    const room = readyRoom();
    const old = room.match!;
    const loser = nextMove(room).seat;
    handle(room, loser, { t: 'resign', matchId: old.matchId, opId: op() }, ctx(), BOTH);
    expect(room.phase).toBe('over');
    expect(room.score.wins[(1 - loser) as Seat]).toBe(1);
    expect(kinds(handle(room, 0, { t: 'rematch', matchId: old.matchId, want: true }, ctx(), BOTH).intents)).toEqual(['room']);
    expect(room.phase).toBe('over');
    handle(room, 1, { t: 'rematch', matchId: old.matchId, want: true }, ctx(), BOTH);
    expect(room.phase).toBe('playing');
    expect(room.match!.matchId).not.toBe(old.matchId);
    expect(room.match!.firstSeat).toBe(1 - old.firstSeat);
    expect(room.match!.game).toBe(2);
    expect(matchState(room.match!).hands.every((h) => h.techs.join() === START_TECHS.join())).toBe(true);
    const stale = handle(room, 0, { t: 'act', matchId: old.matchId, version: 1, opId: op(), a: nextMove(room).a }, ctx(), BOTH);
    expect(kinds(stale.intents)).toEqual(['reject:stale-match']);
    expect(kinds(handle(room, 0, { t: 'rematch', matchId: room.match!.matchId, want: true }, ctx(), BOTH).intents)).toEqual(['reject:in-progress']);
  });

  it('終局後の手は拒否する', () => {
    const room = readyRoom();
    const m1 = nextMove(room);
    handle(room, m1.seat, { t: 'resign', matchId: room.match!.matchId, opId: op() }, ctx(), BOTH);
    const r = act(room, m1.seat, m1.a, m1.version);
    expect(kinds(r.intents)).toEqual(['reject:game-over']);
  });

  it('退出すると対局中なら投了になり、ルームを閉じる。閉じた記録は猶予のあと消す', () => {
    const room = readyRoom();
    const r = handle(room, 1, { t: 'leave' }, ctx(), BOTH);
    expect(kinds(r.intents)).toEqual(['events', 'closed']);
    expect(matchState(room.match!).result?.reason).toBe('resign');
    expect(room.phase).toBe('closed');
    expect(joinRoom(room, 'x', 'h9', T)).toEqual({ ok: false, error: 'closed' });
    expect(tick(room, room.closedAt! + CLOSED_GRACE_MS - 1).purge).toBe(false);
    expect(tick(room, room.closedAt! + CLOSED_GRACE_MS).purge).toBe(true);
  });

  it('期限: 2人目を待つルームは1時間、そろったあとは無操作30分で閉じる', () => {
    const t0 = T;
    const room = createRoom('ABC234', 'a', 'h0', t0);
    expect(room.expiresAt).toBe(t0 + WAIT_TTL_MS);
    expect(joinRoom(room, 'b', 'h1', t0 + WAIT_TTL_MS)).toEqual({ ok: false, error: 'expired' });
    const r2 = createRoom('XYZ234', 'a', 'h0', t0);
    joinRoom(r2, 'b', 'h1', t0 + 1000);
    expect(r2.expiresAt).toBe(t0 + 1000 + IDLE_TTL_MS);
    expect(kinds(tick(r2, r2.expiresAt).intents)).toEqual(['closed']);
  });

  it('ダイスを自分で決めようとしても、サーバーが決めた結果だけが記録される', () => {
    const room = readyRoom();
    const { seat, a, version } = nextMove(room);
    const cheat = { ...a, roll: [2, 2, 2], dice: [2, 2, 2] } as Action;
    act(room, seat, cheat, version);
    const ev = room.match!.events.at(-1)!;
    expect(ev.e).toBe('act');
    expect(JSON.stringify((ev as { a: Action }).a)).not.toMatch(/roll|dice/);
  });
});
