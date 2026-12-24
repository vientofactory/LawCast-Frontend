import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { measureContrast } from './helpers/contrast.ts';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';

type BrowserVitals = {
	cls: number;
	interactions: number[];
	shifts: { time: number; value: number; nodes: string[] }[];
};

function observeBrowserVitals() {
	const metrics: BrowserVitals = { cls: 0, interactions: [], shifts: [] };
	Object.assign(window, { __webVitals: metrics });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			const shift = entry as PerformanceEntry & {
				hadRecentInput: boolean;
				value: number;
				sources?: { node?: Node }[];
			};
			if (shift.hadRecentInput) continue;
			metrics.cls += shift.value;
			metrics.shifts.push({
				time: entry.startTime,
				value: shift.value,
				nodes: (shift.sources ?? []).map(({ node }) =>
					node instanceof Element
						? (node.getAttribute('data-testid') ?? node.id) || node.tagName.toLowerCase()
						: ''
				)
			});
		}
	}).observe({ type: 'layout-shift', buffered: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			if ((entry as PerformanceEntry & { interactionId: number }).interactionId)
				metrics.interactions.push(entry.duration);
		}
	}).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
}

test.beforeEach(async ({ page }) => {
	// Isolated accessibility checks must not depend on CDN font availability.
	await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
	await page.route('https://www.googletagmanager.com/**', (route) =>
		route.fulfill({ contentType: 'application/javascript', body: '' })
	);
});

for (const path of ['/notices/2210013', '/notices/2210001']) {
	for (const theme of ['light', 'dark'] as const) {
		for (const latency of [100, 1500]) {
			test(`keeps initial CLS within budget on ${path} in ${theme} with ${latency}ms fonts`, async ({
				page,
				context
			}, testInfo) => {
				await page.emulateMedia({ colorScheme: theme });
				const session = await context.newCDPSession(page);
				await session.send('DOM.enable');
				await session.send('CSS.enable');
				await session.send('CSS.setLocalFontsEnabled', { enabled: false });
				await session.send('Network.enable');
				await session.send('Network.setCacheDisabled', { cacheDisabled: true });
				await session.send('Network.emulateNetworkConditionsByRule', {
					matchedNetworkConditions: [
						{
							urlPattern: new URL('/fonts/pretendard/*', testInfo.project.use.baseURL).href,
							latency,
							downloadThroughput: -1,
							uploadThroughput: -1
						}
					]
				});
				// Isolate typography from a separate urgent-notice arrival.
				await page.route('**/api/announcements/top?urgent=true', (route) =>
					route.fulfill({ json: { success: true, data: { item: null } } })
				);
				const fontResponses: { url: string; status: number }[] = [];
				page.on('response', (response) => {
					if (response.url().includes('/fonts/pretendard/'))
						fontResponses.push({ url: response.url(), status: response.status() });
				});
				await page.addInitScript(observeBrowserVitals);
				await page.goto(path);
				await expect(page.getByTestId('notice-detail-main')).toBeVisible();
				await expect(page.getByTestId('notice-detail-facts')).toHaveAttribute(
					'data-disclosure-enhanced',
					''
				);
				await page.waitForLoadState('networkidle');
				await page.evaluate(async () => {
					await document.fonts.ready;
					await new Promise(requestAnimationFrame);
					await new Promise(requestAnimationFrame);
				});
				const metrics = await page.evaluate(
					() => (window as Window & { __webVitals?: BrowserVitals }).__webVitals!
				);
				await testInfo.attach('notice-initial-layout', {
					body: JSON.stringify({ path, theme, latency, fontResponses, ...metrics }),
					contentType: 'application/json'
				});
				expect(fontResponses.length).toBeGreaterThan(0);
				expect(fontResponses.every((response) => response.status === 200)).toBe(true);
				expect(metrics.cls, JSON.stringify(metrics.shifts)).toBeLessThanOrEqual(0.1);
			});
		}
	}
}

test('audits every responsive case on the pre-transfer notice detail page', async ({
	page
}, testInfo) => {
	test.setTimeout(240_000);
	await page.goto('/notices/2210013');
	const result = await auditResponsiveLayout(
		hydratedResponsivePage(page),
		testInfo.outputPath('responsive')
	);
	await testInfo.attach('responsive-report', {
		body: JSON.stringify(result),
		contentType: 'application/json'
	});
	expect(result.runs).toHaveLength(40);
	expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
});

