import { defineConfig } from 'vite';

export default defineConfig({
  base: '/scope-sim/',
  build: { modulePreload: { polyfill: false } },
});
