/** 自作の図案（駒・王冠・ダイス・技の小図）。外部素材は使わない。 */
import type { JSX } from 'preact';
import type { Kind, Side, TechId } from '../../engine/index.ts';

const AI = '#255c8c';
const AI_DEEP = '#173f63';
const SHU = '#c2473a';
const SHU_DEEP = '#8c2f25';
const GOLD = '#f0c35a';
const GOLD_DEEP = '#a8741a';

export function CrownPath({ fill = GOLD, stroke = GOLD_DEEP }: { fill?: string; stroke?: string }) {
  return (
    <g>
      <path d="M26 66 L22 34 L38 47 L50 25 L62 47 L78 34 L74 66 Z" fill={fill} stroke={stroke} stroke-width="2.5" stroke-linejoin="round" />
      <rect x="26" y="69" width="48" height="8" rx="2.5" fill={fill} stroke={stroke} stroke-width="2.5" />
      <circle cx="22" cy="32" r="4.5" fill={fill} stroke={stroke} stroke-width="2" />
      <circle cx="50" cy="23" r="4.5" fill={fill} stroke={stroke} stroke-width="2" />
      <circle cx="78" cy="32" r="4.5" fill={fill} stroke={stroke} stroke-width="2" />
    </g>
  );
}

export function CrownIcon(props: JSX.SVGAttributes<SVGSVGElement> & { muted?: boolean }) {
  const { muted, ...rest } = props;
  return (
    <svg viewBox="16 16 68 68" aria-hidden="true" {...rest}>
      <CrownPath fill={muted ? 'none' : GOLD} stroke={muted ? '#8e8a80' : GOLD_DEEP} />
    </svg>
  );
}

/** 盾（衛士） */
function Shield({ c, bg }: { c: string; bg: string }) {
  return (
    <g>
      <path d="M50 22 L72 30 V48 C72 63 62 73 50 79 C38 73 28 63 28 48 V30 Z" fill={c} />
      <path d="M50 30 V71 M36 46 H64" stroke={bg} stroke-width="5" stroke-linecap="round" />
    </g>
  );
}
/** 弓（弓兵） */
function Bow({ c }: { c: string }) {
  return (
    <g fill="none" stroke={c} stroke-linecap="round" stroke-linejoin="round">
      <path d="M40 22 C66 32 66 68 40 78" stroke-width="7" />
      <path d="M40 22 V78" stroke-width="2.6" />
      <path d="M26 50 H72" stroke-width="5" />
      <path d="M62 41 L73 50 L62 59" stroke-width="5" />
      <path d="M26 50 L21 44 M26 50 L21 56" stroke-width="3.5" />
    </g>
  );
}
/** 対角の紋章（術師） */
function Crest({ c, bg }: { c: string; bg: string }) {
  return (
    <g stroke-linecap="round">
      <path d="M29 29 L71 71 M71 29 L29 71" stroke={c} stroke-width="8" />
      <path d="M50 33 L67 50 L50 67 L33 50 Z" fill={c} stroke={bg} stroke-width="3.5" />
      <circle cx="50" cy="50" r="5" fill={bg} />
    </g>
  );
}

export function PieceArt({ side, kind, kanji, hp }: { side: Side; kind: Kind; kanji: boolean; hp: number }) {
  const fill = side === 0 ? AI : SHU;
  const deep = side === 0 ? AI_DEEP : SHU_DEEP;
  const fg = '#fbf6ea';
  const char = { K: '王', G: '衛', A: '弓', M: '術' }[kind];
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {side === 0 ? (
        <g>
          <circle cx="50" cy="51.5" r="46" fill={deep} />
          <circle cx="50" cy="49" r="45" fill={fill} />
          <circle cx="50" cy="49" r="38.5" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="2.2" />
        </g>
      ) : (
        <g>
          <rect x="5" y="6.5" width="90" height="90" rx="17" fill={deep} />
          <rect x="5" y="4" width="90" height="90" rx="17" fill={fill} />
          <rect x="12.5" y="11.5" width="75" height="75" rx="11" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="2.2" />
        </g>
      )}
      <g transform={side === 0 ? 'translate(0,-1)' : 'translate(0,-1)'}>
        {kanji ? (
          <text
            x="50"
            y="51"
            text-anchor="middle"
            dominant-baseline="central"
            font-size="46"
            font-weight="800"
            fill={kind === 'K' ? GOLD : fg}
            class="kanji"
          >
            {char}
          </text>
        ) : kind === 'K' ? (
          <g transform="translate(9,8) scale(0.82)">
            <CrownPath />
          </g>
        ) : kind === 'G' ? (
          <Shield c={fg} bg={fill} />
        ) : kind === 'A' ? (
          <Bow c={fg} />
        ) : (
          <Crest c={fg} bg={fill} />
        )}
      </g>
      {kind === 'K' && (
        <g>
          {[0, 1].map((i) => (
            <circle
              key={i}
              cx={42 + i * 16}
              cy={side === 0 ? 84 : 84}
              r="5"
              fill={i < hp ? GOLD : 'rgba(0,0,0,0.35)'}
              stroke={i < hp ? GOLD_DEEP : 'rgba(255,255,255,0.6)'}
              stroke-width="1.6"
            />
          ))}
        </g>
      )}
    </svg>
  );
}

