import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { thumbTap, handheldScroll, settleHandheldTarget } from './helpers/handheld.ts';

test.use({ hasTouch: true, serviceWorkers: 'block', trace: 'retain-on-failure' });

test('keeps the menu close action in the lower touch zone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
		localStorage.setItem('lawcast-cookie-consent', 'declined');
	});
	await page.goto('/notices');
	await expect(page.locator('html')).toHaveAttribute('data-app-display', 'standalone');
	await page.getByTestId('app-nav-more').tap();
	const close = page.getByTestId('mobile-menu-close-bottom');
	await expect(close).toBeInViewport();
	const box = (await close.boundingBox())!;
	expect(box.height).toBeGreaterThanOrEqual(48);
	expect(box.y).toBeGreaterThan(844 * 0.55);
	await close.tap();
	await expect(page.getByTestId('mobile-navigation')).toHaveCount(0);
	await expect(page.getByTestId('app-nav-more')).toBeFocused();
});

// A persistent profile models device storage; WebKit private contexts purge cache entries on reload.
const storageTest = test.extend<{ storagePage: Page }>({
	storagePage: async ({ playwright, browserName, baseURL }, use, info) => {
		const directory = await mkdtemp(join(tmpdir(), 'lawcast-device-profile-'));
		const context = await playwright[browserName].launchPersistentContext(directory, {
			baseURL,
			hasTouch: true,
			serviceWorkers: 'block'
		});
		const page = await context.newPage();
		info.annotations.push({
			type: 'storage-model',
			description: 'Disk-backed browser profile and real Cache Storage; not a mocked cache'
		});
		try {
			await use(page);
		} finally {
			await context.close();
			await rm(directory, { recursive: true, force: true });
		}
	}
});

for (const phone of [
	{ width: 360, height: 740 },
	{ width: 430, height: 932 }
]) {
	for (const grip of ['left', 'right'] as const) {
		for (const scale of [1, 2]) {
			test(`models ${grip} grip at ${phone.width}px with text${scale}`, async ({
				browser,
				baseURL
			}, info) => {
				const context = await browser.newContext({
					viewport: phone,
					hasTouch: true,
					deviceScaleFactor: 3,
					isMobile: browser.browserType().name() !== 'firefox',
					serviceWorkers: 'block',
					reducedMotion: scale === 2 ? 'reduce' : 'no-preference',
					colorScheme: grip === 'left' ? 'light' : 'dark'
				});
				await context.addInitScript(
					({ height, dark }) => {
						Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
						localStorage.setItem('lawcast-cookie-consent', 'declined');
						localStorage.setItem('lawcast-theme', dark ? 'dark' : 'light');
						const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
						Object.defineProperty(window, 'visualViewport', {
							configurable: true,
							value: viewport
						});
						Reflect.set(window, 'handheldViewport', viewport);
					},
					{ height: phone.height, dark: grip === 'right' }
				);
				const page = await context.newPage();
				try {
					await page.goto(`${baseURL}/notices?sortOrder=asc&startDate=2026-01-01`);
					await expect(page.locator('html')).toHaveAttribute('data-app-display', 'standalone');
					await page.addStyleTag({ content: `html { font-size: ${scale * 100}% !important; }` });
					info.annotations.push({
						type: 'scroll-model',
						description: await handheldScroll(page, browser.browserType().name(), grip)
					});
					await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
					await thumbTap(page, page.getByTestId('app-nav-more'), grip, true);
					const close = page.getByTestId('mobile-menu-close-bottom');
					await thumbTap(page, close, grip, true);
					await expect(page.getByTestId('mobile-navigation')).toHaveCount(0);
					await thumbTap(page, page.getByTestId('app-nav--notices'), grip, true);
					await expect(page).toHaveURL(/sortOrder=asc&startDate=2026-01-01/);
					await expect(page.getByTestId('notices-search-input')).not.toBeFocused();
					await page.getByTestId('notices-search-input').fill('초안 검색어');
					await page.getByTestId('notices-search-input').blur();
					await page.getByTestId('notices-filter-toggle').tap();
					const dialog = page.getByTestId('notices-filter-dialog');
					await expect(dialog).not.toHaveAttribute('data-modal-phase', /.+/);
					await thumbTap(page, page.getByTestId('notices-filters-reset'), grip);
					await expect(page.getByTestId('notices-sort-order')).toHaveValue('desc');
					await expect(page.getByTestId('notices-start-date')).toHaveValue('');
					await dialog.getByRole('button', { name: '취소', exact: true }).tap();
					await expect(dialog).toBeHidden();
					await expect(page.getByTestId('notices-search-input')).toHaveValue('초안 검색어');
					await page.getByTestId('notices-filter-toggle').tap();
					await expect(dialog).not.toHaveAttribute('data-modal-phase', /.+/);
					await expect(page.getByTestId('notices-sort-order')).toHaveValue('asc');
					await expect(page.getByTestId('notices-start-date')).toHaveValue('2026-01-01');
					await thumbTap(page, page.getByTestId('notices-filters-reset'), grip);
					await thumbTap(page, page.getByTestId('notices-filters-apply'), grip);
					await expect(page).toHaveURL(/sortOrder=desc/);
					await expect(dialog).toBeHidden();
					await expect(page.getByTestId('notices-search-input')).toHaveValue('초안 검색어');
					await page.getByTestId('notices-search-input').fill('원문');
					await page.evaluate(() => {
						const viewport = Reflect.get(window, 'handheldViewport');
						viewport.height -= 300;
						viewport.dispatchEvent(new Event('resize'));
					});
					await expect(page.getByTestId('app-navigation')).toBeHidden();
					await expect(page.getByTestId('notices-search-input')).toHaveValue('원문');
					await page.evaluate(() => {
						const viewport = Reflect.get(window, 'handheldViewport');
						viewport.height += 300;
						viewport.dispatchEvent(new Event('resize'));
					});
					await expect(page.getByTestId('app-navigation')).toBeVisible();
					await page.getByTestId('notices-search-input').blur();
					await page.screenshot({ path: info.outputPath('handheld-list.png'), fullPage: true });
					await page.screenshot({ path: info.outputPath('handheld-viewport.png') });
				} finally {
					await context.close();
				}
			});
		}
	}
}

