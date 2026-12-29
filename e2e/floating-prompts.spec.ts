import { test, expect, type Page } from '@playwright/test';

async function offer(page: Page, fails = false) {
	await page.evaluate((fails) => {
		const event = new Event('beforeinstallprompt', { cancelable: true });
		Object.assign(event, {
			prompt: async () => {
				document.documentElement.dataset.installCalls = String(
					Number(document.documentElement.dataset.installCalls || 0) + 1
				);
				if (fails) throw new Error('Test installation failure');
			},
			userChoice: Promise.resolve({ outcome: 'accepted' })
		});
		window.dispatchEvent(event);
	}, fails);
}

async function freeze(page: Page, id: string) {
	return page.getByTestId(id).evaluate(async (node) => {
		// The opacity fade-in can begin a frame or two after the node becomes
		// visible, so poll for the in-flight animation instead of a fixed
		// two-frame wait (which races the start).
		let animations: Animation[] = [];
		for (let attempt = 0; attempt < 60; attempt++) {
			animations = node
				.getAnimations()
				.filter((animation) =>
					(animation.effect as KeyframeEffect).getKeyframes().some((frame) => 'opacity' in frame)
				);
			if (
				animations.length > 0 &&
				animations.every((animation) => animation.playState === 'running')
			)
				break;
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
		for (const animation of animations) {
			animation.pause();
			animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
		}
		return animations.length;
	});
}

async function finish(page: Page, id: string) {
	await page.getByTestId(id).evaluate((node) => node.getAnimations().forEach((a) => a.finish()));
}

for (const width of [390, 1440]) {
	for (const theme of ['light', 'dark']) {
		for (const reducedMotion of ['no-preference', 'reduce'] as const) {
			test(`animates prompt lifetime at ${width} in ${theme} with ${reducedMotion}`, async ({
				page
			}) => {
				await page.setViewportSize({ width, height: 900 });
				await page.emulateMedia({ reducedMotion });
				await page.route('https://www.googletagmanager.com/**', (route) =>
					route.fulfill({ body: '', contentType: 'application/javascript' })
				);
				await page.goto('/');
				const cookie = page.getByTestId('cookie-consent-banner');
				await expect(cookie).toBeVisible();
				await page.evaluate(
					(theme) => document.documentElement.setAttribute('data-theme', theme),
					theme
				);
				await offer(page);
				const install = page.getByTestId('pwa-install-prompt');
				await expect(install).toBeVisible();
				if (reducedMotion === 'no-preference') {
					expect(await freeze(page, 'pwa-install-prompt')).toBeGreaterThan(0);
					await finish(page, 'pwa-install-prompt');
				}
				await page.waitForTimeout(300);
				await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
				const before = await cookie.boundingBox();
				const above = await install.boundingBox();
				expect(above!.y + above!.height).toBeLessThanOrEqual(before!.y);
				await page.screenshot({
					path: `${process.env.PROMPT_SCREENSHOTS || 'test-results'}/${test.info().project.name}-${width}-${theme}-${reducedMotion}-open.png`
				});
				const choice = page.getByTestId(
					width === 390 ? 'cookie-consent-decline' : 'cookie-consent-accept'
				);
				await choice.focus();
				await choice.evaluate((node) => (node as HTMLElement).click());
				if (reducedMotion === 'no-preference') {
					expect(await freeze(page, 'cookie-consent-banner')).toBeGreaterThan(0);
					await expect(cookie).toHaveAttribute('inert', '');
					await expect(cookie).toHaveAttribute('inert', '');
					expect(
						await page.evaluate(() =>
							parseFloat(
								document.documentElement.style.getPropertyValue('--lc-consent-banner-height')
							)
						)
					).toBeGreaterThan(0);
					await page.screenshot({
						path: `${process.env.PROMPT_SCREENSHOTS || 'test-results'}/${test.info().project.name}-${width}-${theme}-closing.png`
					});
					await finish(page, 'cookie-consent-banner');
				}
				await expect(cookie).toHaveCount(0);
				await expect(page.getByTestId('cookie-settings-button')).toBeVisible();
				expect(
					(await page.getByTestId('cookie-settings-button').boundingBox())!.height
				).toBeGreaterThanOrEqual(48);
				expect(
					(await page.getByTestId('cookie-settings-button').boundingBox())!.width
				).toBeGreaterThanOrEqual(48);
				await expect(page.getByTestId('cookie-settings-button')).toBeFocused();
				await page
					.getByTestId('pwa-install-dismiss')
					.evaluate((node) => (node as HTMLElement).click());
				if (reducedMotion === 'no-preference') {
					expect(await freeze(page, 'pwa-install-prompt')).toBeGreaterThan(0);
					await expect(install).toHaveAttribute('inert', '');
					await expect(page.getByTestId('pwa-install-button')).toHaveCount(1);
					await page.screenshot({
						path: `${process.env.PROMPT_SCREENSHOTS || 'test-results'}/${test.info().project.name}-${width}-${theme}-install-closing.png`
					});
					await finish(page, 'pwa-install-prompt');
				}
				await expect(install).toHaveCount(0);
				expect(
					await page.evaluate(() => localStorage.getItem('lawcast-pwa-dismissed-at'))
				).toBeTruthy();
				await page.getByTestId('cookie-settings-button').click();
				await expect(cookie).toBeVisible();
			});
		}
	}
}

test('calls the native prompt once and recovers from a native error', async ({ page }) => {
	await page.route('https://www.googletagmanager.com/**', (route) => route.fulfill({ body: '' }));
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	await offer(page, true);
	await page.getByTestId('pwa-install-button').click();
	await expect(page.locator('html')).toHaveAttribute('data-install-calls', '1');
	await expect(page.getByTestId('pwa-install-error')).toContainText('설치 창을 열지 못했습니다');
	await expect(page.getByTestId('pwa-install-prompt')).toHaveCount(0);
	await page.getByTestId('pwa-install-error').getByRole('button', { name: '알림 닫기' }).click();
	await expect(page.getByTestId('pwa-install-error')).toHaveCount(0);
	await offer(page);
	await expect(page.getByTestId('pwa-install-prompt')).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-install-calls', '1');
	await page.getByTestId('pwa-install-dismiss').click();
	await expect(page.getByTestId('pwa-install-prompt')).toHaveCount(0);
});

test('defers optional prompts during editing, comparison and modal use without hiding offline status', async ({
	page,
	context
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await offer(page);
	const consent = page.getByTestId('cookie-consent-banner');
	const install = page.getByTestId('pwa-install-prompt');
	await expect(consent).toBeVisible();
	await expect(install).toBeVisible();
	const input = page.getByTestId('notices-search-input');
	await input.fill('작성 중인 검색어');
	await expect(install).toBeHidden();
	await expect(consent).toBeHidden();
	await context.setOffline(true);
	await expect(page.getByTestId('app-offline-status')).toBeVisible();
	await expect(input).toHaveValue('작성 중인 검색어');
	await context.setOffline(false);
	await input.blur();
	await expect(input).toHaveValue('작성 중인 검색어');
	await expect(consent).toBeVisible();
	await expect(install).toBeVisible();
	await page.getByTestId('notices-filter-toggle').click();
	await expect(install).toBeHidden();
	await expect(consent).toBeHidden();
	await expect(page.getByTestId('notices-filter-dialog')).not.toHaveAttribute(
		'data-modal-phase',
		/.+/
	);
	await expect(input).toHaveValue('작성 중인 검색어');
	await expect(page.getByTestId('notices-filter-dialog').locator('h2')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(consent).toBeVisible();
	await expect(install).toBeVisible();
	await expect(input).toHaveValue('작성 중인 검색어');
	await page.goto('/notices/2210004?cmpFrom=1&cmpTo=2');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
	await offer(page);
	await expect(install).toBeAttached();
	await expect(install).toBeHidden();
	await expect(consent).toBeHidden();
	await context.setOffline(true);
	await expect(page.getByTestId('app-offline-status')).toBeVisible();
	await context.setOffline(false);
});

for (const theme of ['light', 'dark']) {
	test(`keeps peripheral controls above mobile navigation in ${theme}`, async ({ page }, info) => {
		await page.setViewportSize({ width: 390, height: 500 });
		await page.addInitScript((theme) => {
			localStorage.setItem('lawcast-theme', theme);
			localStorage.setItem('lawcast-cookie-consent', 'declined');
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
		}, theme);
		await page.route('https://www.googletagmanager.com/**', (route) => route.fulfill({ body: '' }));
		await page.goto('/notices');
		await expect(page.locator('html')).toHaveAttribute('data-app-display', 'browser');
		const nav = page.getByTestId('app-navigation');
		const cookie = page.getByTestId('cookie-settings-button');
		const engine = page.getByTestId('notices-engine-status-trigger');
		await expect(cookie).toBeVisible();
		await expect(engine).toBeVisible();
		await expect(async () => {
			const bar = (await nav.boundingBox())!;
			for (const control of [cookie, engine]) {
				const box = (await control.boundingBox())!;
				expect(box.y + box.height).toBeLessThanOrEqual(bar.y - 8);
			}
		}).toPass();
		await page.getByTestId('app-nav--discussions').click();
		await expect(page).toHaveURL(/\/discussions$/);
		await page.getByTestId('app-nav--notices').click();
		await expect(page).toHaveURL(/\/notices$/);
		await expect(async () => {
			const bar = (await nav.boundingBox())!;
			for (const control of [cookie, engine]) {
				const box = (await control.boundingBox())!;
				expect(box.y + box.height).toBeLessThanOrEqual(bar.y - 8);
			}
		}).toPass({ timeout: 5000 });
		await page.screenshot({ path: info.outputPath('peripheral-controls.png') });
		await page.setViewportSize({ width: 390, height: 320 });
		await cookie.click();
		const banner = page.getByTestId('cookie-consent-banner');
		await expect(banner).toBeVisible();
		const bannerCard = banner.locator('.lc-cookie-consent-card');
		expect((await bannerCard.boundingBox())!.y).toBeGreaterThanOrEqual(8);
		await page.getByTestId('cookie-consent-decline').click();
		await expect(banner).toHaveCount(0);
		await engine.click();
		const panel = page.getByTestId('notices-engine-status-panel');
		await expect(panel).toBeVisible();
		const box = (await panel.boundingBox())!;
		expect(box.y).toBeGreaterThanOrEqual(8);
		expect(box.x).toBeGreaterThanOrEqual(0);
		const close = page.getByTestId('notices-engine-status-close');
		expect(
			await close.evaluate((node) => {
				const box = node.getBoundingClientRect();
				return node.contains(
					document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
				);
			})
		).toBe(true);
		await close.click();
		await expect(panel).toHaveCount(0);
	});
}
