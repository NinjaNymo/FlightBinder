import { defineConfig } from '@playwright/test'

// Each test starts its own server, so no shared web server is configured here.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // On GitHub, failures are also listed on the run's page.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { browserName: 'chromium' },
})
