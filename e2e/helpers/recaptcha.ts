import type { BrowserContext } from '@playwright/test';

export async function installRecaptchaMock(context: BrowserContext) {
	await context.route('https://www.google.com/recaptcha/api.js?*', (route) =>
		route.fulfill({
			contentType: 'application/javascript',
			body: `let count = 0; window.grecaptcha = { ready: callback => callback(), execute: async (key, {action}) => 'assertion-' + action.replaceAll('_', '-') + '-' + (++count) };`
		})
	);
}
