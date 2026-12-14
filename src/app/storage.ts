/**
 * 端末内保存（localStorage）。設定・中断中の対局・対局履歴・遊び方の進み具合を別々のキーに保存する。
 * どれも { v: 版, data } の形。古い版は読み込み時に移行し、壊れたデータや未知の新しい版は捨てる。
 * 通信対戦の席情報は別キー（dc.seat.*）で、ここでは扱わない（net/seats.ts）。
 * 外部へは何も送信しない。
 */
import type { CpuLevel } from '../ai/cpu.ts';
import type { DeckSnapshot, GameEvent, Result, RulesConfig, Side } from '../engine/index.ts';

export const KEYS = {
  settings: 'dc.settings',
  save: 'dc.save',
  history: 'dc.history',
  tutorial: 'dc.tutorial',
} as const;

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

let kv: KV | null = null;
function store(): KV | null {
  if (kv) return kv;
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__dc_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      kv = localStorage;
    }
  } catch {
    kv = null;
  }
  return kv;
}
/** テスト用に保存先を差し替える */
export function setStore(next: KV | null): void {
  kv = next;
}

/** 他の保存モジュール（席情報など）から使う */
export function readJson(key: string): unknown {
  return readRaw(key);
}
export function writeJson(key: string, value: unknown): boolean {
  return writeRaw(key, value);
}
/** 指定の接頭辞を持つキーの一覧 */
export function listKeys(prefix: string): string[] {
  const s = store();
  if (!s) return [];
  const out: string[] = [];
  try {
    const ls = s as unknown as Storage;
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith(prefix)) out.push(k);
    }
  } catch {
    /* 列挙できない環境 */
  }
  return out;
}

