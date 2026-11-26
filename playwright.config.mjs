import { defineConfig } from '@playwright/test';

const port = process.env.PLAYWRIGHT_PORT ?? '3031';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server/index.mjs',
    url: `http://127.0.0.1:${port}/api/health`,
    env: { PORT: port, HOST: '127.0.0.1', DEMO_MODE: 'true', DATABASE_URL: '', OPSDESK_DATA_DIR: 'memory://' },
    reuseExistingServer: false,
    timeout: 25_000,
  },
});
