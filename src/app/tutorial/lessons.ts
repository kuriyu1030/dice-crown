/**
 * 遊び方の課題（1問1テーマ）。局面・目標・判定だけを持ち、描画はしない。
 * 判定はエンジンの結果（駒の位置・記録・聖域の状態）で行い、特定の手順を答えとして埋め込まない。
 */
import {
  buildPosition,
  card,
  parseSq,
  sanctuaryAttacker,
  techName,
  type Action,
  type GameState,
  type Side,
} from '../../engine/index.ts';

export interface Lesson {
  id: string;
  /** 短い題 */
  title: string;
  /** ルールの説明（1〜2文） */
  rule: string;
  /** やること */
  goal: string;
  side: Side;
  build(): GameState;
  check(before: GameState, a: Action, after: GameState): boolean;
  /** うまくいかなかったときの説明 */
  miss(before: GameState, a: Action, after: GameState): string;
  success: string;
  /** 強調するマス */
  focus?: string[];
}

const pos = (s: GameState, id: string) => s.pieces.find((p) => p.id === id)!.sq;
const OPP_DICE = [1, 2, 3, 6];

export const LESSONS: Lesson[] = [
  {
    id: 'walk',
    title: 'ダイスを選んで歩く',
    rule: 'ダイス1個で1手。2は縦横に1〜2マス。',
    goal: '2のダイスで衛士をC4へ',
    side: 0,
    focus: ['C4'],
    build: () =>
      buildPosition({
        matchId: 'lesson-walk',
        place: { '1d': 'D1', '1a': 'C2', '2d': 'D7', '2a': 'A7' },
        dice: [[2, 3, 1, 5], OPP_DICE],
        cards: [],
      }),
    check: (_b, _a, after) => pos(after, '1a') === parseSq('C4'),
    miss: () => 'C4に届いていない。2は縦横に1〜2マス進む。',
    success: 'OK！ 1は周り1マス、3は斜め1〜2マス。',
  },
  {
    id: 'line',
    title: '攻撃の射線',
    rule: '4は攻撃。弓兵は縦横2〜3マス先を撃つ。',
    goal: '弓兵で敵を撃とう',
    side: 0,
    build: () =>
      buildPosition({
        matchId: 'lesson-line',
        place: { '1d': 'G1', '1b': 'B2', '2d': 'D7', '2a': 'B4', '2b': 'C2' },
        dice: [[4, 1, 2, 2], OPP_DICE],
        cards: [],
      }),
    check: (_b, a, after) => a.kind === 'attack' && a.piece === '1b' && a.target === '2a' && pos(after, '2a') < 0,
    miss: (_b, a) => (a.kind === 'attack' ? '弓兵の線（縦横2〜3マス先）で撃とう。' : '今回は4で攻撃してみよう。'),
    success: '撃破！ 術師は斜め、王と衛士は周りを攻撃。',
  },
  {
    id: 'flip',
    title: '反転で3を4にする',
    rule: '3を反転すると4になる（ラウンドに1回）。',
    goal: '反転した4でE4の弓兵を攻撃',
    side: 0,
    build: () =>
      buildPosition({
        matchId: 'lesson-flip',
        place: { '1d': 'D1', '1a': 'D3', '2d': 'D7', '2b': 'E4' },
        dice: [[3, 1, 2, 2], OPP_DICE],
        cards: [],
      }),
    check: (_b, a, after) => a.kind === 'attack' && a.flip && pos(after, '2b') < 0,
    miss: () => '3のダイスを反転して4にすると、隣の弓兵を攻撃できる。',
    success: '反転成功！ 裏の目は7−目。',
  },
  {
    id: 'tech',
    title: '場札の技を使う',
    rule: '5・6で技。使った技は記録に残る。',
    goal: '6で「飛越」を使おう',
    side: 0,
    build: () =>
      buildPosition({
        matchId: 'lesson-tech',
        place: { '1d': 'D1', '1a': 'C2', '2d': 'D7', '2c': 'C7' },
        dice: [[6, 1, 3, 3], OPP_DICE],
        cards: [card('both', 4)],
      }),
    check: (_b, a, after) => a.kind === 'tech' && a.tech === 4 && after.players[0].records.includes(4),
    miss: () => '6のダイスと「飛越」の札を選び、衛士の跳び先を押そう。',
    success: '「飛越」が記録に残った！ 場札が変わっても使える。',
  },
  {
    id: 'reuse',
    title: '別のラウンドに別の駒で',
    rule: '記録の技は、場札になくても別の駒で使える（同じ技はラウンドに1回）。',
    goal: '第2ラウンド。記録の「飛越」をE2の術師で使おう',
    side: 0,
    build: () =>
      buildPosition({
        matchId: 'lesson-reuse',
        round: 2,
        place: { '1d': 'D1', '1a': 'C4', '1c': 'E2', '2d': 'D7', '2c': 'C7' },
        dice: [[5, 1, 2, 3], OPP_DICE],
        cards: [card('both', 5)],
        records: [
          [4, null],
          [null, null],
        ],
      }),
    check: (_b, a) => a.kind === 'tech' && a.tech === 4 && a.piece === '1c',
    miss: (_b, a) => (a.kind === 'tech' && a.tech === 4 ? '今回はE2の術師で飛越を使ってみよう。' : '記録の「飛越」の札を押してから、術師を選ぼう。'),
    success: 'できた！ 覚えた技は、どの駒にも使える。',
  },
  {
    id: 'swap',
    title: '2枠を入れ替える',
    rule: '記録は2枠。満杯なら「入れ替える」か「今回は使うだけ」を選ぶ。',
    goal: '「跳馬」を使い、1枠目の「飛越」と入れ替えよう',
    side: 0,
    build: () =>
      buildPosition({
        matchId: 'lesson-swap',
        round: 3,
        place: { '1d': 'D1', '1a': 'C3', '1c': 'E3', '2d': 'D7', '2c': 'C7' },
        dice: [[6, 1, 2, 3], OPP_DICE],
        cards: [card('both', 1)],
        records: [
          [4, 12],
          [null, null],
        ],
      }),
    check: (_b, a, after) => a.kind === 'tech' && a.tech === 1 && after.players[0].records[0] === 1 && after.players[0].records[1] === 12,
    miss: (_b, a) => {
      if (a.kind !== 'tech' || a.tech !== 1) return '場札の「跳馬」を使おう。';
      if (a.record === -1) return '「今回は使うだけ」だと記録は変わらない。「1枠目と入れ替える」を選ぼう。';
      if (a.record === 1) return `2枠目の${techName(12)}を忘れてしまった。今回は1枠目と入れ替えよう。`;
      return 'もう一度。';
    },
    success: '入れ替えた！ 何を残すかが、あなたの戦法になる。',
  },
  {
    id: 'sanct',
    title: '聖域を封鎖する',
    rule: 'D4の一般駒は、隣の4マスに敵がいなければ4で王を撃てる（聖域攻撃）。',
    goal: 'C4・E4・D3・D5のどれかに駒を置き、聖域攻撃を封じよう',
    side: 0,
    focus: ['C4', 'E4', 'D3', 'D5'],
    build: () =>
      buildPosition({
        matchId: 'lesson-sanct',
        place: { '1d': 'D1', '1a': 'C2', '1f': 'F4', '2d': 'D7', '2c': 'D4', '2a': 'A7' },
        dice: [
          [2, 1, 2, 5],
          [4, 1, 2, 3],
        ],
        cards: [],
      }),
    check: (_b, _a, after) => pos(after, '2c') === parseSq('D4') && sanctuaryAttacker(after, 1) === null,
    miss: () => 'まだ封鎖できていない。C4・E4・D3・D5のどれかに駒を置こう。',
    success: '封鎖！ 隣に敵がいる間は聖域攻撃できない。王でも封鎖できる。',
  },
];

export function lessonIndex(id: string): number {
  return LESSONS.findIndex((l) => l.id === id);
}
