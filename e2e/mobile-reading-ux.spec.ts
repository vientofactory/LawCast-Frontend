import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';
import { expectResponsiveNavigation } from './helpers/responsive-navigation.ts';
import { test, expect } from '@playwright/test';
import { auditButtonCursors } from 'lawcast-frontend-mcp/cursor-audit';

test.use({ hasTouch: true, serviceWorkers: 'block' });

for (const theme of ['light', 'dark']) {
	test(`keeps navigation text-only and compact at every phone height in ${theme}`, async ({
		page
	}, info) => {
		await page.setViewportSize({ width: 390, height: 500 });
		await page.addInitScript((theme) => {
			localStorage.setItem('lawcast-theme', theme);
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		}, theme);
		await page.goto('/notices');
		await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
		const nav = page.getByTestId('app-navigation');
		await expect(nav).toBeVisible();
		await page.screenshot({ path: info.outputPath('short-screen.png'), fullPage: true });
		expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(54);
		for (const control of await nav.locator('a,button').all()) {
			expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(48);
		}
		await page.getByTestId('app-nav-more').click();
		await expect(page.getByTestId('mobile-navigation')).toBeVisible();
		expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
		await page.getByTestId('mobile-menu-close-bottom').click();
		await expect(page.getByTestId('app-nav-more')).toBeFocused();
		await page.getByTestId('app-nav--discussions').click();
		await expect(page).toHaveURL(/\/discussions$/);
		for (const height of [600, 601, 844, 1200]) {
			await page.setViewportSize({ width: 390, height });
			await expect(nav).toBeVisible();
			expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(54);
			await expect(nav.locator('svg')).toHaveCount(0);
			for (const control of await nav.locator('a,button').all()) {
				expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(48);
			}
		}
		await page.getByTestId('app-nav-more').hover();
		expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
	});

	for (const reducedMotion of ['no-preference', 'reduce'] as const) {
		test(`shows reversible navigation press feedback in ${theme} with ${reducedMotion} motion`, async ({
			page,
			browserName
		}, info) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.emulateMedia({ reducedMotion });
			await page.addInitScript((theme) => {
				localStorage.setItem('lawcast-theme', theme);
				localStorage.setItem('lawcast-cookie-consent', 'declined');
				localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
			}, theme);
			await page.goto('/notices');
			await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
			await page.evaluate(() => document.fonts.ready);
			const nav = page.getByTestId('app-navigation');
			const current = page.getByTestId('app-nav--notices');
			const currentColor = await current.evaluate((node) => getComputedStyle(node).color);
			await nav.screenshot({ path: info.outputPath('navigation-idle.png') });
			await expect(current).toHaveCSS('border-bottom-width', '0px');
			await expect(current).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
			const releaseDuration = await current.evaluate((node) => {
				const style = getComputedStyle(node);
				return style.transitionProperty === 'none'
					? 0
					: Math.max(...style.transitionDuration.split(',').map((value) => parseFloat(value)));
			});
			if (reducedMotion === 'reduce') {
				await expect(current).toHaveCSS('transition-property', 'none');
				expect(releaseDuration).toBe(0);
			} else {
				expect(releaseDuration).toBeGreaterThanOrEqual(0.15);
				expect(releaseDuration).toBeLessThanOrEqual(0.25);
			}

			for (const control of await nav.locator('a,button').all()) {
				const box = (await control.boundingBox())!;
				const idle = await control.evaluate((node) => getComputedStyle(node).backgroundColor);
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
				await page.mouse.down();
				try {
					await expect.poll(() => control.evaluate((node) => node.matches(':active'))).toBe(true);
					await expect
						.poll(() => control.evaluate((node) => getComputedStyle(node).backgroundColor))
						.not.toBe(idle);
					expect(await control.boundingBox()).toEqual(box);
					expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
					await expect(current).toHaveCSS('color', currentColor);
					if (await control.getAttribute('aria-controls')) {
						await page.screenshot({ path: info.outputPath('pressed.png'), fullPage: true });
						await nav.screenshot({ path: info.outputPath('navigation-pressed.png') });
					}
				} finally {
					await page.mouse.move(1, 1);
					// End the browser-owned link drag before testing another control.
					await page.keyboard.press('Escape');
					await page.mouse.up();
				}
				await expect(control).toHaveCSS('background-color', idle);
				await expect(page).toHaveURL(/\/notices$/);
			}
			const more = page.getByTestId('app-nav-more');
			const idle = await more.evaluate((node) => getComputedStyle(node).backgroundColor);
			if (browserName === 'chromium') {
				const cdp = await page.context().newCDPSession(page);
				const box = (await more.boundingBox())!;
				try {
					await cdp.send('Input.dispatchTouchEvent', {
						type: 'touchStart',
						touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
					});
					await expect
						.poll(() => more.evaluate((node) => getComputedStyle(node).backgroundColor))
						.not.toBe(idle);
					await page.screenshot({ path: info.outputPath('trusted-touch.png'), fullPage: true });
					await more.evaluate((node) => {
						window.addEventListener(
							'pointercancel',
							() => {
								void getComputedStyle(node).backgroundColor;
								const transition = node
									.getAnimations()
									.find(
										(animation) =>
											animation instanceof CSSTransition &&
											animation.transitionProperty === 'background-color'
									);
								node.setAttribute(
									'data-release-duration',
									String(transition?.effect?.getTiming().duration ?? 0)
								);
							},
							{ once: true, capture: true }
						);
					});
					await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
					const animatedRelease = Number(await more.getAttribute('data-release-duration'));
					if (reducedMotion === 'reduce') expect(animatedRelease).toBe(0);
					else expect(animatedRelease).toBeGreaterThanOrEqual(150);

					await expect(more).toHaveCSS('background-color', idle);
					await expect(page.getByTestId('mobile-navigation')).toBeHidden();
					await cdp.send('Input.dispatchTouchEvent', {
						type: 'touchStart',
						touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
					});
					await expect(more).toHaveAttribute('data-pressed', 'true');
					await cdp.send('Input.dispatchTouchEvent', {
						type: 'touchMove',
						touchPoints: [{ x: box.x - 10, y: box.y + box.height / 2 }]
					});
					await expect(more).toHaveCSS('background-color', idle);
					await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
					await expect(page.getByTestId('mobile-navigation')).toBeHidden();
				} finally {
					await cdp.detach();
				}
			}
			await more.tap();
			await expect(page.getByTestId('mobile-navigation')).toBeVisible();
			await expect(more).toHaveAttribute('aria-expanded', 'true');
			await expect
				.poll(() => more.evaluate((node) => getComputedStyle(node).backgroundColor))
				.not.toBe(idle);
			await page.keyboard.press('Escape');
			await expect(more).toBeFocused();
			await expect(more).toHaveCSS('background-color', idle);
			await expect(more).toHaveAttribute('aria-expanded', 'false');
			expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
		});
	}

	for (const width of [320, 390]) {
		test(`keeps pagination on one row at ${width}px in ${theme}`, async ({ page }, info) => {
			await page.setViewportSize({ width, height: 740 });
			await page.addInitScript((theme) => {
				localStorage.setItem('lawcast-theme', theme);
				localStorage.setItem('lawcast-cookie-consent', 'declined');
				localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
			}, theme);
			await page.goto('/notices?limit=10&sortOrder=asc');
			await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
			const nav = page.getByTestId('notices-pagination');
			await nav.scrollIntoViewIfNeeded();
			await page.evaluate(() => document.fonts.ready);
			await page.screenshot({ path: info.outputPath('pagination.png') });
			const controls = nav.locator('a:visible');
			const boxes = await controls.evaluateAll((nodes) =>
				nodes.map((n) => n.getBoundingClientRect().toJSON())
			);
			expect(Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y))).toBeLessThan(
				2
			);
			for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
			await nav.getByRole('link', { name: '다음 페이지로 이동', exact: true }).click();
			await expect(page).toHaveURL(/page=2/);
			await expect(page).toHaveURL(/sortOrder=asc/);
			await expect(nav).toHaveAttribute('aria-busy', 'false');
			await nav.getByRole('link', { name: '이전 페이지로 이동', exact: true }).click();
			await expect(page).toHaveURL(/page=1/);
		});
	}
}

