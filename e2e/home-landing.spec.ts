import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
	for (const viewport of [
		{ width: 1440, height: 1000 },
		{ width: 390, height: 844 }
	]) {
		test(`complete landing page in ${theme} at ${viewport.width}px`, async ({ page }, testInfo) => {
			await page.setViewportSize(viewport);
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			await page.evaluate(() => document.fonts.ready);
			// Reveal deferred sections through normal scrolling before capturing the whole document.
			await page.evaluate(async () => {
				for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
					window.scrollTo(0, y);
					await new Promise((resolve) => setTimeout(resolve, 40));
				}
			});
			await expect(page.getByTestId('home-discussions-loading')).toHaveCount(0);
			await expect(page.getByTestId('home-example-loading')).toHaveCount(0);
			await page.locator('footer').scrollIntoViewIfNeeded();
			// Full-document screenshots must render offscreen content rather than intrinsic placeholders.
			await page.addStyleTag({
				content:
					'.lc-defer-render, .lc-defer-render-sm { content-visibility: visible !important; contain-intrinsic-size: none !important; }'
			});
			await page.evaluate(() => window.scrollTo(0, 0));
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
				true
			);
			await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
			await expect(page.locator('footer')).toBeAttached();
			await page.screenshot({ path: testInfo.outputPath('full-page.png'), fullPage: true });
			const layout = await page.locator('main section[id], footer').evaluateAll((nodes) =>
				nodes.map((node) => ({
					id: node.id || node.tagName.toLowerCase(),
					y: Math.round(node.getBoundingClientRect().top + window.scrollY),
					height: Math.round(node.getBoundingClientRect().height)
				}))
			);
			await testInfo.attach('page-layout', {
				body: JSON.stringify(layout, null, 2),
				contentType: 'application/json'
			});
		});
	}
}

test('landing provides browse and notification entry points', async ({ page }) => {
	await page.goto('/');
	await page.getByTestId('home-browse-link').click();
	await expect(page).toHaveURL(/\/notices$/);
	await page.goto('/');
	await page.getByTestId('home-next-step-link').click();
	await expect(page).toHaveURL(/\/webhook$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('알림 설정');
});

test('landing example opens the recorded revision pair', async ({ page }) => {
	await page.goto('/');
	const compare = page.getByTestId('home-example-compare');
	await expect(compare).toHaveAttribute(
		'href',
		/\/notices\/\d+\?timeline=true&cmpFrom=\d+&cmpTo=\d+/
	);
	await expect(page.getByTestId('home-example-before')).not.toHaveText('');
	await expect(page.getByTestId('home-example-after')).not.toHaveText('');
	await compare.click();
	await expect(page).toHaveURL(/cmpFrom=\d+&cmpTo=\d+/);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

for (const width of [390, 1440]) {
	test(`landing separates content groups with breathing room at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/');
		await page.evaluate(() => document.fonts.ready);
		const spacing = await page.getByTestId('home-main').evaluate((main) => {
			const style = (selector: string) => getComputedStyle(main.querySelector(selector)!);
			const box = (selector: string) => main.querySelector(selector)!.getBoundingClientRect();
			return {
				sectionGap: parseFloat(style('.lc-home-flow').rowGap),
				searchGroupGap: parseFloat(style('.lc-home-search-shell > div').rowGap),
				searchPadding: parseFloat(style('.lc-home-search-shell').paddingLeft),
				statusGap:
					box('[data-testid="home-status-region"]').top - box('.lc-home-search-shell').bottom,
				featureHeadingGap:
					box('.lc-home-feature-grid').top - box('.lc-home-features-heading').bottom,
				featureItemGap: parseFloat(style('.lc-home-feature-grid li').rowGap),
				featureColumnGap: parseFloat(style('.lc-home-feature-grid').columnGap)
			};
		});
		expect(spacing.sectionGap).toBeGreaterThanOrEqual(64);
		expect(spacing.searchGroupGap).toBeGreaterThanOrEqual(24);
		expect(spacing.searchPadding).toBeGreaterThanOrEqual(width >= 1024 ? 32 : 24);
		expect(spacing.statusGap).toBeGreaterThanOrEqual(width >= 1024 ? 48 : 40);
		expect(spacing.featureHeadingGap).toBeGreaterThanOrEqual(40);
		expect(spacing.featureItemGap).toBeGreaterThanOrEqual(16);
		if (width >= 1024) expect(spacing.featureColumnGap).toBeGreaterThanOrEqual(56);
	});
}

for (const theme of ['light', 'dark'] as const) {
	for (const width of [390, 1440]) {
		test(`landing section boundaries have one consistent divider in ${theme} at ${width}px`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			const borders = await page.getByTestId('home-next-step').evaluate((node) => {
				const style = getComputedStyle(node);
				const previous = getComputedStyle(
					document.querySelector('[data-testid="home-recent-discussions"]')!
				);
				const community = document.querySelector('#home-discord-community > .lc-section');
				const next = community ? getComputedStyle(community) : null;
				return {
					top: style.borderTopWidth,
					bottom: style.borderBottomWidth,
					color: style.borderTopColor,
					previousTop: previous.borderTopWidth,
					previousColor: previous.borderTopColor,
					nextTop: next?.borderTopWidth,
					nextColor: next?.borderTopColor,
					bottomPadding: style.paddingBottom
				};
			});
			expect(borders.bottom).toBe('0px');
			expect(borders.bottomPadding).toBe('0px');
			expect(borders.top).toBe('2px');
			expect(borders.top).toBe(borders.previousTop);
			expect(borders.color).toBe(borders.previousColor);
			if (borders.nextTop) {
				expect(borders.nextTop).toBe(borders.top);
				expect(borders.nextColor).toBe(borders.color);
			}
		});
	}
}
