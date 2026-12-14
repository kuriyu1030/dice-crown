/** 盤。座標はエンジンのまま、表示だけを viewSide に合わせて回す。 */
import { useEffect, useRef } from 'preact/hooks';
import {
  D4,
  FILES,
  fileOf,
  rankOf,
  sanctuaryBlockers,
  sqName,
  type GameState,
  type Piece,
  type Preview,
  type Side,
  type Sq,
} from '../../engine/index.ts';
import { pieceSpeech } from '../game/analysis.ts';
import type { Mark } from '../game/selection.ts';
import type { ThreatInfo } from '../game/threat.ts';
import { D4Mark, PieceArt } from './art.tsx';

export interface BoardProps {
  state: GameState;
  viewSide: Side;
  marks: Mark[];
  tapped: Sq[];
  preview: Preview | null;
  lastMove: { from: Sq[]; to: Sq[] } | null;
  threat: ThreatInfo | null;
  showZone: boolean;
  kanji: boolean;
  coords: boolean;
  /** 盤を押せるか（手番でないときは見るだけ） */
  interactive: boolean;
  onTap(sq: Sq): void;
  /** 強調する駒（練習の目標など） */
  focus?: Sq[];
  hitIds?: string[];
  shake?: number;
}

/** 表示上の行・列（0,0 が左上） */
export function viewPos(sq: Sq, view: Side): [number, number] {
  const f = fileOf(sq);
  const r = rankOf(sq);
  return view === 0 ? [6 - r, f] : [r, 6 - f];
}
function sqAtView(row: number, col: number, view: Side): Sq {
  return view === 0 ? (6 - row) * 7 + col : row * 7 + (6 - col);
}

const MARK_ORDER: Mark['kinds'][number][] = ['attack', 'sanct', 'tech', 'partner', 'move', 'step', 'actor'];

