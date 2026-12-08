import { hydratedResponsivePage } from './helpers/hydration.ts';
import { test, expect } from '@playwright/test';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

// Retain the exact browser API and network timeline when a complete audit stalls.
test.use({ trace: 'retain-on-failure' });

// Each public template exercises the same fixed 40-case MCP runner.
for (const route of [
	'/',
	'/notices',
	'/notices/2210004',
	'/notices/2210004?timeline=1&cmpFrom=1&cmpTo=2',
	'/notices/2210001/discussions/221000101',
	'/notices/changes',
	'/discussions',
	'/webhook',
	'/announcements',
	'/announcements/mock-announcement-2',
	'/license',
	'/proposals',
	'/status',
	'/mcp-cleanup-not-found'
]) {
	test(`validates the complete MCP responsive matrix for ${route}`, async ({ page }, testInfo) => {
		test.setTimeout(360_000);
		const response = await page.goto(route);
		expect(response?.status()).toBe(route === '/mcp-cleanup-not-found' ? 404 : 200);
		if (route === '/webhook') {
			await expect(page.getByTestId('web-push-consent').getByRole('status')).toBeHidden();
			await expect(page.getByTestId('web-push-consent')).toBeVisible();
			await expect(page.getByTestId('notice-push-toggle')).toBeVisible();
		}
		if (route === '/license') {
			await expect(page.getByRole('heading', { name: '라이선스 고지', exact: true })).toBeVisible();
		}
		const result = await auditResponsiveLayout(
			hydratedResponsivePage(page),
			testInfo.outputPath('responsive')
		);
		if (route === '/webhook') {
			await expect(page.getByTestId('notice-push-toggle')).toBeVisible();
		}
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
	});
}