function readRaw(key: string): unknown {
  const s = store();
  if (!s) return null;
  const text = s.getItem(key);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function writeRaw(key: string, value: unknown): boolean {
  const s = store();
  if (!s) return false;
  try {
    s.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function removeKey(key: string): void {
  try {
    store()?.removeItem(key);
  } catch {
    /* 保存できない環境では何もしない */
  }
}

// ───────────────────────── 設定 ─────────────────────────

export interface Settings {
  /** 効果音の音量 0〜1 */
  se: number;
  /** BGMの音量 0〜1 */
  bgm: number;
  vibration: boolean;
  reduceMotion: boolean;
  /** 駒を漢字で表示 */
  kanji: boolean;
  /** 盤の座標を表示 */
  coords: boolean;
  /** 同じ端末の対戦で、手番の側が下になるよう盤を回す */
  rotateHotseat: boolean;
  /** 相手の攻撃範囲を常に表示 */
  showDanger: boolean;
  /** 招待ルームで使う名前（この端末だけに保存） */
  onlineName: string;
}

export const SETTINGS_VERSION = 2;
export const DEFAULT_SETTINGS: Settings = {
  se: 0.7,
  bgm: 0.25,
  vibration: true,
  reduceMotion: false,
  kanji: false,
  coords: true,
  rotateHotseat: false,
  showDanger: false,
  onlineName: '',
};

/** 版1（試作版）: 音は on/off のみ、漢字表示あり */
interface SettingsV1 {
  sound?: boolean;
  kanji?: boolean;
  vibration?: boolean;
}

export function migrateSettings(raw: unknown): Settings {
  const base = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as { v?: number; data?: unknown };
  if (r.v === 1 && r.data && typeof r.data === 'object') {
    const d = r.data as SettingsV1;
    return {
      ...base,
      se: d.sound === false ? 0 : base.se,
      bgm: d.sound === false ? 0 : base.bgm,
      kanji: !!d.kanji,
      vibration: d.vibration ?? base.vibration,
    };
  }
  if (r.v === SETTINGS_VERSION && r.data && typeof r.data === 'object') {
    const d = r.data as Partial<Settings>;
    const out = { ...base };
    for (const k of Object.keys(base) as (keyof Settings)[]) {
      const val = d[k];
      if (typeof val === typeof base[k]) (out as Record<string, unknown>)[k] = val;
    }
    out.se = clamp01(out.se);
    out.bgm = clamp01(out.bgm);
    out.onlineName = out.onlineName.slice(0, 12);
    return out;
  }
  return base;
}
const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

export function loadSettings(): Settings {
  return migrateSettings(readRaw(KEYS.settings));
}
export function saveSettings(s: Settings): void {
  writeRaw(KEYS.settings, { v: SETTINGS_VERSION, data: s });
}

// ───────────────────────── 中断中の対局 ─────────────────────────

export type LocalMode = 'hotseat' | 'cpu';

export interface SavedGame {
  mode: LocalMode;
  matchId: string;
  rules: string;
  config: RulesConfig;
  events: GameEvent[];
  /** 端末内の進行役が持つ山の状態（CPUには渡さない） */
  deck: DeckSnapshot;
  /** 側ごとの表示名 [先手, 後手] */
  names: [string, string];
  /** CPU戦: 人が持つ側 */
  human?: Side;
  level?: CpuLevel;
  /** 同じ組での通算（再戦で先後を入れ替える） */
  series: SeriesInfo;
  savedAt: number;
}

/** 再戦の組。players は固定の2人、first はこの対局で先手になる players の番号 */
export interface SeriesInfo {
  players: [string, string];
  first: 0 | 1;
  games: number;
  wins: [number, number];
  draws: number;
}

export const SAVE_VERSION = 2;

/** 版1（試作版）: series を持たず、names だけを保存していた */
export function migrateSave(raw: unknown): SavedGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { v?: number; data?: Record<string, unknown> };
  const d = r.data;
  if (!d || typeof d !== 'object') return null;
  if (!Array.isArray(d.events) || typeof d.matchId !== 'string' || !d.deck || !d.config) return null;
  if (r.v === 1) {
    const names = (d.names as [string, string]) ?? ['先手', '後手'];
    return {
      mode: (d.mode as LocalMode) ?? 'hotseat',
      matchId: d.matchId,
      rules: (d.rules as string) ?? '2.0.0',
      config: d.config as RulesConfig,
      events: d.events as GameEvent[],
      deck: d.deck as DeckSnapshot,
      names,
      human: d.human as Side | undefined,
      level: d.level as CpuLevel | undefined,
      series: { players: [names[0], names[1]], first: 0, games: 1, wins: [0, 0], draws: 0 },
      savedAt: (d.savedAt as number) ?? Date.now(),
    };
  }
  if (r.v === SAVE_VERSION) return d as unknown as SavedGame;
  return null;
}

export function loadSave(): SavedGame | null {
  return migrateSave(readRaw(KEYS.save));
}
export function writeSave(g: SavedGame): boolean {
  return writeRaw(KEYS.save, { v: SAVE_VERSION, data: g });
}
export function clearSave(): void {
  removeKey(KEYS.save);
}

// ───────────────────────── 対局履歴 ─────────────────────────

export interface HistoryItem {
  matchId: string;
  mode: 'hotseat' | 'cpu' | 'online';
  endedAt: number;
  names: [string, string];
  result: Result;
  rules: string;
  config: RulesConfig;
  /** 再生用のイベント列（配札・行動・放棄・投了・時間切れ） */
  events: GameEvent[];
  /** この端末の利用者が持っていた側（同端末は null） */
  mySide: Side | null;
  level?: CpuLevel;
}

export const HISTORY_VERSION = 1;
export const HISTORY_LIMIT = 30;

export function loadHistory(): HistoryItem[] {
  const raw = readRaw(KEYS.history) as { v?: number; data?: unknown } | null;
  if (!raw || raw.v !== HISTORY_VERSION || !Array.isArray(raw.data)) return [];
  return (raw.data as HistoryItem[]).filter((h) => h && typeof h.matchId === 'string' && Array.isArray(h.events));
}
export function addHistory(item: HistoryItem): void {
  const list = loadHistory().filter((h) => h.matchId !== item.matchId);
  list.unshift(item);
  writeRaw(KEYS.history, { v: HISTORY_VERSION, data: list.slice(0, HISTORY_LIMIT) });
}
export function clearHistory(): void {
  removeKey(KEYS.history);
}

// ───────────────────────── 遊び方の進み具合 ─────────────────────────

export interface TutorialProgress {
  done: string[];
}
export function loadTutorial(): TutorialProgress {
  const raw = readRaw(KEYS.tutorial) as { v?: number; data?: TutorialProgress } | null;
  if (!raw || raw.v !== 1 || !raw.data || !Array.isArray(raw.data.done)) return { done: [] };
  return { done: raw.data.done.filter((x) => typeof x === 'string') };
}
export function markLesson(id: string): void {
  const p = loadTutorial();
  if (!p.done.includes(id)) p.done.push(id);
  writeRaw(KEYS.tutorial, { v: 1, data: p });
}

/** この端末に保存したゲームのデータをすべて消す（席情報を含む） */
export function eraseAll(): void {
  const s = store();
  if (!s) return;
  const keys: string[] = [];
  try {
    const ls = s as unknown as Storage;
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith('dc.')) keys.push(k);
    }
  } catch {
    keys.push(...Object.values(KEYS));
  }
  for (const k of keys) removeKey(k);
}
