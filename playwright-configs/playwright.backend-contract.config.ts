import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import integration from './playwright.config.integration.ts';

const cwd = fileURLToPath(new URL('..', import.meta.url));

// Exercise real SSR/proxy HTTP paths against a deterministic loopback backend.
export default defineConfig({
	...integration,
	use: { ...integration.use, baseURL: 'http://127.0.0.1:4218' },
	webServer: [
		{
			cwd,
			command: 'node e2e/fixtures/consumer-backend.ts',
			url: 'http://127.0.0.1:4327/requests',
			reuseExistingServer: false,
			env: { E2E_BACKEND_CONTRACT: '1' }
		},
		{
			cwd,
			command: 'npm run dev -- --host 127.0.0.1 --port 4218 --strictPort',
			url: 'http://127.0.0.1:4218',
			reuseExistingServer: false,
			timeout: 120_000,
			env: {
				DIFFCHAIN_UI_MOCK: '0',
				API_BASE_URL: 'http://127.0.0.1:4327/api',
				API_SERVICE_URL: '',
				API_SERVICE_TOKEN: ''
			}
		}
	]
});
