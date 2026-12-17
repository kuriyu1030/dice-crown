/**
 * 端末内保存（localStorage）。設定・中断中の対局・対局履歴・遊び方の進み具合を別々のキーに保存する。
 * どれも { v: 版, data } の形。古い版は読み込み時に移行し、壊れたデータや未知の新しい版は捨てる。
 * 通信対戦の席情報は別キー（dc.seat.*）で、ここでは扱わない（net/seats.ts）。
 * 外部へは何も送信しない。
 */
import type { CpuLevel } from '../ai/cpu.ts';
import { RULES_VERSION, type GameEvent, type Result, type Side } from '../engine/index.ts';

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
  /** 次に取られそうな自分の駒と、行くと取られるマスに印を付ける */
  threats: boolean;
  /** 行き先を押したあと、もう一度押して確定する */
  confirmMove: boolean;
  /** 盤の座標を表示 */
  coords: boolean;
  /** 同じ端末の対戦で、手番の側が下になるよう盤を回す */
  rotateHotseat: boolean;
  /** 招待ルームで使う名前（この端末だけに保存） */
  onlineName: string;
}

export const SETTINGS_VERSION = 3;
export const DEFAULT_SETTINGS: Settings = {
  se: 0.7,
  bgm: 0.2,
  vibration: true,
  reduceMotion: false,
  threats: true,
  confirmMove: false,
  coords: false,
  rotateHotseat: false,
  onlineName: '',
};

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

export function migrateSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { v?: number; data?: unknown };
  if (!r.data || typeof r.data !== 'object') return out;
  const d = { ...(r.data as Record<string, unknown>) };
  if (r.v === 1) {
    // 版1（試作版）: 音は入り切りだけ
    if (d.sound === false) Object.assign(d, { se: 0, bgm: 0 });
  } else if (r.v !== 2 && r.v !== SETTINGS_VERSION) return out;
  // 版2までの座標表示は初期値が「表示」だったので、新しい初期値（非表示）に合わせる
  if (r.v !== SETTINGS_VERSION) delete d.coords;
  for (const k of Object.keys(out) as (keyof Settings)[]) if (typeof d[k] === typeof out[k]) (out as unknown as Record<string, unknown>)[k] = d[k];
  out.se = clamp01(out.se);
  out.bgm = clamp01(out.bgm);
  out.onlineName = out.onlineName.slice(0, 12);
  return out;
}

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
  events: GameEvent[];
  level?: CpuLevel;
  /** 同じ組での通算（もう一局で先後を入れ替える） */
  series: SeriesInfo;
  savedAt: number;
}

/** 続けて対局する組。players は固定の2人、first はこの対局で先手になる players の番号 */
export interface SeriesInfo {
  players: [string, string];
  first: 0 | 1;
  games: number;
  wins: [number, number];
  draws: number;
}

export const SAVE_VERSION = 3;

/** 途中の対局を読む。ルールが変わって続けられないものは 'old' */
export function readSave(): SavedGame | 'old' | null {
  const r = readRaw(KEYS.save) as { v?: number; data?: Partial<SavedGame> } | null;
  const d = r?.data;
  if (!r || !d || typeof d !== 'object') return null;
  if (r.v !== SAVE_VERSION || d.rules !== RULES_VERSION) return 'old';
  if (!Array.isArray(d.events) || typeof d.matchId !== 'string' || !Array.isArray(d.series?.players)) return null;
  return d as SavedGame;
}
export function loadSave(): SavedGame | null {
  const s = readSave();
  return s === 'old' ? null : s;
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
  /** 再生用のイベント列。前のルールの対局は再生できないので空 */
  events: GameEvent[];
  /** この端末の利用者が持っていた側（同じ端末の対戦は null） */
  mySide: Side | null;
  level?: CpuLevel;
}

export const HISTORY_VERSION = 2;
export const HISTORY_LIMIT = 30;

export function canReplay(h: HistoryItem): boolean {
  return h.rules === RULES_VERSION && h.events.length > 0;
}

export function loadHistory(): HistoryItem[] {
  const raw = readRaw(KEYS.history) as { v?: number; data?: unknown } | null;
  if (!raw || !Array.isArray(raw.data)) return [];
  const list = (raw.data as HistoryItem[]).filter((h) => h && typeof h.matchId === 'string' && Array.isArray(h.events) && !!h.result && Array.isArray(h.names));
  if (raw.v === HISTORY_VERSION) return list;
  // 版1（ルール2）: 勝敗と日時だけを残す
  if (raw.v === 1) return list.map((h) => ({ matchId: h.matchId, mode: h.mode, endedAt: h.endedAt, names: h.names, result: h.result, rules: h.rules, events: [], mySide: h.mySide, level: h.level }));
  return [];
}
export function addHistory(item: HistoryItem): void {
  const list = loadHistory().filter((h) => h.matchId !== item.matchId);
  list.unshift(item);
  writeRaw(KEYS.history, { v: HISTORY_VERSION, data: list.slice(0, HISTORY_LIMIT) });
}

// ───────────────────────── 遊び方 ─────────────────────────

/** 遊び方を最後まで終えたか（ルールが変わったので、前の版の記録は引き継がない） */
export function tutorialDone(): boolean {
  const raw = readRaw(KEYS.tutorial) as { v?: number; data?: { done?: unknown } } | null;
  return raw?.v === 2 && raw.data?.done === true;
}
export function markTutorialDone(): void {
  writeRaw(KEYS.tutorial, { v: 2, data: { done: true } });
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
