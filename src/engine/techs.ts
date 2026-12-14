import type { Kind, RulesConfig, TechId } from './types.ts';

export const RULES_VERSION = '2.0.0';

export const STANDARD_CONFIG: RulesConfig = Object.freeze({
  slots: 2,
  firstDice: [1, 2, 3, 6],
  dealMode: 'standard',
  maxRounds: 16,
}) as RulesConfig;

export const ROUND_MOVES = 8;
export const DICE_PER_PLAYER = 4;
export const KING_HP = 2;

export interface TechDef {
  id: TechId;
  name: string;
  /** 読み（必要なものだけ） */
  reading?: string;
  /** move = 共通の移動札、tactic = 各自の戦術札 */
  group: 'move' | 'tactic';
  /** 札に載せる短い説明 */
  short: string;
  /** 詳細説明 */
  desc: string;
  /** 必要な駒の説明（対象がないときの理由表示にも使う） */
  needs: string;
}

export const TECHS: readonly TechDef[] = [
  { id: 1, name: '跳馬', reading: 'ちょうま', group: 'move', short: 'L字に跳ぶ', desc: '味方の一般駒1体を、縦2横1または縦1横2の空きマスへ跳ばす。', needs: '味方の一般駒1体' },
  { id: 2, name: '疾走', reading: 'しっそう', group: 'move', short: '直線3マスを走る', desc: '味方の一般駒1体を、8方向の一直線にちょうど3マス進める。途中の2マスも空きが必要。1〜2マスでは止まれない。', needs: '味方の一般駒1体' },
  { id: 3, name: '鏡渡り', reading: 'かがみわたり', group: 'move', short: '点対称の位置へ跳ぶ', desc: '味方の一般駒1体を、D4を中心に180度回した位置へ跳ばす（A1ならG7）。D4からは使えない。', needs: '味方の一般駒1体' },
  { id: 4, name: '飛越', reading: 'ひえつ', group: 'move', short: '直線2マスを跳ぶ', desc: '味方の一般駒1体を、縦横斜めにちょうど2マス跳ばす。間の駒は問わない。', needs: '味方の一般駒1体' },
  { id: 5, name: '回廊', reading: 'かいろう', group: 'move', short: '同じ行・列の端へ跳ぶ', desc: '味方の一般駒1体を、今いる行の左右端か、列の上下端の空きマスへ跳ばす。', needs: '味方の一般駒1体' },
  { id: 6, name: '帰陣', reading: 'きじん', group: 'move', short: '自分の王の隣へ跳ぶ', desc: '味方の一般駒1体を、自分の王の周囲8マスの空きマスへ跳ばす。王は動かない。', needs: '味方の一般駒1体と、王の周りの空き' },
  { id: 7, name: '交代', reading: 'こうたい', group: 'tactic', short: '味方同士を入れ替える', desc: '味方の一般駒2体の位置を、距離に関係なく入れ替える。同じ兵種どうしでも使える（盤の見た目は変わらないが技は覚える）。', needs: '味方の一般駒2体' },
  { id: 8, name: '突風', reading: 'とっぷう', group: 'tactic', short: '隣の敵を縦横に1マス', desc: '味方の一般駒の周囲8マスにいる敵の一般駒を、上下左右の空きマスへ1マス動かす。味方は動かない。', needs: '味方の一般駒の隣にいる敵の一般駒' },
  { id: 9, name: '鉤縄', reading: 'かぎなわ', group: 'tactic', short: '直線2〜3先の敵を引く', desc: '味方の一般駒から一直線に2〜3マス先の敵の一般駒を、味方の1マス先まで引き寄せる。間はすべて空きが必要。味方は動かない。', needs: '味方の一般駒から一直線に2〜3マス先の敵の一般駒' },
  { id: 10, name: '潜入', reading: 'せんにゅう', group: 'tactic', short: '隣の敵と入れ替わる', desc: '周囲8マスで隣り合う、味方の一般駒1体と敵の一般駒1体の位置を入れ替える。撃破はしない。', needs: '味方の一般駒の隣にいる敵の一般駒' },
  { id: 11, name: '合流', reading: 'ごうりゅう', group: 'tactic', short: '別の味方の縦横隣へ', desc: '味方の一般駒1体を、別の味方の一般駒の上下左右の空きマスへ跳ばす。斜め隣は不可。目印の味方は動かない。', needs: '味方の一般駒2体' },
  { id: 12, name: '隊列', reading: 'たいれつ', group: 'tactic', short: '隣の2体が同じ向きへ', desc: '上下左右で隣り合う味方の一般駒2体を、同じ向き（8方向）へ1マスずつ動かす。片方だけ動くことはない。', needs: '縦横に隣り合う味方の一般駒2体' },
];

export function techDef(id: TechId): TechDef {
  return TECHS[id - 1];
}
export function techName(id: TechId): string {
  return TECHS[id - 1].name;
}
export const MOVE_TECHS: readonly TechId[] = [1, 2, 3, 4, 5, 6];
export const TACTIC_TECHS: readonly TechId[] = [7, 8, 9, 10, 11, 12];
/** 初回の共通札から除外する技（初期配置で着地点が埋まっている） */
export const MIRROR: TechId = 3;

export const KIND_NAME: Record<Kind, string> = { K: '王', G: '衛士', A: '弓兵', M: '術師' };
export const KIND_SHORT: Record<Kind, string> = { K: '王', G: '衛', A: '弓', M: '術' };
export const SIDE_NAME = ['先手', '後手'] as const;

/** 出目の効果（表示用） */
export const FACE_LABEL: Record<number, string> = {
  1: '8方向に1マス',
  2: '縦横に1〜2マス',
  3: '斜めに1〜2マス',
  4: '攻撃',
  5: '技',
  6: '技',
};
