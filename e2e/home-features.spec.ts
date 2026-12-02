import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const theme of ['light', 'dark'] as const) {
	for (const width of [320, 390, 820, 1440]) {
		test(`home features remain readable in ${theme} at ${width}px`, async ({ page }, testInfo) => {
			await page.setViewportSize({ width, height: 960 });
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await page.addInitScript((savedTheme) => {
				localStorage.setItem('lawcast-theme', savedTheme);
			}, theme);
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			await page.evaluate(() => document.fonts.ready);
			const features = page.getByTestId('home-features');
			const hero = page.getByTestId('home-hero');
			const recent = page.getByTestId('recent-notices-region');
			const boxes = await Promise.all([
				hero.boundingBox(),
				features.boundingBox(),
				recent.boundingBox()
			]);
			expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
			expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height);
			await expect(features.getByRole('listitem')).toHaveCount(3);
			await expect(features).toContainText('입법예고 등록 전부터');
			await expect(features).toContainText('전후 내용을');
			await expect(features).toContainText('디스코드 웹훅과 브라우저 푸시');
			const introductionLink = page.getByTestId('home-features-link');
			await introductionLink.focus();
			await page.keyboard.press('Enter');
			await expect(page).toHaveURL(/#home-features$/);
			await expect(features).toBeFocused();
			await expect(features.getByRole('heading', { level: 2 })).toBeInViewport();
			for (const link of await features.getByRole('link').all()) {
				expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
				await link.focus();
				const outline = await link.evaluate((node) => getComputedStyle(node).outlineStyle);
				expect(outline).not.toBe('none');
			}
			await features.screenshot({ path: testInfo.outputPath('features.png') });
			const audit = await new AxeBuilder({ page })
				.include('[data-testid="home-hero"]')
				.include('[data-testid="home-features"]')
				.withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
				.analyze();
			expect(audit.violations).toEqual([]);
			await page.evaluate(() => {
				document.documentElement.style.fontSize = '200%';
			});
			await features.scrollIntoViewIfNeeded();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
				true
			);
			for (const heading of await features.getByRole('heading').all()) {
				const box = (await heading.boundingBox())!;
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(width);
			}
		});
	}
}

for (const [id, path, title] of [
	['detection', '/notices', '입법예고'],
	['history', '/notices/changes', '변경 내역'],
	['notification', '/webhook', '알림 설정']
]) {
	test(`home feature ${id} opens its existing destination`, async ({ page }) => {
		await page.goto('/');
		await page.getByTestId(`home-feature-${id}-link`).click();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
	});
}

test('home introduction works without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await page.goto('/');
	await page.getByTestId('home-features-link').click();
	await expect(page).toHaveURL(/#home-features$/);
	await expect(page.getByTestId('home-features')).toBeFocused();
	await expect(page.getByTestId('home-feature-notification-link')).toHaveAttribute(
		'href',
		'/webhook'
	);
	await context.close();
});
