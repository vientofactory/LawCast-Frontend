import { expect, test } from '@playwright/test';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

// Route-controlled reads must reach Playwright rather than a service worker.
test.use({ serviceWorkers: 'block' });

const fixture = 'http://127.0.0.1:4327';
test.beforeEach(async ({ request }) => {
	await request.get(`${fixture}/control?discussionCount=3`);
});

for (const width of [320, 768, 1440]) {
	for (const theme of ['light', 'dark']) {
		for (const reducedMotion of ['reduce', 'no-preference'] as const) {
			test(`exposes local network progress at ${width}px in ${theme} with ${reducedMotion} motion`, async ({
				page,
				context
			}, testInfo) => {
				await page.setViewportSize({ width, height: 900 });
				await page.emulateMedia({ reducedMotion });
				await page.addInitScript((value) => {
					localStorage.setItem('lawcast-theme', value);
					localStorage.setItem('lawcast-cookie-consent', 'declined');
				}, theme);
				await page.clock.install();
				let release!: () => void;
				const gate = new Promise<void>((resolve) => {
					release = resolve;
				});
				let exampleCalls = 0;
				let discussionCalls = 0;
				await page.route('**/api/notices/changes?*', async (route) => {
					exampleCalls++;
					await gate;
					await route
						.fulfill({ json: { success: true, data: { items: [], total: 0 } } })
						.catch(() => {});
				});
				await page.route('**/api/discussions/threads?*', async (route) => {
					discussionCalls++;
					await gate;
					await route.continue().catch(() => {});
				});
				try {
					await page.goto('/');
					if (reducedMotion === 'reduce')
						await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
					const statuses = [
						page.getByTestId('home-example-read-status'),
						page.getByTestId('home-discussions-read-status')
					];
					for (const id of ['home-change-example', 'home-recent-discussions']) {
						const region = page.getByTestId(id);
						const skeleton = region.locator('[data-loading-skeleton]');
						await expect(skeleton).toHaveAttribute('aria-hidden', 'true');
						await expect(region.locator('[data-loading-region]')).toHaveAttribute(
							'aria-busy',
							'true'
						);
						expect(await skeleton.locator('a,button,input,select,[tabindex]').count()).toBe(0);
						const animation = await skeleton.evaluate(
							(node) => getComputedStyle(node).animationName
						);
						expect(animation).toBe(reducedMotion === 'reduce' ? 'none' : 'pulse');
					}
					for (const status of statuses) {
						await expect(status).toHaveAttribute('data-network-state', 'pending');
						await expect(status).toHaveAttribute('aria-live', 'polite');
						expect(
							await status.evaluate((node) => node.closest('[aria-busy="true"]') === null)
						).toBe(true);
					}
					await expect(page.getByTestId('home-example-empty')).toHaveCount(0);
					await expect(page.getByTestId('home-search-input')).toBeEnabled();
					await expect.poll(() => exampleCalls === 1 && discussionCalls === 1).toBe(true);
					await page.clock.runFor(5100);
					for (const status of statuses) {
						await expect(status).toHaveAttribute('data-network-state', 'slow');
						await expect(status).toContainText('응답이 지연');
					}
					expect(
						await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
					).toBe(true);
					await page.screenshot({ path: testInfo.outputPath('slow.png'), fullPage: true });
					await context.setOffline(true);
					for (const status of statuses)
						await expect(status).toHaveAttribute('data-network-state', 'offline');
					await page.screenshot({ path: testInfo.outputPath('offline.png'), fullPage: true });
					expect(exampleCalls).toBe(1);
					expect(discussionCalls).toBe(1);
					await context.setOffline(false);
					release();
					await expect(page.getByTestId('home-example-empty')).toBeVisible();
					await expect(page.getByTestId('home-recent-discussions')).toContainText('Live thread 3');
					for (const status of statuses) await expect(status).toHaveCount(0);
					expect(exampleCalls).toBe(1);
					expect(discussionCalls).toBe(1);
					await page.screenshot({ path: testInfo.outputPath('loaded.png'), fullPage: true });
				} finally {
					release();
				}
			});
		}
	}
}

