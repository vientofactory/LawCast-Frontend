import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';
import { test, expect } from '@playwright/test';

// These full-page audits retain the same declined-consent fixture as the interaction suite.
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lawcast-cookie-consent', 'declined'));
});

test.describe('Attached change navigation', () => {
	for (const pair of ['cmpFrom=1&cmpTo=2', 'cmpFrom=2&cmpTo=1']) {
		test(`audits every responsive case for attached navigation with ${pair}`, async ({
			page
		}, testInfo) => {
			test.setTimeout(360_000);
			await page.goto(`/notices/2210004?${pair}`);
			const result = await auditResponsiveLayout(
				hydratedResponsivePage(page),
				testInfo.outputPath('attached-responsive')
			);
			expect(result.runs).toHaveLength(40);
			expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
		});
	}
});
