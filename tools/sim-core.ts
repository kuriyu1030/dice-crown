/**
 * 自動対戦の共通部分（画面なし・端末内だけで動く。外部への送信はしない）。
 * 1局ごとに「対局番号・乱数の種・ルール版・設定・CPUの種類・初期状態・配札と出目と全手」を残し、
 * 同じ種から打ち直して同じ棋譜になることを確かめられる。
 */
import { CPU_KINDS, CPU_VERSION, chooseAction, cpuOptionsFor, type CpuKind } from '../src/ai/cpu.ts';
import {
  LocalMatch,
  RULES_VERSION,
  RandomDealer,
  STANDARD_CONFIG,
  SeededRng,
  currentSide,
  replay,
  stateHash,
  type DealEvent,
  type GameEvent,
  type Result,
  type RulesConfig,
  type Side,
} from '../src/engine/index.ts';

/** 標準ルールと、比較実験だけで使う設定（一般の対戦メニューには出さない） */
export const SIM_CONFIGS: Record<string, RulesConfig> = {
  standard: STANDARD_CONFIG,
  slots1: { ...STANDARD_CONFIG, slots: 1 },
  slots3: { ...STANDARD_CONFIG, slots: 3 },
  twoCommon: { ...STANDARD_CONFIG, dealMode: 'twoCommon' },
  twoPersonal: { ...STANDARD_CONFIG, dealMode: 'twoPersonal' },
  rolledFirst: { ...STANDARD_CONFIG, firstDice: null },
  /** 先手の利の調査用: 偶数ラウンドは後手から指す */
  alternate: { ...STANDARD_CONFIG, starter: 'alternate' },
};

export interface SimSpec {
  /** swap なしなら a が先手 */
  a: CpuKind;
  b: CpuKind;
  seed: number;
  /** 奇数番で先後を入れ替える（同じ配札を両方の向きで指す） */
  swap: boolean;
  config: string;
}

export interface SimRecord {
  i: number;
  matchId: string;
  rules: string;
  /** CPUの考え方の版 */
  cpuVersion: string;
  spec: SimSpec;
  /** 配札と出目の種（swap のときは2局で同じ） */
  dealSeed: number;
  /** 先手・後手のCPUが使う乱数の種 */
  cpuSeeds: [number, number];
  /** 先手・後手のCPUの種類 */
  cpu: [CpuKind, CpuKind];
  setup: 'standard';
  events: GameEvent[];
  result: Result;
  /** 終局面のハッシュ */
  hash: string;
  ms: number;
}

/** 32bit の値を混ぜて種を作る */
export function mix(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h = Math.imul(h ^ (x >>> 0), 0x01000193) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
    h ^= h >>> 12;
  }
  return h >>> 0;
}

export function isCpuKind(x: string): x is CpuKind {
  return (CPU_KINDS as string[]).includes(x);
}

export function gameSetup(spec: SimSpec, i: number) {
  const pair = spec.swap ? Math.floor(i / 2) : i;
  const aSide: Side = spec.swap && i % 2 === 1 ? 1 : 0;
  const cpu: [CpuKind, CpuKind] = aSide === 0 ? [spec.a, spec.b] : [spec.b, spec.a];
  return {
    aSide,
    cpu,
    dealSeed: mix(spec.seed, pair, 0xdea1),
    cpuSeeds: [mix(spec.seed, i, 0xc0, 0), mix(spec.seed, i, 0xc0, 1)] as [number, number],
    matchId: `sim-${spec.config}-${spec.seed}-${i}`,
  };
}

export function runGame(spec: SimSpec, i: number, now: () => number = () => performance.now()): SimRecord {
  const config = SIM_CONFIGS[spec.config];
  if (!config) throw new Error(`不明な設定: ${spec.config}`);
  const g = gameSetup(spec, i);
  const t0 = now();
  const m = new LocalMatch(g.matchId, new RandomDealer(new SeededRng(g.dealSeed), config), config);
  const rngs = [new SeededRng(g.cpuSeeds[0]), new SeededRng(g.cpuSeeds[1])];
  for (let guard = 0; m.state.phase === 'play'; guard++) {
    if (guard > 400) throw new Error(`終わらない対局 ${g.matchId}`);
    const side = currentSide(m.state);
    const history = m.events.filter((e): e is DealEvent => e.e === 'deal');
    // 上級の読みは時間でなく全候補で打ち切る（同じ種なら同じ手になるように）
    const opts = { ...cpuOptionsFor(g.cpu[side], rngs[side]), history, timeLimitMs: Number.POSITIVE_INFINITY };
    m.act(side, chooseAction(m.state, opts));
  }
  if (!m.state.result) throw new Error(`結果のない終局 ${g.matchId}`);
  return {
    i,
    matchId: g.matchId,
    rules: RULES_VERSION,
    cpuVersion: CPU_VERSION,
    spec,
    dealSeed: g.dealSeed,
    cpuSeeds: g.cpuSeeds,
    cpu: g.cpu,
    setup: 'standard',
    events: m.events,
    result: m.state.result,
    hash: stateHash(m.state),
    ms: Math.round(now() - t0),
  };
}

/** 記録の検証: イベント列からの再生と、同じ種からの打ち直しが一致するか。問題がなければ null。 */
export function verifyRecord(r: SimRecord, rerun = true): string | null {
  if (r.rules !== RULES_VERSION) return `ルール版が違う（記録 ${r.rules} / 現行 ${RULES_VERSION}）`;
  let s;
  try {
    s = replay(r.matchId, r.events, SIM_CONFIGS[r.spec.config]);
  } catch (e) {
    return `記録を再生できない（${e instanceof Error ? e.message : String(e)}）`;
  }
  if (stateHash(s) !== r.hash) return '再生した終局面のハッシュが記録と違う';
  if (JSON.stringify(s.result) !== JSON.stringify(r.result)) return '再生した結果が記録と違う';
  if (rerun) {
    if (r.cpuVersion !== CPU_VERSION) return `CPUの版が違うため打ち直しは比べない（記録 ${r.cpuVersion} / 現行 ${CPU_VERSION}）`;
    const again = runGame(r.spec, r.i);
    if (JSON.stringify(again.events) !== JSON.stringify(r.events)) return '同じ種から打ち直した棋譜が記録と違う';
  }
  return null;
}

export function sameSpec(x: SimSpec, y: SimSpec): boolean {
  return x.a === y.a && x.b === y.b && x.seed === y.seed && x.swap === y.swap && x.config === y.config;
}
