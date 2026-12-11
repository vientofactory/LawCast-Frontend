import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { measureContrast } from './helpers/contrast.ts';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { BRAND_ARC, BRAND_LETTER, BRAND_DOT } from '../src/lib/brand-symbol.js';

async function openApp(page: Page) {
	await page.goto('/');
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
		if (!navigator.serviceWorker.controller) {
			await new Promise<void>((resolve) =>
				navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
					once: true
				})
			);
		}
	});
}

// Headless Chromium does not display OS installation dialogs. Exercise the
// browser event contract separately from the real worker and manifest checks.
async function offerInstall(page: Page, outcome = 'accepted', fail = false) {
	await page.evaluate(
		({ outcome, fail }) => {
			const event = new Event('beforeinstallprompt', { cancelable: true });
			Object.assign(event, {
				prompt: async () => {
					document.documentElement.dataset.pwaPromptCalls = String(
						Number(document.documentElement.dataset.pwaPromptCalls || 0) + 1
					);
					if (!navigator.userActivation.isActive) throw new Error('Missing user gesture');
					if (fail) throw new Error('Prompt unavailable');
				},
				userChoice: Promise.resolve({ outcome })
			});
			window.dispatchEvent(event);
		},
		{ outcome, fail }
	);
}

test.describe('PWA', () => {
	test('theme bootstraps match the app palette before hydration, including blocked storage', () => {
		for (const file of ['src/app.html', 'static/pwa-start.html', 'static/offline.html']) {
			const html = readFileSync(file, 'utf8');
			const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
			for (const system of ['light', 'dark']) {
				for (const saved of [null, 'light', 'dark', 'invalid', 'blocked']) {
					const expected = saved === 'light' || saved === 'dark' ? saved : system;
					const root = { dataset: { theme: '' }, style: { colorScheme: '' } };
					const meta = {
						content: '',
						setAttribute(_name: string, value: string) {
							this.content = value;
						}
					};
					const localStorage = {
						getItem() {
							if (saved === 'blocked') throw new Error('Storage blocked');
							return saved;
						}
					};
					const matchMedia = () => ({ matches: system === 'dark' });
					runInNewContext(script, {
						window: { localStorage, matchMedia },
						localStorage,
						matchMedia,
						document: { documentElement: root, querySelector: () => meta }
					});
					expect(root.dataset.theme).toBe(expected);
					expect(root.style.colorScheme).toBe(expected);
					expect(meta.content).toBe(expected === 'dark' ? '#242526' : '#ffffff');
				}
			}
		}
	});

	for (const saved of ['light', 'dark'] as const) {
		test(`theme chrome follows saved ${saved} mode through toggles and reloads`, async ({
			page
		}) => {
			await page.emulateMedia({ colorScheme: saved === 'light' ? 'dark' : 'light' });
			await page.addInitScript((value) => {
				if (!localStorage.getItem('lawcast-theme')) localStorage.setItem('lawcast-theme', value);
			}, saved);
			await openApp(page);
			const chrome = page.locator('meta[name="theme-color"]');
			await expect(chrome).toHaveCount(1);
			await expect(chrome).toHaveAttribute('content', saved === 'dark' ? '#242526' : '#ffffff');
			const next = saved === 'light' ? 'dark' : 'light';
			await expect(async () => {
				if ((await page.locator('html').getAttribute('data-theme')) !== next)
					await page.getByRole('switch', { name: /테마로 전환/ }).click();
				await expect(page.locator('html')).toHaveAttribute('data-theme', next);
			}).toPass();
			await expect(chrome).toHaveAttribute('content', next === 'dark' ? '#242526' : '#ffffff');
			await page.reload();
			await expect(chrome).toHaveAttribute('content', next === 'dark' ? '#242526' : '#ffffff');
			await page.setViewportSize({ width: 375, height: 812 });
			await page.emulateMedia({ colorScheme: saved });
			await expect(chrome).toHaveAttribute('content', next === 'dark' ? '#242526' : '#ffffff');
			await page.context().setOffline(true);
			await page.goto('/notices?theme-offline');
			await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
			await expect(chrome).toHaveAttribute('content', next === 'dark' ? '#242526' : '#ffffff');
			await expect(page.locator('body')).toHaveCSS(
				'background-color',
				next === 'dark' ? 'rgb(36, 37, 38)' : 'rgb(255, 255, 255)'
			);
		});
	}

	test('theme chrome tracks system changes without a saved preference', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await openApp(page);
		const chrome = page.locator('meta[name="theme-color"]');
		await expect(chrome).toHaveAttribute('content', '#ffffff');
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(chrome).toHaveAttribute('content', '#242526');
		await page.emulateMedia({ colorScheme: 'light' });
		await expect(chrome).toHaveAttribute('content', '#ffffff');
	});

	test('theme controls still work when storage is blocked', async ({ page }) => {
		await page.addInitScript(() => {
			Storage.prototype.getItem = Storage.prototype.setItem = () => {
				throw new Error('Storage blocked');
			};
		});
		await page.emulateMedia({ colorScheme: 'dark' });
		await openApp(page);
		await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#242526');
		await expect(async () => {
			if ((await page.locator('html').getAttribute('data-theme')) !== 'light')
				await page.getByRole('switch', { name: /테마로 전환/ }).click();
			await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
		}).toPass();
	});

	test('traces the symbol while keeping the wordmark and tagline static', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await openApp(page);
		const heading = page.getByTestId('brand-heading');
		const bounds = await heading.boundingBox();
		for (const part of ['brand-wordmark', 'brand-tagline']) {
			expect(
				await heading.getByTestId(part).evaluate((node) => ({
					opacity: getComputedStyle(node).opacity,
					animations: node.getAnimations().length
				}))
			).toEqual({ opacity: '1', animations: 0 });
		}
		expect(await heading.boundingBox()).toEqual(bounds);
		const contrast = await measureContrast(page, { selector: '[data-testid="brand-tagline"]' });
		expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
	});

	test('keeps the symbol static on initial load and client navigation', async ({ page }) => {
		await openApp(page);
		await page.evaluate(() => {
			document.documentElement.dataset.brandDocument = 'same';
		});
		expect(
			await page
				.getByTestId('brand-heading')
				.evaluate((node) => node.getAnimations({ subtree: true }).length)
		).toBe(0);
		await page.getByTestId('nav-link-webhook').click();
		await expect(page).toHaveURL(/\/webhook$/);

		expect(await page.evaluate(() => document.documentElement.dataset.brandDocument)).toBe('same');
		expect(
			await page
				.getByTestId('brand-heading')
				.evaluate((node) => node.getAnimations({ subtree: true }).length)
		).toBe(0);
		expect(
			await page.getByTestId('brand-tagline').evaluate((node) => getComputedStyle(node).opacity)
		).toBe('1');
	});

	test('shows the complete logo immediately when reduced motion is requested', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await openApp(page);
		const brand = page.getByTestId('site-brand').getByTestId('brand-logo');
		expect(
			await page
				.getByTestId('brand-heading')
				.evaluate((node) => node.getAnimations({ subtree: true }).length)
		).toBe(0);
		expect(
			await page.getByTestId('brand-tagline').evaluate((node) => getComputedStyle(node).opacity)
		).toBe('1');
		expect(await brand.evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);
		for (const part of ['brand-arc', 'brand-letter', 'brand-dot', 'brand-wordmark']) {
			expect(await brand.getByTestId(part).evaluate((node) => getComputedStyle(node).opacity)).toBe(
				'1'
			);
		}
	});

	test('stops hover playback when reduced motion is enabled', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await openApp(page);
		const brand = page.getByTestId('site-brand').getByTestId('brand-logo');
		await expect(brand.getByTestId('brand-symbol')).toHaveAttribute('data-motion-ready', 'true');
		await page.getByTestId('site-brand').hover();
		await expect
			.poll(() => brand.evaluate((node) => node.getAnimations({ subtree: true }).length))
			.toBe(5);
		await page.getByTestId('brand-heading').evaluate((node) => {
			for (const animation of node.getAnimations({ subtree: true })) {
				animation.pause();
				animation.currentTime = 500;
			}
		});
		expect(
			await brand.getByTestId('brand-wordmark').evaluate((node) => getComputedStyle(node).opacity)
		).toBe('1');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await expect
			.poll(() => brand.evaluate((node) => node.getAnimations({ subtree: true }).length))
			.toBe(0);
		expect(
			await page
				.getByTestId('brand-heading')
				.evaluate((node) => node.getAnimations({ subtree: true }).length)
		).toBe(0);
		expect(
			await page.getByTestId('brand-tagline').evaluate((node) => getComputedStyle(node).opacity)
		).toBe('1');
		expect(await brand.evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);
		for (const part of ['brand-arc', 'brand-letter', 'brand-dot', 'brand-wordmark']) {
			expect(
				await brand.getByTestId(part).evaluate((node) => {
					const style = getComputedStyle(node);
					return { opacity: style.opacity, transform: style.transform, clip: style.clipPath };
				})
			).toEqual({ opacity: '1', transform: 'none', clip: 'none' });
		}
		await expect(brand.locator('.lc-brand-echo')).toHaveCount(0);
	});

	test('renders brand assets in both themes and at mobile size', async ({ page }, testInfo) => {
		await openApp(page);
		for (const theme of ['light', 'dark']) {
			await page.evaluate((theme) => {
				document.documentElement.dataset.theme = theme;
			}, theme);
			for (const region of ['site-brand', 'footer-brand']) {
				const logo = page.getByTestId(region).locator(`.lc-brand-${theme}`);
				await expect(logo).toHaveAttribute('src', `/brand/v2/wordmark-${theme}.svg`);
				await expect(logo).toBeVisible();
				expect(
					await logo.evaluate(async (img: HTMLImageElement) => {
						await img.decode();
						return [img.naturalWidth, img.naturalHeight];
					})
				).toEqual([179, 64]);
			}
			await page
				.getByTestId('site-brand')
				.screenshot({ path: testInfo.outputPath(`brand-${theme}.png`) });
		}
		await page.setViewportSize({ width: 375, height: 812 });
		await expect(page.getByTestId('site-brand')).toBeVisible();
		await page.screenshot({ path: testInfo.outputPath('brand-mobile.png') });
		for (const [src, size] of [
			['/brand/v2/favicon.png', 32],
			['/brand/v2/apple-touch-icon.png', 180],
			['/brand/v2/badge-96.png', 96]
		] as const) {
			const result = await page.evaluate(async (src) => {
				const image = new Image();
				image.src = src;
				await image.decode();
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const ctx = canvas.getContext('2d')!;
				ctx.drawImage(image, 0, 0);
				const data = ctx.getImageData(0, 0, image.width, image.height).data;
				let white = true;
				let opaque = false;
				for (let i = 0; i < data.length; i += 4) {
					if (data[i + 3]) white &&= data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255;
					opaque ||= data[i + 3] === 255;
				}
				return { size: [image.width, image.height], corner: data[3], white, opaque };
			}, src);
			expect(result.size).toEqual([size, size]);
			if (src.includes('badge'))
				expect(result).toMatchObject({ corner: 0, white: true, opaque: true });
		}
	});

	test('replaces legacy icon caches and preserves unrelated caches', async ({ page }) => {
		await page.goto('/offline.html');
		await page.evaluate(async () => {
			await (
				await caches.open('lawcast-pwa-v2')
			).put('/brand/icon-192.png', new Response('old icon'));
			await caches.open('unrelated-cache');
			await (
				await caches.open('lawcast-saved-notices-v1')
			).put('/__saved-notices/2210001', new Response('selected original'));
		});
		await openApp(page);
		const names = await page.evaluate(() => caches.keys());
		expect(names).toContain('lawcast-pwa-v11');
		expect(names).toContain('lawcast-saved-notices-v1');
		expect(names).toContain('unrelated-cache');
		expect(names).not.toContain('lawcast-pwa-v2');
		expect(
			await page.evaluate(async () =>
				(
					await (await caches.open('lawcast-saved-notices-v1')).match('/__saved-notices/2210001')
				)?.text()
			)
		).toBe('selected original');
	});

	test('uses reachable brand assets in push notification options', async ({ request }) => {
		const handlers: Record<string, (event: unknown) => void> = {};
		const notifications: { title: string; options: Record<string, unknown> }[] = [];
		runInNewContext(readFileSync(new URL('../static/sw.js', import.meta.url), 'utf8'), {
			self: {
				addEventListener: (name: string, handler: (event: unknown) => void) => {
					handlers[name] = handler;
				},
				registration: {
					showNotification: async (title: string, options: Record<string, unknown>) => {
						notifications.push({ title, options });
					}
				}
			}
		});
		let pending: Promise<unknown> = Promise.resolve();
		handlers.push({
			data: { text: () => JSON.stringify({ title: 'Test notice', url: '/notices/2210001' }) },
			waitUntil: (promise: Promise<unknown>) => {
				pending = promise;
			}
		});
		await pending;
		expect(notifications[0]).toMatchObject({
			title: 'Test notice',
			options: {
				icon: '/brand/v2/icon-192.png',
				badge: '/brand/v2/badge-96.png',
				data: { url: '/notices/2210001' }
			}
		});
		for (const path of [notifications[0].options.icon, notifications[0].options.badge]) {
			const response = await request.get(String(path));
			expect(response.ok()).toBeTruthy();
			expect(response.headers()['content-type']).toContain('image/png');
		}
	});

	test('serves a discoverable installable manifest and existing brand icons', async ({
		page,
		request
	}) => {
		await openApp(page);
		expect(
			await page
				.locator('link[rel="manifest"]')
				.evaluate((link: HTMLLinkElement) => new URL(link.href).pathname)
		).toBe('/manifest.webmanifest');
		const response = await request.get('/manifest.webmanifest');
		expect(response.ok()).toBeTruthy();
		expect(response.headers()['content-type']).toContain('manifest+json');
		const manifest = await response.json();
		expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
			'/brand/v2/icon-192.png',
			'/brand/v2/icon-512.png'
		]);
		for (const [selector, path] of [
			['link[rel="icon"][type="image/png"]', '/brand/v2/favicon.png'],
			['link[rel="icon"][type="image/svg+xml"]', '/brand/v2/favicon.svg'],
			['link[rel="apple-touch-icon"]', '/brand/v2/apple-touch-icon.png']
		]) {
			expect(
				await page
					.locator(selector)
					.evaluate((link: HTMLLinkElement) => new URL(link.href).pathname)
			).toBe(path);
		}
		expect(manifest).toMatchObject({
			id: '/',
			start_url: '/pwa-start',
			scope: '/',
			display: 'standalone',
			lang: 'ko',
			theme_color: '#ffffff',
			background_color: '#ffffff'
		});
		expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual([
			'192x192',
			'512x512'
		]);
		for (const icon of manifest.icons) {
			expect(icon.src).toMatch(/^\/brand\//);
			const size = Number(icon.sizes.split('x')[0]);
			const dimensions = await page.evaluate(async (src) => {
				const image = new Image();
				image.src = src;
				await image.decode();
				return [image.naturalWidth, image.naturalHeight];
			}, icon.src);
			expect(dimensions).toEqual([size, size]);
		}
		const cdp = await page.context().newCDPSession(page);
		const parsed = await cdp.send('Page.getAppManifest');
		expect(parsed.errors).toEqual([]);
		expect(JSON.parse(parsed.data!)).toMatchObject({ name: manifest.name });
		const eligibility = await cdp.send('Page.getInstallabilityErrors');
		expect(eligibility.installabilityErrors).toEqual([]);
	});

	test('serves the offline document after platform HTML normalization', async ({ request }) => {
		const response = await request.get('/offline.html');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('text/html');
		expect(await response.text()).toContain('data-testid="pwa-offline-page"');
		if (process.env.PWA_CLOUDFLARE === '1')
			expect(new URL(response.url()).pathname).toBe('/offline');
	});

	test('registers one root-scoped push worker on ordinary pages', async ({ page }) => {
		await openApp(page);
		const registrations = await page.evaluate(async () =>
			(await navigator.serviceWorker.getRegistrations()).map((registration) => ({
				scope: new URL(registration.scope).pathname,
				script: new URL(registration.active!.scriptURL).pathname,
				push: 'pushManager' in registration
			}))
		);
		expect(registrations).toEqual([{ scope: '/', script: '/sw.js', push: true }]);
		await page.goto('/webhook');
		expect(
			await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
		).toBe(1);
	});

	test('serves the launch document after platform HTML normalization', async ({ request }) => {
		const response = await request.get('/pwa-start.html');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('text/html');
		expect(await response.text()).toContain('data-testid="pwa-loading-page"');
		if (process.env.PWA_CLOUDFLARE === '1')
			expect(new URL(response.url()).pathname).toBe('/pwa-start');
	});

	for (const path of ['/pwa-start', '/pwa-start.html']) {
		test(`recovers a cold launch with a missing cached document at ${path}`, async ({
			page,
			context
		}) => {
			await openApp(page);
			await page.evaluate(async () => {
				for (const name of await caches.keys()) {
					if (name.startsWith('lawcast-pwa-')) {
						await (await caches.open(name)).delete('/pwa-start.html');
					}
				}
			});
			const session = await context.newCDPSession(page);
			await session.send('ServiceWorker.enable');
			await session.send('ServiceWorker.stopAllWorkers');
			await session.detach();
			const response = await page.goto(`${path}?pwa-test=cache-miss#cold`, { waitUntil: 'commit' });
			expect(response!.status()).toBe(200);
			expect(response!.fromServiceWorker()).toBeTruthy();
			await expect(page).toHaveURL('/?pwa-test=cache-miss#cold');
			await expect(page.getByTestId('app-route-container')).toBeVisible();
		});
	}

	test('loops the header symbol assembly smoothly and respects reduced motion', async ({
		browser
	}, testInfo) => {
		// Disable only launch JavaScript so the standalone document stays available
		// for deterministic CSS timeline checks without a replacement navigation.
		const context = await browser.newContext({
			javaScriptEnabled: false,
			viewport: { width: 375, height: 812 }
		});
		try {
			const page = await context.newPage();
			await page.emulateMedia({ reducedMotion: 'no-preference' });
			await page.goto(new URL('/pwa-start.html', testInfo.project.use.baseURL).href);
			const symbol = page.getByTestId('pwa-loading-symbol');
			await expect(symbol.locator('.lc-brand-arc')).toHaveAttribute('d', BRAND_ARC);
			await expect(symbol.locator('.lc-brand-letter')).toHaveAttribute('d', BRAND_LETTER);
			for (const [key, value] of Object.entries(BRAND_DOT)) {
				await expect(symbol.locator('.lc-brand-dot')).toHaveAttribute(key, String(value));
			}
			await expect(page.locator('main')).toHaveText('다시 시도');
			await expect(page.locator('main img, main h1, .spinner')).toHaveCount(0);
			const bounds = await symbol.boundingBox();
			const states: Record<number, string[]> = {};
			for (const time of [0, 650, 1100, 1700, 2300, 2800, 3000, 4700]) {
				states[time] = await symbol.evaluate((node, time) => {
					for (const animation of node.getAnimations({ subtree: true })) {
						animation.pause();
						animation.currentTime = time;
					}
					return ['.lc-brand-arc', '.lc-brand-letter', '.lc-brand-dot'].map(
						(part) => getComputedStyle(node.querySelector(part)!).opacity
					);
				}, time);
				expect(await symbol.boundingBox()).toEqual(bounds);
			}
			expect(states[0]).toEqual(['0', '0', '0']);
			expect(Number(states[650][0])).toBeGreaterThan(0.9);
			expect(states[650][2]).toBe('0');
			expect(Number(states[1100][2])).toBeGreaterThan(0);
			expect(states[1700]).toEqual(['1', '1', '1']);
			expect(Number(states[2800][0])).toBeLessThan(0.1);
			expect(states[3000]).toEqual(states[0]);
			expect(states[4700]).toEqual(states[1700]);
			for (const colorScheme of ['light', 'dark'] as const) {
				await page.emulateMedia({ colorScheme });
				await page.screenshot({
					path: testInfo.outputPath(`launch-symbol-${colorScheme}.png`),
					animations: 'allow'
				});
			}
			await page.emulateMedia({ reducedMotion: 'reduce' });
			expect(await symbol.evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0);
			for (const part of ['.lc-brand-arc', '.lc-brand-letter', '.lc-brand-dot']) {
				expect(await symbol.locator(part).evaluate((node) => getComputedStyle(node).opacity)).toBe(
					'1'
				);
			}
			const retry = page.getByTestId('pwa-loading-retry');
			await expect(retry).toBeHidden();
			await expect(page.getByRole('link', { name: '다시 시도' })).toHaveCount(0);
			await retry.evaluate((node) => {
				const animation = node.getAnimations()[0];
				animation.pause();
				animation.currentTime = 14999;
			});
			await expect(retry).toBeHidden();
			const reservedBounds = await symbol.boundingBox();
			await retry.evaluate((node) => {
				node.getAnimations()[0].currentTime = 15000;
			});
			await expect(retry).toBeVisible();
			await expect(page.getByRole('link', { name: '다시 시도' })).toHaveCount(1);
			expect(await symbol.boundingBox()).toEqual(reservedBounds);
		} finally {
			await context.close();
		}
	});

	test('paints the cached launch screen while the home response is delayed', async ({
		page
	}, testInfo) => {
		await openApp(page);
		await page.setViewportSize({ width: 375, height: 812 });
		await page.evaluate(() => localStorage.setItem('lawcast-theme', 'dark'));
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		const cdp = await page.context().newCDPSession(page);
		// Locator assertions wait for pending navigation. Inspect the still-painted
		// launch document directly while its replacement waits for HTTP headers.
		const launchState = async () => {
			const result = await cdp.send('Runtime.evaluate', {
				expression: `JSON.stringify({
					text: document.querySelector('main')?.textContent.trim(),
					theme: document.documentElement.dataset.theme,
					background: document.body && getComputedStyle(document.body).backgroundColor,
					animation: document.querySelector('.lc-brand-arc') && getComputedStyle(document.querySelector('.lc-brand-arc')).animationName,
					retryHidden: getComputedStyle(document.querySelector('[data-testid="pwa-loading-retry"]')).visibility === 'hidden'
				})`,
				returnByValue: true
			});
			return result.result.value ? JSON.parse(result.result.value) : {};
		};
		const response = await page.goto('/pwa-start?pwa-test=slow#launch', { waitUntil: 'commit' });
		expect(response!.fromServiceWorker()).toBeTruthy();
		await expect.poll(launchState).toMatchObject({
			text: '다시 시도',
			theme: 'dark',
			background: 'rgb(36, 37, 38)',
			animation: 'lc-launch-arc',
			retryHidden: true
		});
		await new Promise((resolve) => setTimeout(resolve, 1700));
		const assembled = await cdp.send('Page.captureScreenshot');
		await new Promise((resolve) => setTimeout(resolve, 1500));
		const screenshot = await cdp.send('Page.captureScreenshot');
		expect(screenshot.data).not.toBe(assembled.data);
		writeFileSync(
			testInfo.outputPath('cached-launch-dark-mobile.png'),
			Buffer.from(screenshot.data, 'base64')
		);
		await expect(page.getByTestId('pwa-loading-retry')).toBeVisible({ timeout: 16_000 });
		await expect(page).toHaveURL('/?pwa-test=slow#launch', { timeout: 25_000 });
		await expect(page.getByTestId('app-route-container')).toBeVisible();
		await expect(page.getByTestId('pwa-loading-page')).toHaveCount(0);
		await expect(page.locator('head title')).toHaveCount(1);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.getByTestId('nav-link-webhook').click();
		await expect(page).toHaveURL('/webhook');
	});

	test('keeps animating until uncached styles finish and transfers each response once', async ({
		page,
		request
	}) => {
		await openApp(page);
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Network.enable');
		await cdp.send('Network.clearBrowserCache');
		await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
		await request.post('/__pwa-test/state', { data: { cssDelay: 4000 } });
		const target = '/?pwa-test=assets-slow';
		let committedAt = 0;
		page.on('framenavigated', (frame) => {
			if (frame === page.mainFrame() && frame.url().endsWith(target)) committedAt = Date.now();
		});
		const navigation = page.waitForResponse(
			(response) => response.url().endsWith(target) && response.request().isNavigationRequest()
		);
		try {
			await page.goto('/pwa-start?pwa-test=assets-slow', { waitUntil: 'domcontentloaded' });
			await expect
				.poll(async () => {
					const stats = await (await request.get('/__pwa-test/state')).json();
					return stats.requests.filter((entry: { style: boolean }) => entry.style).length;
				})
				.toBeGreaterThan(0);
			const animationTime = () =>
				page
					.locator('.lc-brand-arc')
					.evaluate((node) => Number(node.getAnimations()[0].currentTime));
			const first = await animationTime();
			await new Promise((resolve) => setTimeout(resolve, 2300));
			expect((await animationTime()) - first).toBeGreaterThan(2100);
			await expect(page).toHaveURL('/pwa-start?pwa-test=assets-slow');
			await expect(page.getByTestId('pwa-loading-retry')).toBeHidden();
			const response = await navigation;
			expect(response.status()).toBe(200);
			expect(response.headers()['content-security-policy']).toBe("frame-ancestors 'self'");
			expect(response.headers()['x-pwa-test-target']).toBe(target);
			await expect(page.getByTestId('app-route-container')).toBeVisible();
			await expect(page.getByTestId('pwa-loading-retry')).toHaveCount(0);
			const stats = await (await request.get('/__pwa-test/state')).json();
			const styles = stats.requests.filter((entry: { style: boolean }) => entry.style);
			expect(styles.length).toBeGreaterThan(0);
			expect(new Set(styles.map((entry: { path: string }) => entry.path)).size).toBe(styles.length);
			for (const entry of styles) {
				expect(entry.finish).not.toBeNull();
				expect(committedAt).toBeGreaterThanOrEqual(entry.finish);
			}
			expect(
				stats.requests.filter(
					(entry: { path: string; mode: string }) => entry.path === target && entry.mode === 'cors'
				)
			).toHaveLength(1);
			expect(
				stats.requests.filter(
					(entry: { path: string; mode: string }) =>
						entry.path === target && entry.mode === 'navigate'
				)
			).toHaveLength(0);
			const storedPaths = await page.evaluate(async () => {
				const stores = await Promise.all((await caches.keys()).map((name) => caches.open(name)));
				return (await Promise.all(stores.map((store) => store.keys())))
					.flat()
					.map((entry) => new URL(entry.url).pathname);
			});
			expect(storedPaths.some((path) => path === '/' || path.startsWith('/_app/'))).toBe(false);
			await request.post('/__pwa-test/state', { data: {} });
			await page.reload();
			const replay = await (await request.get('/__pwa-test/state')).json();
			expect(
				replay.requests.filter(
					(entry: { path: string; mode: string }) =>
						entry.path === target && entry.mode === 'navigate'
				)
			).toHaveLength(1);
		} finally {
			await request.post('/__pwa-test/state', { data: {} });
		}
	});

	test('keeps the loader active after stylesheet failure and retries preparation', async ({
		page,
		request
	}) => {
		await openApp(page);
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Network.clearBrowserCache');
		await request.post('/__pwa-test/state', { data: { cssFailure: true } });
		try {
			await page.goto('/pwa-start?pwa-test=retry', { waitUntil: 'domcontentloaded' });
			await expect(page.getByTestId('pwa-loading-retry')).toHaveAttribute(
				'aria-label',
				'불러오지 못했습니다. 다시 시도'
			);
			await expect(page.getByTestId('pwa-loading-symbol')).toBeVisible();
			await expect(page).toHaveURL('/pwa-start?pwa-test=retry');
			await request.post('/__pwa-test/state', { data: {} });
			await page.getByTestId('pwa-loading-retry').click();
			await expect(page).toHaveURL('/?pwa-test=retry');
			await expect(page.getByTestId('app-route-container')).toBeVisible();
		} finally {
			await request.post('/__pwa-test/state', { data: {} });
		}
	});

	test('preserves HTTP error status and real redirects during launch', async ({ page }) => {
		await openApp(page);
		const error = page.waitForResponse(
			(response) =>
				response.url().endsWith('/?pwa-test=status') && response.request().isNavigationRequest()
		);
		await page.goto('/pwa-start?pwa-test=status', { waitUntil: 'domcontentloaded' });
		expect((await error).status()).toBe(503);
		await expect(page.getByTestId('app-route-container')).toBeVisible();
		await page.goto('/pwa-start?pwa-test=redirect', { waitUntil: 'domcontentloaded' });
		await expect(page).toHaveURL('/webhook');
		await expect(page.getByTestId('app-route-container')).toBeVisible();
	});

	test('keeps simultaneous launch responses scoped to their own windows', async ({
		page,
		context,
		request
	}) => {
		await openApp(page);
		const other = await context.newPage();
		await openApp(other);
		const cdp = await context.newCDPSession(page);
		await cdp.send('Network.clearBrowserCache');
		await request.post('/__pwa-test/state', { data: { cssDelay: 1000 } });
		try {
			const first = page.waitForResponse(
				(response) =>
					response.url().endsWith('/?pwa-test=client-a') && response.request().isNavigationRequest()
			);
			const second = other.waitForResponse(
				(response) =>
					response.url().endsWith('/?pwa-test=client-b') && response.request().isNavigationRequest()
			);
			await Promise.all([
				page.goto('/pwa-start?pwa-test=client-a', { waitUntil: 'domcontentloaded' }),
				other.goto('/pwa-start?pwa-test=client-b', { waitUntil: 'domcontentloaded' })
			]);
			expect((await first).headers()['x-pwa-test-target']).toBe('/?pwa-test=client-a');
			expect((await second).headers()['x-pwa-test-target']).toBe('/?pwa-test=client-b');
			await expect(page.getByTestId('app-route-container')).toBeVisible();
			await expect(other.getByTestId('app-route-container')).toBeVisible();
		} finally {
			await request.post('/__pwa-test/state', { data: {} });
			await other.close();
		}
	});

	test('rejects preparation messages sent outside the launch document', async ({
		page,
		request
	}) => {
		await openApp(page);
		await request.post('/__pwa-test/state', { data: {} });
		expect(
			await page.evaluate(
				() =>
					new Promise((resolve) => {
						const channel = new MessageChannel();
						channel.port1.onmessage = () => resolve('accepted');
						navigator.serviceWorker.controller!.postMessage(
							{ type: 'PREPARE_LAUNCH', url: '/?pwa-test=forbidden' },
							[channel.port2]
						);
						setTimeout(() => {
							channel.port1.close();
							resolve('rejected');
						}, 300);
					})
			)
		).toBe('rejected');
		const stats = await (await request.get('/__pwa-test/state')).json();
		expect(
			stats.requests.filter((entry: { path: string }) => entry.path.includes('forbidden'))
		).toHaveLength(0);
	});

	test('launches from cache offline and recovers with the existing retry', async ({
		page,
		context
	}) => {
		await openApp(page);
		await context.setOffline(true);
		const response = await page.goto('/pwa-start', { waitUntil: 'commit' });
		expect(response!.fromServiceWorker()).toBeTruthy();
		await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
		await context.setOffline(false);
		await page.getByTestId('pwa-offline-retry').click();
		await expect(page.getByTestId('app-route-container')).toBeVisible();
	});

	test('shows an offline fallback on deep navigation and recovers online', async ({
		page,
		context
	}) => {
		await openApp(page);
		await context.setOffline(true);
		await page.goto('/notices/2210001');
		await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
		const symbol = page.getByTestId('offline-brand').locator('svg');
		await expect(symbol).toBeVisible();
		await expect(symbol.locator('path').first()).toHaveAttribute('d', BRAND_ARC);
		await context.setOffline(false);
		await page.getByTestId('pwa-offline-retry').click();
		await expect(page.getByTestId('app-route-container')).toBeVisible();
	});

	test('fetches a missing offline document without replaying the platform redirect', async ({
		page
	}) => {
		await openApp(page);
		await page.evaluate(async () => {
			for (const name of await caches.keys()) {
				if (name.startsWith('lawcast-pwa-')) {
					await (await caches.open(name)).delete('/offline.html');
				}
			}
		});
		const response = await page.goto('/__pwa-test/network-failure');
		expect(response!.status()).toBe(200);
		expect(response!.fromServiceWorker()).toBeTruthy();
		await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
		await page.getByTestId('pwa-offline-retry').click();
		await expect(page.getByTestId('app-route-container')).toBeVisible();
	});

	test('caches only launch and offline assets and leaves API failures as network failures', async ({
		page,
		context
	}) => {
		await openApp(page);
		await page.evaluate(() => fetch('/api/version'));
		const cached = await page.evaluate(async () => {
			const names = await caches.keys();
			return (
				await Promise.all(
					names.map(async (name) =>
						(await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname)
					)
				)
			)
				.flat()
				.sort();
		});
		expect(cached).toEqual([
			'/brand/v2/badge-96.png',
			'/brand/v2/icon-192.png',
			'/brand/v2/icon-512.png',
			'/offline.html',
			'/pwa-start.html'
		]);
		await context.setOffline(true);
		expect(
			await page.evaluate(() =>
				fetch('/api/version').then(
					() => false,
					() => true
				)
			)
		).toBeTruthy();
	});

	test.describe('Samsung Internet installation', () => {
		test.beforeEach(async ({ page }) => {
			await page.addInitScript(() => {
				Object.defineProperty(navigator, 'userAgent', {
					value:
						'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36 SamsungBrowser/28.0'
				});
			});
		});

		test('keeps Samsung instructions collapsed until requested and fits a narrow screen', async ({
			page
		}) => {
			await page.setViewportSize({ width: 320, height: 640 });
			await openApp(page);
			const guide = page.getByTestId('pwa-samsung-install-help');
			const toggle = page.getByTestId('pwa-samsung-install-toggle');
			const instructions = page.getByTestId('pwa-samsung-install-instructions');
			await expect(toggle).toBeVisible();
			await expect(guide).not.toHaveAttribute('open', '');
			await expect(instructions).toBeHidden();
			await expect(guide).toContainText('삼성 인터넷');
			await expect(guide).toContainText('홈 화면');
			await expect(guide).toContainText('Chrome');
			await expect(page.getByTestId('pwa-install-button')).toBeVisible();
			await expect(page.getByTestId('pwa-install-button')).toBeEnabled();
			await expect(page.getByTestId('pwa-install-dismiss')).toBeInViewport();
			expect(
				await page
					.getByTestId('pwa-install-prompt')
					.evaluate((node) => node.scrollWidth <= node.clientWidth)
			).toBe(true);
			expect(await page.locator('html').getAttribute('data-pwa-prompt-calls')).toBeNull();
			await expect(page.getByTestId('pwa-install-prompt')).toHaveCSS('opacity', '1');
			await page.screenshot({ path: 'test-results/pwa-samsung-collapsed-320.png' });
			await toggle.click();
			await expect(instructions).toBeVisible();
			await expect(guide).not.toHaveAttribute('data-disclosure-state', 'opening');
			await expect(page.getByTestId('pwa-install-dismiss')).toBeInViewport();
			await page.screenshot({ path: 'test-results/pwa-samsung-expanded-320.png' });
			await toggle.focus();
			await page.keyboard.press('Enter');
			await expect(instructions).toBeHidden();
			await page.keyboard.press('Space');
			await expect(instructions).toBeVisible();
			await expect(guide).not.toHaveAttribute('data-disclosure-state', 'opening');
			await toggle.click();
			await expect(instructions).toBeHidden();
			await page.reload();
			await expect(instructions).toBeHidden();
			await page.setViewportSize({ width: 390, height: 844 });
			await expect(page.getByTestId('pwa-install-prompt')).toHaveCSS('opacity', '1');
			await page.screenshot({ path: 'test-results/pwa-samsung-collapsed.png' });
			await toggle.click();
			await expect(instructions).toBeVisible();
			await expect(guide).not.toHaveAttribute('data-disclosure-state', 'opening');
			await expect(page.getByTestId('pwa-install-dismiss')).toBeInViewport();
			await page.screenshot({ path: 'test-results/pwa-samsung-expanded.png' });
		});

		test('prefers an available native event and keeps guidance after a prompt failure', async ({
			page
		}) => {
			await openApp(page);
			await offerInstall(page, 'accepted', true);
			await page.getByTestId('pwa-install-button').click();
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
			await expect(
				page.getByRole('status').filter({ hasText: '설치 창을 열지 못했습니다.' })
			).toBeVisible();
			await expect(page.getByTestId('pwa-samsung-install-instructions')).toBeHidden();
			await expect(page.getByTestId('pwa-install-button')).toBeVisible();
			await expect(page.getByTestId('pwa-install-button')).toBeEnabled();
			await expect(page.locator('html')).toHaveAttribute('data-pwa-prompt-calls', '1');
			await offerInstall(page);
			await page.getByTestId('pwa-install-button').click();
			await expect(page.locator('html')).toHaveAttribute('data-pwa-prompt-calls', '2');
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
			await expect(page.getByTestId('pwa-install-button')).toBeVisible();
			await expect(page.getByTestId('pwa-install-button')).toBeEnabled();
			await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		});

		test('keeps the primary install action alongside separate guidance and prefers late native events', async ({
			page
		}) => {
			await openApp(page);
			const button = page.getByTestId('pwa-install-button');
			const instructions = page.getByTestId('pwa-samsung-install-instructions');
			await expect(button).toBeVisible();
			await expect(button).toBeEnabled();
			await expect(instructions).toBeHidden();
			await button.click();
			await expect(instructions).toBeVisible();
			await expect(
				page.getByRole('status').filter({ hasText: '브라우저 설치 창이 준비되지 않아' })
			).toBeVisible();
			expect(await page.locator('html').getAttribute('data-pwa-prompt-calls')).toBeNull();
			await offerInstall(page);
			await expect(
				page.getByRole('status').filter({ hasText: '브라우저 설치 창이 준비되지 않아' })
			).toHaveCount(0);
			await button.click();
			await expect(page.locator('html')).toHaveAttribute('data-pwa-prompt-calls', '1');
			await expect(button).toBeVisible();
			await button.click();
			await expect(instructions).toBeVisible();
			await expect(page.locator('html')).toHaveAttribute('data-pwa-prompt-calls', '1');
			await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		});

		test('snoozes manual guidance across reloads and restores it after expiry', async ({
			page
		}) => {
			await openApp(page);
			await page.getByTestId('pwa-install-dismiss').click();
			await offerInstall(page);
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			await page.reload();
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			await page.evaluate(() =>
				localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now() - 8 * 86400000))
			);
			await page.reload();
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
		});

		test('retains native dismissal cooldown for Samsung Internet', async ({ page }) => {
			await openApp(page);
			await offerInstall(page, 'dismissed');
			await page.getByTestId('pwa-install-button').click();
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			await page.reload();
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		});

		test('supports blocked storage and honors dismissal in the current session', async ({
			page
		}) => {
			await page.addInitScript(() => {
				Storage.prototype.getItem = Storage.prototype.setItem = () => {
					throw new Error('Storage blocked');
				};
			});
			await openApp(page);
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
			await page.getByTestId('pwa-install-dismiss').click();
			await offerInstall(page);
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		});

		for (const mode of ['standalone', 'ios-standalone', 'insecure', 'no-worker']) {
			test(`suppresses manual and native offers in ${mode} contexts`, async ({ page }) => {
				await page.addInitScript((mode) => {
					if (mode === 'standalone') {
						const original = window.matchMedia.bind(window);
						window.matchMedia = (query) => {
							const result = original(query);
							if (query === '(display-mode: standalone)')
								Object.defineProperty(result, 'matches', { value: true });
							return result;
						};
					} else if (mode === 'ios-standalone')
						Object.defineProperty(navigator, 'standalone', { value: true });
					else if (mode === 'insecure')
						Object.defineProperty(window, 'isSecureContext', { value: false });
					else delete (Navigator.prototype as unknown as { serviceWorker?: unknown }).serviceWorker;
				}, mode);
				await page.goto('/');
				await page.getByRole('switch', { name: /테마로 전환/ }).waitFor();
				await offerInstall(page);
				await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			});
		}

		test('clears manual guidance on installation without persisting an installed flag', async ({
			page
		}) => {
			await openApp(page);
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
			await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
			await offerInstall(page);
			await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			await page.reload();
			await expect(page.getByTestId('pwa-samsung-install-help')).toBeVisible();
		});
	});

	for (const agent of [
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 SamsungBrowser/30.0',
		'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
	]) {
		test(`does not show Samsung guidance for ${agent}`, async ({ page }) => {
			await page.addInitScript(
				(agent) => Object.defineProperty(navigator, 'userAgent', { value: agent }),
				agent
			);
			await openApp(page);
			await expect(page.getByTestId('pwa-samsung-install-help')).toHaveCount(0);
			if (agent.includes('iPhone')) {
				await expect(page.getByTestId('pwa-ios-install-help')).toBeVisible();
			} else {
				await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
			}
		});
	}

	test('waits for browser eligibility and invokes the native prompt only on click', async ({
		page
	}) => {
		await openApp(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeVisible();
		expect(await page.locator('html').getAttribute('data-pwa-prompt-calls')).toBeNull();
		await page.getByTestId('pwa-install-button').click();
		await expect(page.locator('html')).toHaveAttribute('data-pwa-prompt-calls', '1');
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
	});

	test('snoozes a declined offer across reloads and offers again after seven days', async ({
		page
	}) => {
		await openApp(page);
		await offerInstall(page);
		await page.getByTestId('pwa-install-dismiss').click();
		await page.reload();
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		await page.evaluate(() =>
			localStorage.setItem('lawcast-pwa-dismissed-at', String(Date.now() - 8 * 86400000))
		);
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeVisible();
	});

	test('snoozes a native dismissal without reusing the consumed event', async ({ page }) => {
		await openApp(page);
		await offerInstall(page, 'dismissed');
		await page.getByTestId('pwa-install-button').click();
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem('lawcast-pwa-dismissed-at')))
			.not.toBeNull();
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
	});

	test('hides the offer after installation', async ({ page }) => {
		await openApp(page);
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeVisible();
		await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
	});

	test('does not offer installation in standalone mode', async ({ page }) => {
		await page.addInitScript(() => {
			const original = window.matchMedia.bind(window);
			window.matchMedia = (query) => {
				const result = original(query);
				if (query === '(display-mode: standalone)')
					Object.defineProperty(result, 'matches', { value: true });
				return result;
			};
		});
		await openApp(page);
		await offerInstall(page);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
	});

	test('fits installation controls within a mobile viewport', async ({ page }) => {
		await page.setViewportSize({ width: 375, height: 812 });
		await openApp(page);
		await offerInstall(page);
		const offer = page.getByTestId('pwa-install-prompt');
		await expect(offer).toBeVisible();
		const bounds = await offer.boundingBox();
		expect(bounds!.x).toBeGreaterThanOrEqual(0);
		expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
		expect(
			await offer.evaluate((element) => element.scrollWidth <= element.clientWidth)
		).toBeTruthy();
		await expect(page.getByTestId('pwa-install-button')).toBeInViewport();
		await page.screenshot({ path: 'test-results/pwa-install-mobile.png' });
	});

	test('handles prompt errors and unavailable storage without breaking browsing', async ({
		page
	}) => {
		await openApp(page);
		await page.evaluate(() => {
			Storage.prototype.getItem = () => {
				throw new Error('Storage blocked');
			};
			Storage.prototype.setItem = () => {
				throw new Error('Storage blocked');
			};
		});
		await offerInstall(page, 'accepted', true);
		await page.getByTestId('pwa-install-button').click();
		await expect(page.getByTestId('pwa-install-error')).toContainText('설치 창을 열지 못했습니다.');
		await page.getByTestId('pwa-install-error').getByRole('button', { name: '알림 닫기' }).click();
		await expect(page.getByTestId('pwa-install-error')).toHaveCount(0);
		await expect(page.getByTestId('pwa-install-prompt')).toBeHidden();
	});
});

