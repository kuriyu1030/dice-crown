/** 盤。マスは押せるボタン、駒と石はその上に重ねて描く（駒はマスを移るときに滑る） */
import { useRef } from 'preact/hooks';
import { SQUARES, TECHS, THRONE, fileOf, isKing, rankOf, sideOf, sqName, type GameState, type PieceId, type Side, type Sq, type TechId } from '../../engine/index.ts';
import { Piece, StoneArt, ThroneArt } from './art.tsx';

export interface DestMark {
  /** 使える技（同じマスへ行ける技が複数なら並べて出す） */
  techs: TechId[];
  capture: boolean;
  /** 行くと、次に取られうる */
  risky: boolean;
}

export interface BoardProps {
  state: GameState;
  view: Side;
  /** 直前の手の、動いたマス */
  last?: { from: Sq | null; to: Sq } | null;
  /** 直前の手で取られた駒と、そのマス（消える動きに使う） */
  fallen?: { piece: PieceId; sq: Sq } | null;
  /** 動かせる駒 */
  movable?: ReadonlySet<PieceId>;
  selected?: PieceId | null;
  dests?: ReadonlyMap<Sq, DestMark>;
  /** 選び終えた行き先 */
  chosen?: Sq | null;
  /** 次に取られうる自分の駒 */
  threatened?: ReadonlySet<PieceId>;
  /** 範囲の表示（相手の駒や技を調べたとき） */
  reach?: ReadonlySet<Sq> | null;
  /** 調べているマス */
  probe?: Sq | null;
  /** 遊び方で示すマス */
  spot?: readonly Sq[];
  coords?: boolean;
  label: string;
  onTap?(q: Sq): void;
}

export function place(q: Sq, view: Side): { col: number; row: number } {
  return view === 0 ? { col: fileOf(q), row: 6 - rankOf(q) } : { col: 6 - fileOf(q), row: rankOf(q) };
}

const pct = (n: number) => `${(n * 100) / 7}%`;

export function Board(p: BoardProps) {
  const { state: s, view } = p;
  const root = useRef<HTMLDivElement>(null);
  const order = Array.from({ length: SQUARES }, (_, q) => q).sort((a, b) => {
    const x = place(a, view);
    const y = place(b, view);
    return x.row - y.row || x.col - y.col;
  });
  const onKey = (e: KeyboardEvent) => {
    const move: Record<string, number> = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 };
    const d = move[e.key];
    const cells = root.current?.querySelectorAll<HTMLButtonElement>('.cell');
    if (!d || !cells) return;
    const i = [...cells].indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const j = i + d;
    if (j >= 0 && j < SQUARES && (Math.abs(d) === 7 || Math.floor(i / 7) === Math.floor(j / 7))) cells[j].focus();
  };
  const name = (q: Sq): string => {
    const id = s.sq.indexOf(q);
    const stone = s.stones.find((x) => x.sq === q);
    const d = p.dests?.get(q);
    const parts = [sqName(q)];
    if (id >= 0) parts.push(`${sideOf(id) === 0 ? '青' : '朱'}の${isKing(id) ? '王' : '兵'}`);
    else if (q === THRONE) parts.push('玉座');
    if (stone) parts.push(`技石「${TECHS[stone.tech].name}」`);
    if (id >= 0 && p.movable?.has(id)) parts.push('動かせます');
    if (id >= 0 && p.threatened?.has(id)) parts.push('次に取られます');
    if (d) parts.push(`${d.techs.map((t) => `「${TECHS[t].name}」`).join('か')}で${d.capture ? '取れます' : '行けます'}${d.risky ? '（次に取られます）' : ''}`);
    return parts.join('、');
  };
  const spot = new Set(p.spot ?? []);
  return (
    <div class="board" ref={root} role="group" aria-label={p.label} onKeyDown={onKey}>
      <div class="cells">
        {order.map((q) => {
          const { col, row } = place(q, view);
          const d = p.dests?.get(q);
          const id = s.sq.indexOf(q);
          const cls = ['cell'];
          if ((col + row) % 2) cls.push('dark');
          if (q === THRONE) cls.push('throne');
          if (p.last && (q === p.last.from || q === p.last.to)) cls.push('last');
          if (p.reach?.has(q)) cls.push('reach');
          if (p.probe === q) cls.push('probe');
          if (p.chosen === q) cls.push('chosen');
          if (spot.has(q)) cls.push('spot');
          return (
            <button key={q} type="button" class={cls.join(' ')} data-sq={sqName(q)} data-piece={id >= 0 ? id : undefined} data-movable={id >= 0 && p.movable?.has(id) ? '' : undefined} data-dest={d ? (d.capture ? 'capture' : 'move') : undefined} aria-label={name(q)} disabled={!p.onTap} tabIndex={p.onTap ? 0 : -1} onClick={() => p.onTap?.(q)}>
              {q === THRONE && <ThroneArt />}
              {p.coords && col === 0 && <i class="rank">{sqName(q)[1]}</i>}
              {p.coords && row === 6 && <i class="file">{sqName(q)[0]}</i>}
            </button>
          );
        })}
      </div>
      <div class="layer" aria-hidden="true">
        {s.stones.map((x) => {
          const { col, row } = place(x.sq, view);
          return (
            <div key={`s${x.sq}.${x.tech}`} class="stone" style={{ left: pct(col), top: pct(row) }}>
              <StoneArt tech={x.tech} />
            </div>
          );
        })}
        {s.sq.map((q, id) => {
          if (q < 0) {
            if (p.fallen?.piece !== id) return null;
            const { col, row } = place(p.fallen.sq, view);
            return (
              <div key={`p${id}`} class="pc fallen" style={{ left: pct(col), top: pct(row) }}>
                <Piece id={id} />
              </div>
            );
          }
          const { col, row } = place(q, view);
          const cls = ['pc'];
          if (p.movable?.has(id)) cls.push('can');
          if (p.selected === id) cls.push('sel');
          if (p.threatened?.has(id)) cls.push('threat');
          if (isKing(id) && q === THRONE) cls.push('crowned');
          return (
            <div key={`p${id}`} class={cls.join(' ')} style={{ left: pct(col), top: pct(row) }}>
              <Piece id={id} />
            </div>
          );
        })}
        {[...(p.dests ?? [])].map(([q, d]) => {
          const { col, row } = place(q, view);
          return (
            <div key={`d${q}`} class={`dest${d.capture ? ' capture' : p.state.stones.some((x) => x.sq === q) ? ' onstone' : ''}${p.chosen === q ? ' on' : ''}`} style={{ left: pct(col), top: pct(row) }}>
              <span class="dest-tech">
                {d.techs.map((t) => (
                  <b key={t}>{TECHS[t].mark}</b>
                ))}
              </span>
              {d.risky && <i class="risk">!</i>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
