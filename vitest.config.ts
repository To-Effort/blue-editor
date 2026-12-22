import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/__tests__/*.test.ts'],
    // 个别真实入口用例在完整并行套件里会超过默认 5 秒，单独跑仅 1.4 秒；
    // 放宽到 10 秒，避免机器负载波动造成偶发红测。
    testTimeout: 10000,
  },
});
