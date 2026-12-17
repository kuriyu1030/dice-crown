/** 手を短い日本語にする（対局の記録・読み上げ用） */
import { sqName } from './board.ts';
import { learnSlot, pieceAt, stoneFor } from './game.ts';
import { isKing } from './moves.ts';
import { TECHS } from './techs.ts';
import type { GameEvent, GameState, PieceId, Result, Side } from './types.ts';

export const SIDE_NAME: readonly [string, string] = ['先手', '後手'];
export const pieceName = (p: PieceId): string => (isKing(p) ? '王' : '兵');

/** 手の内容（誰が、は含めない） */
export function describeEvent(before: GameState, ev: GameEvent): string {
  switch (ev.e) {
    case 'start':
      return `対局開始。技石は「${TECHS[ev.stones[0].tech].name}」と「${TECHS[ev.stones[1].tech].name}」`;
    case 'resign':
      return '投了';
    case 'timeout':
      return '時間切れ';
    case 'act': {
      const { a } = ev;
      const tech = TECHS[before.hands[ev.side].techs[a.slot]].name;
      const target = pieceAt(before, a.to);
      const hit = target >= 0 ? pieceName(target) : '';
      let text: string;
      if (a.kind === 'shoot') text = `「${tech}」で${sqName(a.to)}の${hit}を射た`;
      else text = `「${tech}」で${pieceName(a.piece)}を${sqName(before.sq[a.piece])}から${sqName(a.to)}へ${hit ? `進め、${hit}を取った` : ''}`;
      const stone = stoneFor(before, a);
      if (stone) {
        const name = TECHS[stone.tech].name;
        const slot = learnSlot(a);
        text += slot !== null ? `。「${TECHS[before.hands[ev.side].techs[slot]].name}」を「${name}」に入れ替えた` : `。「${name}」の石は取らなかった`;
      }
      return text;
    }
  }
}

/** 終わり方の説明 */
export function describeResult(r: Result, names: readonly [string, string]): string {
  if (r.winner === null) return `${r.ply}手まで進んだので引き分け`;
  const win = names[r.winner];
  const lose = names[(1 - r.winner) as Side];
  switch (r.reason) {
    case 'king':
      return `${win}が王を取った`;
    case 'throne':
      return `${win}の王が玉座を守りきった`;
    case 'resign':
      return `${lose}が投了した`;
    case 'timeout':
      return `${lose}の時間切れ`;
    case 'limit':
      return '引き分け';
  }
}