export function Board(props: BoardProps) {
  const { state: s, viewSide: view, marks, preview } = props;
  const markBy = new Map<Sq, Mark>();
  for (const m of marks) markBy.set(m.sq, m);
  const tapped = new Set(props.tapped);
  const lastFrom = new Set(props.lastMove?.from ?? []);
  const lastTo = new Set(props.lastMove?.to ?? []);
  const focus = new Set(props.focus ?? []);
  const threat = props.threat;
  const cellsRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !props.shake) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }, [props.shake]);

  // 消えた駒は最後の位置で薄くしてから消す
  const lastPos = useRef(new Map<string, Sq>());
  for (const p of s.pieces) if (p.sq >= 0) lastPos.current.set(p.id, p.sq);

  const blockers = (() => {
    const i = s.board[D4];
    if (i < 0) return [] as Sq[];
    const p = s.pieces[i];
    if (p.kind === 'K') return [] as Sq[];
    return sanctuaryBlockers(s, p.side);
  })();

  const onKey = (e: KeyboardEvent, row: number, col: number) => {
    let r = row;
    let c = col;
    if (e.key === 'ArrowUp') r--;
    else if (e.key === 'ArrowDown') r++;
    else if (e.key === 'ArrowLeft') c--;
    else if (e.key === 'ArrowRight') c++;
    else return;
    e.preventDefault();
    if (r < 0 || r > 6 || c < 0 || c > 6) return;
    const el = cellsRef.current?.querySelector<HTMLButtonElement>(`[data-rc="${r}-${c}"]`);
    el?.focus();
  };

  const cells = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      const q = sqAtView(row, col, view);
      const pi = s.board[q];
      const piece = pi >= 0 ? s.pieces[pi] : null;
      const dark = (fileOf(q) + rankOf(q)) % 2 === 1;
      const m = markBy.get(q);
      const kinds = m ? MARK_ORDER.filter((k) => m.kinds.includes(k)) : [];
      const zone = props.showZone && threat?.level && threat.zone.has(q);
      const endangered = threat?.level && threat.hit.has(q);
      const cls = ['cell', dark && 'dark', q === D4 && 'd4', lastFrom.has(q) && 'last-from', lastTo.has(q) && 'last-to', tapped.has(q) && 'tapped']
        .filter(Boolean)
        .join(' ');
      const label = [
        sqName(q),
        q === D4 ? '聖域' : '',
        piece ? pieceSpeech(piece.side, piece.kind, piece.hp) : '空き',
        kinds.length ? `候補: ${kinds.map(markWord).join('・')}${m?.flipOnly ? '（反転が必要）' : ''}` : '',
        endangered ? '相手の攻撃範囲' : '',
      ]
        .filter(Boolean)
        .join('、');
      cells.push(
        <button
          type="button"
          key={q}
          class={cls}
          data-sq={sqName(q)}
          data-rc={`${row}-${col}`}
          aria-label={label}
          aria-pressed={tapped.has(q)}
          tabIndex={row === 6 && col === 0 ? 0 : -1}
          onClick={() => props.interactive && props.onTap(q)}
          onKeyDown={(e) => onKey(e as unknown as KeyboardEvent, row, col)}
        >
          {q === D4 && <D4Mark />}
          {zone && <span class={`mark danger ${threat!.level === 'sure' ? '' : threat!.level}`} />}
          {!zone && endangered && piece && <span class={`mark danger ${threat!.level === 'sure' ? '' : threat!.level}`} />}
          {kinds.slice(0, 2).map((k) => (
            <span key={k} class={`mark ${k}${m?.flipOnly && (k === 'move' || k === 'tech' || k === 'attack') ? ' flip' : ''}`} />
          ))}
          {focus.has(q) && <span class="mark sanct" />}
        </button>,
      );
    }
  }

  // 封鎖の線（D4と封鎖している敵駒の間）
  const bars = blockers.map((b) => {
    const [r1, c1] = viewPos(D4, view);
    const [r2, c2] = viewPos(b, view);
    const occ = s.board[b];
    const by = occ >= 0 ? s.pieces[occ].side : 0;
    const horizontal = r1 === r2;
    const style = horizontal
      ? { left: `calc(${(Math.max(c1, c2) * 100) / 7}% - 3px)`, top: `calc(${((r1 + 0.3) * 100) / 7}%)`, width: '6px', height: `${(0.4 * 100) / 7}%` }
      : { top: `calc(${(Math.max(r1, r2) * 100) / 7}% - 3px)`, left: `calc(${((c1 + 0.3) * 100) / 7}%)`, height: '6px', width: `${(0.4 * 100) / 7}%` };
    return <span key={b} class={`block-bar by${by}`} style={style} aria-hidden="true" />;
  });

  const removing = new Set(preview?.removed ?? []);
  const damaged = new Map((preview?.damaged ?? []).map((d) => [d.id, d.hp]));
  const ghostMoves = preview?.moved ?? [];

  const files = view === 0 ? FILES.split('') : FILES.split('').reverse();
  const ranks = view === 0 ? ['7', '6', '5', '4', '3', '2', '1'] : ['1', '2', '3', '4', '5', '6', '7'];

  return (
    <div class="board-wrap" style={props.coords ? undefined : { gridTemplateColumns: '0 1fr', gridTemplateRows: '1fr 0' }}>
      <div class="board-ranks" aria-hidden="true">
        {props.coords && ranks.map((r) => <span key={r}>{r}</span>)}
      </div>
      <div class="board" ref={boardRef}>
        <div class="cells" ref={cellsRef} role="group" aria-label={`盤（${view === 0 ? '先手' : '後手'}側から見た向き）`}>
          {cells}
          {bars}
        </div>
        <div class="pieces" aria-hidden="true">
          {s.pieces.map((p) => (
            <PieceView
              key={p.id}
              p={p}
              view={view}
              at={p.sq >= 0 ? p.sq : (lastPos.current.get(p.id) ?? -1)}
              kanji={props.kanji}
              selected={props.tapped.includes(p.sq)}
              fading={removing.has(p.id)}
              hp={damaged.get(p.id) ?? p.hp}
              hit={props.hitIds?.includes(p.id) ?? false}
            />
          ))}
          {ghostMoves.map((m) => {
            const p = s.pieces.find((x) => x.id === m.id)!;
            const [row, col] = viewPos(m.to, view);
            return (
              <div key={`g${m.id}`} class="pc ghost" style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }}>
                <div class="body">
                  <PieceArt side={p.side} kind={p.kind} kanji={props.kanji} hp={damaged.get(p.id) ?? p.hp} />
                </div>
              </div>
            );
          })}
        </div>
        <svg class="overlay" viewBox="0 0 700 700" preserveAspectRatio="none" aria-hidden="true">
          {ghostMoves.map((m) => {
            const [r1, c1] = viewPos(m.from, view);
            const [r2, c2] = viewPos(m.to, view);
            const x1 = c1 * 100 + 50;
            const y1 = r1 * 100 + 50;
            const x2 = c2 * 100 + 50;
            const y2 = r2 * 100 + 50;
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const ex = x2 - Math.cos(ang) * 30;
            const ey = y2 - Math.sin(ang) * 30;
            const hx = (a: number) => ex - Math.cos(ang + a) * 22;
            const hy = (a: number) => ey - Math.sin(ang + a) * 22;
            return (
              <g key={m.id} stroke="#1b2440" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.78">
                <line x1={x1 + Math.cos(ang) * 26} y1={y1 + Math.sin(ang) * 26} x2={ex} y2={ey} />
                <path d={`M${hx(0.55)} ${hy(0.55)} L${ex} ${ey} L${hx(-0.55)} ${hy(-0.55)}`} />
              </g>
            );
          })}
          {(preview?.removed ?? []).map((id) => {
            const p = s.pieces.find((x) => x.id === id)!;
            const [r, c] = viewPos(p.sq, view);
            return (
              <g key={`x${id}`} stroke="#e2604f" stroke-width="12" stroke-linecap="round">
                <line x1={c * 100 + 22} y1={r * 100 + 22} x2={c * 100 + 78} y2={r * 100 + 78} />
                <line x1={c * 100 + 78} y1={r * 100 + 22} x2={c * 100 + 22} y2={r * 100 + 78} />
              </g>
            );
          })}
          {(preview?.damaged ?? []).map((d) => {
            const p = s.pieces.find((x) => x.id === d.id)!;
            const [r, c] = viewPos(p.sq, view);
            return (
              <g key={`d${d.id}`}>
                <rect x={c * 100 + 52} y={r * 100 + 2} width="46" height="30" rx="8" fill="#e2604f" />
                <text x={c * 100 + 75} y={r * 100 + 25} text-anchor="middle" font-size="24" font-weight="800" fill="#fff">
                  −1
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div class="board-files" aria-hidden="true">
        {props.coords && files.map((f) => <span key={f}>{f}</span>)}
      </div>
    </div>
  );
}

function markWord(k: Mark['kinds'][number]): string {
  return { move: '移動', step: '一歩', attack: '攻撃', sanct: '聖域攻撃', tech: '技', actor: '選べる駒', partner: '組む駒' }[k];
}

function PieceView(props: { p: Piece; view: Side; at: Sq; kanji: boolean; selected: boolean; fading: boolean; hp: number; hit: boolean }) {
  const { p, view, at } = props;
  const ref = useRef<HTMLDivElement>(null);
  const prevHp = useRef(p.hp);
  useEffect(() => {
    if (p.hp < prevHp.current && ref.current) {
      ref.current.classList.remove('hit');
      void ref.current.offsetWidth;
      ref.current.classList.add('hit');
    }
    prevHp.current = p.hp;
  }, [p.hp]);
  if (at < 0) return null;
  const [row, col] = viewPos(at, view);
  const gone = p.sq < 0;
  const cls = ['pc', props.selected && 'sel', (gone || props.fading) && 'dying', props.hit && 'hit'].filter(Boolean).join(' ');
  return (
    <div
      ref={ref}
      class={cls}
      data-piece={p.id}
      style={{ transform: `translate(${col * 100}%, ${row * 100}%)`, opacity: gone ? 0 : props.fading ? 0.45 : 1 }}
    >
      <div class="body">
        <PieceArt side={p.side} kind={p.kind} kanji={props.kanji} hp={props.hp} />
      </div>
    </div>
  );
}

