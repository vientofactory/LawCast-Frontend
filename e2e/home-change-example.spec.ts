import { test, expect, type Page } from '@playwright/test';

const event = {
	id: 9001,
	noticeNum: 2210001,
	subject: '실제 수집된 법률안',
	detectedAt: '2026-12-01T03:00:00.000Z',
	eventType: 'updated',
	source: 'assembly',
	eventHeight: 3,
	changedFieldCount: 1,
	eventHash: 'fixture',
	diffSummary: null
};
const detail = {
	id: 1,
	fieldPath: 'noticePeriod',
	changeType: 'modified',
	beforeValue: '2026-11-01 ~ 2026-11-15',
	afterValue: '2026-11-01 ~ 2026-11-20',
	beforeHash: null,
	afterHash: null
};
async function mockExample(page: Page, recordId = event.id, before = detail.beforeValue) {
	await page.route('**/api/notices/changes?*', (route) =>
		route.fulfill({
			json: {
				success: true,
				data: { items: [event], page: 1, limit: 1, total: 1, totalPages: 1 }
			}
		})
	);
	await page.route('**/api/notices/2210001/changes?*', (route) =>
		route.fulfill({
			json: {
				success: true,
				data: {
					noticeNum: 2210001,
					count: 1,
					items: [
						{
							...event,
							id: recordId,
							prevEventHash: null,
							hashAlgo: 'sha256',
							canonVersion: 1,
							details: [{ ...detail, beforeValue: before }]
						}
					]
				}
			}
		})
	);
}

test('shows exact recorded values and links to the matching revision pair', async ({ page }) => {
	await mockExample(page);
	await page.goto('/');
	await expect(page.getByTestId('home-example-before')).toHaveText(detail.beforeValue);
	await expect(page.getByTestId('home-example-after')).toHaveText(detail.afterValue);
	await expect(page.getByTestId('home-example-compare')).toHaveAttribute(
		'href',
		'/notices/2210001?timeline=true&cmpFrom=2&cmpTo=3'
	);
	await expect(page.getByTestId('home-example-subject')).toHaveText(event.subject);
	await expect(
		page.getByTestId('home-search-region').getByTestId('home-record-preview')
	).toHaveCount(0);
});

test('does not invent an example when the change list is empty', async ({ page }) => {
	await page.route('**/api/notices/changes?*', (route) =>
		route.fulfill({ json: { success: true, data: { items: [], total: 0 } } })
	);
	await page.goto('/');
	await expect(page.getByTestId('home-example-empty')).toBeVisible();
	await expect(page.getByTestId('home-example-before')).toHaveCount(0);
	await expect(page.getByTestId('home-search-input')).toBeEnabled();
});

test('does not combine unrelated events during concurrent updates', async ({ page }) => {
	await mockExample(page, event.id + 1);
	await page.goto('/');
	await expect(page.getByTestId('home-example-empty')).toBeVisible();
	await expect(page.getByTestId('home-example-compare')).toHaveCount(0);
});

test('keeps failed example loading local and supports retry', async ({ page }) => {
	await page.route('**/api/notices/changes?*', (route) =>
		route.fulfill({ status: 500, json: { success: false, message: '일시적인 조회 오류' } })
	);
	await page.goto('/');
	const example = page.getByTestId('home-change-example');
	await expect(page.getByTestId('home-example-error')).toBeVisible();
	await expect(page.getByTestId('home-search-input')).toBeEnabled();
	await mockExample(page);
	await example.getByRole('button', { name: '다시 시도', exact: true }).click();
	await expect(page.getByTestId('home-example-before')).toHaveText(detail.beforeValue);
});

test('escapes and bounds long recorded text instead of rendering upstream markup', async ({
	page
}) => {
	await mockExample(page, event.id, '<img src=x onerror=alert(1)>' + '긴 변경 내용 '.repeat(100));
	await page.setViewportSize({ width: 320, height: 900 });
	await page.goto('/');
	const before = page.getByTestId('home-example-before');
	await expect(before).toContainText('<img');
	expect((await before.textContent())!.length).toBeLessThanOrEqual(161);
	await expect(page.getByTestId('home-change-example').locator('img')).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('offers record access and operational details without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	try {
		const page = await context.newPage();
		await page.goto('/');
		await expect(
			page.getByTestId('home-change-example').getByRole('link', { name: '변경 기록 살펴보기' })
		).toHaveAttribute('href', '/notices/changes');
		await page.getByTestId('home-operational-toggle').click();
		await expect(page.getByTestId('home-status-card-sync')).toBeVisible();
		await expect(page.getByTestId('home-status-card-review')).toBeVisible();
	} finally {
		await context.close();
	}
});

