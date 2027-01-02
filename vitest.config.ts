import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['packages/*/test/**/*.test.ts'], testTimeout: 30_000, maxWorkers: 4, setupFiles: ['packages/core/test/setup.ts'] } });