for (const path of ['/', '/notices?limit=10', '/notices/changes', '/discussions']) {
	test(`audits the entire mobile-browser responsive matrix for reading UX on ${path}`, async ({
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

test('shows essential list metadata and AI without disclosures', async ({ page }) => {
	await page.goto('/notices');
	const row = page.locator('.lc-notice-card').first();
	await expect(row.locator('details, summary')).toHaveCount(0);
	const metadata = row.getByTestId('notice-meta-2210012');
	await expect(metadata).toBeVisible();
	await expect(metadata).toContainText('의안번호 2210012');
	await expect(metadata).not.toContainText('의원');
	await expect(metadata.locator('dt').filter({ hasText: '제안자 구분' })).toHaveCount(0);
	await expect(metadata).toContainText('정무위원회');
	await expect(metadata).toContainText('마감');
	await expect(row.getByTestId('notice-change-count-2210012')).toHaveText('변경 2건');
	await expect(row.getByTestId('notice-change-count-2210012')).toBeVisible();
	const summary = row.locator('.agent-summary-card');
	await expect(summary).toBeVisible();
	expect(await summary.evaluate((node) => node.closest('details'))).toBeNull();
	expect((await page.evaluate(auditButtonCursors)).passed).toBe(true);
});

for (const theme of ['light', 'dark']) {
	test(`keeps missing committee metadata readable on phones in ${theme}`, async ({
		page
	}, info) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await page.addInitScript((theme) => {
			localStorage.setItem('lawcast-theme', theme);
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		}, theme);
		await page.route('**/notices/__data.json*', async (route) => {
			const response = await route.fetch();
			const original = JSON.stringify(await response.json());
			const body = original.replaceAll('"정무위원회"', '""');
			expect(body).not.toBe(original);
			await route.fulfill({ response, body });
		});
		await page.goto('/');
		await expectResponsiveNavigation(page, 320);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('mobile-navigation')).toBeHidden();
		await page.getByTestId('app-nav--notices').click();
		await expect(page).toHaveURL(/\/notices$/);
		const metadata = page.getByTestId('notice-meta-2210012');
		await expect(metadata.getByText('(소관위원회 미정)', { exact: true })).toBeVisible();
		for (const scale of [1, 2]) {
			await page.evaluate((scale) => {
				document.documentElement.style.fontSize = `${scale * 100}%`;
			}, scale);
			await page.evaluate(() => document.fonts.ready);
			await expect
				.poll(() => metadata.evaluate((node) => node.scrollWidth - node.clientWidth))
				.toBeLessThanOrEqual(1);
			await expect
				.poll(() =>
					page.evaluate(
						() => document.documentElement.scrollWidth - document.documentElement.clientWidth
					)
				)
				.toBeLessThanOrEqual(1);
			await expect(metadata.getByText('(소관위원회 미정)', { exact: true })).toBeVisible();
			await page.screenshot({
				path: info.outputPath(`missing-committee-text${scale}.png`),
				fullPage: true
			});
		}
	});
}
