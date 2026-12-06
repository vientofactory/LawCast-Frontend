import { defineEnvVars } from '@sveltejs/kit/env';

// Deployment values stay runtime-configurable; launch-only fixtures must survive dev reloads.
export const variables = defineEnvVars({
	PUBLIC_GTM_CONTAINER_ID: { public: true, static: true, schema: (input) => input ?? '' },
	API_BASE_URL: { schema: (input) => input ?? '' },
	API_SERVICE_URL: { schema: (input) => input ?? '' },
	API_SERVICE_TOKEN: { schema: (input) => input ?? '' },
	PUBLIC_CF_UNDER_ATTACK_RELOAD_ENABLED: { public: true, schema: (input) => input ?? '' },
	PUBLIC_DISCORD_SERVER_URL: { public: true, schema: (input) => input ?? '' },
	PUBLIC_DISCORD_SERVER_ID: { public: true, schema: (input) => input ?? '' },
	E2E_NOTIFICATIONS: { static: true, schema: (input) => input ?? '' },
	PUBLIC_SEMANTIC_SEARCH_ENABLED: { public: true, schema: (input) => input ?? '' },
	E2E_FORCE_403: { static: true, schema: (input) => input ?? '' },
	PUBLIC_RECAPTCHA_SITE_KEY: {
		public: true,
		schema: (input) => input ?? '6LfIj0AuAAAAAG4qsFmYDAKSnJ_IgfCmDr89E9eL'
	},
	DIFFCHAIN_UI_MOCK: { static: true, schema: (input) => input ?? '' },
	DIFFCHAIN_UI_MOCK_NSM_DEGRADED: { static: true, schema: (input) => input ?? '' },
	E2E_DISTINCT_CLIENT_IPS: { static: true, schema: (input) => input ?? '' },
	E2E_FORCE_429_PATHS: { static: true, schema: (input) => input ?? '' }
});
