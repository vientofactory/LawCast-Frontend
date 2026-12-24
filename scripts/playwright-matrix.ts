export const playwrightSuites = [
	{
		id: 'default',
		config: 'playwright.config.ts',
		env: { PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:4216' }
	},
	{
		id: 'templates',
		config: 'playwright.templates.config.ts',
		env: { PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:4219' }
	},
	{ id: 'analytics', config: 'playwright.analytics.config.ts' },
	{
		id: 'cloudflare-challenge',
		config: 'playwright.cloudflare-challenge.config.ts',
		env: { E2E_CF_CHALLENGE: '1' }
	},
	{ id: 'consumers', config: 'playwright.consumers.config.ts' },
	{
		id: 'dark-mode',
		config: 'playwright.dark-mode.config.ts',
		env: { PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:4217' }
	},
	{ id: 'framework-cloudflare', config: 'playwright.framework-cloudflare.config.ts' },
	{
		id: 'og-cloudflare',
		config: 'playwright.og-cloudflare.config.ts',
		env: { DIFFCHAIN_UI_MOCK: '0', OG_PAGES_DEV: '0' }
	},
	{
		id: 'og-pages',
		config: 'playwright.og-cloudflare.config.ts',
		env: { DIFFCHAIN_UI_MOCK: '0', OG_PAGES_DEV: '1' }
	},
	{ id: 'hard-reload', config: 'playwright.hard-reload.config.ts' },
	{ id: 'ip-forwarding', config: 'playwright.ip-forwarding.config.ts', env: { E2E_IP_ECHO: '1' } },
	{ id: 'legal-notices', config: 'playwright.legal-notices.config.ts' },
	{ id: 'load-failures', config: 'playwright.load-failures.config.ts' },
	{
		id: 'mobile-pwa',
		config: 'playwright.mobile-pwa.config.ts',
		env: { PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:5290' }
	},
	{ id: 'notifications', config: 'playwright.notifications.config.ts' },
	{
		id: 'nsm-degraded',
		config: 'playwright.nsm-degraded.config.ts',
		env: { E2E_NSM_DEGRADED: '1' }
	},
	{ id: 'open-layout', config: 'playwright.open-layout.config.ts' },
	{ id: 'pwa-node', config: 'playwright.pwa.config.ts', env: { PWA_CLOUDFLARE: '0' } },
	{ id: 'pwa-cloudflare', config: 'playwright.pwa.config.ts', env: { PWA_CLOUDFLARE: '1' } },
	{ id: 'rate-limit', config: 'playwright.rate-limit.config.ts', env: { E2E_RATE_LIMIT_SIM: '1' } },
	{ id: 'screenshot-modal', config: 'playwright.screenshot-modal.config.ts' },
	{
		id: 'semantic-search',
		config: 'playwright.semantic-search.config.ts',
		env: { E2E_SEMANTIC_SEARCH: '1' }
	},
	{ id: 'sitemap', config: 'playwright.sitemap.config.ts' },
	{ id: 'sitemap-cloudflare', config: 'playwright.sitemap-cloudflare.config.ts' },
	{ id: 'theme-states', config: 'playwright.theme-states.config.ts' },
	{ id: 'web-vitals', config: 'playwright.web-vitals.config.ts' },
	{
		id: 'webmcp-keyword',
		config: 'playwright.webmcp.config.ts',
		env: { E2E_WEBMCP_SEMANTIC: '0' }
	},
	{
		id: 'webmcp-semantic',
		config: 'playwright.webmcp.config.ts',
		env: { E2E_WEBMCP_SEMANTIC: '1' }
	},
	{
		id: 'backend-contract',
		config: 'playwright.backend-contract.config.ts',
		env: { DIFFCHAIN_UI_MOCK: '0', E2E_BACKEND_CONTRACT: '1' }
	},
	{ id: 'integration', config: 'playwright.config.integration.ts', env: { DIFFCHAIN_UI_MOCK: '0' } }
] satisfies { id: string; config: string; env?: Record<string, string> }[];

export function suiteEnvironment(
	suite: (typeof playwrightSuites)[number],
	inherited: NodeJS.ProcessEnv
): NodeJS.ProcessEnv {
	const env = { ...inherited };
	if (suite.id !== 'integration') {
		delete env.API_SERVICE_URL;
		delete env.API_SERVICE_TOKEN;
	}
	for (const name of Object.keys(env)) {
		if (
			name.startsWith('E2E_') ||
			[
				'PLAYWRIGHT_BASE_URL',
				'WEB_VITALS_BASE_URL',
				'THEME_REPORT_PATH',
				'PWA_CLOUDFLARE'
			].includes(name)
		)
			delete env[name];
	}
	return { ...env, DIFFCHAIN_UI_MOCK: '1', ...suite.env };
}

/** Keep CI partitions derived from the same complete local-suite inventory. */
export function ciPlaywrightMatrix() {
	return {
		include: playwrightSuites.flatMap(({ id }) =>
			id === 'integration'
				? []
				: id === 'default'
					? [
							{ id: 'default-1-of-2', suite: id, shard: '1/2' },
							{ id: 'default-2-of-2', suite: id, shard: '2/2' }
						]
					: [{ id, suite: id, shard: '' }]
		)
	};
}
