import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

const isCI = !!process.env.CI
const baseURL = 'http://localhost:4173'

export default defineConfig({
  testDir: './tests',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: isCI,
  // No retries: a flaky test is a defect to fix, not to hide.
  retries: 0,
  reporter: isCI ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite preview --config e2e/vite.preview.config.ts',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: baseURL,
    // Never reuse a server: it could serve another checkout.
    reuseExistingServer: false,
  },
})
