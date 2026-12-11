import { expect, test } from '@playwright/test';
import { thumbTap, handheldScroll } from './helpers/handheld.ts';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

test.use({ hasTouch: true, serviceWorkers: 'block' });

test('offers a lower floating menu in an ordinary mobile browser', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		localStorage.setItem('lawcast-cookie-consent', 'declined');
		localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
	});
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	const navigation = page.getByTestId('app-navigation');
	await expect(navigation).toBeVisible();
	await expect(page.getByTestId('lib-components-header-button-167')).toBeHidden();
	const box = (await navigation.boundingBox())!;
	expect(box.y).toBeGreaterThan(844 * 0.55);
	expect(box.x).toBeGreaterThanOrEqual(12);
	expect(box.y + box.height).toBeLessThanOrEqual(844 - 12);
});

for (const phone of [
	{ width: 360, height: 740 },
	{ width: 430, height: 932 }
]) {
	for (const grip of ['left', 'right'] as const) {
		for (const textScale of [1, 2]) {
			test(`reaches floating navigation with ${grip} grip at ${phone.width}px text${textScale}`, async ({
				browser,
				baseURL
			}, info) => {
				const context = await browser.newContext({
					viewport: phone,
					hasTouch: true,
					isMobile: browser.browserType().name() !== 'firefox',
					deviceScaleFactor: 3,
					serviceWorkers: 'block',
					reducedMotion: textScale === 2 ? 'reduce' : 'no-preference'
				});
				await context.addInitScript((dark) => {
					localStorage.setItem('lawcast-cookie-consent', 'declined');
					localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
					localStorage.setItem('lawcast-theme', dark ? 'dark' : 'light');
				}, grip === 'right');
				const page = await context.newPage();
				try {
					await page.goto(`${baseURL}/notices?sortOrder=asc`);
					await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
					await page.addStyleTag({
						content: `html { font-size: ${textScale * 100}% !important; }`
					});
					await page.evaluate(() => document.fonts.ready);
					info.annotations.push({
						type: 'scroll-model',
						description: await handheldScroll(page, browser.browserType().name(), grip)
					});
					const navigation = page.getByTestId('app-navigation');
					await expect(navigation).toBeInViewport();
					await thumbTap(page, page.getByTestId('app-nav--notices'), grip, true);
					await expect(page).toHaveURL(/sortOrder=asc/);
					await expect(page.getByTestId('notices-search-input')).not.toBeFocused();
					const more = page.getByTestId('app-nav-more');
					await page.screenshot({ path: info.outputPath('floating-navigation.png') });
					await thumbTap(page, more, grip, true);
					const sheet = page.getByTestId('mobile-navigation');
					await expect(sheet).toBeVisible();
					await expect(async () => {
						const box = (await sheet.boundingBox())!;
						expect(Math.abs(box.y + box.height - phone.height)).toBeLessThanOrEqual(1);
					}).toPass();
					await page.screenshot({ path: info.outputPath('floating-menu-open.png') });
					await thumbTap(page, page.getByTestId('mobile-menu-close-bottom'), grip, true);
					await expect(sheet).toHaveCount(0);
					await expect(more).toBeFocused();
					await thumbTap(page, page.getByTestId('app-nav--discussions'), grip, true);
					await expect(page).toHaveURL(/\/discussions$/);
					await expect(page.getByTestId('app-nav--discussions')).toHaveAttribute(
						'aria-current',
						'page'
					);
					const lastLink = page.locator('footer a').last();
					await lastLink.scrollIntoViewIfNeeded();
					await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
					await expect(async () => {
						const last = (await lastLink.boundingBox())!;
						const bar = (await navigation.boundingBox())!;
						expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
					}).toPass();
				} finally {
					await context.close();
				}
			});
		}
	}
}