for (const theme of ['light', 'dark'] as const) {
	for (const path of [
		'/',
		'/notices',
		'/notices/2210001',
		'/notices/changes',
		'/discussions',
		'/proposals',
		'/webhook',
		'/status',
		'/announcements',
		'/crawling-transparency',
		'/license'
	]) {
		test(`passes accessibility audits on ${path} in ${theme} mode`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
			await page.goto(path);
			await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
			// Expand deferred subtrees before scanning their computed colors.
			// Native reveal and theme changes are covered separately below.
			await page.addStyleTag({
				content:
					'.lc-defer-render, .lc-defer-render-sm, .lc-defer-render-lg { content-visibility: visible !important; }'
			});
			await page.evaluate(
				() =>
					new Promise<void>((resolve) =>
						requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
					)
			);
			const results = await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
				.analyze();
			expect(results.violations).toEqual([]);
		});
	}
}

test('renders content without waiting for external font CSS', async ({ page }) => {
	let releaseFontRequest!: () => void;
	const fontGate = new Promise<void>((resolve) => {
		releaseFontRequest = resolve;
	});
	const externalStylesheets: string[] = [];
	page.on('request', (request) => {
		if (request.resourceType() === 'stylesheet' && request.url().startsWith('https://')) {
			externalStylesheets.push(request.url());
		}
	});
	await page.route('https://cdnjs.cloudflare.com/**', async (route) => {
		await fontGate;
		await route.abort();
	});
	try {
		await page.goto('/', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#home-page-title')).toBeVisible();
		await expect(page.getByTestId('home-search-input')).toBeVisible();
		expect(externalStylesheets).toEqual([]);
		await expect
			.poll(() =>
				page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length)
			)
			.toBe(1);
	} finally {
		releaseFontRequest();
	}
});

test('paints server-rendered content while hydration and analytics scripts are pending', async ({
	page
}) => {
	let releaseScripts!: () => void;
	const scriptsGate = new Promise<void>((resolve) => {
		releaseScripts = resolve;
	});
	const pendingScripts: string[] = [];
	await page.route(/\/_app\/immutable\/.*\.js|www\.googletagmanager\.com\//, async (route) => {
		pendingScripts.push(route.request().url());
		await scriptsGate;
		await route.abort();
	});
	await page.addInitScript(() => {
		Object.assign(window, { __pendingScriptLcp: 0 });
		new PerformanceObserver((list) => {
			Object.assign(window, { __pendingScriptLcp: list.getEntries().at(-1)?.startTime ?? 0 });
		}).observe({ type: 'largest-contentful-paint', buffered: true });
	});
	try {
		await page.goto('/license', { waitUntil: 'commit' });
		await expect(page.locator('pre.lc-code-block')).toBeVisible();
		await expect.poll(() => pendingScripts.some((url) => url.includes('/_app/'))).toBe(true);
		await expect
			.poll(() => pendingScripts.some((url) => url.includes('googletagmanager')))
			.toBe(true);
		await expect
			.poll(() =>
				page.evaluate(() => (window as Window & { __pendingScriptLcp?: number }).__pendingScriptLcp)
			)
			.toBeGreaterThan(0);
		const navigation = await page.evaluate(() => {
			const timing = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
			return { load: timing.loadEventEnd };
		});
		expect(navigation).toEqual({ load: 0 });
	} finally {
		releaseScripts();
	}
});

test('expands the Discord widget only on request without an initial placeholder', async ({
	page
}) => {
	const discordRequests: string[] = [];
	await page.route('https://discord.com/**', (route) => {
		discordRequests.push(route.request().url());
		return route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><html lang="ko"><title>Discord</title><body>커뮤니티</body></html>'
		});
	});
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	const region = page.getByTestId('discord-widget-region');
	await region.scrollIntoViewIfNeeded();
	await expect(page.getByTestId('discord-widget-load')).toBeVisible();
	await expect(page.getByTestId('discord-widget')).toHaveCount(0);
	expect(discordRequests).toEqual([]);
	// Focus before measuring so activation cannot add Playwright's click-time scroll.
	const loadButton = page.getByTestId('discord-widget-load');
	await loadButton.focus();
	await page.evaluate(async () => {
		await document.fonts.ready;
		await new Promise(requestAnimationFrame);
		await new Promise(requestAnimationFrame);
	});
	const before = (await region.boundingBox())!;
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('discord-widget')).toBeVisible();
	await expect.poll(() => discordRequests.length).toBe(1);
	const after = (await region.boundingBox())!;
	expect(after.width).toBe(before.width);
	expect(before.height).toBeLessThan(160);
	expect(after.height).toBeGreaterThanOrEqual(500);
	expect(after.x).toBe(before.x);
	// Native anchoring absorbs deferred offscreen layout; allow only subpixel viewport rounding.
	expect(Math.abs(after.y - before.y)).toBeLessThan(1);
});

