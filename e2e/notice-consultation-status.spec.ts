import { openNoticeFilters } from './helpers/filter-dialog.ts';
import { test, expect, type Page } from '@playwright/test';

test('distinguishes pre-notice bills from opinion collection on detail', async ({ page }) => {
	await page.goto('/notices/2210013');
	await expect(page.getByTestId('notice-detail-consultation-status')).toHaveText('입법예고 전');
	await expect(page.getByTestId('notice-detail-deadline-chip')).toHaveCount(0);
	await expect(page.getByTestId('notice-opinion-submit')).toBeDisabled();
	await page.goto('/notices/2210015');
	await expect(page.getByTestId('notice-detail-consultation-status')).toHaveText('의견수렴 중');
	await expect(page.getByTestId('notice-opinion-submit')).toBeEnabled();
	await page.goto('/notices/2210016');
	await expect(page.getByTestId('notice-detail-consultation-status')).toHaveText('의견수렴 종료');
	await expect(page.getByTestId('notice-opinion-submit')).toBeDisabled();
	await page.goto('/notices/2210002');
	await expect(page.getByTestId('notice-detail-consultation-status')).toHaveText('의견수렴 종료');
	await expect(page.getByTestId('notice-opinion-submit')).toBeDisabled();
});

import {
	getNoticeConsultation,
	type ConsultationInput,
	type ConsultationKind
} from '../src/lib/utils/notice-consultation.ts';
import { toNoticeCard } from '../src/lib/server/ssr-cards.ts';
import type { Notice } from '../src/lib/types/api.ts';

const target = { contentId: 'PRC_TEST', isDone: false };

const classificationCases: ReadonlyArray<
	readonly [string, ConsultationInput & { lifecycleStatus?: string }, ConsultationKind]
> = [
	[
		'scheduled period without an identifier',
		{ contentId: null, isDone: false, noticePeriod: '2099-01-01 ~ 2099-01-15' },
		'scheduled'
	],
	[
		'transferred despite a stale source link',
		{ ...target, link: 'https://likms.assembly.go.kr/bill/detail' },
		'open'
	],
	['explicit completion', { ...target, isDone: true }, 'ended'],
	[
		'expired period despite a stale completion marker',
		{ ...target, noticePeriod: '2020-01-01 ~ 2020-01-15' },
		'ended'
	],
	['future start date', { ...target, noticePeriod: '2099-01-01 ~ 2099-01-15' }, 'scheduled'],
	['missing metadata', {}, 'unknown'],
	[
		'deleted archive metadata independently',
		{ ...target, lifecycleStatus: 'source_deleted' },
		'open'
	],
	[
		'renumbered archive metadata independently',
		{ ...target, lifecycleStatus: 'renumbered' },
		'open'
	],
	[
		'legacy PAL source',
		{ isDone: false, link: 'https://pal.assembly.go.kr/napal/view.do?lgsltPaId=PRC_TEST' },
		'open'
	],
	[
		'lookalike source',
		{ isDone: false, link: 'https://pal.assembly.go.kr.example.com/?lgsltPaId=PRC_TEST' },
		'unknown'
	]
];

for (const [name, input, kind] of classificationCases) {
	test(`classifies ${name}`, () => {
		expect(getNoticeConsultation(input).kind).toBe(kind);
	});
}

test('preserves transfer evidence in the minimal SSR card', () => {
	for (const contentId of [null, 'PRC_TEST']) {
		const card = toNoticeCard({ contentId, isDone: false } as Notice);
		expect(card.contentId).toBe(contentId);
		expect(getNoticeConsultation(card).kind).toBe(contentId ? 'open' : 'pre_notice');
	}
});

test('shows consistent status on the home and board without relying on color', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByTestId('recent-notice-status-2210001')).toHaveText('의견수렴 중');
	await expect(page.getByTestId('recent-notice-status-2210002')).toHaveText('의견수렴 종료');
	await page.goto('/notices');
	await expect(page.getByTestId('notice-consultation-status-2210001')).toHaveText('의견수렴 중');
	await expect(page.getByTestId('notice-consultation-status-2210002')).toHaveText('의견수렴 종료');
	await expect(page.getByTestId('notice-consultation-guide')).toContainText(
		'법률안 처리 완료를 뜻하지 않습니다'
	);
});

