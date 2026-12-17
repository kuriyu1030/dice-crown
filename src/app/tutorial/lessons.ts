/**
 * 遊び方。実際の盤で6回動かすだけで、必要なことをひととおり体験する。
 * 選べる手を絞ってあるので、光っているところを押せば必ず進む。
 */
import { BOW, LEAP_T, LINE, RUSH, SHADE, SLASH, THRONE, WALK, DIAG, createGame, outlook, parseSq, type Action, type GameEvent, type GameState, type Hand, type Slot, type Sq, type TechId } from '../../engine/index.ts';

interface Camp {
  king: string;
  men: string[];
  techs?: [TechId, TechId, TechId];
  dice: Hand['dice'];
}
function position(a: Camp, b: Camp, stones: [string, TechId][]): GameState {
  const s = createGame('lesson');
  s.phase = 'play';
  s.version = 1;
  s.ply = 8;
  [a, b].forEach((c, side) => {
    for (let i = 0; i < 4; i++) s.sq[side * 5 + 1 + i] = c.men[i] ? parseSq(c.men[i]) : -1;
    s.sq[side * 5] = parseSq(c.king);
    s.hands[side] = { techs: c.techs ?? [WALK, LINE, DIAG], dice: c.dice };
  });
  s.stones = stones.map(([q, tech]) => ({ sq: parseSq(q), tech }));
  return s;
}

/** あなたの1手と、そのあとの相手の手 */
export interface LessonTurn {
  title: string;
  text: string;
  spot?: string[];
  slot?: Slot;
  foeHand?: boolean;
  allow(s: GameState, a: Action): boolean;
  /** あなたの手のダイスと石の結果 */
  roll: Slot[];
  stone?: [string, TechId];
  /** 続けて相手が指す手（あれば） */
  reply?: Extract<GameEvent, { e: 'act' }>;
  /** できたときの言葉 */
  done: { title: string; text: string };
}
export interface Lesson {
  id: string;
  start: GameState;
  turns: LessonTurn[];
}

const to = (q: string) => (_: GameState, a: Action) => a.to === parseSq(q);
const foe = (piece: number, slot: Slot, q: string, roll: Slot[]): Extract<GameEvent, { e: 'act' }> => ({ e: 'act', side: 1, a: { slot, kind: 'move', piece, to: parseSq(q) }, roll });

export const LESSONS: readonly Lesson[] = [
  {
    id: 'move',
    start: position({ king: 'D1', men: ['C3', 'F1'], dice: [1] }, { king: 'E7', men: ['C5', 'F6'], dice: [0, 1, 2] }, [
      ['A4', LEAP_T],
      ['G4', BOW],
    ]),
    turns: [
      {
        title: '敵を取ってみよう',
        text: '下の3枚があなたの技。ダイスが乗った「直」が使えます。青い兵を押して、敵のマスへ。',
        spot: ['C3'],
        slot: 1,
        allow: to('C5'),
        roll: [2, 0, 1],
        done: { title: '取れました', text: '使ったダイスは振り直され、どれかの技に乗ります。' },
      },
    ],
  },
  {
    id: 'stone',
    start: position({ king: 'D1', men: ['B3', 'E2'], dice: [2, 2, 1] }, { king: 'E7', men: ['C6', 'D5', 'F6'], dice: [0, 0, 1] }, [
      ['A4', LEAP_T],
      ['G4', BOW],
    ]),
    turns: [
      {
        title: '技石を踏もう',
        text: '「跳」と書かれた石には、新しい技が入っています。兵をその上へ。',
        spot: ['B3', 'A4'],
        allow: to('A4'),
        roll: [],
        stone: ['B3', SHADE],
        reply: foe(7, 0, 'C5', [2]),
        done: { title: '「跳」があなたの技になりました', text: 'ダイスはもう「跳」の上。次の番にすぐ使えます。' },
      },
      {
        title: '覚えた技を使おう',
        text: '「跳」は間の駒を跳びこえます。敵が近づいてきたので、取りましょう。',
        spot: ['A4'],
        allow: (s, a) => a.to === parseSq('C5') && s.hands[0].techs[a.slot] === LEAP_T,
        roll: [1],
        done: { title: 'これがこのゲームの中心です', text: '石を踏むたびに、相手とは違う自分だけの3枚になっていきます。' },
      },
    ],
  },
  {
    id: 'read',
    start: position({ king: 'D1', men: ['D4', 'B2'], dice: [2, 2, 1] }, { king: 'E7', men: ['D6', 'B6'], dice: [1, 1, 1] }, [
      ['A4', RUSH],
      ['G4', BOW],
    ]),
    turns: [
      {
        title: '「！」は、次に取られる駒',
        text: '相手のダイスは「直」だけ。縦横2マスしか届きません。兵を安全なマスへ動かそう。',
        spot: ['D4'],
        foeHand: true,
        allow: (s, a) => {
          if (a.piece !== 1 || s.stones.some((x) => x.sq === a.to)) return false;
          const o = outlook(s, a);
          return o.captured < 0 && !o.exposed && !o.kingExposed;
        },
        roll: [1],
        done: { title: 'もう取られません', text: '相手のダイスを見れば、次に何をされるかが必ず分かります。' },
      },
    ],
  },
  {
    id: 'king',
    start: position({ king: 'D1', men: ['B4', 'F2'], techs: [WALK, SLASH, DIAG], dice: [1, 1, 0] }, { king: 'E7', men: ['F6', 'G5'], dice: [0, 1, 2] }, [
      ['A4', RUSH],
      ['G4', BOW],
    ]),
    turns: [
      {
        title: '勝ち方① 王を取る',
        text: '「閃」は斜めにどこまでも届きます。冠の付いた朱の王を取ろう。',
        spot: ['B4'],
        slot: 1,
        allow: to('E7'),
        roll: [],
        done: { title: '王を取って勝ち！', text: '王はどの技でも1マスしか動けません。守りも忘れずに。' },
      },
    ],
  },
  {
    id: 'throne',
    start: position({ king: 'D3', men: ['C2', 'F3'], dice: [0, 0, 0] }, { king: 'F7', men: ['B6', 'G6'], dice: [0, 0, 1] }, [
      ['A4', RUSH],
      ['G4', BOW],
    ]),
    turns: [
      {
        title: '勝ち方② 玉座を守りきる',
        text: '王を中央の玉座へ。次の自分の番まで取られなければ勝ちです。',
        spot: ['D3', 'D4'],
        allow: (_, a) => a.piece === 0 && a.to === THRONE,
        roll: [0],
        reply: foe(6, 1, 'B4', [2]),
        done: { title: '玉座を守りきって勝ち！', text: 'これで全部です。さっそく対局してみましょう。' },
      },
    ],
  },
];

export const spotSquares = (names: readonly string[] | undefined): Sq[] => (names ?? []).map(parseSq);
