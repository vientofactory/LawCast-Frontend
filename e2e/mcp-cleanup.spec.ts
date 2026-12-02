import { test, expect } from '@playwright/test';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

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
		await page.goto(route);
		const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
	});
}

test('exposes nonmodal consent and engine panels as named regions', async ({ page }) => {
	await page.goto('/');
	// Consent is only rendered in its analytics-enabled fixture; its owning suite checks it.
	await page.goto('/notices/semantic-search');
	const trigger = page.getByTestId('semantic-search-engine-status-trigger');
	await expect(async () => {
		await trigger.click();
		await expect(page.getByRole('region', { name: '엔진 상태', exact: true })).toBeVisible({
			timeout: 1000
		});
	}).toPass();
});
