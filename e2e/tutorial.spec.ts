import { expect, test, type Page } from '@playwright/test';

const cell = (page: Page, sq: string) => page.locator(`[data-sq="${sq}"]`);

async function solved(page: Page) {
  await expect(page.locator('.lesson-done')).toBeVisible();
}

/** 次の課題へ（最初の3問は自動で進むので、ボタンが残っていれば押す） */
async function advance(page: Page, nextNo: number) {
  const title = page.locator('.lesson-title');
  if (!(await title.textContent())?.startsWith(`${nextNo}/`)) {
    try {
      await page.getByTestId('lesson-next').click({ timeout: 1500 });
    } catch {
      /* すでに自動で進んだ */
    }
  }
  await expect(title).toContainText(`${nextNo}/7`);
}

test('遊び方の7課題を順に解き、最初の60秒以内に「使った技が残った」を体験する', async ({ page }) => {
  await page.goto('/');
  const t0 = Date.now();
  // 初めての人は一覧を挟まず1問目へ
  await page.getByRole('button', { name: /遊び方/ }).click();
  await expect(page.locator('.lesson-title')).toContainText('1/7');

  // 1. ダイスを選んで歩く: 2のダイス → C2 → C4
  await page.getByRole('button', { name: 'ダイス 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'ダイス 2、選択中' })).toBeVisible();
  await cell(page, 'C2').click();
  await cell(page, 'C4').click();
  await page.getByTestId('confirm').click();
  await solved(page);
  await advance(page, 2);

  // 2. 攻撃の射線: 弓兵B2 → B4
  await cell(page, 'B2').click();
  await cell(page, 'B4').click();
  await page.getByTestId('confirm').click();
  await solved(page);
  await advance(page, 3);

  // 3. 反転: 反転ボタン → D3 → E4
  await page.getByRole('button', { name: '反転', exact: true }).click();
  await cell(page, 'D3').click();
  await cell(page, 'E4').click();
  await expect(page.locator('.actionbar .detail').first()).toContainText('3を反転して4で使う');
  await page.getByTestId('confirm').click();
  await solved(page);
  await advance(page, 4);

  // 4. 場札の技: 飛越の札 → C2 → C4
  await page.locator('.tcard[data-tech="4"]').first().click();
  await cell(page, 'C2').click();
  await cell(page, 'C4').click();
  await expect(page.locator('.actionbar .detail').first()).toContainText('飛越を覚える');
  await page.getByTestId('confirm').click();
  await expect(page.locator('.tcard.record[data-tech="4"]')).toBeVisible();
  const elapsed = Date.now() - t0;
  console.log(`「技が残った」までの操作時間（自動操作）: ${elapsed}ms`);
  expect(elapsed).toBeLessThan(60_000);
  await solved(page);
  await advance(page, 5);

  // 5. 記録の飛越を術師で
  await page.locator('.tcard.record[data-tech="4"]').click();
  await cell(page, 'E2').click();
  await cell(page, 'E4').click();
  await page.getByTestId('confirm').click();
  await solved(page);
  await advance(page, 6);

  // 6. 2枠の入れ替え: 跳馬 → C3 → B5 → 1枠目と入れ替える
  await page.locator('.tcard[data-tech="1"]').first().click();
  await cell(page, 'C3').click();
  await cell(page, 'B5').click();
  await expect(page.getByRole('radio', { name: '今回は使うだけ' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /1枠目（飛越）と入れ替える/ }).click();
  await page.getByTestId('confirm').click();
  await solved(page);
  await advance(page, 7);

  // 7. 聖域の封鎖: C2 → C4
  await cell(page, 'C2').click();
  await cell(page, 'C4').click();
  await page.getByTestId('confirm').click();
  await solved(page);
  await page.getByTestId('lesson-next').click();
  await expect(page.getByText('最終問題（対局 #41057 第4ラウンド）')).toBeVisible();

  // 7課題を終えたあとは一覧から入り、最初からやり直せる（個別の復習も一覧から選べる）
  await page.goto('/');
  await page.getByRole('button', { name: /遊び方/ }).click();
  await expect(page.getByTestId('tutorial-start')).toHaveText('もう一度最初から');
  await expect(page.locator('.lesson-list button')).toHaveCount(7);
});

test('#41057 最終問題: 合流で形を作り、後手の応手のあとで王を倒す', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /遊び方/ }).click();
  // 1問目から一覧へ移り、最終問題を選ぶ（途中の課題を飛ばしてもよい）
  await page.getByRole('button', { name: 'メニュー' }).click();
  await page.getByRole('button', { name: '遊び方の一覧へ' }).click();
  await page.getByTestId('final-start').click();
  // 前半: 棋譜どおり合流で E1 の術師を E4 へ
  await page.locator('.tcard[data-tech="11"]').first().click();
  await cell(page, 'E1').click();
  await cell(page, 'E4').click();
  await page.getByTestId('confirm').click();
  await expect(page.getByText(/と応じた。王を倒そう/)).toBeVisible({ timeout: 5000 });
  // 後半: 王を攻撃できる駒を探して倒す（答えは画面の印から探す）
  const actors = page.locator('.cell:has(.mark.actor)');
  const n = await actors.count();
  let done = false;
  for (let i = 0; i < n && !done; i++) {
    await actors.nth(i).click();
    const kill = page.locator('.cell:has(.mark.attack)[aria-label*="後手の王"], .cell:has(.mark.sanct)[aria-label*="後手の王"]');
    if ((await kill.count()) > 0) {
      await kill.first().click();
      // 攻撃と技が同じマスに重なるときは攻撃を選ぶ
      const atk = page.getByRole('radio', { name: /^攻撃|聖域攻撃/ });
      if (await atk.count()) await atk.first().click();
      await expect(page.getByTestId('confirm')).toHaveText('確定して勝利');
      await page.getByTestId('confirm').click();
      done = true;
    } else {
      await page.getByRole('button', { name: /選択を解除|取り消す/ }).first().click();
    }
  }
  expect(done).toBe(true);
  await expect(page.locator('.lesson-done')).toContainText('王を倒した');
});
