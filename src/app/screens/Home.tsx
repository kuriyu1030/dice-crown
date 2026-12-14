/** タイトル画面 */
import { BACK_RANK, D4, type Kind, type Side } from '../../engine/index.ts';
import type { SavedGame } from '../storage.ts';
import { D4Mark, PieceArt } from '../ui/art.tsx';

function HeroBoard() {
  const cells = [];
  for (let r = 0; r < 7; r++)
    for (let c = 0; c < 7; c++) {
      const sq = (6 - r) * 7 + c;
      const dark = (r + c) % 2 === 1;
      cells.push(<rect key={`${r}-${c}`} x={c * 100} y={r * 100} width="100" height="100" fill={sq === D4 ? '#efc56b' : dark ? '#e3cfa6' : '#f6ecd2'} />);
    }
  const piece = (side: Side, kind: Kind, col: number, row: number) => (
    <svg key={`${side}${col}`} x={col * 100 + 8} y={row * 100 + 8} width="84" height="84" viewBox="0 0 100 100">
      <PieceArt side={side} kind={kind} kanji={false} hp={2} />
    </svg>
  );
  return (
    <svg class="hero-board" viewBox="-12 -12 724 724" role="img" aria-label="7×7の盤。中央D4が聖域。両者の駒が手前と奥の列に並ぶ。">
      <rect x="-12" y="-12" width="724" height="724" rx="22" fill="#6e4c2f" />
      <g>{cells}</g>
      <svg x="300" y="300" width="100" height="100" viewBox="0 0 100 100" style={{ color: '#9a6a12' }}>
        <D4Mark />
      </svg>
      {BACK_RANK.map((k, i) => piece(1, k, i, 0))}
      {BACK_RANK.map((k, i) => piece(0, k, i, 6))}
    </svg>
  );
}

export function Home(props: {
  save: SavedGame | null;
  updateReady: boolean;
  onTutorial?: () => void;
  onCpu(): void;
  onFriend(): void;
  onResume(): void;
  onHistory(): void;
  onSettings(): void;
  onUpdate(): void;
  onlineAvailable: boolean;
  /** 参加中の招待ルーム（あれば「ルームに戻る」を出す） */
  roomCode?: string | null;
  onRoom?(): void;
}) {
  return (
    <main class="screen home">
      <div class="screen-inner">
        <div class="brand">
          <h1 class="wordmark">
            DICE CROWN
            <small>ダイスクラウン（仮称）</small>
          </h1>
          <p class="tagline">使った技が、自分の戦法として残る。</p>
        </div>
        <HeroBoard />
        <nav class="menu" aria-label="メインメニュー">
          {props.roomCode && props.onRoom && (
            <button type="button" class="btn btn-gold" onClick={props.onRoom} data-testid="home-room">
              <span>ルームに戻る</span>
              <span class="sub">招待ルーム {props.roomCode}</span>
            </button>
          )}
          {props.save && (
            <button type="button" class="btn btn-gold" onClick={props.onResume}>
              <span>続きから</span>
              <span class="sub">{props.save.mode === 'cpu' ? 'CPU対戦' : '同じ端末で対戦'}・第{countRounds(props.save)}ラウンド</span>
            </button>
          )}
          {props.onTutorial && (
            <button type="button" class="btn btn-primary" onClick={props.onTutorial}>
              <span>遊び方</span>
              <span class="sub">1問1テーマ・約5分</span>
            </button>
          )}
          <button type="button" class="btn" onClick={props.onCpu}>
            <span>CPU対戦</span>
            <span class="sub">入門・標準・上級</span>
          </button>
          <button type="button" class="btn" onClick={props.onFriend}>
            <span>友達と対戦</span>
            <span class="sub">{props.onlineAvailable ? '同じ端末／招待リンク・ルームコード' : '同じ端末で'}</span>
          </button>
          <div class="menu-row">
            <button type="button" class="btn" onClick={props.onHistory}>
              対局履歴
            </button>
            <button type="button" class="btn" onClick={props.onSettings}>
              設定
            </button>
          </div>
        </nav>
        {props.updateReady && (
          <div class="panel" role="status">
            <p style={{ margin: '0 0 8px' }}>新しい版があります。</p>
            <button type="button" class="btn btn-small" onClick={props.onUpdate}>
              更新して再読み込み
            </button>
          </div>
        )}
        <p class="faint" style={{ fontSize: '0.75rem', textAlign: 'center', margin: 0 }}>
          2人対戦・1局10〜20分。アカウント登録は不要です。
        </p>
      </div>
    </main>
  );
}

function countRounds(g: SavedGame): number {
  let r = 0;
  for (const e of g.events) if (e.e === 'deal') r = e.round;
  return r;
}
