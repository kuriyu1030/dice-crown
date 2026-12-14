import { defineConfig, devices } from '@playwright/test';

/**
 * 画面の通しテスト。ビルドした成果物をローカルで配信して確かめる（外部サービスは使わない）。
 * 通信対戦のテストは e2e/online.spec.ts（wrangler dev を別に起動）。
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:4173',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npx vite build && npx vite preview --port 4173 --strictPort',
        url: 'http://localhost:4173',
        reuseExistingServer: true,
        timeout: 120_000,
      },
  projects: [
    { name: 'phone-chromium', use: { ...devices['Pixel 7'] }, testIgnore: /online/ },
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] }, testIgnore: /online/ },
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } }, testIgnore: /online/ },
    // E2E_CHROME=1 のときだけ、端末にインストール済みの Google Chrome でも試す（Chrome が無い環境では付けない）
    ...(process.env.E2E_CHROME
      ? [{ name: 'installed-chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1280, height: 720 } }, testIgnore: /online/ }]
      : []),
  ],
});