/** D4（聖域）の目印 */
export function D4Mark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" class="d4mark">
      <path d="M50 6 L94 50 L50 94 L6 50 Z" fill="none" stroke="currentColor" stroke-width="3" />
      <g transform="translate(20,21) scale(0.6)" opacity="0.85">
        <CrownPath fill="#b8862b" stroke="#8a5f12" />
      </g>
    </svg>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [27, 27],
    [73, 27],
    [50, 50],
    [27, 73],
    [73, 73],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

export function DieFace({ face, color = '#22283b' }: { face: number; color?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {(PIPS[face] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={face === 1 ? 13 : 10.5} fill={face === 1 ? '#c2473a' : color} />
      ))}
    </svg>
  );
}

// ───────────────────────── 技の小図（5×5マス、中心が使う駒） ─────────────────────────

const C = 10; // 1マス
const ctr = (x: number, y: number) => [x * C + C / 2, y * C + C / 2] as const;

function Grid() {
  const lines = [];
  for (let i = 1; i < 5; i++) {
    lines.push(<line key={`h${i}`} x1="0" y1={i * C} x2="50" y2={i * C} />);
    lines.push(<line key={`v${i}`} x1={i * C} y1="0" x2={i * C} y2="50" />);
  }
  return (
    <g stroke="currentColor" stroke-opacity="0.13" stroke-width="0.6">
      <rect x="0.3" y="0.3" width="49.4" height="49.4" fill="none" stroke-opacity="0.25" />
      {lines}
    </g>
  );
}
function Ally({ x, y }: { x: number; y: number }) {
  const [cx, cy] = ctr(x, y);
  return <circle cx={cx} cy={cy} r="3.8" fill="currentColor" />;
}
function Enemy({ x, y }: { x: number; y: number }) {
  const [cx, cy] = ctr(x, y);
  return <rect x={cx - 3.6} y={cy - 3.6} width="7.2" height="7.2" rx="1.6" fill="#c2473a" />;
}
function Dest({ x, y }: { x: number; y: number }) {
  const [cx, cy] = ctr(x, y);
  return <rect x={cx - 3.2} y={cy - 3.2} width="6.4" height="6.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6" />;
}
function Arrow({ from, to, dashed }: { from: [number, number]; to: [number, number]; dashed?: boolean }) {
  const [x1, y1] = ctr(...from);
  const [x2, y2] = ctr(...to);
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const ex = x2 - Math.cos(ang) * 4.5;
  const ey = y2 - Math.sin(ang) * 4.5;
  const hx = (a: number) => ex - Math.cos(ang + a) * 3.4;
  const hy = (a: number) => ey - Math.sin(ang + a) * 3.4;
  return (
    <g stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <line x1={x1 + Math.cos(ang) * 4.5} y1={y1 + Math.sin(ang) * 4.5} x2={ex} y2={ey} stroke-dasharray={dashed ? '1.8 1.8' : undefined} />
      <path d={`M${hx(0.5)} ${hy(0.5)} L${ex} ${ey} L${hx(-0.5)} ${hy(-0.5)}`} />
    </g>
  );
}

