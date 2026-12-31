import { defineConfig, devices } from '@playwright/test';

// Uses the Chrome that is already installed, and a throwaway database (see tests/e2e-server.mjs).
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.e2e.mjs',
  workers: 1, // the tests share one calendar
  reporter: 'list',
  outputDir: 'test-results',
  use: { baseURL: 'http://127.0.0.1:3100', channel: 'chrome' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: 'chrome' } },
  ],
  webServer: { command: 'node tests/e2e-server.mjs', url: 'http://127.0.0.1:3100/api/availability', reuseExistingServer: false },
});
