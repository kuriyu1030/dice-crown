/** 自作の図案（駒・王冠・技石・技の動きの図）。外部素材は使わない。 */
import type { JSX } from 'preact';
import { SLASH, TECHS, isKing, sideOf, type PieceId, type Side, type TechId } from '../../engine/index.ts';

const BLUE = '#255c8c';
const BLUE_DEEP = '#143a5c';
const RED = '#c2473a';
const RED_DEEP = '#84281f';
const IVORY = '#fbf6ea';
const GOLD = '#f0c35a';
const GOLD_DEEP = '#a8741a';

/** 100×100 の中に王冠 */
function Crown({ fill = GOLD, stroke = GOLD_DEEP }: { fill?: string; stroke?: string }) {
  return (
    <g fill={fill} stroke={stroke} stroke-width="2.6" stroke-linejoin="round">
      <path d="M26 66 L21 34 L38 47 L50 24 L62 47 L79 34 L74 66 Z" />
      <rect x="26" y="69" width="48" height="8.5" rx="2.5" />
      <circle cx="21" cy="32" r="4.6" />
      <circle cx="50" cy="22" r="4.6" />
      <circle cx="79" cy="32" r="4.6" />
    </g>
  );
}

export function CrownIcon(props: JSX.SVGAttributes<SVGSVGElement>) {
  return (
    <svg viewBox="12 12 76 72" aria-hidden="true" {...props}>
      <Crown />
    </svg>
  );
}

/** 駒。先手は青い丸、後手は朱の角。王は冠、兵は人形（ひとがた） */
export function PieceArt({ side, king }: { side: Side; king: boolean }) {
  const [c, deep] = side === 0 ? [BLUE, BLUE_DEEP] : [RED, RED_DEEP];
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {side === 0 ? (
        <>
          <circle cx="50" cy="54" r="44" fill={deep} />
          <circle cx="50" cy="47" r="44" fill={c} />
          <circle cx="50" cy="47" r="37" fill="none" stroke={king ? GOLD : 'rgba(255,255,255,.45)'} stroke-width={king ? 3.4 : 2} />
        </>
      ) : (
        <>
          <rect x="7" y="12" width="86" height="86" rx="16" fill={deep} />
          <rect x="7" y="5" width="86" height="86" rx="16" fill={c} />
          <rect x="14.5" y="12.5" width="71" height="71" rx="10" fill="none" stroke={king ? GOLD : 'rgba(255,255,255,.45)'} stroke-width={king ? 3.4 : 2} />
        </>
      )}
      {king ? (
        <g transform="translate(11 9) scale(.78)">
          <Crown />
        </g>
      ) : (
        <g transform="translate(0 -2)" fill={IVORY}>
          <circle cx="50" cy="33" r="11.5" />
          <path d="M40 47 H60 L67 66 H33 Z" />
          <rect x="29" y="68" width="42" height="7.5" rx="3" />
        </g>
      )}
    </svg>
  );
}
export function Piece({ id }: { id: PieceId }) {
  return <PieceArt side={sideOf(id)} king={isKing(id)} />;
}

/** 技石（藍の八角に金の縁） */
export function StoneArt({ tech }: { tech: TechId }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" class="stone-art">
      <path d="M33 13 H67 L91 37 V69 L67 93 H33 L9 69 V37 Z" fill="#0e1630" opacity=".55" />
      <path d="M33 7 H67 L91 31 V63 L67 87 H33 L9 63 V31 Z" fill="#24325c" stroke={GOLD} stroke-width="4.5" stroke-linejoin="round" />
      <text x="50" y="49" text-anchor="middle" dominant-baseline="central" font-size="47" font-weight="700" fill={GOLD} class="mark-char">
        {TECHS[tech].mark}
      </text>
    </svg>
  );
}