test('keeps loaded discussion links and focus during a delayed refresh', async ({ page }) => {
	await page.clock.install();
	await page.goto('/');
	const link = page.getByTestId('recent-discussion-link-99');
	await expect(link).toBeVisible();
	await link.focus();
	await link.evaluate((node) => Reflect.set(window, 'originalDiscussionLink', node));
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let calls = 0;
	await page.route('**/api/discussions/threads?*', async (route) => {
		calls++;
		await gate;
		await route.continue().catch(() => {});
	});
	try {
		await page.clock.runFor(31000);
		await expect(page.getByTestId('home-discussions-read-status')).toContainText('업데이트');
		await expect(
			page.getByTestId('home-recent-discussions').locator('[data-loading-skeleton]')
		).toHaveCount(0);
		await expect(link).toBeFocused();
		expect(
			await link.evaluate((node) => node === Reflect.get(window, 'originalDiscussionLink'))
		).toBe(true);
		await page.evaluate(() => {
			window.dispatchEvent(new Event('focus'));
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await expect.poll(() => calls).toBe(1);
		release();
		await expect(page.getByTestId('home-discussions-read-status')).toHaveCount(0);
	} finally {
		release();
	}
});

test('ends loading on a network error without reporting a false empty example', async ({
	page
}) => {
	await page.route('**/api/notices/changes?*', (route) => route.abort('failed'));
	await page.goto('/');
	await expect(page.getByTestId('home-example-error')).toBeVisible();
	await expect(page.getByTestId('home-example-read-status')).toHaveCount(0);
	await expect(page.getByTestId('home-example-empty')).toHaveCount(0);
	await expect(page.getByTestId('home-search-input')).toBeEnabled();
});

test('shows local progress while checking push configuration without enabling any permission', async ({
	page
}) => {
	await page.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'));
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route('**/api/push/public-key', async (route) => {
		await gate;
		await route
			.fulfill({ json: { success: true, data: { enabled: true, publicKey: 'fixture' } } })
			.catch(() => {});
	});
	try {
		await page.goto('/webhook');
		const status = page.getByTestId('push-config-read-status');
		await expect(status).toBeVisible();
		await expect(
			page.getByTestId('web-push-consent').locator('[data-loading-region]')
		).toHaveAttribute('aria-busy', 'true');
		expect(await status.evaluate((node) => node.closest('[aria-busy="true"]') === null)).toBe(true);
		release();
		await expect(status).toHaveCount(0);
		await expect(page.getByTestId('web-push-consent')).toContainText('웹 푸시를 지원하지 않습니다');
	} finally {
		release();
	}
});

test('replaces a stalled read with a timeout instead of leaving an endless skeleton', async ({
	page
}) => {
	await page.clock.install();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let calls = 0;
	await page.route('**/api/notices/changes?*', async (route) => {
		calls++;
		await gate;
		await route.abort().catch(() => {});
	});
	try {
		await page.goto('/');
		await expect.poll(() => calls).toBe(1);
		await expect(page.getByTestId('home-recent-discussions')).toContainText('Live thread 3');
		await page.clock.runFor(31000);
		await expect(page.getByTestId('home-example-error')).toBeVisible();
		await expect(page.getByTestId('home-example-loading')).toHaveCount(0);
		await expect(page.getByTestId('home-example-read-status')).toHaveCount(0);
		expect(calls).toBe(1);
	} finally {
		release();
	}
});

test('keeps the HTTP429 cooldown and retries only on an explicit action', async ({ page }) => {
	await page.clock.install();
	let calls = 0;
	await page.route('**/api/notices/changes?*', (route) => {
		calls++;
		return calls === 1
			? route.fulfill({
					status: 429,
					headers: { 'retry-after': '2' },
					json: { statusCode: 429, retryAfter: 2, message: 'Too many requests' }
				})
			: route.fulfill({ json: { success: true, data: { items: [], total: 0 } } });
	});
	await page.goto('/');
	const retry = page
		.getByTestId('home-change-example')
		.getByTestId('rate-limit-failure')
		.getByRole('button', { name: '다시 시도', exact: true });
	await expect(retry).toBeDisabled();
	await expect(page.getByTestId('home-example-read-status')).toHaveCount(0);
	await page.clock.runFor(3100);
	await expect(retry).toBeEnabled();
	expect(calls).toBe(1);
	await retry.click();
	await expect(page.getByTestId('home-example-empty')).toBeVisible();
	expect(calls).toBe(2);
});

test('disposes loading feedback and ignores a late result after navigation', async ({ page }) => {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route('**/api/notices/changes?*', async (route) => {
		await gate;
		await route.fulfill({ json: { success: true, data: { items: [], total: 0 } } }).catch(() => {});
	});
	try {
		await page.goto('/');
		await expect(page.getByTestId('home-example-read-status')).toBeVisible();
		await page.goto('/notices/2210001');
		release();
		await expect(page.getByTestId('notice-detail-main')).toBeVisible();
		await expect(page.getByTestId('home-example-read-status')).toHaveCount(0);
		await expect(page.getByTestId('home-example-empty')).toHaveCount(0);
	} finally {
		release();
	}
});

for (const route of ['/', '/notices/2210001?timeline=true']) {
	test(`validates all40 responsive cases after client reads settle on ${route}`, async ({
		page,
		request
	}, testInfo) => {
		test.setTimeout(360000);
		await request.get(`${fixture}/control?discussionCount=3&historyCount=2`);
		await page.route('**/api/notices/changes?*', (request) =>
			request.fulfill({ json: { success: true, data: { items: [], total: 0 } } })
		);
		await page.goto(route);
		if (route === '/') await expect(page.getByTestId('home-example-empty')).toBeVisible();
		else await expect(page.getByTestId('revision-records')).toBeVisible();
		const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive-ready'));
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
	});
}

test('keeps a failed push state check visible and recovers only on an explicit retry', async ({
	page
}) => {
	await page.clock.install();
	await page.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'));
	let calls = 0;
	await page.route('**/api/push/public-key', (route) => {
		calls++;
		return calls === 1
			? route.abort('failed')
			: route.fulfill({ json: { success: true, data: { enabled: true, publicKey: 'fixture' } } });
	});
	await page.goto('/webhook');
	const form = page.getByTestId('web-push-consent');
	await expect(form).toBeVisible();
	await expect(form.getByTestId('push-state-read-retry')).toBeVisible();
	await expect(page.getByTestId('push-config-read-status')).toHaveCount(0);
	await expect(form.getByTestId('notice-push-toggle')).toHaveCount(0);
	await expect(page.getByTestId('push-state-read-error')).toBeVisible();
	await page.clock.runFor(6100);
	await expect(page.getByTestId('push-state-read-error')).toBeVisible();
	expect(calls).toBe(1);
	await form.getByTestId('push-state-read-retry').click();
	await expect(form).toContainText('웹 푸시를 지원하지 않습니다');
	await expect(form.getByTestId('push-state-read-retry')).toHaveCount(0);
	await page.clock.runFor(500);
	await expect(page.getByTestId('push-state-read-error')).toHaveCount(0);
	expect(calls).toBe(2);
});
