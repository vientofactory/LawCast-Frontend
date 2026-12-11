import { expect, test } from '@playwright/test';
import { openNoticeFilters } from './helpers/filter-dialog.ts';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

// Worker activation and offline caching have dedicated production PWA suites.
test.use({ serviceWorkers: 'block' });

test('adapts dialogs to the visual viewport without interpreting zoom as a keyboard', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await page.addInitScript(() => {
		const viewport = Object.assign(new EventTarget(), { height: 900, offsetTop: 0, scale: 1 });
		Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
		Reflect.set(window, 'testAppViewport', viewport);
	});
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
		'content',
		/viewport-fit=cover/
	);
	await openNoticeFilters(page);
	await page.evaluate(() => {
		const viewport = Reflect.get(window, 'testAppViewport');
		viewport.height = 500;
		viewport.dispatchEvent(new Event('resize'));
	});
	await expect(page.locator('html')).toHaveAttribute('data-keyboard-visible', 'true');
	await expect(page.locator('html')).toHaveCSS('--lc-keyboard-inset', '400px');
	await expect(page.locator('html')).toHaveCSS('--lc-viewport-height', '500px');
	const dialog = page.getByRole('dialog');
	expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(468);
	expect(
		(await dialog.boundingBox())!.y + (await dialog.boundingBox())!.height
	).toBeLessThanOrEqual(500);
	await page.evaluate(() => {
		const viewport = Reflect.get(window, 'testAppViewport');
		viewport.scale = 2;
		viewport.dispatchEvent(new Event('resize'));
	});
	await expect(page.locator('html')).toHaveAttribute('data-keyboard-visible', 'false');
	await expect(page.locator('html')).toHaveCSS('--lc-keyboard-inset', '0px');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

for (const theme of ['light', 'dark']) {
	test(`uses installed-mobile navigation without duplicating browser chrome in ${theme}`, async ({
		browser,
		baseURL
	}, info) => {
		const context = await browser.newContext({
			serviceWorkers: 'block',
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: browser.browserType().name() !== 'firefox'
		});
		await context.addInitScript((value) => {
			Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
			localStorage.setItem('lawcast-theme', value);
			const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
			Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
			Reflect.set(window, 'navigationViewport', viewport);
		}, theme);
		const page = await context.newPage();
		try {
			await page.goto(`${baseURL}/notices`);
			const navigation = page.getByTestId('app-navigation');
			await expect(navigation).toBeVisible();
			await expect(page.getByTestId('lib-components-header-button-167')).toBeHidden();
			await expect(navigation.getByRole('link', { name: '입법예고', exact: true })).toHaveAttribute(
				'aria-current',
				'page'
			);
			for (const control of await navigation.locator('a,button').all()) {
				expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			}
			await expect
				.poll(() =>
					page.evaluate(() =>
						parseFloat(
							getComputedStyle(document.documentElement).getPropertyValue('--lc-app-nav-height')
						)
					)
				)
				.toBeGreaterThan(60);
			const more = page.getByTestId('app-nav-more');
			await more.focus();
			await page.keyboard.press('Enter');
			await expect(page.getByTestId('mobile-navigation')).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(more).toBeFocused();
			await page.getByTestId('notices-search-input').focus();
			await page.evaluate(() => {
				const viewport = Reflect.get(window, 'navigationViewport');
				viewport.height = 444;
				viewport.dispatchEvent(new Event('resize'));
			});
			await expect(navigation).toBeHidden();
			await page.getByTestId('notices-search-input').blur();
			await page.evaluate(() => {
				const viewport = Reflect.get(window, 'navigationViewport');
				viewport.height = 844;
				viewport.dispatchEvent(new Event('resize'));
			});
			await expect(navigation).toBeVisible();
			await page.screenshot({ path: info.outputPath(`installed-${theme}.png`), fullPage: true });
			await page.setViewportSize({ width: 1440, height: 900 });
			await expect(navigation).toBeHidden();
			await expect(page.getByTestId('primary-navigation')).toBeVisible();
		} finally {
			await context.close();
		}
	});
}

test('offers the existing bottom navigation in an ordinary mobile browser', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await expect(page.getByTestId('app-navigation')).toBeVisible();
	await expect(page.getByTestId('lib-components-header-button-167')).toBeHidden();
});

test('keeps entered text while connection status changes without an automatic reload', async ({
	page,
	context
}) => {
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	const input = page.getByTestId('notices-search-input');
	await input.fill('보존할 검색어');
	await context.setOffline(true);
	await expect(page.getByTestId('app-offline-status')).toBeVisible();
	await expect(input).toHaveValue('보존할 검색어');
	await context.setOffline(false);
	await expect(page.getByTestId('app-offline-status')).toBeHidden();
	await expect(input).toHaveValue('보존할 검색어');
	await expect(page).toHaveURL('/notices');
});

