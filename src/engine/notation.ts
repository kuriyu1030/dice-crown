import { DIRS8, offset, sqName } from './coords.ts';
import { joinMarkers } from './moves.ts';
import { pieceById } from './state.ts';
import { KIND_SHORT, SIDE_NAME, techName } from './techs.ts';
import type { Action, GameEvent, GameState, Piece, Side } from './types.ts';

export function pieceLabel(p: Piece, at: number = p.sq): string {
  return `${KIND_SHORT[p.kind]}${at >= 0 ? sqName(at) : ''}`;
}

function dieText(s: GameState, side: Side, a: Action): string {
  const d = s.players[side].dice.find((x) => x.id === a.die);
  if (!d) return '?';
  return a.flip ? `${d.face}→${7 - d.face}` : `${d.face}`;
}

/** 行動の盤上効果だけを短く表す（例: 弓B1→C2・術C1→D2）。 */
export function effectText(s: GameState, side: Side, a: Action): string {
  const P = (id?: string) => (id ? pieceById(s, id) : null);
  const p = P(a.piece);
  const t = P(a.target);
  switch (a.kind) {
    case 'move':
    case 'step':
      return `${pieceLabel(p!)}→${sqName(a.to!)}`;
    case 'attack': {
      const killed = t!.hp <= 1;
      return t!.kind === 'K'
        ? `${pieceLabel(p!)}が王${sqName(t!.sq)}に1ダメージ`
        : `${pieceLabel(p!)}が${pieceLabel(t!)}を${killed ? '撃破' : '攻撃'}`;
    }
    case 'sanct':
      return `${pieceLabel(p!)}から聖域攻撃、王に1ダメージ`;
    case 'tech':
      switch (a.tech) {
        case 7: {
          const q = P(a.piece2)!;
          return `${pieceLabel(p!)}と${pieceLabel(q)}を交換`;
        }
        case 8:
        case 9:
          return `敵${pieceLabel(t!)}→${sqName(a.to!)}`;
        case 10:
          return `${pieceLabel(p!)}と敵${pieceLabel(t!)}を交換`;
        case 11: {
          const markers = joinMarkers(s, side, a.piece!, a.to!);
          const mk = markers.length ? `${pieceLabel(markers[0])}を目印に` : '';
          return `${mk}${pieceLabel(p!)}→${sqName(a.to!)}`;
        }
        case 12: {
          const q = P(a.piece2)!;
          const [df, dr] = DIRS8[a.dir!];
          return `${pieceLabel(p!)}→${sqName(offset(p!.sq, df, dr))}・${pieceLabel(q)}→${sqName(offset(q.sq, df, dr))}`;
        }
        default:
          return `${pieceLabel(p!)}→${sqName(a.to!)}`;
      }
  }
}

/** 記録の変化の説明（未記録の技のときのみ）。 */
export function recordText(s: GameState, side: Side, a: Action): string {
  if (a.kind !== 'tech' || !a.tech) return '';
  const ps = s.players[side];
  const name = techName(a.tech);
  if (ps.records.includes(a.tech)) return `記録の${name}`;
  if (a.record === undefined) return '';
  if (a.record < 0) return '今回だけ使う';
  const old = ps.records[a.record];
  return old ? `${techName(old)}を忘れて${name}を残す` : `${name}を覚える`;
}

/** ログ1行（例: 先手 6 隊列 弓B1→C2・術C1→D2（隊列を覚える））。 */
export function describeAction(s: GameState, side: Side, a: Action): string {
  const die = dieText(s, side, a);
  const eff = effectText(s, side, a);
  switch (a.kind) {
    case 'move':
      return `${die}で移動 ${eff}`;
    case 'step':
      return `${die}を一歩 ${eff}`;
    case 'attack':
      return `${die}で攻撃 ${eff}`;
    case 'sanct':
      return `${die}で${eff}`;
    case 'tech': {
      const rec = recordText(s, side, a);
      return `${die}で${techName(a.tech!)} ${eff}${rec ? `（${rec}）` : ''}`;
    }
  }
}

export function describeEvent(before: GameState, ev: GameEvent): string {
  switch (ev.e) {
    case 'deal': {
      const cards = ev.cards.map((c) => `${c.owner === 'both' ? '共通' : SIDE_NAME[c.owner]}:${techName(c.tech)}`).join(' ');
      return `第${ev.round}ラウンド 先手${ev.dice[0].join('・')} 後手${ev.dice[1].join('・')} ${cards}`;
    }
    case 'act':
      return `${SIDE_NAME[ev.side]} ${describeAction(before, ev.side, ev.a)}`;
    case 'forfeit': {
      const d = before.players[ev.side].dice.find((x) => x.id === ev.die);
      return `${SIDE_NAME[ev.side]} 動かせる手がなく ${d?.face ?? '?'} を放棄`;
    }
    case 'resign':
      return `${SIDE_NAME[ev.side]} 投了`;
    case 'timeout':
      return `${SIDE_NAME[ev.side]} 時間切れ`;
  }
}
