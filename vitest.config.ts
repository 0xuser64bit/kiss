import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/{maker,keeper}/test/**/*.test.ts',
      'scripts/test/**/*.test.ts',
      'apps/web/test/**/*.test.ts',
    ],
  },
});
