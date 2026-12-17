import { chromium, expect, test } from '@playwright/test';
import { playOneMove, seeded } from './helpers.ts';

test('アプリの名前・アイコン・単独表示の設定がある', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const res = await request.get(href!);
  expect(res.status()).toBe(200);
  const man = (await res.json()) as { name: string; short_name: string; display: string; lang: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] };
  expect(man.name).toBe('ダイスクラウン（仮称）');
  expect(man.short_name).toBe('ダイスクラウン');
  expect(man.lang).toBe('ja');
  expect(man.display).toBe('standalone');
  expect(man.start_url).toBe('/');
  expect(man.icons.filter((i) => i.purpose === 'any').map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  expect(man.icons.filter((i) => i.purpose === 'maskable').map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  for (const src of [...man.icons.map((i) => i.src), '/icons/apple-touch-icon.png', '/icons/favicon.svg']) {
    const r = await request.get(src);
    expect(r.status(), src).toBe(200);
    expect(r.headers()['content-type'], src).toMatch(/image\/(png|svg\+xml)/);
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/apple-touch-icon.png');
});

test('Chrome がアプリとしてインストールできると判定する', async ({ browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium' || testInfo.project.name === 'phone-chromium', '判定は Chromium 系で1回だけ行う');
  // シークレット扱いの文脈や簡易ヘッドレスでは判定が働かないため、通常のプロファイルで起動する
  const ctx = await chromium.launchPersistentContext(testInfo.outputPath('profile'), { channel: testInfo.project.use.channel ?? 'chromium' });
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    const cdp = await ctx.newCDPSession(page);
    const errors = async () => ((await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: { errorId: string }[] }).installabilityErrors.map((e) => e.errorId);
    // 判定が働いていることを先に確かめる（マニフェストの無いページは不可と出る）
    await page.route(`${baseURL}/__plain.html`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>x</title><p>x</p>' }));
    await page.goto(`${baseURL}/__plain.html`);
    await expect.poll(errors).toContain('no-manifest');
    await page.goto(`${baseURL}/`);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('一度開けば、通信なしで再起動して遊び方・CPU対戦・同じ端末の対戦ができる', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // 最初の表示はまだ Service Worker の管理外なので、読み直して管理下に入れる
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // 通信の応答・席情報はキャッシュしない
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname);
    return urls;
  });
  expect(cached).toContain('/');
  expect(cached.some((u) => u.startsWith('/assets/worker-'))).toBe(true);
  expect(cached.filter((u) => u.startsWith('/api/'))).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('home-cpu')).toBeVisible();

  // 遊び方
  await page.getByTestId('home-tutorial').click();
  await expect(page.getByTestId('message')).toContainText('敵を取ってみよう');

  // CPU対戦（CPU は Web Worker で考える）
  await page.goto('/');
  await page.getByTestId('home-cpu').click();
  await page.getByRole('radio', { name: '先手（青）' }).click();
  await page.getByTestId('start-cpu').click();
  await expect(page.getByTestId('turn')).toHaveText('あなたの番');
  await playOneMove(page, seeded(3));
  await expect(page.locator('.game')).toHaveAttribute('data-ply', '2', { timeout: 15000 });

  // 同じ端末の対戦
  await page.goto('/');
  await page.getByTestId('home-friend').click();
  await page.getByTestId('start-hotseat').click();
  await expect(page.locator('.game')).toHaveAttribute('data-ply', '0');

  // 招待ルームは通信が必要なことを案内する（端末内の対戦は使える）
  await page.goto('/');
  await page.getByTestId('home-friend').click();
  await page.getByTestId('open-online').click();
  await expect(page.locator('.panel.warn')).toContainText('通信なしで遊べます');
  await expect(page.getByTestId('room-create')).toBeDisabled();
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test('本体を読み込めなかったときは案内を出し、押すと取り直して始められる', async ({ page }) => {
  // 公開の切り替わり中に、JS の代わりに HTML が「1年保存」で返ってきた状態を再現する
  let broken = true;
  await page.route(/\/assets\/index-[^/]+\.js$/, (r) =>
    broken ? r.fulfill({ status: 200, contentType: 'text/html', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, body: '<!doctype html><title>x</title>' }) : r.continue(),
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('読み込めませんでした');
  broken = false;
  await page.getByRole('button', { name: 'もう一度読み込む' }).click();
  await expect(page.getByTestId('home-cpu')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
