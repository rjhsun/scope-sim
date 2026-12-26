import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:4193';

/** `pnpm test:browser` builds the page first, so the tests always see the current one. */
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  // Every page runs a simulation, so more at once would slow each other down.
  workers: 4,
  // WebKit paints slowly on Windows.
  timeout: 60_000,
  use: { baseURL: origin, trace: 'retain-on-failure' },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4193 --strictPort',
    url: `${origin}/scope-sim/`,
    reuseExistingServer: true,
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 650 } } },
    { name: 'ipad-webkit', use: devices['iPad (gen 7) landscape'] },
  ],
});