storageTest(
	'offers explicit saved-original refresh and preserves the old record on failure',
	async ({ storagePage: page }) => {
		await page.goto('/notices/2210001');
		await expect(page.getByTestId('save-notice')).toBeEnabled();
		await page.getByTestId('save-notice').tap();
		await expect(page.getByTestId('notice-saved-at')).toBeVisible();
		await page.evaluate(async () => {
			const cache = await caches.open('lawcast-saved-notices-v1');
			const key = '/__saved-notices/2210001';
			const record = await (await cache.match(key))!.json();
			record.content = '이전에 저장한 원문';
			await cache.put(key, new Response(JSON.stringify(record)));
		});
		await page.reload();
		const refresh = page.getByTestId('refresh-saved-notice');
		await expect(refresh).toHaveText('현재 보는 원문으로 갱신');
		await page.evaluate(() => {
			const put = Cache.prototype.put;
			Reflect.set(window, 'originalCachePut', put);
			Cache.prototype.put = async () => {
				throw new DOMException('Test quota failure', 'QuotaExceededError');
			};
		});
		await refresh.tap();
		const readContent = () =>
			page.evaluate(
				async () =>
					(
						await (await (
							await caches.open('lawcast-saved-notices-v1')
						).match('/__saved-notices/2210001'))!.json()
					).content as string
			);
		await expect.poll(readContent).toBe('이전에 저장한 원문');
		await expect(refresh).toBeEnabled();
		await page.evaluate(() => {
			Cache.prototype.put = Reflect.get(window, 'originalCachePut');
		});
		await refresh.tap();
		await expect(refresh).toHaveCount(0);
		expect(await readContent()).not.toBe('이전에 저장한 원문');
	}
);

test('reuses the app bar for explicit reading tools and restores navigation', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
	await page.goto('/notices/2210001');
	await page.getByTestId('reader-tools-toggle').tap();
	await thumbTap(page, page.getByTestId('reader-save'), 'right', true);
	await expect(page.getByTestId('save-notice')).toBeFocused();
	await thumbTap(page, page.getByTestId('reader-navigation'), 'left', true);
	await expect(page.getByTestId('app-nav-more')).toBeVisible();
	await expect(page.getByTestId('reader-back')).toHaveCount(0);
});

test('keeps iOS installation help available after dismissing the installation offer', async ({
	page
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'userAgent', {
			value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
		});
		localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now()));
	});
	await page.goto('/webhook');
	await expect(page.getByTestId('pwa-install-prompt')).toHaveCount(0);
	await expect(page.getByTestId('push-ios-install-help')).toContainText('홈 화면에 추가');
});

test('uses CloseWatcher when available and retains Escape fallback', async ({ page }, info) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'standalone', { value: true });
		const Native = Reflect.get(window, 'CloseWatcher') as (new () => EventTarget) | undefined;
		if (!Native) return;
		Reflect.set(
			window,
			'CloseWatcher',
			class extends Native {
				constructor() {
					super();
					Reflect.set(window, 'menuCloseWatcher', this);
				}
			}
		);
	});
	await page.goto('/notices');
	await page.getByTestId('app-nav-more').tap();
	const native = await page.evaluate(() => {
		const watcher = Reflect.get(window, 'menuCloseWatcher');
		if (!watcher) return false;
		watcher.requestClose();
		return true;
	});
	info.annotations.push({
		type: 'back-model',
		description: native
			? 'native CloseWatcher.requestClose; not hardware Back'
			: 'Escape fallback; CloseWatcher absent'
	});
	if (!native) await page.keyboard.press('Escape');
	await expect(page.getByTestId('mobile-navigation')).toHaveCount(0);
	await expect(page.getByTestId('app-nav-more')).toBeFocused();
	await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
});

