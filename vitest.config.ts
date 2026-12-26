import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Playwright runs the tests in tests/browser.
  test: { include: ['tests/*.test.ts'] },
});
