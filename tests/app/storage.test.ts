/** 端末内保存の読み書きと、前の版（ルール2）からの移行 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalHost, newSeries } from '../../src/app/game/local-host.ts';
import { SEAT_PREFIX, listSeats, loadSeat, removeSeat, saveSeat } from '../../src/app/net/seats.ts';
import {
  DEFAULT_SETTINGS,
  HISTORY_LIMIT,
  KEYS,
  SETTINGS_VERSION,
  addHistory,
  canReplay,
  eraseAll,
  loadHistory,
  loadSave,
  loadSettings,
  markTutorialDone,
  migrateSettings,
  readSave,
  saveSettings,
  setStore,
  tutorialDone,
  type HistoryItem,
  type KV,
} from '../../src/app/storage.ts';
import { RULES_VERSION, createGame, legalActions, stateHash } from '../../src/engine/index.ts';

/** localStorage と同じ形のメモリ上の保存先 */
class MemoryStorage implements KV {
  private m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  keys(): string[] {
    return [...this.m.keys()];
  }
}

let mem: MemoryStorage;
beforeEach(() => {
  mem = new MemoryStorage();
  setStore(mem);
});
afterEach(() => setStore(null));

describe('設定', () => {
  it('保存がなければ既定値', () => expect(loadSettings()).toEqual(DEFAULT_SETTINGS));

  it('版1・版2から移行する（廃止した項目は残さず、座標は新しい初期値に合わせる）', () => {
    expect(migrateSettings({ v: 1, data: { sound: false, vibration: false } })).toEqual({ ...DEFAULT_SETTINGS, se: 0, bgm: 0, vibration: false });
    const s = migrateSettings({ v: 2, data: { se: 0.3, kanji: true, showDanger: false, coords: true, onlineName: 'ハル' } });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, se: 0.3, onlineName: 'ハル' });
    saveSettings({ ...s, coords: true });
    expect(JSON.parse(mem.getItem(KEYS.settings)!).v).toBe(SETTINGS_VERSION);
    expect(loadSettings().coords).toBe(true);
  });

  it('型の違う値は既定値、音量は0〜1、名前は12文字まで', () => {
    const s = migrateSettings({ v: 3, data: { se: 3, bgm: -1, threats: 'yes', onlineName: 'あいうえおかきくけこさしすせそ' } });
    expect([s.se, s.bgm, s.threats, s.onlineName]).toEqual([1, 0, DEFAULT_SETTINGS.threats, 'あいうえおかきくけこさし']);
  });

  it('壊れたデータや未知の新しい版は既定値に戻す', () => {
    mem.setItem(KEYS.settings, '{壊れた');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings({ v: 99, data: { se: 0.1 } })).toEqual(DEFAULT_SETTINGS);
  });
});

describe('中断中の対局', () => {
  it('1手ごとに保存し、同じ局面から再開して続きを指せる', () => {
    const h = new LocalHost({ mode: 'hotseat', series: newSeries(['あお', 'あか'], 1) });
    for (let i = 0; i < 5; i++) h.submit(h.state.turn, legalActions(h.state)[i]);
    const save = loadSave()!;
    expect(save.events).toHaveLength(h.timeline.length);
    const again = new LocalHost({ mode: 'hotseat', series: save.series, resume: save });
    expect(stateHash(again.state)).toBe(stateHash(h.state));
    expect(again.names).toEqual(['あか', 'あお']);
    again.submit(again.state.turn, legalActions(again.state)[0]);
    expect(again.state.ply).toBe(h.state.ply + 1);
  });

  it('待ったで1手戻り、保存も戻る。最初の局面より前には戻れない', () => {
    const h = new LocalHost({ mode: 'hotseat', series: newSeries(['A', 'B'], 0) });
    expect(h.undo()).toBeNull();
    const first = stateHash(h.state);
    h.submit(0, legalActions(h.state)[0]);
    h.undo()!();
    expect(stateHash(h.state)).toBe(first);
    expect(loadSave()!.events).toHaveLength(1);
  });

  it('終局すると途中の保存を消し、履歴に残し、もう一局では先後が入れ替わる', () => {
    let next: unknown = null;
    const h = new LocalHost({ mode: 'hotseat', series: newSeries(['A', 'B'], 0), onRematch: (s) => (next = s) });
    h.resign(0);
    expect(loadSave()).toBeNull();
    expect(loadHistory()[0]).toMatchObject({ names: ['A', 'B'], result: { winner: 1, reason: 'resign' } });
    h.rematch()!.request();
    expect(next).toMatchObject({ first: 1, games: 2, wins: [0, 1] });
  });

  it('前のルールの保存は「続けられない」と分かる形で返し、壊れた保存は読まない', () => {
    mem.setItem(KEYS.save, JSON.stringify({ v: 2, data: { matchId: 'x', rules: '2.0.0', events: [] } }));
    expect(readSave()).toBe('old');
    expect(loadSave()).toBeNull();
    for (const bad of ['null', '{', JSON.stringify({ v: 3, data: { matchId: 'x', rules: RULES_VERSION } })]) {
      mem.setItem(KEYS.save, bad);
      expect(readSave()).toBeNull();
    }
  });
});

