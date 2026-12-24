import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173';
const useMockBackend = (process.env.DIFFCHAIN_UI_MOCK ?? '1') !== '0';

export default defineConfig({
	testDir: '../e2e',
	testIgnore: [
		'webmcp.spec.ts',
		'og-cloudflare.spec.ts',
		'og-image-proxy.spec.ts',
		// These suites require their dedicated server fixtures and run there without skips.
		'mcp-cleanup.spec.ts',
		'revision-responsive.spec.ts',
		'cloudflare-challenge.spec.ts',
		'ip-forwarding.spec.ts',
		'rate-limit-ssr.spec.ts',
		'status-nsm-degraded.spec.ts',
		'semantic-search*.spec.ts',
		'backend-integration.spec.ts',
		'proxy-encoding.spec.ts',
		'sitemap.spec.ts',
		'floating-prompts.spec.ts',
		'analytics-consent.spec.ts',
		'pwa.spec.ts',
		'web-vitals.spec.ts',
		'api-consumers.spec.ts',
		'async-read-feedback.spec.ts',
		'open-layout.spec.ts',
		'notifications.spec.ts',
		'load-failures.spec.ts'
	],
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: 1,
	reporter: process.env.CI ? 'github' : 'list',
	use: {
		baseURL,
		trace: 'on-first-retry',
		screenshot: 'only-on-failure'
	},
	projects: [
		{
			name: 'chromium',
			grepInvert: /touch screenshot viewport/,
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'chromium-touch',
			grep: /touch screenshot viewport/,
			use: { ...devices['Pixel 7'] }
		}
	],
	webServer: [
		...(useMockBackend
			? [
					{
						cwd: fileURLToPath(new URL('..', import.meta.url)),
						command: 'node e2e/fixtures/consumer-backend.ts',
						url: 'http://127.0.0.1:4327/requests',
						reuseExistingServer: false
					}
				]
			: []),
		{
			command: `npm run dev -- --host 127.0.0.1 --port ${new URL(baseURL).port || '5173'} --strictPort`,
			url: baseURL,
			reuseExistingServer: false,
			timeout: 120_000,
			env: {
				NODE_ENV: 'development',
				// Analytics-enabled flows have their own dedicated regression suites.
				PUBLIC_GTM_CONTAINER_ID: '',
				// Supply reads outside the UI mock without developer URLs or credentials.
				...(useMockBackend
					? {
							PUBLIC_SEMANTIC_SEARCH_ENABLED: '0',
							API_BASE_URL: 'http://127.0.0.1:4327/api',
							API_SERVICE_URL: '',
							API_SERVICE_TOKEN: '',
							BACKEND_VERSION: 'fixture'
						}
					: {}),
				// Default to mock mode so e2e tests never hit the real backend.
				// Set DIFFCHAIN_UI_MOCK=0 to disable (see playwright.config.integration.ts).
				DIFFCHAIN_UI_MOCK: process.env.DIFFCHAIN_UI_MOCK ?? '1'
			}
		}
	]
});
