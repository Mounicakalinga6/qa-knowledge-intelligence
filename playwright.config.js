// @ts-check
import { defineConfig } from '@playwright/test';

// Playwright is used as a test runner only: no test here opens a browser.
export default defineConfig({
  testDir: './tests',
  // One worker: the embedding model is loaded once per worker, and the index
  // files are shared, so parallel workers would only add load time.
  workers: 1,
  fullyParallel: false,
  // The first embedding call loads the model from disk; give it room.
  timeout: 120_000,
  // Rebuilds data/index.json if the sources changed since it was built.
  globalSetup: './tests/global-setup.js',
  reporter: [['list'], ['html', { open: 'never' }]],
});
