/**
 * 端末内保存の読み書きと、古い版からの移行。
 * 設定（dc.settings）・中断対局（dc.save）・履歴（dc.history）・遊び方（dc.tutorial）・招待ルームの席（dc.seat.*）は別々のキー。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalGame } from '../../src/app/game/host.ts';
import { LocalHost } from '../../src/app/game/local-host.ts';
import { SEAT_PREFIX, listSeats, loadSeat, removeSeat, saveSeat } from '../../src/app/net/seats.ts';
import {
  DEFAULT_SETTINGS,
  HISTORY_LIMIT,
  KEYS,
  SETTINGS_VERSION,
  addHistory,
  eraseAll,
  loadHistory,
  loadSave,
  loadSettings,
  loadTutorial,
  markLesson,
  migrateSettings,
  saveSettings,
  setStore,
  type HistoryItem,
  type KV,
} from '../../src/app/storage.ts';
import { RandomDealer, STANDARD_CONFIG, SeededRng, currentSide, legalActions } from '../../src/engine/index.ts';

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
  it('保存がなければ既定値', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('版1（音は入り切りだけ）から移行する', () => {
    mem.setItem(KEYS.settings, JSON.stringify({ v: 1, data: { sound: false, kanji: true, vibration: false } }));
    const s = loadSettings();
    expect(s).toEqual({ ...DEFAULT_SETTINGS, se: 0, bgm: 0, kanji: true, vibration: false });
    // 書き戻すと現在の版になる
    saveSettings(s);
    expect(JSON.parse(mem.getItem(KEYS.settings)!).v).toBe(SETTINGS_VERSION);
    expect(loadSettings()).toEqual(s);
  });

  it('現在の版: 型の違う値は既定値、音量は0〜1、名前は12文字まで。後から増えた項目は既定値で補う', () => {
    const s = migrateSettings({ v: 2, data: { se: 3, bgm: -1, kanji: 'yes', coords: false, onlineName: 'あいうえおかきくけこさしすせそ' } });
    expect(s.se).toBe(1);
    expect(s.bgm).toBe(0);
    expect(s.kanji).toBe(DEFAULT_SETTINGS.kanji);
    expect(s.coords).toBe(false);
    expect(s.onlineName).toBe('あいうえおかきくけこさし');
    // 招待ルームの名前を持たない古い保存（同じ版2）でも読める
    expect(migrateSettings({ v: 2, data: { se: 0.5 } }).onlineName).toBe('');
  });

  it('壊れたデータや未知の新しい版は既定値に戻す', () => {
    mem.setItem(KEYS.settings, '{壊れた');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    mem.setItem(KEYS.settings, JSON.stringify({ v: 99, data: { se: 0.1 } }));
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

/** 数手進めた同端末の対局（保存の中身をつくる） */
function playedGame(seed: number): { game: LocalGame; dealer: RandomDealer } {
  const dealer = new RandomDealer(new SeededRng(seed), STANDARD_CONFIG);
  const game = new LocalGame(dealer, { matchId: `save${seed}`, config: STANDARD_CONFIG });
  const rng = new SeededRng(seed + 1);
  for (let i = 0; i < 11 && game.state.phase === 'play'; i++) {
    const acts = legalActions(game.state);
    game.act(currentSide(game.state), acts[rng.u32() % acts.length]);
  }
  return { game, dealer };
}

describe('中断中の対局', () => {
  it('版1（再戦の組を持たない）から移行し、そのまま再開できる', () => {
    const { game, dealer } = playedGame(4);
    mem.setItem(
      KEYS.save,
      JSON.stringify({
        v: 1,
        data: { mode: 'hotseat', matchId: game.state.matchId, rules: '2.0.0', config: STANDARD_CONFIG, events: game.events, deck: dealer.snapshot(), names: ['あお', 'あか'], savedAt: 1 },
      }),
    );
    const save = loadSave()!;
    expect(save.series).toEqual({ players: ['あお', 'あか'], first: 0, games: 1, wins: [0, 0], draws: 0 });
    const host = new LocalHost({ mode: 'hotseat', series: save.series, resume: save });
    expect(host.state.version).toBe(game.state.version);
    expect(host.state.round).toBe(game.state.round);
    expect(host.names).toEqual(['あお', 'あか']);
    // 再開後も指せる
    const side = currentSide(host.state);
    host.submit(side, legalActions(host.state)[0]);
    expect(host.state.version).toBeGreaterThan(game.state.version);
    host.dispose();
  });

  it('現在の版で保存したものを読み戻せる（配札の山の状態も）', () => {
    const { game } = playedGame(9);
    const host = new LocalHost({ mode: 'hotseat', series: { players: ['A', 'B'], first: 1, games: 2, wins: [1, 0], draws: 0 } });
    // 保存は対局の進行ごとに自動で行う
    host.submit(currentSide(host.state), legalActions(host.state)[0]);
    const save = loadSave()!;
    expect(save.series.first).toBe(1);
    expect(save.events.length).toBe(host.timeline.length);
    const again = new LocalHost({ mode: 'hotseat', series: save.series, resume: save });
    expect(again.state.version).toBe(host.state.version);
    expect(game.state.version).toBeGreaterThan(0);
    host.dispose();
    again.dispose();
  });

  it('壊れた保存・未知の版・必要な項目の欠けた保存は読まない', () => {
    mem.setItem(KEYS.save, 'null');
    expect(loadSave()).toBeNull();
    mem.setItem(KEYS.save, JSON.stringify({ v: 7, data: { matchId: 'x', events: [], deck: {}, config: {} } }));
    expect(loadSave()).toBeNull();
    mem.setItem(KEYS.save, JSON.stringify({ v: 2, data: { matchId: 'x' } }));
    expect(loadSave()).toBeNull();
  });
});

