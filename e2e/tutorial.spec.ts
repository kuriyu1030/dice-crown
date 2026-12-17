import { expect, test } from '@playwright/test';
import { expectFits, game, square } from './helpers.ts';

test('遊び方: 光っているところを押すだけで最後まで進み、そのまま対局が始まる', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByTestId('home-tutorial').click();
  const msg = page.getByTestId('message');
  const next = async (text: string) => {
    await expect(page.getByTestId('coach-next')).toBeVisible();
    await expect(msg).toContainText(text);
    await expectFits(page, text);
    await page.getByTestId('coach-next').click();
  };
  const move = async (from: string, to: string) => {
    await square(page, from).click();
    await square(page, to).click();
  };

  await expect(msg).toContainText('敵を取ってみよう');
  await expectFits(page, '1つ目');
  // 使えない札や関係のない駒を押しても、進まず壊れない
  await page.locator('.card[data-slot="0"]').click();
  await square(page, 'D1').click();
  await move('C3', 'C5');
  await next('取れました');

  await expect(msg).toContainText('技石を踏もう');
  await move('B3', 'A4');
  await expect(msg).toContainText('手放す技');
  await page.locator('.card[data-slot="1"]').click();
  await expect(page.locator('.card-name')).toHaveText(['歩', '跳', '斜']);
  await next('「跳」があなたの技に');
  await move('A4', 'C5');
  await next('中心');

  await expect(msg).toContainText('次に取られる駒');
  await expect(page.locator('.pc.threat')).toHaveCount(1);
  await square(page, 'D4').click();
  await page.locator('.cell[data-dest]').first().click();
  await next('もう取られません');

  await move('B4', 'E7');
  await next('王を取って勝ち');
  await move('D3', 'D4');
  await next('玉座を守りきって勝ち');

  await expect(page.getByTestId('turn')).toHaveText('あなたの番');
  await expect(game(page)).toHaveAttribute('data-ply', '0');
  // 終えたあとは、タイトルの主役が対局に変わる
  await page.getByRole('button', { name: 'メニュー' }).click();
  await page.getByRole('button', { name: /中断してタイトルへ/ }).click();
  await expect(page.getByTestId('home-tutorial')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('遊び方はいつでもやめられ、ルールの画面からもう一度始められる', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-tutorial').click();
  await page.getByRole('button', { name: '遊び方をやめる' }).click();
  await page.getByRole('button', { name: 'ルール', exact: true }).click();
  await expect(page.getByText('勝ち方は2つ')).toBeVisible();
  await page.getByRole('button', { name: /動かして覚える/ }).click();
  await expect(page.getByTestId('message')).toContainText('敵を取ってみよう');
});
