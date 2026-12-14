/**
 * 自動対戦の記録から指標を集める（指示書12章の評価項目）。
 * 数値は観測であって、ここからルールを自動で変えることはしない。
 */
import {
  TECHS,
  applyEvent,
  applyLegal,
  attackTargets,
  createGame,
  describeAction,
  legalActions,
  sanctuaryAttacker,
  techName,
  type Action,
  type GameState,
  type Side,
  type TechId,
} from '../src/engine/index.ts';
import { SIM_CONFIGS, type SimRecord } from './sim-core.ts';

export interface TechStat {
  /** 場札として公開された回数（共通1枚=1、個人札は各1） */
  board: number;
  /** ラウンド開始時に記録にあり、その側の場札にはなかった回数 */
  recordOnly: number;
  /** その側のラウンド中に1度でも合法な使い道があった回数（側×ラウンド） */
  chance: number;
  used: number;
  /** そのうち場札になく記録から使った回数 */
  usedFromRecord: number;
  learned: number;
  forgotten: number;
  /** 覚えてから初めて再利用するまでの手数（通算の手数） */
  reuseGaps: number[];
}

export interface FinishExample {
  i: number;
  matchId: string;
  tech: string;
  techMove: string;
  finalMove: string;
  gap: number;
}

export interface Analysis {
  games: number;
  wins: [number, number];
  draws: number;
  /** 先手の得点（勝1・引分0.5） */
  firstScores: number[];
  rounds: number[];
  plies: number[];
  reasons: Record<string, number>;
  /** 先に王が被弾した側が勝った数 / 先に被弾があった局数 / そのうち引分 */
  comeback: { won: number; total: number; draws: number };
  /** 王へダメージを与えた手の数。[打った側][ラウンド内の何手目 1〜8] */
  kingHitsByPly: [number[], number[]];
  /** 最初に王へダメージを与えた側の局数 */
  firstStriker: [number, number];
  reachedR4: number;
  r4Full: number;
  r4Different: number;
  endPairs: Map<string, number>;
  endPairSides: number;
  neverLearnedGames: number;
  bothUsedRecordOnly: number;
  recordOnlyUses: number;
  recordOnlyReplaceable: number;
  recordOnlyMovedEnemy: number;
  recordOnlyNewAttack: number;
  techs: Record<number, TechStat>;
  finishByTech: number;
  finishByKing: number;
  finishExamples: FinishExample[];
  /** CPUの種類ごとの得点（A=spec.a の側） */
  aScores: number[];
  aScoresAsFirst: number[];
  aScoresAsSecond: number[];
  ms: number[];
}

function emptyTech(): TechStat {
  return { board: 0, recordOnly: 0, chance: 0, used: 0, usedFromRecord: 0, learned: 0, forgotten: 0, reuseGaps: [] };
}

export function newAnalysis(): Analysis {
  const techs: Record<number, TechStat> = {};
  for (const t of TECHS) techs[t.id] = emptyTech();
  return {
    games: 0,
    wins: [0, 0],
    draws: 0,
    firstScores: [],
    rounds: [],
    plies: [],
    reasons: {},
    comeback: { won: 0, total: 0, draws: 0 },
    kingHitsByPly: [Array<number>(9).fill(0), Array<number>(9).fill(0)],
    firstStriker: [0, 0],
    reachedR4: 0,
    r4Full: 0,
    r4Different: 0,
    endPairs: new Map(),
    endPairSides: 0,
    neverLearnedGames: 0,
    bothUsedRecordOnly: 0,
    recordOnlyUses: 0,
    recordOnlyReplaceable: 0,
    recordOnlyMovedEnemy: 0,
    recordOnlyNewAttack: 0,
    techs,
    finishByTech: 0,
    finishByKing: 0,
    finishExamples: [],
    aScores: [],
    aScoresAsFirst: [],
    aScoresAsSecond: [],
    ms: [],
  };
}

const pairKey = (r: readonly (TechId | null)[]) =>
  r
    .filter((x): x is TechId => x !== null)
    .slice()
    .sort((a, b) => a - b)
    .join('+');

const positions = (s: GameState) => s.pieces.map((p) => p.sq).join(',');

