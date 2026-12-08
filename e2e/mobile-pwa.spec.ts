import { expect, test } from '@playwright/test';
import { openNoticeFilters } from './helpers/filter-dialog.ts';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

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
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: browser.browserType().name() !== 'firefox'
		});
		await context.addInitScript((value) => {
			Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
			localStorage.setItem('lawcast-theme', value);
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
			await expect(navigation).toBeHidden();
			await page.getByTestId('notices-search-input').blur();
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

test('keeps ordinary mobile browser navigation unchanged', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await expect(page.getByTestId('app-navigation')).toBeHidden();
	await expect(page.getByRole('button', { name: '메뉴 열기', exact: true })).toBeVisible();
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