for (const theme of ['light', 'dark']) {
	test(`keeps consultation states readable at 320px in ${theme} theme`, async ({
		page
	}, testInfo) => {
		await page.setViewportSize({ width: 320, height: 800 });
		await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
		await page.goto('/notices/2210013');
		await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
		await expect(page.getByTestId('notice-detail-consultation-status')).toHaveText('입법예고 전');
		await expect(page.getByTestId('notice-opinion-submit')).toBeDisabled();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true
		);
		await page.screenshot({
			path: testInfo.outputPath(`consultation-status-${theme}-320.png`),
			fullPage: true
		});
	});
}

for (const theme of ['light', 'dark']) {
	test(`filters consultation before pagination and preserves navigation in ${theme}`, async ({
		page
	}, testInfo) => {
		await page.setViewportSize({ width: 320, height: 800 });
		await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
		await page.goto('/notices?limit=10&sortOrder=asc');
		const filter = page.getByTestId('notices-consultation-filter');
		const dialog = page.getByTestId('notices-filter-dialog');
		await expect(filter).toBeHidden();
		await expect(async () => {
			await page.getByTestId('notices-filter-toggle').click();
			await expect(dialog).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expect(dialog.getByTestId('notices-consultation-filter')).toBeVisible();
		await filter.selectOption('ended');
		await expect(page).not.toHaveURL(/consultationStatus=/);
		await expect
			.poll(async () => (await filter.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);
		await page.screenshot({
			path: testInfo.outputPath(`consultation-filter-${theme}.png`),
			fullPage: true
		});
		await page.getByTestId('notices-filters-apply').click();
		await expect(page).toHaveURL(/consultationStatus=ended/);
		await expect(dialog).toBeHidden();
		await expect(filter).toHaveValue('ended');
		await expect(page.getByTestId('notices-consultation-chip')).toContainText('의견수렴 종료');
		const states = page.locator('[data-consultation-state]');
		expect(await states.count()).toBeGreaterThan(0);
		for (const state of await states.all())
			await expect(state).toHaveAttribute('data-consultation-state', 'ended');
		const search = page.getByTestId('notices-search-input');
		await search.fill('법');
		await search.press('Enter');
		await expect(filter).toHaveValue('ended');
		await expect(page).toHaveURL(/consultationStatus=ended/);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true
		);
		await page.getByTestId('notices-consultation-clear').click();
		await expect(filter).toHaveValue('');
		await expect(page).not.toHaveURL(/consultationStatus=/);
		await page.goBack();
		await expect(filter).toHaveValue('ended');
		await page.getByTestId('notices-filter-toggle').click();
		await expect(dialog).toBeVisible();
		await filter.selectOption('open');
		await dialog.getByRole('button', { name: '취소', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(/consultationStatus=ended/);
		await page.getByTestId('notices-filter-toggle').click();
		await expect(dialog).toBeVisible();
		await expect(filter).toHaveValue('ended');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});
}

async function noticeNumbers(page: Page): Promise<number[]> {
	return page
		.locator('[data-testid^="notice-card-"]')
		.evaluateAll((cards) =>
			cards.map((card) => Number(card.getAttribute('data-testid')?.replace('notice-card-', '')))
		);
}

for (const kind of ['pre_notice', 'open', 'ended', 'scheduled', 'unknown']) {
	for (const done of [undefined, 'false', 'true']) {
		for (const order of ['asc', 'desc']) {
			test(`intersects ${kind}, isDone=${done}, keyword, proposer, dates and ${order} order`, async ({
				page
			}) => {
				for (const search of ['', '개인정보', 'NO_MATCH_BOUNDARY_8472']) {
					const params = new URLSearchParams({
						consultationStatus: kind,
						searchMode: 'keyword',
						proposer: '의원',
						startDate: '2000-01-01',
						endDate: '2099-12-31',
						limit: '10',
						sortOrder: order
					});
					if (done !== undefined) params.set('isDone', done);
					if (search) params.set('search', search);
					await page.goto(`/notices?${params}`);
					const pinned =
						kind === 'open'
							? [2210001, 2210003, 2210005, 2210007, 2210009, 2210011]
							: kind === 'ended'
								? [2210002, 2210004, 2210006, 2210008, 2210010, 2210012]
								: [];
					const expected = pinned
						.filter(
							(num) =>
								(done === undefined || (num % 2 === 0) === (done === 'true')) &&
								(!search || (search === '개인정보' && [2210001, 2210002].includes(num)))
						)
						.sort((a, b) => (order === 'asc' ? a - b : b - a));
					expect(await noticeNumbers(page)).toEqual(expected);
					await expect(page.getByTestId('notices-consultation-filter')).toHaveValue(kind);
					await expect(page.getByTestId('notices-start-date')).toHaveValue('2000-01-01');
					await expect(page.getByTestId('notices-end-date')).toHaveValue('2099-12-31');
					await expect(page.getByTestId('notices-search-input')).toHaveValue(search);
					await expect(page.getByTestId('notices-results-summary')).toContainText(
						`전체 ${expected.length}건`
					);
					if (!expected.length) await expect(page.getByTestId('notices-empty-state')).toBeVisible();
				}
			});
		}
	}
}

for (const closing of ['cancel', 'escape', 'close']) {
	test(`restores every combined-filter draft on ${closing} and preserves unrelated filters on clear`, async ({
		page
	}) => {
		const params = new URLSearchParams({
			consultationStatus: 'ended',
			search: '개인정보',
			proposer: '의원',
			startDate: '2000-01-01',
			endDate: '2099-12-31',
			sortOrder: 'asc',
			limit: '10',
			searchMode: 'keyword'
		});
		await page.goto(`/notices?${params}`);
		const hasSearchModeControls = (await page.getByTestId('notices-search-mode').count()) > 0;
		await openNoticeFilters(page);
		const dialog = page.getByTestId('notices-filter-dialog');
		await page.getByTestId('notices-consultation-filter').selectOption('open');
		await page.getByTestId('notices-start-date').fill('2099-01-01');
		await page.getByTestId('notices-sort-order').selectOption('desc');
		await page.getByTestId('notices-page-size').selectOption('20');
		if (closing === 'cancel')
			await dialog.getByRole('button', { name: '취소', exact: true }).click();
		else if (closing === 'escape') await page.keyboard.press('Escape');
		else await page.getByRole('button', { name: '상세 필터 닫기', exact: true }).click();
		await expect(dialog).toBeHidden();
		expect(await noticeNumbers(page)).toEqual([2210002]);
		await openNoticeFilters(page);
		await expect(page.getByTestId('notices-consultation-filter')).toHaveValue('ended');
		await expect(page.getByTestId('notices-start-date')).toHaveValue('2000-01-01');
		await expect(page.getByTestId('notices-sort-order')).toHaveValue('asc');
		await expect(page.getByTestId('notices-page-size')).toHaveValue('10');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await page.getByTestId('notices-consultation-clear').click();
		await expect(page).not.toHaveURL(/consultationStatus=/);
		for (const [key, value] of params) {
			if (key === 'consultationStatus') continue;
			// Disabled semantic navigation intentionally removes the inert mode parameter.
			const expected = key === 'searchMode' && !hasSearchModeControls ? null : value;
			expect(new URL(page.url()).searchParams.get(key)).toBe(expected);
		}
		expect(await noticeNumbers(page)).toEqual([2210001, 2210002]);
		await page.goBack();
		await expect(page.getByTestId('notices-consultation-filter')).toHaveValue('ended');
		expect(await noticeNumbers(page)).toEqual([2210002]);
	});
}

test('applying combined filters resets an out-of-range page and narrows the visible result', async ({
	page
}) => {
	await page.goto('/notices?page=999&limit=10&sortOrder=asc&searchMode=keyword&proposer=의원');
	await expect(page.getByTestId('notices-empty-state')).toBeVisible();
	await expect(page.getByTestId('notices-results-summary')).toContainText('전체 12건');
	await openNoticeFilters(page);
	await page.getByTestId('notices-consultation-filter').selectOption('ended');
	await page.getByTestId('notices-start-date').fill('2000-01-01');
	await page.getByTestId('notices-end-date').fill('2099-12-31');
	await page.getByTestId('notices-sort-order').selectOption('desc');
	await page.getByTestId('notices-filters-apply').click();
	await expect(page).toHaveURL(/page=1/);
	await expect(page.getByTestId('notices-consultation-filter')).toHaveValue('ended');
	expect(await noticeNumbers(page)).toEqual([2210012, 2210010, 2210008, 2210006, 2210004, 2210002]);
	await expect(page.getByTestId('notices-results-summary')).toContainText('전체 6건');
});

test('clearing the legacy completion chip preserves the separate consultation selection', async ({
	page
}) => {
	await page.goto('/notices?consultationStatus=ended&isDone=false&searchMode=keyword');
	await expect(page.getByTestId('notices-empty-state')).toBeVisible();
	await page.getByRole('link', { name: '상태 필터 해제', exact: true }).click();
	await expect(page).not.toHaveURL(/isDone=/);
	await expect(page).toHaveURL(/consultationStatus=ended/);
	await expect(page.getByTestId('notices-consultation-filter')).toHaveValue('ended');
	expect(await noticeNumbers(page)).toEqual([2210012, 2210010, 2210008, 2210006, 2210004, 2210002]);
});