/** 中央の玉座 */
export function ThroneArt() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <rect x="6" y="6" width="88" height="88" rx="8" fill="none" stroke="#9a6a12" stroke-width="3" />
      <path d="M6 26 L26 6 M74 6 L94 26 M94 74 L74 94 M26 94 L6 74" stroke="#9a6a12" stroke-width="3" />
      <g transform="translate(17 17) scale(.66)" opacity=".9">
        <Crown fill="#d09a35" stroke="#8a5f12" />
      </g>
    </svg>
  );
}

// ───────── 技の動きの図 ─────────

type XY = readonly [number, number];
const RING: XY[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
const line = (dirs: readonly XY[], n: number): XY[] => dirs.flatMap(([x, y]) => Array.from({ length: n }, (_, i) => [x * (i + 1), y * (i + 1)] as XY));
const ORTHO: XY[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const DIAGONAL: XY[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

interface Shape {
  /** 図の一辺のマス数 */
  n: 5 | 7;
  /** 駒の位置（図の中心から） */
  from: XY;
  /** 動けるマス */
  to: XY[];
  /** 動かずに取れるマス */
  shoot?: XY[];
  /** 味方 */
  ally?: XY;
}
const SHAPES: Readonly<Record<TechId, Shape>> = {
  1: { n: 5, from: [0, 0], to: RING },
  2: { n: 5, from: [0, 0], to: line(ORTHO, 2) },
  3: { n: 5, from: [0, 0], to: line(DIAGONAL, 2) },
  4: {
    n: 5,
    from: [0, 0],
    to: [
      [-1, -2],
      [1, -2],
      [2, -1],
      [2, 1],
      [1, 2],
      [-1, 2],
      [-2, 1],
      [-2, -1],
    ],
  },
  5: { n: 7, from: [0, 0], to: line(ORTHO, 3) },
  6: { n: 7, from: [0, 0], to: line(DIAGONAL, 3) },
  7: { n: 5, from: [0, 0], to: RING, shoot: RING.map(([x, y]) => [x * 2, y * 2] as XY) },
  8: { n: 7, from: [-2, 2], to: RING.map(([x, y]) => [x + 1, y - 1] as XY), ally: [1, -1] },
};

/** 技の動きを小さな盤で示す。中心の丸が動かす駒、塗ったマスが行き先、丸印が射るマス */
export function MoveDiagram({ tech }: { tech: TechId }) {
  const { n, from, to, shoot, ally } = SHAPES[tech];
  const u = 70 / n;
  const mid = (n - 1) / 2;
  const at = ([x, y]: XY) => [(x + mid) * u, (y + mid) * u] as const;
  const cells = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) cells.push(<rect key={`${x}.${y}`} x={x * u + 0.6} y={y * u + 0.6} width={u - 1.2} height={u - 1.2} rx={u * 0.14} class="dg-cell" />);
  const disc = (p: XY, cls: string) => {
    const [x, y] = at(p);
    return <circle cx={x + u / 2} cy={y + u / 2} r={u * 0.36} class={cls} />;
  };
  return (
    <svg viewBox="0 0 70 70" aria-hidden="true" class="diagram">
      {cells}
      {to.map((p) => {
        const [x, y] = at(p);
        return <rect key={`t${p}`} x={x + 0.6} y={y + 0.6} width={u - 1.2} height={u - 1.2} rx={u * 0.14} class="dg-to" />;
      })}
      {shoot?.map((p) => {
        const [x, y] = at(p);
        return (
          <g key={`s${p}`} class="dg-shoot">
            <circle cx={x + u / 2} cy={y + u / 2} r={u * 0.32} />
            <circle cx={x + u / 2} cy={y + u / 2} r={u * 0.08} />
          </g>
        );
      })}
      {tech === SLASH &&
        DIAGONAL.map(([x, y]) => {
          const px = 35 + x * 33;
          const py = 35 + y * 33;
          return <path key={`a${x}${y}`} d={`M${px - x * 6} ${py} H${px} V${py - y * 6}`} class="dg-more" />;
        })}
      {ally && disc(ally, 'dg-ally')}
      {disc(from, 'dg-me')}
    </svg>
  );
}
