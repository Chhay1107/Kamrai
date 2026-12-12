import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from '../playwright.config';
// Separate flag-off regression run; all HTTP calls are mocked by legacy-pos.spec.ts.
export default defineConfig({ ...base, testDir: '.', testMatch: 'legacy-pos.spec.ts',
  use: { ...base.use, baseURL: 'http://127.0.0.1:5176' },
  webServer: { cwd: fileURLToPath(new URL('..', import.meta.url)), command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5176 --strictPort',
    url: 'http://127.0.0.1:5176', reuseExistingServer: false, timeout: 60_000,
    env: { VITE_ONBOARDING: 'off' } },
});