test('saves only a selected original and reads and deletes it offline', async ({
	page,
	context
}) => {
	await openApp(page);
	await page.goto('/notices/2210001');
	const save = page.getByTestId('save-notice');
	await expect(save).toBeEnabled();
	expect(await page.evaluate(() => caches.has('lawcast-saved-notices-v1'))).toBe(false);
	await save.click();
	await expect(save).toHaveText('저장한 원문 삭제');
	const saved = await page.evaluate(async () =>
		(await (
			await caches.open('lawcast-saved-notices-v1')
		).match('/__saved-notices/2210001'))!.json()
	);
	expect(Object.keys(saved).sort()).toEqual(['content', 'num', 'revision', 'savedAt', 'title']);
	expect(saved.num).toBe(2210001);
	expect(saved.content).toBeTruthy();
	await page.reload();
	await expect(save).toHaveText('저장한 원문 삭제');
	await context.setOffline(true);
	await page.goto('/notices/2210001');
	await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
	await expect(page.getByTestId('saved-notice-reader')).toBeVisible();
	await expect(page.getByTestId('saved-notice-content')).toHaveText(saved.content);
	await expect(page.getByTestId('saved-notice-source')).toHaveAttribute('href', '/notices/2210001');
	await page.getByTestId('delete-saved-2210001').click();
	await expect(page.getByTestId('saved-notice-reader')).toBeHidden();
	expect(
		await page.evaluate(async () =>
			(await caches.open('lawcast-saved-notices-v1')).keys().then((keys) => keys.length)
		)
	).toBe(0);
	await page.reload();
	await expect(page.getByTestId('saved-notice-reader')).toBeHidden();
});

