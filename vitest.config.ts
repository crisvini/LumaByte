import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.ts', 'tests/web/**/*.test.ts', 'tests/web/**/*.test.tsx'],
    clearMocks: true,
  },
});