function cardTechsFor(s: GameState, side: Side): Set<TechId> {
  return new Set(s.cards.filter((c) => c.owner === 'both' || c.owner === side).map((c) => c.tech));
}

function attackPairs(s: GameState, side: Side): Set<string> {
  const out = new Set<string>();
  for (const p of s.pieces) {
    if (p.side !== side || p.sq < 0) continue;
    for (const t of attackTargets(s, p)) out.add(`${p.id}>${t.id}`);
  }
  if (sanctuaryAttacker(s, side)) out.add('sanct');
  return out;
}

function reasonKey(s: GameState): string {
  const r = s.result!;
  if (r.reason === 'king') return r.by === 'sanct' ? '王撃破（聖域攻撃）' : '王撃破（通常攻撃）';
  if (r.reason === 'judge') return `判定（${r.judgeAt === 'kings-only' ? '両者王のみ' : '最終ラウンド後'}・${r.judgeBy === 'hp' ? 'HP差' : r.judgeBy === 'generals' ? '一般駒数' : '引分'}）`;
  return r.reason === 'resign' ? '投了' : '時間切れ';
}

/** 1局ぶんを集計に加える */
export function addGame(an: Analysis, rec: SimRecord): void {
  const config = SIM_CONFIGS[rec.spec.config];
  let s = createGame(rec.matchId, config);
  const learnedAt: [Map<TechId, number>, Map<TechId, number>] = [new Map(), new Map()];
  const roundChances: [Set<TechId>, Set<TechId>] = [new Set(), new Set()];
  const everLearned = [false, false];
  const usedRecordOnly = [false, false];
  let firstHit: Side | null = null;
  /** 駒ごとの最後の位置変化（手数・側・技） */
  const lastMove = new Map<string, { ply: number; side: Side; tech: TechId | null; desc: string }>();
  const flushChances = () => {
    for (const side of [0, 1] as const) {
      for (const t of roundChances[side]) an.techs[t].chance++;
      roundChances[side].clear();
    }
  };

  for (const ev of rec.events) {
    const before = s;
    const after = applyEvent(s, ev);
    if (ev.e === 'deal') {
      flushChances();
      for (const c of ev.cards) an.techs[c.tech].board++;
      for (const side of [0, 1] as const) {
        const cardT = cardTechsFor(after, side);
        for (const t of after.players[side].records) if (t !== null && !cardT.has(t)) an.techs[t].recordOnly++;
      }
      if (ev.round === 4) {
        an.reachedR4++;
        const full = after.players.every((p) => p.records.every((x) => x !== null));
        if (full) {
          an.r4Full++;
          if (pairKey(after.players[0].records) !== pairKey(after.players[1].records)) an.r4Different++;
        }
      }
    } else if (ev.e === 'act') {
      const side = ev.side;
      const a: Action = ev.a;
      // この手番で使えた技（対象のいる機会）
      const legal = legalActions(before);
      for (const x of legal) if (x.kind === 'tech') roundChances[side].add(x.tech!);
      // 駒の位置変化
      for (let k = 0; k < before.pieces.length; k++) {
        if (before.pieces[k].sq !== after.pieces[k].sq && after.pieces[k].sq >= 0) {
          lastMove.set(after.pieces[k].id, { ply: after.ply, side, tech: a.kind === 'tech' ? a.tech! : null, desc: describeAction(before, side, a) });
        }
      }
      // 王の被弾
      for (const sd of [0, 1] as const) {
        const kb = before.pieces.find((p) => p.side === sd && p.kind === 'K')!;
        const ka = after.pieces.find((p) => p.side === sd && p.kind === 'K')!;
        if (ka.hp < kb.hp) {
          if (firstHit === null) {
            firstHit = sd;
            an.firstStriker[(1 - sd) as Side]++;
          }
          an.kingHitsByPly[(1 - sd) as Side][(before.turn % 8) + 1]++;
        }
      }
      if (a.kind === 'tech') {
        const t = a.tech!;
        const st = an.techs[t];
        st.used++;
        const fromRecord = !cardTechsFor(before, side).has(t);
        const inRecords = before.players[side].records.includes(t);
        if (fromRecord) {
          st.usedFromRecord++;
          usedRecordOnly[side] = true;
          an.recordOnlyUses++;
          // 単純な移動で同じ配置にできたか
          const key = positions(after);
          if (legal.some((x) => (x.kind === 'move' || x.kind === 'step') && positions(applyLegal(before, side, x)) === key)) an.recordOnlyReplaceable++;
          const enemyMoved = before.pieces.some((p, k) => p.side !== side && p.sq !== after.pieces[k].sq);
          if (enemyMoved) an.recordOnlyMovedEnemy++;
          if (after.phase !== 'over') {
            const pb = attackPairs(before, side);
            if ([...attackPairs(after, side)].some((x) => !pb.has(x))) an.recordOnlyNewAttack++;
          }
        }
        if (inRecords) {
          const at = learnedAt[side].get(t);
          if (at !== undefined) {
            st.reuseGaps.push(after.ply - at);
            learnedAt[side].delete(t);
          }
        }
      }
      // 記録の変化（覚えた・忘れた）
      const rb = before.players[side].records;
      const ra = after.players[side].records;
      for (let k = 0; k < ra.length; k++) {
        if (ra[k] !== rb[k]) {
          if (ra[k] !== null) {
            an.techs[ra[k]!].learned++;
            learnedAt[side].set(ra[k]!, after.ply);
            everLearned[side] = true;
          }
          if (rb[k] !== null) {
            an.techs[rb[k]!].forgotten++;
            learnedAt[side].delete(rb[k]!);
          }
        }
      }
      // 決め手
      if (after.result?.reason === 'king') {
        an.finishByKing++;
        const actor = a.piece!;
        const lm = lastMove.get(actor);
        if (lm && lm.side === side && lm.tech !== null) {
          an.finishByTech++;
          if (an.finishExamples.length < 8) {
            an.finishExamples.push({ i: rec.i, matchId: rec.matchId, tech: techName(lm.tech), techMove: `${lm.ply}手目 ${lm.desc}`, finalMove: `${after.ply}手目 ${describeAction(before, side, a)}`, gap: after.ply - lm.ply });
          }
        }
      }
    }
    s = after;
  }
  flushChances();

  const r = s.result!;
  an.games++;
  if (r.winner === null) an.draws++;
  else an.wins[r.winner]++;
  const first = r.winner === null ? 0.5 : r.winner === 0 ? 1 : 0;
  an.firstScores.push(first);
  an.rounds.push(r.round);
  an.plies.push(r.atPly);
  const rk = reasonKey(s);
  an.reasons[rk] = (an.reasons[rk] ?? 0) + 1;
  if (firstHit !== null) {
    an.comeback.total++;
    if (r.winner === null) an.comeback.draws++;
    else if (r.winner === firstHit) an.comeback.won++;
  }
  for (const side of [0, 1] as const) {
    const recs = s.players[side].records;
    if (recs.every((x) => x !== null)) {
      const k = pairKey(recs);
      an.endPairs.set(k, (an.endPairs.get(k) ?? 0) + 1);
      an.endPairSides++;
    }
  }
  if (!everLearned[0] || !everLearned[1]) an.neverLearnedGames++;
  if (usedRecordOnly[0] && usedRecordOnly[1]) an.bothUsedRecordOnly++;
  // A（spec.a）の得点
  const aSide: Side = rec.cpu[0] === rec.spec.a && (!rec.spec.swap || rec.i % 2 === 0) ? 0 : 1;
  const aScore = r.winner === null ? 0.5 : r.winner === aSide ? 1 : 0;
  an.aScores.push(aScore);
  (aSide === 0 ? an.aScoresAsFirst : an.aScoresAsSecond).push(aScore);
  an.ms.push(rec.ms);
}

