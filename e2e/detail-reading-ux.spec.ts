import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { auditButtonCursors } from 'lawcast-frontend-mcp/cursor-audit';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';

test.use({ serviceWorkers: 'block' });

for (const width of [390, 1440]) {
	for (const theme of ['light', 'dark']) {
		test(`prioritizes detail reading at ${width}px in ${theme}`, async ({ page }, info) => {
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript((theme) => {
				localStorage.setItem('lawcast-theme', theme);
				localStorage.setItem('lawcast-cookie-consent', 'declined');
				localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
			}, theme);
			await page.goto('/notices/2210002');
			await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			await page.evaluate(() => document.fonts.ready);
			const summary = page.getByTestId('notice-detail-summary');
			const ai = summary.locator('.agent-summary-card');
			await expect(ai).toBeVisible();
			await page.screenshot({ path: info.outputPath('detail.png'), fullPage: true });
			const aiBox = (await ai.boundingBox())!;
			const shareBox = (await page.getByTestId('notice-detail-share').boundingBox())!;
			expect(aiBox.y + aiBox.height).toBeLessThanOrEqual(shareBox.y);
			const metadata = page.getByTestId('notice-detail-metadata');
			await expect(metadata).toBeVisible();
			await expect(metadata).toContainText('2210002');
			await expect(metadata).toContainText('법제사법위원회');
			await expect(metadata.locator('[class*="lc-chip"]')).toHaveCount(0);
			const heading = (await page.locator('#notice-detail-title').boundingBox())!;
			expect(heading.y + heading.height).toBeLessThanOrEqual((await metadata.boundingBox())!.y);
			const note = page.getByTestId('notice-detail-source-note');
			await expect(note).toBeVisible();
			expect((await note.boundingBox())!.y).toBeGreaterThan(heading.y);
			expect(await ai.evaluate((node) => node.closest('details'))).toBeNull();
			await expect(page.getByTestId('notice-stage-explanation')).toContainText('별개');
			const reason = page.getByTestId('notice-detail-proposal-reason');
			const reading = await reason.evaluate((node) => {
				const style = getComputedStyle(node);
				return {
					width: node.getBoundingClientRect().width,
					font: parseFloat(style.fontSize),
					line: parseFloat(style.lineHeight)
				};
			});
			expect(reading.font).toBeGreaterThanOrEqual(16);
			expect(reading.line / reading.font).toBeGreaterThanOrEqual(1.8);
			expect(reading.width).toBeLessThanOrEqual(reading.font * 42 + 1);
			for (const id of [
				'notice-detail-share',
				'notice-detail-open-source',
				'notice-detail-discussions-anchor'
			]) {
				expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(48);
			}
			await page.getByTestId('notice-detail-share').hover();
			expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
			const facts = page.getByTestId('notice-detail-facts');
			if ((await facts.getAttribute('open')) === null) {
				await facts.locator('summary').click();
				await expect(facts).toHaveAttribute('open', '');
			}
			expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
			const result = await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
				.analyze();
			expect(result.violations).toEqual([]);
		});
	}
}

for (const path of [
	'/notices/2210001',
	'/notices/2210002',
	'/notices/2210002?rev=1',
	'/notices/2210003',
	'/notices/2210013',
	'/notices/2210015'
]) {
	test(`audits the entire mobile-browser responsive matrix for detail reading on ${path}`, async ({
		page
	}, info) => {
		test.setTimeout(240_000);
		await page.addInitScript(() => {
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		});
		await page.goto(path);
		const result = await auditResponsiveLayout(
			hydratedResponsivePage(page),
			info.outputPath('responsive')
		);
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
	});
}
