import { defineConfig } from '@playwright/test';

const ci = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './e2e',
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure' },
  webServer: [
    ...(ci
      ? [
          {
            command: 'pnpm --filter @quizforge/api start',
            url: 'http://localhost:3000/api/v1/health/ready',
          },
        ]
      : []),
    {
      command: 'pnpm dev --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: !ci,
    },
  ],
});
