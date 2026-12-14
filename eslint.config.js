import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.wrangler/**',
      'sim-out/**',
      'test-results/**',
      'playwright-report/**',
      'coverage/**',
      'for_inherit/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, ...globals.serviceworker },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-constant-condition': ['error', { checkLoops: false }],
    },
  },
  {
    // ビルド時に埋め込む定数（tools/vite-sw-plugin.ts）
    files: ['src/sw/sw.js'],
    languageOptions: { globals: { __VERSION__: 'readonly', __PRECACHE__: 'readonly' } },
  },
);
