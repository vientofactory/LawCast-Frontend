import { hydratedResponsivePage } from './helpers/hydration.ts';
import { expect, test } from '@playwright/test';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { auditRenderedLayout } from 'lawcast-frontend-mcp/layout-audit';

for (const width of [390, 768, 1440]) {
	for (const theme of ['light', 'dark']) {
		test(`compacts the sticky header at ${width}px in ${theme}`, async ({ page }, info) => {
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			await page.goto('/');
			await expect(page.getByTestId('site-header').getByTestId('brand-symbol')).toHaveAttribute(
				'data-motion-ready',
				'true'
			);
			const header = page.getByTestId('site-header');
			const height = (await header.boundingBox())!.height;
			await page.evaluate(() => scrollTo(0, 400));
			await expect(header).toHaveAttribute('data-compact', 'true');
			// Readable text keeps full contrast even while its container collapses.
			await expect(header.locator('.lc-header-caption')).toHaveCSS('opacity', '1');
			await expect.poll(async () => (await header.boundingBox())!.height).toBeLessThan(height - 20);
			await page.evaluate(async () => {
				await Promise.all(
					document
						.querySelector('header')!
						.getAnimations({ subtree: true })
						.map((a) => a.finished)
				);
			});
			expect((await header.boundingBox())!.y).toBe(0);
			await expect(page.getByTestId('brand-tagline')).toBeHidden();
			await expect(header.getByTestId('brand-wordmark')).toBeVisible();
			expect((await page.evaluate(auditRenderedLayout)).passed).toBe(true);
			await page.screenshot({ path: info.outputPath('compact.png'), fullPage: true });
			await page.screenshot({ path: info.outputPath('compact-viewport.png') });
			const menu = page.getByRole('button', { name: '메뉴 열기', exact: true });
			if (await menu.isVisible()) {
				await menu.focus();
				await page.keyboard.press('Enter');
				await expect(page.getByTestId('mobile-navigation')).toBeVisible();
				await page.keyboard.press('Escape');
				await expect(menu).toBeFocused();
			} else {
				for (const link of await page.getByTestId('primary-navigation').getByRole('link').all()) {
					expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
				}
				await expect(page.getByTestId('nav-link-home')).toHaveAttribute('aria-current', 'page');
			}
			await page.evaluate(() => scrollTo(0, 110));
			await expect(header).toHaveAttribute('data-compact', 'true');
			await page.waitForTimeout(350);
			await expect(header).toHaveAttribute('data-compact', 'true');
			await page.evaluate(() => scrollTo(0, 0));
			await expect(header).toHaveAttribute('data-compact', 'false');
			await expect.poll(async () => (await header.boundingBox())!.height).toBeCloseTo(height, 0);
			await expect(page.getByTestId('brand-tagline')).toBeVisible();
		});
	}
}

test('settles interrupted and reduced-motion header transitions', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByTestId('site-header').getByTestId('brand-symbol')).toHaveAttribute(
		'data-motion-ready',
		'true'
	);
	const header = page.getByTestId('site-header');
	await page.evaluate(() => scrollTo(0, 300));
	await expect(header).toHaveAttribute('data-compact', 'true');
	await page.evaluate(() => scrollTo(0, 0));
	await expect(header).toHaveAttribute('data-compact', 'false');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.evaluate(() => scrollTo(0, 400));
	await expect(header).toHaveAttribute('data-compact', 'true');
	expect(
		await header.evaluate((node) =>
			node.getAnimations({ subtree: true }).map((animation) => ({
				property: animation instanceof CSSTransition ? animation.transitionProperty : animation.id,
				target: (animation.effect as KeyframeEffect).target?.nodeName
			}))
		)
	).toEqual([]);
	await page.reload();
	await expect(header).toHaveAttribute('data-compact', 'true');
	await page.evaluate(() => scrollTo(0, 0));
	await expect(header).toHaveAttribute('data-compact', 'false');
});

test('audits the shared header across the full responsive matrix', async ({ page }, info) => {
	test.setTimeout(240_000);
	await page.goto('/');
	const result = await auditResponsiveLayout(
		hydratedResponsivePage(page),
		info.outputPath('responsive')
	);
	expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
});
