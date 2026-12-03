import { defineConfig } from '@playwright/test';

// Browser check of the real app (task 9.3). Uses the installed Microsoft Edge, so no browser download is needed.
// It calls the real LLM configured in .env once per run, with MADE-UP text only.
export default defineConfig({
  testDir: 'e2e-browser',
  timeout: 180_000,
  expect: { timeout: 90_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    channel: 'msedge',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
