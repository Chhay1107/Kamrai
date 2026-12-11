import { defineConfig } from '@playwright/test';

// Onboarding end-to-end test: the real UI in a phone-sized Chrome, with a mocked Telegram WebApp object and a mocked
// Supabase backend (see e2e/mock.ts). Uses the Chrome installed on this machine (no browser download).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5175',
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5175 --strictPort',
    url: 'http://127.0.0.1:5175',
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      VITE_ONBOARDING: 'on',
      VITE_SUPABASE_URL: 'http://mock.supabase.test',
      VITE_SUPABASE_ANON_KEY: 'mock-anon-key',
      VITE_TELEGRAM_BOT_USERNAME: 'kamrai_test_bot',
    },
  },
});
