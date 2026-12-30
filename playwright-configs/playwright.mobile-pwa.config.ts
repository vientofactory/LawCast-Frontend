import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.ts';

export default defineConfig({
	...base,
	testMatch: [
		'mobile-pwa.spec.ts',
		'mobile-floating-menu.spec.ts',
		'mobile-reading-ux.spec.ts',
		'detail-reading-ux.spec.ts',
		'mobile-roadmap.spec.ts',
		'mobile-roadmap-layout.spec.ts',
		'notice-return-navigation.spec.ts',
		'navigation-scroll.spec.ts'
	],
	timeout: 60_000,
	retries: 0,
	// The owning Chromium suite runs every responsive case; these projects own engine behavior.
	projects: [
		{
			name: 'firefox-mobile-ux',
			grepInvert: /entire (?:installed-app|mobile-browser) responsive matrix/,
			use: { ...devices['Desktop Firefox'] }
		},
		{
			name: 'webkit-mobile-ux',
			grepInvert: /entire (?:installed-app|mobile-browser) responsive matrix/,
			use: { ...devices['Desktop Safari'] }
		}
	]
});