test('renders stored originals as text rather than executable markup', async ({
	page,
	context
}) => {
	await openApp(page);
	await page.evaluate(async () => {
		await (
			await caches.open('lawcast-saved-notices-v1')
		).put(
			'/__saved-notices/2210001',
			new Response(
				JSON.stringify({
					num: 2210001,
					title: '<img src=x onerror="window.savedInjection=true">',
					content: '<script>window.savedInjection=true</script>원문',
					revision: null,
					savedAt: new Date().toISOString()
				})
			)
		);
	});
	await context.setOffline(true);
	await page.goto('/notices/2210001');
	await expect(page.getByTestId('saved-notice-content')).toHaveText(
		'<script>window.savedInjection=true</script>원문'
	);
	expect(await page.evaluate(() => Reflect.get(window, 'savedInjection'))).toBeUndefined();
	await expect(page.locator('#saved-title img')).toHaveCount(0);
});

test('keeps an editor intact until an available update is explicitly accepted', async ({
	page
}) => {
	await openApp(page);
	await page.goto('/notices');
	const input = page.getByTestId('notices-search-input');
	await input.fill('작성 중인 검색어');
	await page.route('**/_app/version.json', (route) =>
		route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({ version: 'explicit-update-regression' })
		})
	);
	const version = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/_app/version.json'
	);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	await version;
	const notice = page.getByTestId('app-update-status');
	await expect(notice).toBeAttached();
	await expect(notice).toBeHidden();
	await expect(input).toHaveValue('작성 중인 검색어');
	await input.blur();
	await expect(notice).toBeVisible();
	await input.focus();
	await expect(notice).toBeHidden();
	await expect(input).toHaveValue('작성 중인 검색어');
	await input.blur();
	await expect(notice).toBeVisible();
	page.once('dialog', (dialog) => dialog.dismiss());
	await notice.getByRole('button', { name: '새로고침', exact: true }).click();
	await expect(input).toHaveValue('작성 중인 검색어');
	await expect(page).toHaveURL('/notices');
});

