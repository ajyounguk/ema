import { defineConfig, devices } from '@playwright/test';

// Browser tests (npm run test:e2e). Every test gets its own Ema and database (e2e/fixtures.js), so they run in parallel.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  globalSetup: './e2e/seed.js',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { ...devices['Desktop Chrome'], locale: 'en-GB', actionTimeout: 5_000, trace: 'retain-on-failure' },
});
