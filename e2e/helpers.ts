import { expect, type Page } from '@playwright/test';

export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

export const game = (page: Page) => page.locator('.game');
export const square = (page: Page, q: string) => page.locator(`.cell[data-sq="${q}"]`);
export const result = (page: Page) => page.getByRole('dialog', { name: '対局結果' });
const count = (page: Page) => game(page).getAttribute('data-ply');

/** 行き先を押したあとに聞かれること（どの技で・どれと入れ替える・確かめる）に答える */
export async function answer(page: Page, rnd: () => number, before: string | null): Promise<void> {
  for (let i = 0; i < 4 && (await count(page)) === before; i++) {
    const sure = page.getByTestId('confirm');
    const ask = page.locator('.card.ask');
    if (await sure.isVisible()) await sure.click();
    else if (await ask.count()) await ask.nth(Math.floor(rnd() * (await ask.count()))).click();
    else break;
  }
}

/** 画面の操作だけで1手指す。駒 → 行き先（取れる敵を優先）→ 聞かれたら答える */
export async function playOneMove(page: Page, rnd: () => number): Promise<void> {
  const before = await count(page);
  const movable = page.locator('.cell[data-movable]');
  await movable.first().waitFor({ state: 'attached', timeout: 8000 });
  const n = await movable.count();
  await movable.nth(Math.floor(rnd() * n)).click();
  const capture = page.locator('.cell[data-dest="capture"]');
  const any = page.locator('.cell[data-dest]');
  await any.first().waitFor({ state: 'attached', timeout: 4000 });
  const pool = (await capture.count()) ? capture : any;
  await pool.nth(Math.floor(rnd() * (await pool.count()))).click();
  await answer(page, rnd, before);
  await expect.poll(() => count(page), { timeout: 8000 }).not.toBe(before);
}

/** 結果が出るまで、手番のたびに1手指す（相手がCPUなら待つ） */
export async function playUntilOver(page: Page, rnd: () => number, max = 120): Promise<number> {
  for (let moves = 0; moves < max; ) {
    if (await result(page).isVisible()) return moves;
    if (!(await page.locator('.turn-banner.me').isVisible())) {
      await page.waitForTimeout(120);
      continue;
    }
    await playOneMove(page, rnd);
    moves++;
  }
  await expect(result(page)).toBeVisible();
  return max;
}

/** 画面からはみ出しや切れがないことを確かめる */
export async function expectFits(page: Page, where: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth) out.push(`横に${root.scrollWidth - innerWidth}pxはみ出し`);
    const g = document.querySelector('.game');
    if (g && g.scrollHeight > g.clientHeight + 1) out.push(`縦に${g.scrollHeight - g.clientHeight}pxはみ出し`);
    for (const e of document.querySelectorAll('.message,.card-short,.btn,.final,.result,.pbar,.card,.mini-hand'))
      if (e.scrollWidth > e.clientWidth + 1 || (e.matches('.message') && e.scrollHeight > e.clientHeight + 1)) out.push(`切れ: ${e.className} ${e.textContent}`);
    return out;
  });
  expect(bad, where).toEqual([]);
}