test('reports a failed local save without claiming success or losing the original', async ({
	page
}) => {
	await openApp(page);
	await page.goto('/notices/2210001');
	const save = page.getByTestId('save-notice');
	await expect(save).toBeEnabled();
	await page.evaluate(() => {
		Object.defineProperty(caches, 'open', {
			configurable: true,
			value: async () => {
				throw new DOMException('Full', 'QuotaExceededError');
			}
		});
	});
	await save.click();
	await expect(
		page.getByText(
			'원문 저장을 변경하지 못했습니다. 기기 저장 공간과 브라우저 설정을 확인해 주세요.',
			{ exact: true }
		)
	).toBeVisible();
	await expect(save).toHaveText('오프라인 저장');
	await expect(page.getByTestId('notice-detail-proposal-reason')).toBeVisible();
	expect(await page.evaluate(() => caches.has('lawcast-saved-notices-v1'))).toBe(false);
});

async function seedOfflineReader(page: Page) {
	await page.evaluate(async () => {
		const cache = await caches.open('lawcast-saved-notices-v1');
		for (const num of [2210001, 2210002]) {
			await cache.put(
				'/__saved-notices/' + num,
				new Response(
					JSON.stringify({
						num,
						title: '개인정보 보호와 국민의 알 권리 보장을 위한 법률 일부개정법률안 ' + num,
						content:
							'제안이유\n국민이 쉽게 이해할 수 있는 법률을 만들기 위한 원문입니다.\n\n주요내용\n저장한 원문과 최신 온라인 정보는 다를 수 있습니다. '.repeat(
								8
							),
						revision: 1,
						savedAt: '2026-12-08T01:00:00.000Z'
					})
				)
			);
		}
	});
}

