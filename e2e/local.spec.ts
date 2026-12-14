import { expect, test } from '@playwright/test';
import { playUntilOver, seeded } from './helpers.ts';

test.describe('同じ端末の対戦', () => {
  test('画面の操作だけで決着まで指し、先後を入れ替えて再戦できる', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await page.getByRole('button', { name: /友達と対戦/ }).click();
    await page.getByTestId('start-hotseat').click();
    await expect(page.locator('.turn-banner')).toHaveText('先手の番');
    const firstName = await page.locator('.hand-label .who').textContent();

    const moves = await playUntilOver(page, seeded(20261215));
    expect(moves).toBeGreaterThan(4);
    const result = page.getByRole('dialog', { name: '対局結果' });
    await expect(result).toBeVisible();
    await expect(result.getByText('覚えた技は次の対局に持ち越しません。')).toBeVisible();

    await page.getByTestId('rematch').click();
    await expect(result).toBeHidden();
    await expect(page.locator('.turn-banner')).toHaveText('先手の番');
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・1/8');
    // 再戦では先手が入れ替わる
    const nextName = await page.locator('.hand-label .who').textContent();
    expect(nextName).not.toBe(firstName);
    // 記録は持ち越さない
    await expect(page.locator('.tcard.empty')).toHaveCount(2);
    expect(errors).toEqual([]);
  });

  test('中断してタイトルに戻り、続きから再開できる', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /友達と対戦/ }).click();
    await page.getByTestId('start-hotseat').click();
    // 1手指す
    await page.locator('.cell:has(.mark.actor)').first().click();
    await page.locator('.cell:has(.mark.move)').first().click();
    await page.getByTestId('confirm').click();
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: /中断してタイトルへ/ }).click();
    await page.reload();
    await page.getByRole('button', { name: /続きから/ }).click();
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
    await expect(page.locator('.turn-banner')).toHaveText('後手の番');
  });

  test('投了すると結果に理由が出る', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /友達と対戦/ }).click();
    await page.getByTestId('start-hotseat').click();
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: '投了する' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: '投了する' }).click();
    const result = page.getByRole('dialog', { name: '対局結果' });
    await expect(result).toBeVisible();
    await expect(result.getByText(/投了した/)).toBeVisible();
  });
});

test.describe('CPU対戦', () => {
  test('入門CPUと決着まで指せる（CPUは Web Worker で考える）', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await page.getByRole('button', { name: /CPU対戦/ }).click();
    await page.getByRole('button', { name: '先手（藍）' }).click();
    await page.getByTestId('start-cpu').click();
    await expect(page.locator('.turn-banner')).toHaveText('あなたの番');
    await playUntilOver(page, seeded(7));
    await expect(page.getByRole('dialog', { name: '対局結果' })).toBeVisible();
    await expect(page.getByTestId('rematch')).toHaveText('先後を入れ替えて再戦');
    await page.getByTestId('rematch').click();
    // 再戦では人が後手になるので、まずCPUが指す
    await expect(page.locator('.turn-banner')).toHaveText('あなたの番', { timeout: 15000 });
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
    expect(errors).toEqual([]);
  });
});

test.describe('設定', () => {
  test('設定は端末に保存され、動きを減らす・音量が効く', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '設定' }).click();
    await page.getByRole('checkbox', { name: /動きを減らす/ }).check();
    await expect(page.locator('html')).toHaveClass(/reduce-motion/);
    await page.locator('#se').fill('0');
    await expect(page.getByText('効果音 0%')).toBeVisible();
    // 同梱ライブラリのライセンス全文を開ける
    const license = page.getByRole('link', { name: 'ライセンス情報' });
    await expect(license).toHaveAttribute('href', '/licenses.txt');
    expect((await page.request.get('/licenses.txt')).status()).toBe(200);
    await page.getByRole('button', { name: '戻る' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/reduce-motion/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('dc.settings') ?? 'null') as { v: number; data: { se: number; reduceMotion: boolean } });
    expect(saved.v).toBe(2);
    expect(saved.data.se).toBe(0);
    expect(saved.data.reduceMotion).toBe(true);
    // 動きを減らすと、駒の移動の演出も止まる（対局画面にも反映）
    await page.getByRole('button', { name: /友達と対戦/ }).click();
    await page.getByTestId('start-hotseat').click();
    await expect(page.locator('.game')).toHaveClass(/reduce-motion/);
  });
});
