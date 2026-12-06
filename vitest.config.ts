import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/**/*.test.ts', 'apps/api/test/*.unit.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['apps/api/test/*.integration.test.ts'],
          testTimeout: 30000,
          hookTimeout: 120000,
        },
      },
    ],
  },
});