for (const theme of ['light', 'dark']) {
	test(`matches the online reading palette and typography in ${theme}`, async ({
		page,
		context
	}) => {
		await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
		await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
		await openApp(page);
		await page.goto('/notices/2210001');
		const online = await page.evaluate(() => {
			const css = getComputedStyle(document.documentElement);
			const content = getComputedStyle(
				document.querySelector('[data-testid="notice-detail-proposal-reason"]')!
			);
			return {
				tokens: Object.fromEntries(
					[
						'--lc-body-bg',
						'--lc-text-primary',
						'--lc-text-secondary',
						'--lc-text-muted',
						'--lc-text-accent',
						'--lc-surface-muted',
						'--lc-border-soft',
						'--lc-border-strong'
					].map((name) => [
						name,
						css
							.getPropertyValue(name)
							.trim()
							.replace(
								/^#([0-9a-f]{3})$/i,
								(_match, hex: string) => '#' + Array.from(hex, (digit) => digit + digit).join('')
							)
					])
				),
				font: getComputedStyle(document.body).fontFamily,
				size: content.fontSize,
				lineHeight: content.lineHeight
			};
		});
		await seedOfflineReader(page);
		await context.setOffline(true);
		await page.goto('/notices/2210001');
		await expect(page.getByTestId('saved-notice-reader')).toBeVisible();
		const offline = await page.evaluate((names) => {
			const css = getComputedStyle(document.documentElement);
			const content = getComputedStyle(document.querySelector('#saved-content')!);
			return {
				tokens: Object.fromEntries(
					names.map((name) => [
						name,
						css
							.getPropertyValue(name)
							.trim()
							.replace(
								/^#([0-9a-f]{3})$/i,
								(_match, hex: string) => '#' + Array.from(hex, (digit) => digit + digit).join('')
							)
					])
				),
				font: getComputedStyle(document.body).fontFamily,
				size: content.fontSize,
				lineHeight: content.lineHeight
			};
		}, Object.keys(online.tokens));
		expect(offline).toEqual(online);
		await expect(page.getByTestId('offline-brand')).toHaveAccessibleName('LawCast 홈');
		await expect(page.locator('#saved-title')).toBeFocused();
		for (const selector of ['#saved-content', '#saved-time', '#saved-status', '#saved-source'])
			expect((await measureContrast(page, { selector })).ratio).toBeGreaterThanOrEqual(4.5);
	});
}