describe('履歴・遊び方', () => {
  const item = (i: number): HistoryItem => ({
    matchId: `m${i}`,
    mode: 'hotseat',
    endedAt: i,
    names: ['A', 'B'],
    result: { winner: 0, reason: 'resign', round: 1, atPly: 1, kingHp: [2, 2] } as HistoryItem['result'],
    rules: '2.0.0',
    config: STANDARD_CONFIG,
    events: [],
    mySide: null,
  });

  it(`履歴は新しい順に${HISTORY_LIMIT}局まで。同じ対局は重ねない。壊れた項目は捨てる`, () => {
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) addHistory(item(i));
    addHistory(item(HISTORY_LIMIT + 4));
    const list = loadHistory();
    expect(list.length).toBe(HISTORY_LIMIT);
    expect(list[0].matchId).toBe(`m${HISTORY_LIMIT + 4}`);
    expect(new Set(list.map((h) => h.matchId)).size).toBe(HISTORY_LIMIT);
    mem.setItem(KEYS.history, JSON.stringify({ v: 1, data: [item(1), { matchId: 3 }, null] }));
    expect(loadHistory().map((h) => h.matchId)).toEqual(['m1']);
  });

  it('遊び方の進み具合', () => {
    expect(loadTutorial().done).toEqual([]);
    markLesson('walk');
    markLesson('walk');
    markLesson('line');
    expect(loadTutorial().done).toEqual(['walk', 'line']);
  });
});

describe('招待ルームの席', () => {
  const grant = (code: string, expiresAt: number) => ({ code, seat: 1 as const, secret: `secret-${code}`, expiresAt });

  it('設定とは別のキーに保存し、設定には秘密が入らない', () => {
    saveSettings({ ...DEFAULT_SETTINGS, onlineName: 'ハル' });
    saveSeat(grant('K7M2QX', Date.now() + 60_000), 'ハル');
    expect(mem.keys().sort()).toEqual([KEYS.settings, `${SEAT_PREFIX}K7M2QX`].sort());
    expect(mem.getItem(KEYS.settings)).not.toContain('secret-');
    expect(loadSeat('K7M2QX')?.secret).toBe('secret-K7M2QX');
  });

  it('期限切れや壊れた席は一覧に出さずに消す', () => {
    const now = 1_000_000;
    saveSeat(grant('AAAAAA', now + 10), 'A', now - 5);
    saveSeat(grant('BBBBBB', now - 1), 'B', now - 4);
    mem.setItem(`${SEAT_PREFIX}CCCCCC`, '{壊れた');
    mem.setItem(`${SEAT_PREFIX}DDDDDD`, JSON.stringify({ v: 1, data: { code: 'DDDDDD', seat: 5 } }));
    saveSeat(grant('EEEEEE', now + 99), 'E', now - 1);
    expect(listSeats(now).map((s) => s.code)).toEqual(['EEEEEE', 'AAAAAA']);
    expect(mem.keys().filter((k) => k.startsWith(SEAT_PREFIX)).sort()).toEqual([`${SEAT_PREFIX}AAAAAA`, `${SEAT_PREFIX}EEEEEE`]);
    removeSeat('AAAAAA');
    expect(loadSeat('AAAAAA')).toBeNull();
  });

  it('「この端末のデータを消す」はゲームのキー（席を含む）だけを消す', () => {
    saveSettings(DEFAULT_SETTINGS);
    markLesson('walk');
    saveSeat(grant('K7M2QX', Date.now() + 60_000), 'ハル');
    mem.setItem('other-app', 'keep');
    eraseAll();
    expect(mem.keys()).toEqual(['other-app']);
  });
});
