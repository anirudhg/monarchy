import { defineConfig, devices } from '@playwright/test';

const PORT = '4173';
const BASE_PATH = '/monarchy/';

/**
 * End-to-end tests run against the production build (`vite preview`), so the
 * CSP and service worker behave exactly as they will on GitHub Pages.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'iphone',
      // iPhone viewport, touch and user agent, rendered with Chromium.
      use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium' },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env['CI'],
  },
});
