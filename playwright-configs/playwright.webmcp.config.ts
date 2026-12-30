import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const semanticEnabled = process.env.E2E_WEBMCP_SEMANTIC === '1';
const baseURL = 'http://127.0.0.1:4234';

/** Contract-double integration, not native WebMCP certification. */
export default defineConfig({
	testDir: '../e2e',
	testMatch: 'webmcp.spec.ts',
	outputDir: fileURLToPath(
		new URL(
			semanticEnabled ? '../test-results/webmcp-semantic' : '../test-results/webmcp-keyword',
			import.meta.url
		)
	),
	fullyParallel: false,
	forbidOnly: true,
	retries: 0,
	workers: 1,
	reporter: 'list',
	use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
	projects: [
		{
			name: semanticEnabled ? 'semantic-contract' : 'keyword-contract',
			use: { ...devices['Desktop Chrome'] }
		}
	],
	webServer: [
		{
			cwd: fileURLToPath(new URL('..', import.meta.url)),
			command: 'node e2e/fixtures/consumer-backend.ts',
			url: 'http://127.0.0.1:4327/requests',
			reuseExistingServer: false
		},
		{
			cwd: fileURLToPath(new URL('..', import.meta.url)),
			command: 'npm run dev -- --host 127.0.0.1 --port 4234 --strictPort',
			url: baseURL,
			reuseExistingServer: false,
			timeout: 120000,
			env: {
				SVELTE_ADAPTER: 'node',
				DIFFCHAIN_UI_MOCK: '1',
				PUBLIC_GTM_CONTAINER_ID: '',
				PUBLIC_SEMANTIC_SEARCH_ENABLED: semanticEnabled ? '1' : '0',
				API_BASE_URL: 'http://127.0.0.1:4327/api',
				API_SERVICE_URL: '',
				API_SERVICE_TOKEN: '',
				BACKEND_VERSION: 'fixture'
			}
		}
	]
});