test('keeps mobile capabilities reachable without shrinking internal spacing', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await page.evaluate(() => document.fonts.ready);
	const features = await page.getByTestId('home-features').boundingBox();
	expect(features!.y).toBeLessThan(1500);
	await expect(page.getByTestId('home-search-input')).toBeInViewport();
	await expect(page.getByTestId('home-status-card-sync')).toBeHidden();
	await page.getByTestId('home-operational-toggle').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('home-status-card-sync')).toBeVisible();
});

test('shows a changed passage beyond a long shared introduction', async ({ page }) => {
	await mockExample(page, event.id, '공통 도입 문장 '.repeat(100) + '기존 마지막 문장');
	await page.route('**/api/notices/2210001/changes?*', (route) =>
		route.fulfill({
			json: {
				success: true,
				data: {
					noticeNum: 2210001,
					count: 1,
					items: [
						{
							...event,
							details: [
								{
									...detail,
									beforeValue: '공통 도입 문장 '.repeat(100) + '기존 마지막 문장',
									afterValue: '공통 도입 문장 '.repeat(100) + '수정된 마지막 문장'
								}
							]
						}
					]
				}
			}
		})
	);
	await page.goto('/');
	await expect(page.getByTestId('home-example-before')).toContainText('기존 마지막 문장');
	await expect(page.getByTestId('home-example-after')).toContainText('수정된 마지막 문장');
	await expect(page.getByTestId('home-example-before').locator('del')).not.toHaveCount(0);
	await expect(page.getByTestId('home-example-after').locator('ins')).not.toHaveCount(0);
});

test('contains rate limiting within the example and honors its cooldown', async ({ page }) => {
	await page.route('**/api/notices/changes?*', (route) =>
		route.fulfill({
			status: 429,
			headers: { 'Retry-After': '60' },
			json: { success: false, message: '잠시 후 다시 시도해 주세요.' }
		})
	);
	await page.goto('/');
	const failure = page.getByTestId('home-change-example').getByTestId('rate-limit-failure');
	await expect(failure).toBeVisible();
	await expect(failure.getByRole('button', { name: '다시 시도', exact: true })).toBeDisabled();
	await page.getByTestId('home-search-input').fill('개인정보');
	await page.getByTestId('home-search-submit').click();
	await expect(page).toHaveURL(/\/notices\?search=/);
});

test('search does not wait for delayed example loading', async ({ page }) => {
	await page.route('**/api/notices/changes?*', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 600));
		await route.fulfill({ json: { success: true, data: { items: [event] } } }).catch(() => {});
	});
	await page.goto('/');
	await expect(page.getByTestId('home-example-loading')).toBeAttached();
	await page.getByTestId('home-search-input').fill('개인정보');
	await page.getByTestId('home-search-submit').click();
	await expect(page).toHaveURL(/\/notices\?search=/);
	await expect(page.getByTestId('home-change-example')).toHaveCount(0);
});

test('does not label crop-boundary differences as source deletions', async ({ page }) => {
	const prefix = '공통 도입 '.repeat(100);
	const suffix = '같은 뒤 문장 '.repeat(100);
	await mockExample(page);
	await page.route('**/api/notices/2210001/changes?*', (route) =>
		route.fulfill({
			json: {
				success: true,
				data: {
					noticeNum: 2210001,
					count: 1,
					items: [
						{
							...event,
							details: [
								{
									...detail,
									beforeValue: prefix + suffix,
									afterValue: prefix + '추가 내용' + suffix
								}
							]
						}
					]
				}
			}
		})
	);
	await page.goto('/');
	await expect(page.getByTestId('home-example-after').locator('ins')).toHaveText('추가 내용');
	await expect(page.getByTestId('home-example-before').locator('del')).toHaveCount(0);
});

test('loads the illustrative example once per visit while live notices continue refreshing', async ({
	page
}) => {
	const calls: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname.startsWith('/api/')) calls.push(url.pathname + url.search);
	});
	await page.clock.install();
	await mockExample(page);
	await page.goto('/');
	await expect(page.getByTestId('home-example-before')).toHaveText(detail.beforeValue);
	const exampleCalls = () =>
		calls.filter((path) => /\/notices\/(?:changes|2210001\/changes)\?/.test(path));
	expect(exampleCalls()).toHaveLength(2);
	const urgentCalls = () =>
		calls.filter((path) => path.includes('/announcements/top?urgent=true')).length;
	await expect.poll(urgentCalls).toBeGreaterThan(0);
	for (let minute = 0; minute < 3; minute++) {
		const previous = urgentCalls();
		await page.clock.runFor(61000);
		await expect.poll(urgentCalls).toBeGreaterThan(previous);
		await expect(page.getByTestId('home-example-before')).toHaveText(detail.beforeValue);
		expect(exampleCalls()).toHaveLength(2);
	}
	await page.evaluate(() => {
		window.dispatchEvent(new Event('focus'));
		document.dispatchEvent(new Event('visibilitychange'));
	});
	expect(exampleCalls()).toHaveLength(2);
});