for (const path of ['/', '/notices', '/notices/2210001']) {
	test(`audits the entire installed-app responsive matrix on ${path}`, async ({
		browser,
		baseURL
	}, info) => {
		test.setTimeout(240_000);
		const context = await browser.newContext({
			serviceWorkers: 'block',
			viewport: { width: 390, height: 844 },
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

test.describe('Thumb touch', () => {
	test.use({ hasTouch: true });

	for (const width of [320, 390]) {
		for (const textScale of [1, 2]) {
			for (const theme of ['light', 'dark']) {
				test(`keeps thumb sheets and filter actions reachable at ${width}px text${textScale} in ${theme}`, async ({
					page
				}, info) => {
					await page.setViewportSize({ width, height: 844 });
					await page.emulateMedia({ reducedMotion: textScale === 2 ? 'reduce' : 'no-preference' });
					await page.addInitScript((value) => {
						Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
						localStorage.setItem('lawcast-theme', value);
						localStorage.setItem('lawcast-cookie-consent', 'declined');
					}, theme);
					await page.goto('/notices');
					if (textScale === 2)
						await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
					const more = page.getByTestId('app-nav-more');
					await more.tap();
					const menu = page.getByTestId('mobile-navigation');
					await expect(menu).toBeVisible();
					await expect
						.poll(async () => {
							const box = await menu.boundingBox();
							return Math.abs(box!.y + box!.height - 844);
						})
						.toBeLessThan(2);
					for (const control of await menu.locator('button, a').all()) {
						expect(
							await control.evaluate((node) => (node as HTMLElement).offsetHeight)
						).toBeGreaterThanOrEqual(48);
					}
					await page.screenshot({ path: info.outputPath(`more-${theme}.png`), fullPage: true });
					await page.screenshot({ path: info.outputPath(`more-viewport-${theme}.png`) });
					await page.keyboard.press('Escape');
					await expect(menu).toHaveCount(0);
					await expect(more).toBeFocused();
					await openNoticeFilters(page);
					const dialog = page.getByTestId('notices-filter-dialog');
					const apply = page.getByTestId('notices-filters-apply');
					const before = await apply.boundingBox();
					await expect(apply).toBeInViewport();
					await dialog
						.locator('.lc-dialog-content')
						.evaluate((node) => (node.scrollTop = node.scrollHeight));
					const after = await apply.boundingBox();
					expect(after!.y).toBeCloseTo(before!.y, 0);
					expect(
						Math.abs((await dialog.boundingBox())!.y + (await dialog.boundingBox())!.height - 844)
					).toBeLessThan(2);
					expect(after!.height).toBeGreaterThanOrEqual(48);
					for (const button of await dialog.locator('.lc-dialog-actions button').all()) {
						await expect(button).toHaveCSS('white-space', 'nowrap');
						await expect(button).toBeInViewport();
						expect(await button.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
							true
						);
					}
					await expect
						.poll(() =>
							apply.evaluate((node) => {
								const box = node.getBoundingClientRect();
								return node.contains(
									document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
								);
							})
						)
						.toBe(true);
					await page.screenshot({ path: info.outputPath(`filter-${theme}.png`), fullPage: true });
					await page.screenshot({ path: info.outputPath(`filter-viewport-${theme}.png`) });
					await dialog.getByRole('button', { name: '취소', exact: true }).click();
					await expect(dialog).toBeHidden();
					await expect(page.getByTestId('notices-filter-toggle')).toBeFocused();
				});
			}
		}
	}
	test('restores app navigation when the keyboard closes while input stays focused', async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
			const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
			Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
			Reflect.set(window, 'thumbViewport', viewport);
		});
		await page.goto('/notices');
		const input = page.getByTestId('notices-search-input');
		await input.focus();
		await page.evaluate(() => {
			const view = Reflect.get(window, 'thumbViewport');
			view.height = 444;
			view.dispatchEvent(new Event('resize'));
		});
		await expect(page.getByTestId('app-navigation')).toBeHidden();
		await page.evaluate(() => {
			const view = Reflect.get(window, 'thumbViewport');
			view.height = 844;
			view.dispatchEvent(new Event('resize'));
		});
		await expect(input).toBeFocused();
		await expect(page.getByTestId('app-navigation')).toBeVisible();
	});
});

for (const sheet of ['filter', 'menu']) {
	test(`slides the mobile ${sheet} sheet without scaling or fading its content`, async ({
		page
	}, info) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			const animate = Element.prototype.animate;
			Element.prototype.animate = function (frames, options) {
				const animation = animate.call(this, frames, options);
				if (
					Number(typeof options === 'number' ? options : options?.duration) > 0 &&
					this.matches('[data-testid="notices-filter-dialog"], [data-testid="mobile-navigation"]')
				)
					animation.pause();
				return animation;
			};
		});
		await page.goto('/notices');
		await expect(page.locator('html')).toHaveAttribute('data-app-display', 'standalone');
		const trigger = page.getByTestId(sheet === 'filter' ? 'notices-filter-toggle' : 'app-nav-more');
		const panel = page.getByTestId(
			sheet === 'filter' ? 'notices-filter-dialog' : 'mobile-navigation'
		);
		const waitForMotion = () =>
			expect
				.poll(() =>
					panel.evaluate((node) =>
						node
							.getAnimations()
							.some(
								(animation) =>
									animation.playState === 'paused' &&
									Number(animation.effect?.getTiming().duration) > 0 &&
									animation.effect instanceof KeyframeEffect &&
									animation.effect.getKeyframes().some((frame) => frame.transform !== undefined)
							)
					)
				)
				.toBe(true);
		await trigger.click();
		await expect(panel).toBeVisible();
		await waitForMotion();
		const sample = await panel.evaluate((node) => {
			const animation = node
				.getAnimations()
				.find(
					(item) =>
						item.effect instanceof KeyframeEffect &&
						item.effect.getKeyframes().some((frame) => frame.transform !== undefined)
				)!;
			animation.currentTime = 0;
			const style = getComputedStyle(node);
			const matrix = new DOMMatrix(style.transform);
			return {
				y: matrix.m42,
				scale: matrix.a,
				opacity: style.opacity,
				height: (node as HTMLElement).offsetHeight,
				parent: node.parentElement?.className,
				placement: node.parentElement ? getComputedStyle(node.parentElement).justifyContent : null,
				appDisplay: document.documentElement.dataset.appDisplay
			};
		});
		expect(sample.opacity, JSON.stringify(sample)).toBe('1');
		expect(sample.scale).toBe(1);
		expect(sample.y).toBeGreaterThanOrEqual(sample.height - 1);
		await panel.evaluate((node) => {
			for (const animation of node.getAnimations()) {
				const duration = Number(animation.effect!.getTiming().duration);
				animation.currentTime = duration / 2;
			}
		});
		const enteringFraction = await panel.evaluate(
			(node) =>
				1 - new DOMMatrix(getComputedStyle(node).transform).m42 / (node as HTMLElement).offsetHeight
		);
		expect(enteringFraction).toBeCloseTo(0.839245, 2);
		await page.screenshot({ path: info.outputPath(`${sheet}-enter-half.png`) });
		await panel.evaluate((node) => node.getAnimations().forEach((animation) => animation.finish()));
		await expect(panel).toHaveCSS('opacity', '1');
		await page.keyboard.press('Escape');
		await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
		await expect(panel).toBeAttached();
		await waitForMotion();
		await panel.evaluate((node) => {
			for (const animation of node.getAnimations())
				animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
		});
		await expect(panel).toHaveCSS('opacity', '1');
		const exitingFraction = await panel.evaluate(
			(node) =>
				new DOMMatrix(getComputedStyle(node).transform).m42 / (node as HTMLElement).offsetHeight
		);
		expect(exitingFraction).toBeCloseTo(0.324815, 2);
		await page.screenshot({ path: info.outputPath(`${sheet}-exit-half.png`) });
		await panel.evaluate((node) => node.getAnimations().forEach((animation) => animation.finish()));
		if (sheet === 'menu') await expect(panel).toHaveCount(0);
		else await expect(panel).toBeHidden();
		await expect(trigger).toBeFocused();
		await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
	});
}

