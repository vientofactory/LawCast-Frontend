import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
const pagesDev = process.env.OG_PAGES_DEV === '1';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
	DIFFCHAIN_UI_MOCK: '0',
	API_SERVICE_URL: '',
	API_SERVICE_TOKEN: '',
	API_BASE_URL: 'http://127.0.0.1:4333/api',
	PUBLIC_GTM_CONTAINER_ID: ''
};
export default defineConfig({
	testDir: '../e2e',
	testMatch: pagesDev
		? ['og-image-proxy.spec.ts']
		: ['og-cloudflare.spec.ts', 'og-image-proxy.spec.ts'],
	workers: 1,
	retries: 0,
	use: { baseURL: 'http://127.0.0.1:4193' },
	webServer: [
		{
			cwd,
			command: 'node e2e/fixtures/og-backend.ts',
			url: 'http://127.0.0.1:4333/stats',
			reuseExistingServer: false
		},
		{
			cwd,
			command:
				'npm run build && ' +
				(pagesDev
					? 'npx --no-install wrangler pages dev .svelte-kit/cloudflare --ip 127.0.0.1 --port 4193 --inspector-port 9243 --binding API_BASE_URL=http://127.0.0.1:4333/api --binding DIFFCHAIN_UI_MOCK=0 --binding API_SERVICE_URL= --binding API_SERVICE_TOKEN='
					: 'node e2e/fixtures/og-workerd.ts'),
			url: 'http://127.0.0.1:4193/og/lawcast-blueprint.png',
			reuseExistingServer: false,
			timeout: 180000,
			env
		}
	]
});