test('restores the floating menu after keyboard recovery and removes its desktop reservation', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		localStorage.setItem('lawcast-cookie-consent', 'declined');
		localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		const view = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
		Object.defineProperty(window, 'visualViewport', { configurable: true, value: view });
		Reflect.set(window, 'floatingKeyboardViewport', view);
	});
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	const input = page.getByTestId('notices-search-input');
	await input.fill('작성 중인 검색어');
	await page.evaluate(() => {
		const view = Reflect.get(window, 'floatingKeyboardViewport');
		view.height = 444;
		view.dispatchEvent(new Event('resize'));
	});
	await expect(page.getByTestId('app-navigation')).toBeHidden();
	await expect(page.locator('html')).toHaveCSS('--lc-app-nav-height', '0px');
	await input.blur();
	await page.evaluate(() => {
		const view = Reflect.get(window, 'floatingKeyboardViewport');
		view.height = 844;
		view.dispatchEvent(new Event('resize'));
	});
	await expect(page.getByTestId('app-navigation')).toBeVisible();
	await expect(input).toHaveValue('작성 중인 검색어');
	await page.setViewportSize({ width: 1440, height: 900 });
	await expect(page.getByTestId('app-navigation')).toBeHidden();
	await expect(page.locator('html')).toHaveCSS('--lc-app-nav-height', '0px');
	await expect(page.getByTestId('primary-navigation')).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByTestId('app-navigation')).toBeVisible();
});

for (const path of [
	'/',
	'/notices',
	'/notices/2210001',
	'/notices/2210004?cmpFrom=1&cmpTo=2',
	'/webhook'
]) {
	test(`audits the entire mobile-browser responsive matrix on ${path}`, async ({
		browser,
		baseURL
	}, info) => {
		test.setTimeout(240_000);
		const context = await browser.newContext({
			serviceWorkers: path === '/webhook' ? 'allow' : 'block',
			hasTouch: true,
			isMobile: true
		});
		await context.addInitScript(() => {
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		});
		const page = await context.newPage();
		try {
			await page.goto(`${baseURL}${path}`);
			const result = await auditResponsiveLayout(page, info.outputPath('responsive'));
			expect(result.runs).toHaveLength(40);
			expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
		} finally {
			await context.close();
		}
	});
}

test('waits for app hydration before exposing the floating menu action', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	let release!: () => void;
	let intercepted!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	const requested = new Promise<void>((resolve) => {
		intercepted = resolve;
	});
	await page.route('**/src/lib/components/Header.svelte*', async (route) => {
		intercepted();
		await held;
		await route.continue();
	});
	try {
		await page.goto('/notices', { waitUntil: 'commit' });
		await requested;
		await expect(page.getByTestId('app-navigation')).toBeHidden();
	} finally {
		release();
	}
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await thumbTap(page, page.getByTestId('app-nav-more'), 'right', true);
	await expect(page.getByTestId('mobile-navigation')).toBeVisible();
});

test('keeps a thumb-reachable comparison exit and clears route-owned tools after navigation', async ({
	page
}, info) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.addInitScript(() => {
		localStorage.setItem('lawcast-cookie-consent', 'declined');
		localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
	});
	await page.goto('/notices/2210001?cmpFrom=1&cmpTo=2');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	await page.getByTestId('revision-diff-isDone').scrollIntoViewIfNeeded();
	await page.screenshot({ path: info.outputPath('floating-comparison-exit.png') });
	await thumbTap(page, page.getByTestId('app-compare-clear'), 'left', true);
	await expect(page.getByTestId('revision-comparison')).toHaveCount(0);
	await expect(page.getByTestId('app-compare-clear')).toHaveCount(0);
	await expect(page.getByTestId('app-nav--notices-changes')).toBeVisible();
	await page.goto('/notices/2210001?cmpFrom=1&cmpTo=2');
	await expect(page.getByTestId('app-compare-clear')).toBeVisible();
	await thumbTap(page, page.getByTestId('app-nav--discussions'), 'right', true);
	await expect(page).toHaveURL(/\/discussions$/);
	await expect(page.getByTestId('app-compare-clear')).toHaveCount(0);
	await expect(page.getByTestId('app-nav--notices-changes')).toBeVisible();
});
