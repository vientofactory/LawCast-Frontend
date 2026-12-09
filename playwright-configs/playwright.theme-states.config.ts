import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.open-layout.config.ts';

const desktopCases =
	/theme palette frames and interactive contrast|loading palette stays synchronized|cross-page content surface hierarchy|History scroll access|after expanding context with motion|preserves a newer focus/;
const mobileCases =
	/(?:theme palette frames and interactive contrast|cross-page content surface hierarchy).*390px|loading palette stays synchronized|mobile touch theme|History scroll access.*(?:390x844|844x390|320x568|768x900)|after expanding context with motion at 390px/;

export default defineConfig({
	...base,
	testMatch: ['open-layout.spec.ts', 'revision-workspace.spec.ts'],
	// Network-hold fixtures must not be bypassed by an active service worker.
	use: { ...base.use, serviceWorkers: 'block' },
	reporter: [
		['list'],
		[
			'json',
			{
				outputFile:
					process.env.THEME_REPORT_PATH ||
					fileURLToPath(new URL('../test-results/theme-states.json', import.meta.url))
			}
		]
	],
	projects: [
		{ name: 'firefox-theme', grep: desktopCases, use: { ...devices['Desktop Firefox'] } },
		{ name: 'webkit-theme', grep: desktopCases, use: { ...devices['Desktop Safari'] } },
		{
			name: 'firefox-touch',
			grep: mobileCases,
			use: { ...devices['Desktop Firefox'], viewport: { width: 390, height: 844 }, hasTouch: true }
		},
		{ name: 'webkit-touch', grep: mobileCases, use: { ...devices['iPhone 13'] } }
	]
});