export function TechIcon({ tech, class: cls }: { tech: TechId; class?: string }) {
  let body: JSX.Element;
  switch (tech) {
    case 1:
      body = (
        <>
          <Ally x={2} y={2} />
          {[
            [1, 0],
            [3, 0],
            [0, 1],
            [4, 1],
            [0, 3],
            [4, 3],
            [1, 4],
            [3, 4],
          ].map(([x, y]) => (
            <Dest key={`${x}${y}`} x={x} y={y} />
          ))}
        </>
      );
      break;
    case 2:
      body = (
        <>
          <Ally x={0} y={4} />
          <Arrow from={[0, 4]} to={[3, 1]} />
          <Dest x={3} y={1} />
          <Ally x={1} y={1} />
          <Arrow from={[1, 1]} to={[4, 1]} />
          <Dest x={4} y={1} />
        </>
      );
      break;
    case 3: {
      const [mx, my] = ctr(2, 2);
      body = (
        <>
          <path d={`M${mx} ${my - 5} L${mx + 5} ${my} L${mx} ${my + 5} L${mx - 5} ${my} Z`} fill="none" stroke="#b8862b" stroke-width="1.6" />
          <Ally x={0} y={4} />
          <Arrow from={[0, 4]} to={[4, 0]} dashed />
          <Dest x={4} y={0} />
        </>
      );
      break;
    }
    case 4:
      body = (
        <>
          <Ally x={2} y={2} />
          {[
            [0, 0],
            [2, 0],
            [4, 0],
            [0, 2],
            [4, 2],
            [0, 4],
            [2, 4],
            [4, 4],
          ].map(([x, y]) => (
            <Dest key={`${x}${y}`} x={x} y={y} />
          ))}
          <Arrow from={[2, 2]} to={[4, 0]} />
        </>
      );
      break;
    case 5:
      body = (
        <>
          <Ally x={1} y={2} />
          <Arrow from={[1, 2]} to={[4, 2]} />
          <Arrow from={[1, 2]} to={[1, 0]} />
          <Dest x={4} y={2} />
          <Dest x={0} y={2} />
          <Dest x={1} y={0} />
          <Dest x={1} y={4} />
        </>
      );
      break;
    case 6: {
      const [kx, ky] = ctr(2, 3);
      body = (
        <>
          <g transform={`translate(${kx - 5.4},${ky - 5.6}) scale(0.11)`}>
            <CrownPath />
          </g>
          {[
            [1, 2],
            [2, 2],
            [3, 2],
            [1, 3],
            [3, 3],
            [1, 4],
            [2, 4],
            [3, 4],
          ].map(([x, y]) => (
            <Dest key={`${x}${y}`} x={x} y={y} />
          ))}
          <Ally x={4} y={0} />
          <Arrow from={[4, 0]} to={[3, 2]} />
        </>
      );
      break;
    }
    case 7:
      body = (
        <>
          <Ally x={0} y={3} />
          <Ally x={4} y={1} />
          <Arrow from={[0, 3]} to={[4, 1]} />
          <Arrow from={[4, 1]} to={[0, 3]} />
        </>
      );
      break;
    case 8:
      body = (
        <>
          <Ally x={1} y={2} />
          <Enemy x={2} y={2} />
          <Arrow from={[2, 2]} to={[3, 2]} />
          <Arrow from={[2, 2]} to={[2, 1]} />
          <Arrow from={[2, 2]} to={[2, 3]} />
        </>
      );
      break;
    case 9:
      body = (
        <>
          <Ally x={0} y={2} />
          <Enemy x={3} y={2} />
          <Arrow from={[3, 2]} to={[1, 2]} />
          <Dest x={1} y={2} />
        </>
      );
      break;
    case 10:
      body = (
        <>
          <Ally x={1} y={3} />
          <Enemy x={2} y={2} />
          <Arrow from={[1, 3]} to={[2, 2]} />
          <Arrow from={[2, 2]} to={[1, 3]} />
        </>
      );
      break;
    case 11:
      body = (
        <>
          <Ally x={2} y={2} />
          <Dest x={2} y={1} />
          <Dest x={1} y={2} />
          <Dest x={3} y={2} />
          <Dest x={2} y={3} />
          <Ally x={4} y={4} />
          <Arrow from={[4, 4]} to={[3, 2]} />
        </>
      );
      break;
    case 12:
      body = (
        <>
          <Ally x={1} y={3} />
          <Ally x={2} y={3} />
          <Arrow from={[1, 3]} to={[2, 2]} />
          <Arrow from={[2, 3]} to={[3, 2]} />
          <Dest x={2} y={2} />
          <Dest x={3} y={2} />
        </>
      );
      break;
  }
  return (
    <svg viewBox="-1 -1 52 52" class={cls} aria-hidden="true">
      <Grid />
      {body}
    </svg>
  );
}