for (const state of ['fallback', 'library', 'reader'] as const) {
	test(`audits every offline ${state} responsive state without network assets`, async ({
		page,
		context
	}, testInfo) => {
		test.setTimeout(180_000);
		await openApp(page);
		if (state !== 'fallback') await seedOfflineReader(page);
		await context.setOffline(true);
		const assets: string[] = [];
		page.on('request', (request) => {
			if (['stylesheet', 'script', 'font', 'image'].includes(request.resourceType()))
				assets.push(request.url());
		});
		await page.goto(
			state === 'reader'
				? '/notices/2210001'
				: state === 'library'
					? '/offline.html#saved'
					: '/notices?offline-design'
		);
		await expect(page.getByTestId('pwa-offline-page')).toBeVisible();
		const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
		expect(assets).toEqual([]);
	});
}

test('keeps offline library actions keyboard accessible and restores focus after deletion', async ({
	page,
	context
}) => {
	await openApp(page);
	await seedOfflineReader(page);
	await context.setOffline(true);
	await page.goto('/offline.html#saved');
	const open = page.getByTestId('open-saved-2210001');
	await open.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('#saved-title')).toBeFocused();
	await page.getByTestId('delete-saved-2210001').click();
	await expect(page.getByTestId('open-saved-2210002')).toBeFocused();
	await expect(page.getByTestId('saved-notice-reader')).toBeHidden();
	await page.getByTestId('delete-saved-2210002').click();
	await expect(page.locator('#saved-library-heading')).toBeFocused();
	await expect(page.getByTestId('saved-notices-list').locator('li')).toHaveCount(0);
	await page.reload();
	await expect(page.getByTestId('saved-notices-status')).toContainText('저장한 법안이 없습니다');
});

