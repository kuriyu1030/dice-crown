import { expect, test, type Page } from '@playwright/test';
import { TECHS } from '../src/engine/techs.ts';
import { expectFits, game, playOneMove, playUntilOver, result, seeded, square } from './helpers.ts';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}
async function hotseat(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('home-friend').click();
  await page.getByTestId('start-hotseat').click();
}

test.describe('同じ端末の対戦', () => {
  test('画面の操作だけで決着まで指し、先後を入れ替えてもう一局できる', async ({ page }) => {
    const errors = watchErrors(page);
    await hotseat(page);
    const first = await page.getByTestId('turn').textContent();
    expect(await playUntilOver(page, seeded(20261215))).toBeGreaterThan(4);
    await expectFits(page, '結果');
    await page.getByTestId('rematch').click();
    await expect(result(page)).toBeHidden();
    await expect(game(page)).toHaveAttribute('data-ply', '0');
    expect(await page.getByTestId('turn').textContent()).not.toBe(first);
    // 覚えた技は次の対局に持ち越さない
    await expect(page.locator('.card-name')).toHaveText(['歩', '直', '斜']);
    expect(errors).toEqual([]);
  });

  test('下の札は、いつも今指す人のもの', async ({ page }) => {
    await hotseat(page);
    await expect(page.getByTestId('me')).toHaveAttribute('data-side', '0');
    await playOneMove(page, seeded(5));
    await expect(page.getByTestId('me')).toHaveAttribute('data-side', '1');
    await expect(page.getByTestId('foe')).toHaveAttribute('data-side', '0');
  });

  test('待ったで戻せる。中断しても続きから再開できる', async ({ page }) => {
    await hotseat(page);
    await playOneMove(page, seeded(2));
    await playOneMove(page, seeded(3));
    await expect(game(page)).toHaveAttribute('data-ply', '2');
    await page.getByTestId('undo').click();
    await expect(game(page)).toHaveAttribute('data-ply', '1');
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: /中断してタイトルへ/ }).click();
    await page.reload();
    await page.getByTestId('home-resume').click();
    await expect(game(page)).toHaveAttribute('data-ply', '1');
    await expect(game(page)).toHaveAttribute('data-turn', '1');
  });

  test('投了すると結果に理由が出て、最初から振り返れる', async ({ page }) => {
    await hotseat(page);
    await playOneMove(page, seeded(4));
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: '投了する' }).click();
    await page.getByTestId('sure').click();
    await expect(result(page)).toContainText('投了');
    await page.getByTestId('open-replay').click();
    await expect(page.locator('.replay .chip')).toHaveText('0手 / 1手');
    await page.getByTestId('replay-next').click();
    await expect(page.locator('.replay .chip')).toHaveText('1手 / 1手');
    await expectFits(page, '振り返り');
  });
});

test.describe('CPUとの対戦', () => {
  test('やさしいCPUと決着まで指せて、もう一局では先後が入れ替わる', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.getByTestId('home-cpu').click();
    await page.getByRole('radio', { name: '先手（青）' }).click();
    await page.getByTestId('start-cpu').click();
    await expect(page.getByTestId('turn')).toHaveText('あなたの番');
    await playUntilOver(page, seeded(7));
    await page.getByTestId('rematch').click();
    // 今度は後手なので、先にCPUが1手指す
    await expect(game(page)).toHaveAttribute('data-ply', '1', { timeout: 15000 });
    await expect(page.getByTestId('turn')).toHaveText('あなたの番');
    await expect(page.getByTestId('me')).toHaveAttribute('data-side', '1');
    // 終えた対局は履歴から振り返れる
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: /中断してタイトルへ/ }).click();
    await page.getByRole('button', { name: '対局履歴' }).click();
    await page.locator('.history button').first().click();
    await expect(page.getByRole('heading', { name: '対局を振り返る' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('相手の番でも、盤の大きさと位置は動かない', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('home-cpu').click();
    await page.getByRole('radio', { name: '先手（青）' }).click();
    await page.getByTestId('start-cpu').click();
    const box = () => page.locator('.board').boundingBox();
    const at = await box();
    await page.locator('.cell[data-movable]').first().click();
    expect(await box()).toEqual(at);
    await page.locator('.cell[data-dest]').first().click();
    expect(await box()).toEqual(at);
    await expect(game(page)).toHaveAttribute('data-ply', '2', { timeout: 15000 });
    expect(await box()).toEqual(at);
  });
});

test.describe('操作のしかた', () => {
  test('キーボードだけで1手指せる', async ({ page }) => {
    await hotseat(page);
    await square(page, 'B1').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await expect(square(page, 'B2')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(game(page)).toHaveAttribute('data-ply', '1');
  });

  test('相手の札や石を押すと、届くマスと説明が出る', async ({ page }) => {
    await hotseat(page);
    await page.getByTestId('foe').locator('.mini').nth(1).click();
    await expect(page.getByTestId('message')).toContainText('「直」');
    await expect(page.locator('.cell.reach').first()).toBeAttached();
    await square(page, 'A4').click();
    await expect(page.getByTestId('message')).toContainText('技石');
  });
});

test.describe('設定', () => {
  test('設定は端末に保存され、動きを減らす・確かめるが対局に効く', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '設定' }).click();
    await page.getByRole('checkbox', { name: /動きを減らす/ }).check();
    await page.getByRole('checkbox', { name: /指す前に確かめる/ }).check();
    await page.locator('#se').fill('0');
    await expect(page.getByText('効果音 0%')).toBeVisible();
    await expect(page.getByRole('link', { name: 'ライセンス情報' })).toHaveAttribute('href', '/licenses.txt');
    expect((await page.request.get('/licenses.txt')).status()).toBe(200);
    await page.getByRole('button', { name: '戻る' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/reduce-motion/);
    await page.getByTestId('home-friend').click();
    await page.getByTestId('start-hotseat').click();
    await square(page, 'B1').click();
    await square(page, 'B2').click();
    await expect(game(page)).toHaveAttribute('data-ply', '0');
    await page.getByTestId('confirm').click();
    await expect(game(page)).toHaveAttribute('data-ply', '1');
  });
});