test('keeps offscreen text legible immediately after changing theme', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.locator('#recent-discussions').scrollIntoViewIfNeeded();
	const heading = await measureContrast(page, {
		selector: '#recent-discussions h2.lc-text-primary'
	});
	expect(heading.ratio).toBeGreaterThanOrEqual(3);
});

test('keeps a deferred primary action legible on reveal and theme change', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	await page.getByTestId('discord-widget-load').scrollIntoViewIfNeeded();
	const target = { selector: '[data-testid="discord-widget-load"]' };
	expect((await measureContrast(page, target)).ratio).toBeGreaterThanOrEqual(4.5);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	expect((await measureContrast(page, target)).ratio).toBeGreaterThanOrEqual(4.5);
});

test('keeps layout stable and responds promptly to a search input interaction', async ({
	page
}) => {
	await page.addInitScript(observeBrowserVitals);
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	await page.getByTestId('home-search-input').pressSequentially('test');
	await expect(page.getByTestId('home-search-input')).toHaveValue('test');
	await page.evaluate(
		() =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
			)
	);
	const metrics = await page.evaluate(
		() =>
			(window as Window & { __webVitals?: { cls: number; interactions: number[] } }).__webVitals!
	);
	expect(metrics.cls).toBeLessThanOrEqual(0.1);
	// Event Timing omits interactions below its 16 ms reporting threshold.
	expect(Math.max(0, ...metrics.interactions)).toBeLessThanOrEqual(200);
});

test('lets keyboard users scroll the statistics table', async ({ page }) => {
	await page.goto('/proposals');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	const table = page.getByTestId('proposals-table-scroll');
	await table.focus();
	await expect(table).toBeFocused();
	await table.press('ArrowDown');
	await expect.poll(() => table.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
});

test('exposes a named progress bar while navigation is pending', async ({ page }) => {
	let releaseNavigation!: () => void;
	const gate = new Promise<void>((resolve) => {
		releaseNavigation = resolve;
	});
	await page.route('**/notices/__data.json*', async (route) => {
		await gate;
		await route.continue();
	});
	await page.goto('/');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	try {
		const link = page.getByTestId('home-status-link-archive');
		await link.focus();
		await link.press('Enter');
		await expect(page.getByRole('progressbar', { name: '페이지 불러오는 중' })).toBeVisible();
		const results = await new AxeBuilder({ page })
			.withRules(['aria-roles', 'aria-progressbar-name', 'region'])
			.analyze();
		expect(results.violations).toEqual([]);
	} finally {
		releaseNavigation();
	}
	await expect(page).toHaveURL(/\/notices$/);
});

test('keeps modal actions reachable while the consent banner is visible', async ({ page }) => {
	await page.goto('/notices/2210001');
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
	await page.getByTestId('discussion-new-thread-button').click();
	await expect(page.getByTestId('discussion-new-thread-modal')).toBeVisible();
	await page.getByTestId('discussion-new-thread-password').fill('1234');
	await page.getByTestId('discussion-new-thread-content').fill('모달 접근성 검증 의견입니다.');
	await page.getByTestId('discussion-new-thread-submit').click();
	const modal = page.getByTestId('discussion-new-thread-modal');
	const notification = modal.getByTestId('discussion-new-thread-error');
	await expect(notification).toHaveRole('alert');
	await expect(
		notification.getByText('토론 주제를 2자 이상 입력해 주세요.', { exact: true })
	).toBeVisible();
	await notification.getByRole('button', { name: '알림 닫기', exact: true }).click();
	await expect(notification).toHaveCount(0);
	await expect(modal).toBeVisible();
	await expect(page.getByTestId('cookie-consent-banner')).toBeVisible();
});
