import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/shared/tests/**/*.test.ts', 'apps/server/test/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