describe('履歴・遊び方', () => {
  const item = (i: number): HistoryItem => ({ matchId: `m${i}`, mode: 'hotseat', endedAt: i, names: ['A', 'B'], result: { winner: 0, reason: 'resign', ply: 1 }, rules: RULES_VERSION, events: [{ e: 'start', stones: [] }], mySide: null });

  it(`履歴は新しい順に${HISTORY_LIMIT}局まで。同じ対局は重ねない`, () => {
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) addHistory(item(i));
    addHistory(item(HISTORY_LIMIT + 4));
    const list = loadHistory();
    expect(list).toHaveLength(HISTORY_LIMIT);
    expect(list[0].matchId).toBe(`m${HISTORY_LIMIT + 4}`);
    expect(new Set(list.map((h) => h.matchId)).size).toBe(HISTORY_LIMIT);
    expect(canReplay(list[0])).toBe(true);
  });

  it('前のルールの履歴は、勝敗だけを残して振り返りはできない', () => {
    mem.setItem(KEYS.history, JSON.stringify({ v: 1, data: [{ ...item(1), rules: '2.0.0', events: [{ e: 'deal' }] }, { matchId: 3 }, null] }));
    const list = loadHistory();
    expect(list.map((h) => h.matchId)).toEqual(['m1']);
    expect(canReplay(list[0])).toBe(false);
  });

  it('遊び方は新しいルールで終えたときだけ「済み」になる', () => {
    mem.setItem(KEYS.tutorial, JSON.stringify({ v: 1, data: { done: ['walk'] } }));
    expect(tutorialDone()).toBe(false);
    markTutorialDone();
    expect(tutorialDone()).toBe(true);
  });
});

describe('招待ルームの席', () => {
  const grant = (code: string, expiresAt: number) => ({ code, seat: 1 as const, secret: `secret-${code}`, expiresAt });

  it('設定とは別のキーに保存し、設定には秘密が入らない', () => {
    saveSettings({ ...DEFAULT_SETTINGS, onlineName: 'ハル' });
    saveSeat(grant('K7M2QX', Date.now() + 60_000), 'ハル');
    expect(mem.keys().sort()).toEqual([KEYS.settings, `${SEAT_PREFIX}K7M2QX`].sort());
    expect(mem.getItem(KEYS.settings)).not.toContain('secret-');
  });

  it('期限切れや壊れた席は一覧に出さずに消す', () => {
    const now = 1_000_000;
    saveSeat(grant('AAAAAA', now + 10), 'A', now - 5);
    saveSeat(grant('BBBBBB', now - 1), 'B', now - 4);
    mem.setItem(`${SEAT_PREFIX}CCCCCC`, '{壊れた');
    saveSeat(grant('EEEEEE', now + 99), 'E', now - 1);
    expect(listSeats(now).map((s) => s.code)).toEqual(['EEEEEE', 'AAAAAA']);
    removeSeat('AAAAAA');
    expect(loadSeat('AAAAAA')).toBeNull();
  });

  it('「この端末のデータを消す」はゲームのキー（席を含む）だけを消す', () => {
    saveSettings(DEFAULT_SETTINGS);
    markTutorialDone();
    saveSeat(grant('K7M2QX', Date.now() + 60_000), 'ハル');
    mem.setItem('other-app', 'keep');
    eraseAll();
    expect(mem.keys()).toEqual(['other-app']);
  });
});

it('作りかけの局面は play ではない', () => expect(createGame('x').phase).toBe('ready'));
