import { defineConfig, devices } from '@playwright/test';

/**
 * 招待ルームの画面テスト。ビルドした成果物と Worker を wrangler dev で手元に起動し、
 * 2つのブラウザ（別々の端末に相当）で作成・参加・対局・再起動・再戦・退出を確かめる。外部サービスは使わない。
 *   npx playwright test -c playwright.online.config.ts
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /online\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_ONLINE_URL ?? 'http://127.0.0.1:8787',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_ONLINE_URL
    ? undefined
    : {
        command: 'npx vite build && npx wrangler dev --port 8787 --ip 127.0.0.1',
        url: 'http://127.0.0.1:8787/api/health',
        reuseExistingServer: true,
        timeout: 180_000,
        env: { WRANGLER_SEND_METRICS: 'false' },
      },
  projects: [
    { name: 'online-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'online-webkit', use: { ...devices['iPhone 14'] } },
    // E2E_CHROME=1 のときだけ、端末にインストール済みの Google Chrome でも試す
    ...(process.env.E2E_CHROME ? [{ name: 'online-installed-chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }] : []),
  ],
});