test('前のルールで途中だった対局があっても、知らせて普通に始められる', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('once')) return;
    sessionStorage.setItem('once', '1');
    localStorage.setItem('dc.save', JSON.stringify({ v: 2, data: { mode: 'cpu', matchId: 'x', rules: '2.0.0', events: [{ e: 'deal' }], names: ['a', 'b'] } }));
    localStorage.setItem('dc.history', JSON.stringify({ v: 1, data: [{ matchId: 'h', mode: 'cpu', endedAt: 1, names: ['あなた', 'CPU'], result: { winner: 0, reason: 'king' }, rules: '2.0.0', events: [{ e: 'deal' }], mySide: 0 }] }));
  });
  await page.goto('/');
  await expect(page.locator('.toast')).toContainText('ルールが新しくなった');
  await expect(page.getByTestId('home-resume')).toHaveCount(0);
  await page.getByRole('button', { name: '対局履歴' }).click();
  await expect(page.locator('.history button')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('どの技の石を押しても、説明が案内欄に収まる', async ({ page }) => {
  const seen = new Set<string>();
  for (const [w, h] of [
    [320, 568],
    [360, 640],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    seen.clear();
    for (let i = 0; i < 40 && seen.size < 5; i++) {
      await hotseat(page);
      for (const q of ['A4', 'G4']) {
        const tech = (await square(page, q).getAttribute('aria-label'))!;
        if (seen.has(tech.slice(-2))) continue;
        seen.add(tech.slice(-2));
        await square(page, q).click();
        await expectFits(page, `${w}×${h} ${tech}`);
      }
      await page.evaluate(() => localStorage.removeItem('dc.save'));
    }
    expect(seen.size).toBe(5);
  }
});

test('どの技の短い説明も、札の中で1行に収まる', async ({ page }) => {
  for (const w of [320, 360, 390, 430]) {
    await page.setViewportSize({ width: w, height: 780 });
    await hotseat(page);
    const wrapped = await page.evaluate((shorts) => {
      const e = document.querySelector<HTMLElement>('.card-short')!;
      return shorts.filter((t) => {
        e.textContent = t;
        return e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).fontSize) * 1.6;
      });
    }, Object.values(TECHS).map((t) => t.short));
    expect(wrapped, `幅${w}`).toEqual([]);
  }
});

for (const [w, h] of [
  [320, 568],
  [568, 320],
  [360, 640],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1280, 720],
] as const)
  test(`${w}×${h} の画面で、盤も札も案内も切れずに収まる`, async ({ page }, info) => {
    test.skip(info.project.name === 'iphone-webkit', '大きさの確認は Chromium 系で行う');
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await expectFits(page, 'タイトル');
    await page.getByTestId('home-cpu').click();
    await page.getByTestId('start-cpu').click();
    const rnd = seeded(w * h);
    for (let i = 0; i < 6; i++) {
      await expect(page.locator('.turn-banner.me').or(result(page)).first()).toBeVisible({ timeout: 15000 });
      if (await result(page).isVisible()) break;
      await expectFits(page, `${i}手目の前`);
      await page.locator('.cell[data-movable]').first().click();
      await expectFits(page, `${i}手目の選択中`);
      await page.keyboard.press('Escape');
      await playOneMove(page, rnd);
      await expectFits(page, `${i}手目の後`);
    }
    const board = (await page.locator('.board').boundingBox())!;
    expect(board.width).toBeGreaterThan(Math.min(w, h) * 0.6);
  });
