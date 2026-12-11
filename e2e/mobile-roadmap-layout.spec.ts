import { expect, test } from '@playwright/test';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

for (const path of ['/webhook', '/notices/2210004?cmpFrom=1&cmpTo=2']) {
	test(`audits the entire installed-app responsive matrix on ${path}`, async ({
		browser,
		baseURL
	}, info) => {
		test.setTimeout(240_000);
		const context = await browser.newContext({
			serviceWorkers: path === '/webhook' ? 'allow' : 'block',
			hasTouch: true,
			isMobile: true
		});
		await context.addInitScript(() =>
			Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
		);
		const page = await context.newPage();
		try {
			await page.goto(`${baseURL}${path}`);
			const result = await auditResponsiveLayout(page, info.outputPath('responsive'));
			expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
		} finally {
			await context.close();
		}
	});
}