test('closes an opening filter sheet from its current position', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (frames, options) {
			const animation = animate.call(this, frames, options);
			if (
				Number(typeof options === 'number' ? options : options?.duration) > 0 &&
				this.matches('[data-testid="notices-filter-dialog"]')
			)
				animation.pause();
			return animation;
		};
	});
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await page.getByTestId('notices-filter-toggle').click();
	const panel = page.getByTestId('notices-filter-dialog');
	const start = await panel.evaluate((node) => {
		const animation = node
			.getAnimations()
			.find(
				(item) =>
					item.effect instanceof KeyframeEffect &&
					item.effect.getKeyframes().some((frame) => frame.transform !== undefined)
			)!;
		animation.currentTime = Number(animation.effect!.getTiming().duration) / 3;
		return new DOMMatrix(getComputedStyle(node).transform).m42;
	});
	await page.keyboard.press('Escape');
	await expect(panel).toHaveAttribute('data-modal-phase', 'closing');
	const closing = await panel.evaluate(
		(node) => new DOMMatrix(getComputedStyle(node).transform).m42
	);
	expect(closing).toBeCloseTo(start, 0);
	await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
	await panel.evaluate((node) => node.getAnimations().forEach((animation) => animation.finish()));
	await expect(panel).toBeHidden();
	await expect(page.getByTestId('notices-filter-toggle')).toBeFocused();
});

test('honors reduced motion for bottom sheets and their backdrops', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(() =>
		Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
	);
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'standalone');
	for (const sheet of ['filter', 'menu']) {
		const trigger = page.getByTestId(sheet === 'filter' ? 'notices-filter-toggle' : 'app-nav-more');
		const panel = page.getByTestId(
			sheet === 'filter' ? 'notices-filter-dialog' : 'mobile-navigation'
		);
		await trigger.click();
		await expect(panel).toBeVisible();
		await expect(panel).toHaveCSS('transform', 'none');
		expect(
			await panel.evaluate(
				(node) =>
					node.getAnimations().filter((animation) => animation.playState === 'running').length
			)
		).toBe(0);
		await page.keyboard.press('Escape');
		if (sheet === 'menu') await expect(panel).toHaveCount(0);
		else await expect(panel).toBeHidden();
		await expect(trigger).toBeFocused();
	}
});