export function mean(xs: readonly number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

/** 平均と95%信頼区間（正規近似） */
export function ci95(xs: readonly number[]): [number, number, number] {
  const m = mean(xs);
  if (xs.length < 2) return [m, NaN, NaN];
  const v = xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1);
  const h = 1.96 * Math.sqrt(v / xs.length);
  return [m, m - h, m + h];
}

export function quantile(xs: readonly number[], q: number): number {
  if (!xs.length) return NaN;
  const a = xs.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
}

const pct = (x: number, d = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '—');
const frac = (a: number, b: number) => (b ? `${a} / ${b}（${pct(a / b)}）` : `${a} / 0`);

/** Markdown の報告を作る */
export function report(an: Analysis, title: string, meta: { spec: SimRecord['spec']; command?: string }): string {
  const L: string[] = [];
  const [fm, flo, fhi] = ci95(an.firstScores);
  L.push(`## ${title}`, '');
  if (meta.command) L.push(`再現コマンド: \`${meta.command}\``, '');
  L.push(`- 条件: A=${meta.spec.a}・B=${meta.spec.b}${meta.spec.swap ? '（先後を交代して同じ配札を2回）' : '（A が先手）'}、設定 ${meta.spec.config}、種 ${meta.spec.seed}`);
  L.push(`- 対局数 ${an.games}：先手勝 ${an.wins[0]}・後手勝 ${an.wins[1]}・引分 ${an.draws}（引分率 ${pct(an.draws / an.games)}）`);
  L.push(`- 先手得点率（引分0.5） ${pct(fm)}（95%信頼区間 ${pct(flo)}〜${pct(fhi)}）`);
  if (meta.spec.a !== meta.spec.b) {
    const [am, alo, ahi] = ci95(an.aScores);
    L.push(`- A（${meta.spec.a}）の得点率 ${pct(am)}（95%信頼区間 ${pct(alo)}〜${pct(ahi)}）／Aが先手 ${pct(mean(an.aScoresAsFirst))}（${an.aScoresAsFirst.length}局）・Aが後手 ${pct(mean(an.aScoresAsSecond))}（${an.aScoresAsSecond.length}局）`);
  }
  L.push(`- ラウンド数: 平均 ${mean(an.rounds).toFixed(2)}・中央値 ${quantile(an.rounds, 0.5)}・10%点 ${quantile(an.rounds, 0.1)}・90%点 ${quantile(an.rounds, 0.9)}・最大 ${Math.max(...an.rounds)}`);
  L.push(`- 総手数: 平均 ${mean(an.plies).toFixed(2)}・中央値 ${quantile(an.plies, 0.5)}・10%点 ${quantile(an.plies, 0.1)}・90%点 ${quantile(an.plies, 0.9)}・最大 ${Math.max(...an.plies)}`);
  const hist = new Map<number, number>();
  for (const r of an.rounds) hist.set(r, (hist.get(r) ?? 0) + 1);
  L.push(`- 決着ラウンドの分布: ${[...hist.entries()].sort((a, b) => a[0] - b[0]).map(([r, n]) => `R${r}:${n}`).join(' ')}`);
  L.push(`- 決着の内訳: ${Object.entries(an.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}（${pct(n / an.games)}）`).join('、')}`);
  L.push(`- 先に王が被弾した側の逆転勝ち: ${frac(an.comeback.won, an.comeback.total)}（分母は王の被弾があった局。うち引分 ${an.comeback.draws}）`);
  L.push(`- 最初に王へダメージを与えた側: 先手 ${an.firstStriker[0]}・後手 ${an.firstStriker[1]}`);
  const byPly = (side: Side) =>
    an.kingHitsByPly[side]
      .slice(1)
      .map((n, i) => (n ? `${i + 1}手目 ${n}` : ''))
      .filter(Boolean)
      .join('・');
  L.push(`- 王へのダメージが出た手（ラウンド内の何手目か。配札直後が1手目）: 先手 ${byPly(0) || 'なし'} ／ 後手 ${byPly(1) || 'なし'}`);
  L.push(`- 1局の計算時間: 平均 ${mean(an.ms).toFixed(1)}ms`);
  L.push('', '### 記録と戦法', '');
  L.push(`- 第4ラウンド到達 ${frac(an.reachedR4, an.games)}`);
  L.push(`- 第4ラウンド開始時に双方が2枠を埋めていた ${frac(an.r4Full, an.reachedR4)}、そのうち技の組（順不同）が違った ${frac(an.r4Different, an.r4Full)}`);
  L.push(`- 両者とも、その時点の場札にない記録の技を少なくとも一度使った ${frac(an.bothUsedRecordOnly, an.games)}`);
  L.push(`- どちらかが一度も技を記録できなかった局 ${frac(an.neverLearnedGames, an.games)}`);
  const pairs = [...an.endPairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  L.push(`- 終局時の記録の組（満枠の側 ${an.endPairSides}）上位: ${pairs.map(([k, n]) => `${k.split('+').map((t) => techName(Number(t) as TechId)).join('・')} ${n}（${pct(n / an.endPairSides)}）`).join('、')}`);
  L.push(`- 場札にない記録の技を使った手 ${an.recordOnlyUses}回：単純な移動（移動・一歩）でも同じ配置にできた ${frac(an.recordOnlyReplaceable, an.recordOnlyUses)}、敵駒を動かした ${frac(an.recordOnlyMovedEnemy, an.recordOnlyUses)}、使った直後に新しい攻撃対象ができた ${frac(an.recordOnlyNewAttack, an.recordOnlyUses)}`);
  L.push(`- 王撃破の決め手を打った駒が、直前に自分の技で動いていた ${frac(an.finishByTech, an.finishByKing)}`);
  if (an.finishExamples.length) {
    L.push('', '実例（技で動いた駒がそのまま王を倒した局）:', '');
    for (const e of an.finishExamples.slice(0, 5)) L.push(`- #${e.i}（${e.matchId}）${e.tech}: ${e.techMove} → ${e.finalMove}（${e.gap}手後）`);
  }
  L.push('', '### 技ごとの集計', '');
  L.push('| 技 | 場札 | 記録だけ | 使える機会 | 使用 | うち記録から | 覚えた | 忘れた | 再利用までの手数（中央値・件数） |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const t of TECHS) {
    const st = an.techs[t.id];
    const focus = t.id === 1 || t.id === 11 || t.id === 7 ? '★' : '';
    L.push(`| ${String(t.id).padStart(2, '0')} ${t.name}${focus} | ${st.board} | ${st.recordOnly} | ${st.chance} | ${st.used} | ${st.usedFromRecord} | ${st.learned} | ${st.forgotten} | ${st.reuseGaps.length ? `${quantile(st.reuseGaps, 0.5)}（${st.reuseGaps.length}）` : '—'} |`);
  }
  L.push('', '★ = 設計時の簡易CPUが極端に好んだ（跳馬・合流）／ほとんど再利用されなかった（交代）技。');
  // 注意が必要な兆候（自動でルールは変えない）
  const flags: string[] = [];
  if (meta.spec.a === meta.spec.b && (fm < 0.47 || fm > 0.53)) flags.push(`先手得点率 ${pct(fm)} が 47〜53% の外`);
  if (an.draws / an.games > 0.1) flags.push(`引分率 ${pct(an.draws / an.games)} が 10% 超`);
  const sanct = an.reasons['王撃破（聖域攻撃）'] ?? 0;
  const kingWins = sanct + (an.reasons['王撃破（通常攻撃）'] ?? 0);
  if (kingWins && sanct / kingWins > 0.5) flags.push(`王撃破の過半（${pct(sanct / kingWins)}）が聖域攻撃`);
  const finalJudge = Object.entries(an.reasons).filter(([k]) => k.includes('最終ラウンド後')).reduce((a, [, n]) => a + n, 0);
  if (finalJudge / an.games > 0.2) flags.push(`最終ラウンド後の判定が ${pct(finalJudge / an.games)}（逃げ続ける展開の可能性）`);
  const same = meta.spec.a === meta.spec.b;
  const checked = `${same ? '先手得点率47〜53%・' : ''}引分10%以下・聖域だけに偏らない・最終ラウンド判定が少ない`;
  L.push('', `### 要調査の兆候`, '', flags.length ? flags.map((f) => `- ${f}`).join('\n') : `- 該当なし（${checked}）`);
  if (!same) L.push('- 異なるCPU同士のため、先手得点率の47〜53%判定は対象外（強さの差が先後差より大きく出る）');
  L.push('');
  return L.join('\n');
}
