/**
 * 新しい版の適用: 対局中は切り替えず、タイトルに戻ったときに案内し、押すと更新する。中断した対局は更新後も続けられる。
 * 版Aと版B（内容は同じで版だけ違う）を別々に作り、このテストの中の小さな配信サーバーで切り替える。
 */
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { playOneMove, seeded } from './helpers.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function serve(rootRef: { dir: string }, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(rootRef.dir, path);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(rootRef.dir, 'index.html');
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(readFileSync(file));
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}

test('新しい版は対局中には切り替えず、タイトルで案内して更新する（中断した対局は続けられる）', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', '版の切り替えは1つの端末設定で確かめる（ビルドを2回行うため）');
  const base = mkdtempSync(join(tmpdir(), 'dc-update-'));
  const dirA = join(base, 'a');
  const dirB = join(base, 'b');
  const vite = join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [vite, 'build', '--outDir', dirA, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, DC_BUILD_TAG: 'a' } });
  execFileSync(process.execPath, [vite, 'build', '--outDir', dirB, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, DC_BUILD_TAG: 'b' } });
  const versionA = (JSON.parse(readFileSync(join(dirA, 'version.json'), 'utf8')) as { version: string }).version;
  const versionB = (JSON.parse(readFileSync(join(dirB, 'version.json'), 'utf8')) as { version: string }).version;
  expect(versionA).not.toBe(versionB);

  const root = { dir: dirA };
  const port = 4190;
  const server = await serve(root, port);
  const url = `http://127.0.0.1:${port}/`;
  const swVersion = () =>
    page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const ch = new MessageChannel();
          ch.port1.onmessage = (e) => resolve((e.data as { version: string }).version);
          navigator.serviceWorker.controller!.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
        }),
    );
  try {
    await page.goto(url);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    expect(await swVersion()).toBe(versionA);

    // 対局を始めて1手指す
    await page.getByRole('button', { name: /友達と対戦/ }).click();
    await page.getByTestId('start-hotseat').click();
    expect(await playOneMove(page, seeded(11))).toBe(true);
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 1;
    });

    // 配信を版Bに替え、更新を確認させる
    root.dir = dirB;
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg!.update();
    });
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), { timeout: 15000 }).toBe(true);
    // 対局中は切り替わらない（読み直しもしない）
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __mark?: number }).__mark)).toBe(1);
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
    expect(await swVersion()).toBe(versionA);
    await expect(page.getByText('新しい版があります。')).toHaveCount(0);

    // タイトルに戻ると案内が出て、押すと更新される
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('button', { name: /中断してタイトルへ/ }).click();
    await expect(page.getByText('新しい版があります。')).toBeVisible();
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: '更新して再読み込み' }).click();
    await reloaded;
    expect(await page.evaluate(() => (window as unknown as { __mark?: number }).__mark)).toBeUndefined();
    await expect.poll(() => swVersion(), { timeout: 15000 }).toBe(versionB);

    // 中断した対局は新しい版でも続けられる
    await page.getByRole('button', { name: /続きから/ }).click();
    await expect(page.locator('.game-head .chip').first()).toHaveText('R1・2/8');
  } finally {
    server.close();
  }
});
