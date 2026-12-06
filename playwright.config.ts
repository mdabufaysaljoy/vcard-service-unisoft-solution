import { defineConfig } from '@playwright/test';
const env = {
  NODE_ENV: 'test',
  VCARD_ISOLATED_WEB: '1',
  UPLOAD_DIR: process.env.VCARD_E2E_UPLOAD_DIR ?? '/tmp/vcard-e2e-unused',
  MONGODB_URI:
    process.env.VCARD_E2E_DB_URI ??
    'mongodb://127.0.0.1:1/vcard_e2e_disposable',
  APP_NAME: 'Digital cards',
  PUBLIC_BASE_URL: 'http://127.0.0.1:3100',
  INTERNAL_API_URL: 'http://127.0.0.1:4100',
  API_PORT: '4100',
  LOG_LEVEL: 'silent',
  DOMAIN_ROUTING_ADDRESSES:
    process.env.VCARD_E2E_CASE === 'management' ? '8.8.8.8' : '',
  TRACKING_GTM_ALLOWED: 'true', // Disposable local-mock tracking scenario only.
  NEXT_TELEMETRY_DISABLED: '1',
};
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: env.PUBLIC_BASE_URL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: [
    {
      command:
        process.env.VCARD_E2E_CASE === 'management'
          ? 'npx tsx scripts/test-management-api.ts'
          : 'npm start -w @vcard/api',
      url: `${env.INTERNAL_API_URL}/api/v1/${process.env.VCARD_E2E_UNAVAILABLE === '1' ? 'health' : 'ready'}`,
      env,
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -w @vcard/web -- --port 3100',
      url: `${env.PUBLIC_BASE_URL}/login`,
      env,
      reuseExistingServer: false,
    },
  ],
  projects: [
    {
      name: 'chromium',
      testIgnore: '**/unavailable.spec.ts',
      use: { browserName: 'chromium' },
    },
    {
      name: 'firefox',
      testIgnore: '**/unavailable.spec.ts',
      use: { browserName: 'firefox' },
    },
    {
      name: 'webkit',
      testIgnore: '**/unavailable.spec.ts',
      use: { browserName: 'webkit' },
    },
    {
      name: 'unavailable',
      testMatch: '**/unavailable.spec.ts',
      use: { browserName: 'chromium' },
    },
  ],
});
