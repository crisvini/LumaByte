import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 15000,
    include: [
      'tests/ghoul-mk2-protocol.test.ts',
      'tests/unit/**/*.test.ts',
      'tests/web/**/*.test.ts',
      'tests/web/**/*.test.tsx',
    ],
    clearMocks: true,
  },
});
