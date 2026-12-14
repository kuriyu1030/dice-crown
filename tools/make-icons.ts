/**
 * アプリのアイコンを作る（このリポジトリ独自の図案。外部素材は使わない）。
 *   node tools/make-icons.ts
 * public/icons/ に SVG と PNG（通常・マスク対応・Apple 用）を書き出す。
 * PNG は手元の Playwright（Chromium）で SVG を描画して作る（通信なし）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const OUT = 'public/icons';

const C = {
  bg: '#1b2440',
  bg2: '#2a3762',
  gold: '#e0ad48',
  gold2: '#f3d27e',
  goldDeep: '#9a6a12',
  paper: '#f7f0df',
  paperEdge: '#c9b88f',
  ai: '#255c8c',
  shu: '#c2473a',
  ink: '#22283b',
};

/** 王冠をのせたダイス。目は先手の藍の丸・中央・後手の朱の角 */
function motif(): string {
  return `
  <g>
    <path d="M150 214 L164 112 L214 168 L256 92 L298 168 L348 112 L362 214 Z" fill="${C.gold}" stroke="${C.goldDeep}" stroke-width="10" stroke-linejoin="round"/>
    <path d="M176 196 L186 146 L218 184 L256 128 L294 184 L326 146 L336 196 Z" fill="${C.gold2}" opacity="0.55"/>
    <circle cx="164" cy="104" r="15" fill="${C.gold}" stroke="${C.goldDeep}" stroke-width="8"/>
    <circle cx="256" cy="84" r="17" fill="${C.gold}" stroke="${C.goldDeep}" stroke-width="8"/>
    <circle cx="348" cy="104" r="15" fill="${C.gold}" stroke="${C.goldDeep}" stroke-width="8"/>
    <rect x="140" y="214" width="232" height="232" rx="40" fill="${C.paper}" stroke="${C.paperEdge}" stroke-width="10"/>
    <circle cx="197" cy="271" r="27" fill="${C.ai}"/>
    <circle cx="256" cy="330" r="25" fill="${C.ink}"/>
    <rect x="290" y="364" width="50" height="50" rx="6" fill="${C.shu}"/>
  </g>`;
}

/**
 * kind: any = 角丸の背景（外側は透明）、full = 全面の背景（マスク対応・Apple 用）
 * scale: 図案の大きさ（マスク対応は安全域の内側に収める）
 */
function svg(kind: 'any' | 'full', scale: number): string {
  const bg =
    kind === 'any'
      ? `<rect x="8" y="8" width="496" height="496" rx="104" fill="url(#g)"/>`
      : `<rect x="0" y="0" width="512" height="512" fill="url(#g)"/>`;
  const t = (512 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="g" cx="50%" cy="38%" r="70%">
      <stop offset="0" stop-color="${C.bg2}"/>
      <stop offset="1" stop-color="${C.bg}"/>
    </radialGradient>
  </defs>
  ${bg}
  <g transform="translate(${t} ${t + 6 * scale}) scale(${scale})">${motif()}</g>
</svg>
`;
}

const targets: { file: string; size: number; kind: 'any' | 'full'; scale: number }[] = [
  { file: 'icon-192.png', size: 192, kind: 'any', scale: 0.9 },
  { file: 'icon-512.png', size: 512, kind: 'any', scale: 0.9 },
  // マスク対応: 中心から半径40%の円（安全域）に収める
  { file: 'maskable-192.png', size: 192, kind: 'full', scale: 0.66 },
  { file: 'maskable-512.png', size: 512, kind: 'full', scale: 0.66 },
  // Apple: 透明部分を持たない全面背景（角は端末が丸める）
  { file: 'apple-touch-icon.png', size: 180, kind: 'full', scale: 0.8 },
  { file: 'favicon-32.png', size: 32, kind: 'any', scale: 0.96 },
];

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/favicon.svg`, svg('any', 0.9));
const browser = await chromium.launch();
try {
  for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
    const body = svg(t.kind, t.scale).replace('width="512" height="512"', `width="${t.size}" height="${t.size}"`);
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${body}</body></html>`);
    await page.screenshot({ path: `${OUT}/${t.file}`, omitBackground: t.kind === 'any', clip: { x: 0, y: 0, width: t.size, height: t.size } });
    await page.close();
    console.log(`${OUT}/${t.file}`);
  }
} finally {
  await browser.close();
}
