import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': new URL('./apps/web/src', import.meta.url).pathname } },
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/{maker,keeper}/test/**/*.test.ts',
      'apps/web/test/**/*.test.ts',
      'scripts/test/**/*.test.ts',
    ],
  },
});