test('audits the empty offline library at every responsive size', async ({
	page,
	context
}, testInfo) => {
	test.setTimeout(180_000);
	await openApp(page);
	await context.setOffline(true);
	await page.goto('/offline.html#saved');
	await expect(page.getByTestId('saved-notices-status')).toContainText('저장한 법안이 없습니다');
	const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
	expect(result.runs).toHaveLength(40);
	expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
	await expect(page.getByTestId('saved-notices-list').locator('button')).toHaveCount(0);
});

for (const device of ['iPhone', 'iPad desktop']) {
	test(`offers usable home-screen installation guidance for ${device}`, async ({ page }, info) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.addInitScript((value) => {
			Object.defineProperty(navigator, 'userAgent', {
				configurable: true,
				value:
					value === 'iPhone'
						? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
						: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'
			});
			if (value === 'iPad desktop') {
				Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' });
				Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
			}
			localStorage.setItem('lawcast-cookie-consent', 'declined');
		}, device);
		await openApp(page);
		const guide = page.getByTestId('pwa-ios-install-help');
		await expect(guide).not.toHaveAttribute('open', '');
		await page.getByRole('button', { name: '설치 방법', exact: true }).click();
		await expect(guide).toHaveAttribute('open', '');
		await expect(guide).not.toHaveAttribute('data-disclosure-state', 'opening');
		await expect(guide).toContainText('홈 화면에 추가');
		await expect(guide).toContainText('알림 설정');
		await expect(page.getByTestId('pwa-install-dismiss')).toBeInViewport();
		expect(await page.locator('html').getAttribute('data-pwa-prompt-calls')).toBeNull();
		await page.screenshot({ path: info.outputPath('ios-install.png'), fullPage: true });
		await page.getByTestId('pwa-install-dismiss').click();
		await page.reload();
		await expect(page.getByTestId('pwa-install-prompt')).toHaveCount(0);
	});
}

test('does not offer iPhone installation inside an installed app', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone' });
		Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
	});
	await openApp(page);
	await expect(page.getByTestId('pwa-install-prompt')).toHaveCount(0);
});
