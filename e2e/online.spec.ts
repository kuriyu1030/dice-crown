import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { expectFits, playOneMove, seeded } from './helpers.ts';

/** このプロジェクトの端末設定で、別々の端末に相当するブラウザを作る */
async function device(browser: Browser, info: TestInfo): Promise<BrowserContext> {
  const u = info.project.use;
  return browser.newContext({
    viewport: u.viewport,
    userAgent: u.userAgent,
    deviceScaleFactor: u.deviceScaleFactor,
    isMobile: u.isMobile,
    hasTouch: u.hasTouch,
    baseURL: u.baseURL,
  });
}

const ply = (p: Page) => p.locator('.game').getAttribute('data-ply');
const sideOf = (p: Page) => p.getByTestId('me').getAttribute('data-side');

async function myTurnPage(a: Page, b: Page): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    if (await a.locator('.turn-banner.me').isVisible()) return a;
    if (await b.locator('.turn-banner.me').isVisible()) return b;
    await a.waitForTimeout(100);
  }
  throw new Error('どちらの手番にもならない');
}

async function playMoves(a: Page, b: Page, n: number, rnd: () => number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const p = await myTurnPage(a, b);
    const before = await ply(p);
    await playOneMove(p, rnd);
    await expect.poll(() => ply(a), { timeout: 8000 }).not.toBe(before);
    await expect.poll(async () => (await ply(b)) === (await ply(a)), { timeout: 8000 }).toBe(true);
  }
}

test('招待リンクで2人が対局し、端末の再起動・再戦・退出ができる', async ({ browser }, info) => {
  const ctxA = await device(browser, info);
  const ctxB = await device(browser, info);
  const errors: string[] = [];
  const a = await ctxA.newPage();
  let b = await ctxB.newPage();
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(String(e)));

  // A がルームを作る
  await a.goto('/');
  await a.getByTestId('home-friend').click();
  await a.getByTestId('open-online').click();
  await a.getByTestId('online-name').fill('アオイ');
  await a.getByTestId('room-create').click();
  const code = (await a.getByTestId('room-code').textContent())!.trim();
  expect(code).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
  const url = (await a.getByTestId('invite-url').textContent())!.trim();
  expect(url).toMatch(new RegExp(`/#join=${code}$`));

  // B が招待リンクから参加する
  await b.goto(url);
  await expect(b.getByTestId('room-code-input')).toHaveValue(code);
  await b.getByTestId('online-name').fill('ハル');
  await b.getByTestId('room-join').click();
  await expect(b.getByTestId('room-code')).toHaveText(code);
  await expect(a.getByTestId('seat-opp')).toContainText('ハル');
  // 招待リンクは開いた後にアドレス欄から消える
  expect(b.url()).not.toContain('#join=');

  // 3人目はコードで参加しようとしても満員
  const ctxC = await device(browser, info);
  const c = await ctxC.newPage();
  await c.goto('/');
  await c.getByTestId('home-friend').click();
  await c.getByTestId('open-online').click();
  await c.getByTestId('room-code-input').fill(code.toLowerCase());
  await c.getByTestId('room-join').click();
  await expect(c.getByRole('alert')).toContainText('もう2人そろっています');
  await ctxC.close();

  // 席の秘密は設定と別のキーにだけ保存し、設定や招待リンクには混ぜない
  const stored = await b.evaluate((k) => ({ keys: Object.keys(localStorage), seat: localStorage.getItem(k), settings: localStorage.getItem('dc.settings') }), `dc.seat.${code}`);
  expect(stored.keys).toContain(`dc.seat.${code}`);
  const secret = (JSON.parse(stored.seat!) as { data: { secret: string } }).data.secret;
  expect(secret.length).toBeGreaterThan(16);
  expect(stored.settings ?? '').not.toContain(secret);
  expect(url).not.toContain(secret);

  // 2人が準備OK → 対局開始
  await a.getByTestId('ready').click();
  await expect(b.getByTestId('seat-opp')).toContainText('準備OK');
  await b.getByTestId('ready').click();
  await expect(a.locator('.game')).toHaveAttribute('data-ply', '0');
  await expect(b.locator('.game')).toHaveAttribute('data-ply', '0');
  await expect(a.locator('.clock').first()).toBeVisible();
  // 時計が並んでも、どの幅でも相手の名前と札が切れない
  const size = a.viewportSize()!;
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [568, 320],
    [844, 390],
    [1280, 720],
  ]) {
    await a.setViewportSize({ width, height });
    await expectFits(a, `オンライン ${width}×${height}`);
    const who = await a.getByTestId('foe').locator('.who').evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(who[0], `相手の名前 ${width}×${height}`).toBeLessThanOrEqual(who[1] + 1);
  }
  await a.setViewportSize(size);
  // 先後は2人で逆
  const sideA = await sideOf(a);
  const sideB = await sideOf(b);
  expect(sideA).not.toBe(sideB);

  const rnd = seeded(20261215);
  await playMoves(a, b, 4, rnd);

  // B の端末を再起動したことにする（同じ端末の保存は残る）
  const at = await ply(a);
  await b.close();
  b = await ctxB.newPage();
  b.on('pageerror', (e) => errors.push(String(e)));
  await b.goto('/');
  await b.getByTestId('home-room').click();
  await expect.poll(() => ply(b)).toBe(at);
  await playMoves(a, b, 2, rnd);

  // 通信の応答はキャッシュに残さない
  const cached = await a.evaluate(async () => {
    const urls: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(r.url);
    return urls;
  });
  expect(cached.filter((u) => u.includes('/api/'))).toEqual([]);

  // A が投了 → 両方に結果
  await a.getByRole('button', { name: 'メニュー' }).click();
  await a.getByRole('button', { name: '投了する' }).click();
  await a.getByTestId('sure').click();
  await expect(a.getByRole('dialog', { name: '対局結果' })).toBeVisible();
  await expect(b.getByRole('dialog', { name: '対局結果' })).toBeVisible();
  await expect(b.getByRole('dialog', { name: '対局結果' })).toContainText('投了');

  // 再戦は2人の同意で、先後を入れ替えて始まる
  await a.getByTestId('rematch').click();
  await expect(a.getByTestId('rematch')).toHaveText('再戦を申し込みました');
  await expect(b.getByTestId('rematch')).toHaveText(/再戦に応じる/);
  await b.getByTestId('rematch').click();
  await expect(a.locator('.game')).toHaveAttribute('data-ply', '0');
  await expect(b.locator('.game')).toHaveAttribute('data-ply', '0');
  const sideA2 = await sideOf(a);
  expect(sideA2).not.toBe(sideA);
  // 覚えた技は持ち越さない
  await expect(a.getByTestId('foe').locator('.mini b')).toHaveText(['歩', '直', '斜']);
  await playMoves(a, b, 1, rnd);

  // B がルームを出る（対局中なので投了になり、ルームは閉じる）
  await b.getByRole('button', { name: 'メニュー' }).click();
  await b.getByRole('button', { name: 'ルームを出る' }).click();
  await b.getByTestId('sure').click();
  await expect(b.getByTestId('home-cpu')).toBeVisible();
  await expect(b.getByTestId('home-room')).toHaveCount(0);
  const result = a.getByRole('dialog', { name: '対局結果' });
  await expect(result).toBeVisible();
  await expect(result).toContainText('ハルさんがルームを出ました。');
  await expect(a.getByTestId('rematch')).toBeDisabled();

  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});
