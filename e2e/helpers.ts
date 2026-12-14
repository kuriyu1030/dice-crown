import { expect, type Page } from '@playwright/test';

/** 盤上の候補（危険表示以外の印）があるマス */
const MARKED = '.cell:has(.mark:not(.danger))';

const DEBUG = !!process.env.E2E_DEBUG;
const log = (...a: unknown[]) => {
  if (DEBUG) console.log(...a);
};

/**
 * 画面の操作だけで1手指す。駒（選べる駒の印）→ 行き先・相手（攻撃を優先）→ 確定。
 * 返り値: 指せたら true。
 */
export async function playOneMove(page: Page, rnd: () => number): Promise<boolean> {
  const confirm = page.getByTestId('confirm');
  for (let attempt = 0; attempt < 6; attempt++) {
    const actors = page.locator('.cell:has(.mark.actor)');
    try {
      await actors.first().waitFor({ state: 'attached', timeout: 5000 });
    } catch {
      return false;
    }
    const n = await actors.count();
    log('試行', attempt, '駒候補', n);
    const first = actors.nth(Math.floor(rnd() * n));
    log(' 駒', await first.getAttribute('data-sq'));
    await first.click();
    for (let step = 0; step < 3; step++) {
      if (await confirm.isVisible()) {
        await confirm.click();
        return true;
      }
      const attack = page.locator('.cell:has(.mark.attack), .cell:has(.mark.sanct)');
      const marked = page.locator(MARKED);
      const na = await attack.count();
      const nm = await marked.count();
      log(' 攻撃印', na, '印', nm, '選択中', await page.locator('.cell.tapped').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.sq)));
      if (na > 0) await attack.nth(Math.floor(rnd() * na)).click();
      else if (nm > 0) await marked.nth(Math.floor(rnd() * nm)).click();
      else {
        log(' 案内', await page.locator('.actionbar .hint').textContent());
        break;
      }
    }
    if (await confirm.isVisible()) {
      await confirm.click();
      return true;
    }
    // 組み合わせが完成しなければ選び直す
    const reset = page.getByRole('button', { name: /選択を解除|取り消す/ });
    if (await reset.first().isVisible()) await reset.first().click();
  }
  return false;
}

export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

/** 結果画面が出るまで、手番のたびに1手指す（相手がCPUなら待つ） */
export async function playUntilOver(page: Page, rnd: () => number, maxMoves = 200): Promise<number> {
  let moves = 0;
  const result = page.getByRole('dialog', { name: '対局結果' });
  while (moves < maxMoves) {
    if (await result.isVisible()) return moves;
    const myTurn = await page.locator('.turn-banner.me').isVisible();
    if (!myTurn) {
      await page.waitForTimeout(150);
      continue;
    }
    const before = await page.locator('.game-head .chip').first().textContent();
    const ok = await playOneMove(page, rnd);
    expect(ok, '指せる手が見つからない').toBe(true);
    moves++;
    // 局面が進むのを待つ（手数表示か手番が変わる）
    await expect
      .poll(async () => (await result.isVisible()) || (await page.locator('.game-head .chip').first().textContent()) !== before, { timeout: 8000 })
      .toBe(true);
  }
  return moves;
}