test('uses bottom comparison controls without duplicating the sticky reader toolbar', async ({
	page
}, info) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
	await page.goto('/notices/2210004?cmpFrom=1&cmpTo=2');
	await page.getByTestId('reader-tools-toggle').tap();
	const field = page.getByTestId('text-diff-proposalReason');
	await thumbTap(page, page.getByTestId('reader-diff-next'), 'right', true);
	await expect(field.getByTestId('diff-hunk').nth(1)).toBeFocused();
	await expect(field.getByTestId('diff-navigation')).toBeHidden();
	await thumbTap(page, page.getByTestId('reader-diff-prev'), 'left', true);
	await expect(field.getByTestId('diff-hunk').first()).toBeFocused();
	await page.screenshot({ path: info.outputPath('comparison-thumb.png') });
	await page.getByTestId('reader-navigation').tap();
	await expect(field.getByTestId('diff-navigation')).toBeVisible();
});

storageTest(
	'keeps existing saves protected after a cache read failure until explicit retry',
	async ({ storagePage: page }) => {
		await page.addInitScript(() => {
			const match = Cache.prototype.match;
			Reflect.set(window, 'savedCacheMatch', match);
			Cache.prototype.match = async function (request, options) {
				if (String(request).includes('__saved-notices')) throw new Error('Test read failure');
				return match.call(this, request, options);
			};
		});
		await page.goto('/notices/2210001');
		await expect(page.getByTestId('save-notice')).toBeEnabled();
		await page.getByTestId('save-notice').tap();
		await expect(page.getByTestId('notice-saved-at')).toBeVisible();
		await page.reload();
		await expect(page.getByTestId('saved-notice-retry')).toBeVisible();
		await expect(page.getByTestId('save-notice')).toBeDisabled();
		await page.evaluate(() => {
			Cache.prototype.match = Reflect.get(window, 'savedCacheMatch');
		});
		await page.getByTestId('saved-notice-retry').tap();
		await expect(page.getByTestId('save-notice')).toBeEnabled();
		await expect(page.getByTestId('save-notice')).toHaveText('저장한 원문 삭제');
	}
);

test('preserves a usable menu and reader across portrait and landscape rotation', async ({
	page
}, info) => {
	await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/notices/2210001');
	await page.getByTestId('reader-tools-toggle').tap();
	await page.setViewportSize({ width: 844, height: 390 });
	await expect(page.getByTestId('app-navigation')).toBeHidden();
	await expect(page.getByTestId('save-notice')).toBeEnabled();
	await page.setViewportSize({ width: 390, height: 844 });
	await thumbTap(page, page.getByTestId('reader-navigation'), 'right', true);
	await thumbTap(page, page.getByTestId('app-nav-more'), 'left', true);
	await page.setViewportSize({ width: 640, height: 360 });
	const close = page.getByTestId('mobile-menu-close-bottom');
	await thumbTap(page, close, 'right', true);
	await expect(page.getByTestId('mobile-navigation')).toHaveCount(0);
	await page.screenshot({ path: info.outputPath('landscape.png') });
});

test('keeps enlarged reading tools touchable and returns to the original list context', async ({
	page,
	browserName
}, info) => {
	await page.setViewportSize({ width: 320, height: 740 });
	await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
	await page.goto('/notices?limit=20&sortOrder=desc');
	await handheldScroll(page, browserName, 'left');
	const link = page.getByTestId('notice-detail-link-2210003');
	// Materialize the target before recording geometry; WebKit does not scroll deferred rows here.
	await link.evaluate((node) =>
		window.scrollTo({ top: scrollY + node.getBoundingClientRect().top - 200, behavior: 'instant' })
	);
	await page.getByTestId('site-header').evaluate(async (node) => {
		await document.fonts.ready;
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
		);
		await Promise.allSettled(
			node.getAnimations({ subtree: true }).map((animation) => animation.finished)
		);
	});
	await expect(link).toBeInViewport({ ratio: 1 });
	await expect
		.poll(() =>
			link.evaluate((node) => {
				const box = node.getBoundingClientRect();
				return node.contains(
					document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
				);
			})
		)
		.toBe(true);
	await settleHandheldTarget(link);
	const before = (await link.boundingBox())!.y;
	await link.tap();
	await expect(page).toHaveURL('/notices/2210003');
	const textStyle = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	await page.getByTestId('reader-tools-toggle').tap();
	await thumbTap(page, page.getByTestId('reader-save'), 'right', true);
	await expect(page.getByTestId('save-notice')).toBeFocused();
	await page.screenshot({ path: info.outputPath('reader-200percent.png') });
	await textStyle.evaluate((node) => {
		node.parentNode?.removeChild(node);
	});
	await expect(page.locator('html')).toHaveCSS('font-size', '16px');
	await thumbTap(page, page.getByTestId('reader-back'), 'left', true);
	await expect(page).toHaveURL('/notices?limit=20&sortOrder=desc');
	await expect.poll(async () => Math.abs((await link.boundingBox())!.y - before)).toBeLessThan(3);
	await expect(page.getByTestId('app-nav-more')).toBeVisible();
});
