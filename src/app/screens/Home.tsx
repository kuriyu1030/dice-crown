/** タイトル */
import { createGame, type GameState } from '../../engine/index.ts';
import { CPU_LEVEL_NAME } from '../../ai/cpu.ts';
import type { SavedGame } from '../storage.ts';
import { Board } from '../ui/Board.tsx';

/** 飾りの盤: 対局の始めの並び */
const OPENING: GameState = {
  ...createGame('title'),
  stones: [
    { sq: 21, tech: 4 },
    { sq: 27, tech: 7 },
  ],
};

export function Home(props: {
  save: SavedGame | null;
  learned: boolean;
  updateReady: boolean;
  onlineAvailable: boolean;
  /** 参加中の招待ルーム（あれば「ルームに戻る」を出す） */
  roomCode: string | null;
  onRoom(): void;
  onTutorial(): void;
  onCpu(): void;
  onFriend(): void;
  onResume(): void;
  onRules(): void;
  onHistory(): void;
  onSettings(): void;
  onUpdate(): void;
}) {
  const { save, learned } = props;
  const plies = save ? save.events.filter((e) => e.e === 'act').length : 0;
  return (
    <main class="screen home">
      <div class="screen-inner">
        <header class="brand">
          <h1 class="wordmark">DICE CROWN</h1>
          <p class="tagline">
            <span>最初は同じ3つの技。</span>
            <span>終わるころには、別の戦い方。</span>
          </p>
        </header>
        <div class="hero" aria-hidden="true">
          <Board state={OPENING} view={0} label="" />
        </div>
        <nav class="menu" aria-label="メニュー">
          {props.updateReady && (
            <div class="panel update">
              <span>新しい版があります。</span>
              <button type="button" class="btn btn-small btn-gold" onClick={props.onUpdate}>
                更新して再読み込み
              </button>
            </div>
          )}
          {props.roomCode && (
            <button type="button" class="btn btn-gold btn-big" onClick={props.onRoom} data-testid="home-room">
              <b>ルームに戻る</b>
              <span>{props.roomCode}</span>
            </button>
          )}
          {save && (
            <button type="button" class="btn btn-gold btn-big" onClick={props.onResume} data-testid="home-resume">
              <b>続きから</b>
              <span>
                {save.mode === 'cpu' ? `CPU（${CPU_LEVEL_NAME[save.level ?? 'beginner']}）` : '同じ端末の対戦'}・{plies}手まで
              </span>
            </button>
          )}
          {!learned && (
            <button type="button" class={`btn btn-big${save ? '' : ' btn-gold'}`} onClick={props.onTutorial} data-testid="home-tutorial">
              <b>はじめての方はこちら</b>
              <span>動かして覚える・約1分</span>
            </button>
          )}
          <button type="button" class={`btn btn-big${learned && !save && !props.roomCode ? ' btn-gold' : ''}`} onClick={props.onCpu} data-testid="home-cpu">
            <b>CPUと対戦</b>
            <span>ひとりで・通信なし</span>
          </button>
          <button type="button" class="btn btn-big" onClick={props.onFriend} data-testid="home-friend">
            <b>友だちと対戦</b>
            <span>{props.onlineAvailable ? '同じ端末・招待リンク' : '同じ端末'}</span>
          </button>
          <div class="menu-row">
            <button type="button" class="btn btn-ghost" onClick={props.onRules}>
              ルール
            </button>
            <button type="button" class="btn btn-ghost" onClick={props.onHistory}>
              対局履歴
            </button>
            <button type="button" class="btn btn-ghost" onClick={props.onSettings}>
              設定
            </button>
          </div>
        </nav>
      </div>
    </main>
  );
}
