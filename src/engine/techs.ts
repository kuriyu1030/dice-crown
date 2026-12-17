/** 技の一覧と、画面で使う短い説明 */
import type { TechId } from './types.ts';

export interface Tech {
  id: TechId;
  /** 1文字の印 */
  mark: string;
  name: string;
  /** 一言の説明（15字前後） */
  short: string;
  /** 使い方のこつ */
  tip: string;
}

export const WALK: TechId = 1;
export const LINE: TechId = 2;
export const DIAG: TechId = 3;
export const LEAP_T: TechId = 4;
export const RUSH: TechId = 5;
export const SLASH: TechId = 6;
export const BOW: TechId = 7;
export const SHADE: TechId = 8;

export const TECHS: Readonly<Record<TechId, Tech>> = {
  1: { id: 1, mark: '歩', name: '歩', short: 'まわりに1マス', tip: 'どの向きにも1マス。近くの敵に強い。' },
  2: { id: 2, mark: '直', name: '直', short: '縦横に2マスまで', tip: '間に駒があると、その先へは進めない。' },
  3: { id: 3, mark: '斜', name: '斜', short: '斜めに2マスまで', tip: '間に駒があると、その先へは進めない。' },
  4: { id: 4, mark: '跳', name: '跳', short: '桂馬のように跳ぶ', tip: '間に駒がいても跳びこえる。' },
  5: { id: 5, mark: '突', name: '突', short: '縦横に3マスまで', tip: '離れた敵にも届く。間に駒があると止まる。' },
  6: { id: 6, mark: '閃', name: '閃', short: '斜めにどこまでも', tip: '端から端まで届く。間に駒があると止まる。' },
  7: { id: 7, mark: '弓', name: '弓', short: '2マス先を射る', tip: '動かずに取れる。間に駒がいてもよい。1マス歩くこともできる。' },
  8: { id: 8, mark: '影', name: '影', short: '味方のとなりへ', tip: '味方がいれば遠くへも一瞬で移る。1マス歩くこともできる。' },
};

/** 最初から全員が持つ技 */
export const START_TECHS: readonly [TechId, TechId, TechId] = [WALK, LINE, DIAG];
/** 技石として現れる技 */
export const STONE_TECHS: readonly TechId[] = [LEAP_T, RUSH, SLASH, BOW, SHADE];
