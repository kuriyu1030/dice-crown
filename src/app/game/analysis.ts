/** 結果画面・ログ用の文章づくり（状態は変更しない）。 */
import {
  KIND_SHORT,
  SIDE_NAME,
  describeEvent,
  techName,
  type GameState,
  type Result,
  type Side,
  type TechId,
} from '../../engine/index.ts';
import type { TimelineEntry } from './host.ts';

export function sideLabel(names: [string, string], side: Side): string {
  return `${names[side]}（${SIDE_NAME[side]}）`;
}

export function resultTitle(r: Result, my: Side | null, names: [string, string]): string {
  if (r.winner === null) return '引き分け';
  if (my === null) return `${names[r.winner]}の勝ち`;
  return r.winner === my ? 'あなたの勝ち' : 'あなたの負け';
}

export function resultReason(r: Result, names: [string, string], final?: GameState): string {
  const w = r.winner;
  switch (r.reason) {
    case 'king': {
      if (w === null) return '';
      if (r.by === 'sanct') return `${sideLabel(names, w)}がD4から聖域攻撃し、王に2ダメージ目を与えた`;
      return `${sideLabel(names, w)}が相手の王に2ダメージ目を与えた`;
    }
    case 'resign':
      return w === null ? '投了' : `${sideLabel(names, (1 - w) as Side)}が投了した`;
    case 'timeout':
      return w === null ? '時間切れ' : `${sideLabel(names, (1 - w) as Side)}の持ち時間が切れた`;
    case 'judge': {
      const at = r.judgeAt === 'kings-only' ? '両者の一般駒がなくなったため判定' : `第${final?.config.maxRounds ?? 16}ラウンドが終わったため判定`;
      const by =
        r.judgeBy === 'hp'
          ? `王のHP ${r.kingHp[0]}対${r.kingHp[1]}`
          : r.judgeBy === 'generals'
            ? `王のHPが同じで、残った一般駒 ${r.generals[0]}対${r.generals[1]}`
            : `王のHP・一般駒の数とも同じ`;
      return `${at}：${by}`;
    }
  }
}

/** 決着に関わる最後の数手（行動・放棄・投了・時間切れ） */
export function lastMoves(timeline: readonly TimelineEntry[], n = 3): { index: number; text: string; side: Side }[] {
  const out: { index: number; text: string; side: Side }[] = [];
  for (let i = timeline.length - 1; i >= 0 && out.length < n; i--) {
    const t = timeline[i];
    if (t.ev.e === 'deal') continue;
    out.unshift({ index: i, text: describeEvent(t.before, t.ev), side: t.ev.side });
  }
  return out;
}

export interface DecisiveLink {
  index: number;
  label: string;
  tech: TechId;
}

/**
 * 勝負を決めた技を初めて覚えた局面。勝者が最後に使った技を「決め手の技」とみなし、
 * それを記録に書き込んだ最初の手を探す。覚えていなければ、その技を最後に使った手を返す。
 */
export function decisiveLink(timeline: readonly TimelineEntry[], r: Result): DecisiveLink | null {
  if (r.winner === null) return null;
  const w = r.winner;
  let lastTech = -1;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const ev = timeline[i].ev;
    if (ev.e === 'act' && ev.side === w && ev.a.kind === 'tech') {
      lastTech = i;
      break;
    }
  }
  if (lastTech < 0) return null;
  const ev = timeline[lastTech].ev;
  if (ev.e !== 'act' || !ev.a.tech) return null;
  const tech = ev.a.tech;
  for (let i = 0; i <= lastTech; i++) {
    const e = timeline[i].ev;
    if (e.e === 'act' && e.side === w && e.a.kind === 'tech' && e.a.tech === tech && e.a.record !== undefined && e.a.record >= 0) {
      return { index: i, label: `決め手の「${techName(tech)}」を初めて覚えた局面`, tech };
    }
  }
  return { index: lastTech, label: `直前に使った技「${techName(tech)}」の局面`, tech };
}

/** 画面読み上げ用の駒の名前 */
export function pieceSpeech(side: Side, kind: 'K' | 'G' | 'A' | 'M', hp: number): string {
  const name = { K: '王', G: '衛士', A: '弓兵', M: '術師' }[kind];
  return `${SIDE_NAME[side]}の${name}${kind === 'K' ? `（HP${hp}）` : ''}`;
}

export const KIND_LABEL = KIND_SHORT;
