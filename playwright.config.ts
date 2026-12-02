import { defineConfig, devices } from '@playwright/test'

// Tests the production build with an in-memory database. Set BASE_URL to test a deployed site instead.
const baseURL = process.env.BASE_URL ?? 'http://localhost:4173'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: 'node server/index.ts',
    env: { NODE_ENV: 'production', MEMORY_DB: '1', PORT: '4173' },
    url: 'http://localhost:4173/healthz',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
