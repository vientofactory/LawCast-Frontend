import { expect, test } from '@playwright/test';
import {
	callTool,
	context,
	installContractDouble,
	toolNames,
	waitForTool
} from './helpers/webmcp-contract.ts';
import { WEAK_RESULT_PAGE_SIZE } from '../src/lib/utils/semantic-search.ts';
import { hydratedResponsivePage, waitForHydratedThemeSwitch } from './helpers/hydration.ts';
import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';

const semanticEnabled = process.env.E2E_WEBMCP_SEMANTIC === '1';
const boardTools = [
	'lawcast_get_page_context',
	'lawcast_go_to_results_page',
	'lawcast_open_notice',
	'lawcast_read_search_results',
	'lawcast_search_notices'
].sort();
const detailTools = [
	'lawcast_compare_revisions',
	'lawcast_get_page_context',
	'lawcast_load_older_history',
	'lawcast_open_history',
	'lawcast_open_notice',
	'lawcast_read_notice',
	'lawcast_return_to_results'
].sort();

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lawcast-cookie-consent', 'declined'));
});

test.describe('WebMCP draft contract double regressions (not native certification)', () => {
	test('registers page-scoped tools after hydration and removes them on unrelated routes', async ({
		page
	}) => {
		await installContractDouble(page);
		await page.goto('/notices');
		await context(page);
		expect(
			await page.evaluate(
				() => 'unregisterTool' in (document as unknown as { modelContext: object }).modelContext
			)
		).toBe(false);
		expect(await toolNames(page)).toHaveLength(5);
		expect(await toolNames(page)).toEqual(boardTools);
		await page.getByTestId('notice-detail-link-2210001').click();
		await waitForTool(page, 'lawcast_read_notice');
		expect(await toolNames(page)).toHaveLength(7);
		expect((await context(page)).status).toBe('ok');
		expect(await toolNames(page)).toEqual(detailTools);
		await page.getByTestId('notice-detail-back-link').click();
		await waitForTool(page, 'lawcast_search_notices');
		expect(await toolNames(page)).toHaveLength(5);
		expect((await context(page)).status).toBe('ok');
		expect(await toolNames(page)).toEqual(boardTools);
		await page.getByRole('link', { name: '홈', exact: true }).first().click();
		await expect(page).toHaveURL(/\/$/);
		await expect.poll(() => toolNames(page)).toEqual([]);
	});

	test('returns to the exact search scope with tools after revision navigation and can search again', async ({
		page
	}) => {
		await installContractDouble(page);
		const source =
			'/notices?page=1&limit=10&searchMode=keyword&sortOrder=asc&digest=1&noticeNums=2210001,2210002';
		await page.goto(source);
		const board = await context(page);
		await callTool(page, 'lawcast_open_notice', {
			expectedViewId: board.viewId,
			noticeNumber: 2210001
		});
		await waitForTool(page, 'lawcast_return_to_results');
		let detail = await context(page);
		expect((detail.data as { resultsUrl: string }).resultsUrl).toBe(source);
		await callTool(page, 'lawcast_open_notice', {
			expectedViewId: detail.viewId,
			noticeNumber: 2210001,
			revision: 1
		});
		detail = await context(page);
		await page.evaluate(() => {
			const field = document.createElement('textarea');
			field.dataset.testid = 'external-dirty-draft';
			field.value = 'draft';
			document.querySelector('main')!.append(field);
		});
		expect(
			await callTool(page, 'lawcast_return_to_results', { expectedViewId: detail.viewId })
		).toMatchObject({ code: 'pending_user_input' });
		await page.getByTestId('external-dirty-draft').evaluate((el) => el.remove());
		expect(
			await callTool(page, 'lawcast_return_to_results', { expectedViewId: board.viewId })
		).toMatchObject({ code: 'stale_view' });
		expect(
			await callTool(page, 'lawcast_return_to_results', { expectedViewId: detail.viewId })
		).toMatchObject({
			status: 'ok',
			data: { navigation: 'completed', nextAction: 'lawcast_get_page_context' }
		});
		await expect(page).toHaveURL(new URL(source, page.url()).href);
		const returned = await context(page);
		expect(returned.data).toMatchObject({
			scope: { digest: true, restricted: true },
			filters: { mode: 'keyword', sortOrder: 'asc' }
		});
		expect(await toolNames(page)).toEqual(boardTools);
		expect(
			(
				await callTool(page, 'lawcast_search_notices', {
					expectedViewId: returned.viewId,
					query: '보호'
				})
			).status
		).toBe('ok');
	});

	for (const width of [390, 1440]) {
		test(`restores the saved results reading position through the return tool at ${width}px`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await installContractDouble(page);
			await page.goto('/notices?page=1&limit=10&sortOrder=asc&isDone=false&searchMode=keyword');
			const board = await context(page);
			const link = page.getByTestId('notice-detail-link-2210003');
			await page.evaluate(() => document.fonts.ready);
			await link.evaluate((node) => scrollTo(0, scrollY + node.getBoundingClientRect().top - 200));
			await expect(page.getByTestId('site-header')).toHaveAttribute('data-compact', 'true');
			await page.getByTestId('site-header').evaluate(async (node) => {
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
				);
				await Promise.all(
					node
						.getAnimations({ subtree: true })
						.map((animation) => animation.finished.catch(() => {}))
				);
			});
			const before = (await link.boundingBox())!.y;
			expect(
				(
					await callTool(page, 'lawcast_open_notice', {
						expectedViewId: board.viewId,
						noticeNumber: 2210003
					})
				).status
			).toBe('ok');
			const detail = await context(page);
			expect(
				(await callTool(page, 'lawcast_return_to_results', { expectedViewId: detail.viewId }))
					.status
			).toBe('ok');
			await expect
				.poll(async () => Math.abs((await link.boundingBox())!.y - before))
				.toBeLessThan(3);
		});
	}

	test('returns from a directly opened detail to a same-origin default board', async ({ page }) => {
		await installContractDouble(page);
		await page.goto('/notices/2210001');
		const detail = await context(page);
		expect((detail.data as { resultsUrl: string }).resultsUrl).toBe('/notices');
		expect(
			(await callTool(page, 'lawcast_return_to_results', { expectedViewId: detail.viewId })).status
		).toBe('ok');
		await expect(page).toHaveURL(/\/notices$/);
		expect(await toolNames(page)).toEqual(boardTools);
	});

	test('does not fetch history on registration and reads loaded board data without requests', async ({
		page
	}) => {
		await installContractDouble(page);
		const requests: string[] = [];
		page.on('request', (request) => {
			if (/\/api\/notices\//.test(request.url())) requests.push(request.url());
		});
		await page.goto('/notices');
		const current = await context(page);
		const before = [...requests];
		const read = await callTool(page, 'lawcast_read_search_results', {
			expectedViewId: current.viewId,
			count: 2
		});
		expect(read.status).toBe('ok');
		expect((read.data as { items: object[] }).items).toHaveLength(2);
		expect(requests).toEqual(before);
		await callTool(page, 'lawcast_open_notice', {
			expectedViewId: current.viewId,
			noticeNumber: 2210001
		});
		await waitForTool(page, 'lawcast_read_notice');
		expect(requests.filter((url) => /\/changes(?:\?|$)/.test(url))).toHaveLength(0);
		const detail = await context(page);
		const detailReads = [...requests];
		expect(
			(
				await callTool(page, 'lawcast_read_notice', {
					expectedViewId: detail.viewId,
					section: 'facts'
				})
			).status
		).toBe('ok');
		expect(
			(
				await callTool(page, 'lawcast_read_notice', {
					expectedViewId: detail.viewId,
					section: 'original',
					count: 40
				})
			).data
		).toMatchObject({ sourceKind: 'archived_original', truncated: true, nextOffset: 40 });
		expect(requests).toEqual(detailReads);
	});

	test('search uses applied filters, resets pagination and preserves digest scope', async ({
		page
	}) => {
		await installContractDouble(page);
		await page.goto('/notices?page=2&limit=10&digest=1&noticeNums=2210001,2210002');
		const current = await context(page);
		const result = await callTool(page, 'lawcast_search_notices', {
			expectedViewId: current.viewId,
			query: '보호',
			mode: 'keyword'
		});
		expect(result.status).toBe('ok');
		const url = new URL(page.url());
		expect(url.searchParams.get('page')).toBe('1');
		expect(url.searchParams.get('search')).toBe('보호');
		expect(url.searchParams.get('digest')).toBe('1');
		expect(url.searchParams.get('noticeNums')).toBe('2210001,2210002');
		await expect(page.getByTestId('notices-search-input')).toHaveCount(0);
		expect(result.data).toMatchObject({
			filters: { query: '보호' },
			scope: { digest: true, restricted: true }
		});
		expect(result.viewId).not.toBe(current.viewId);
		expect(
			await callTool(page, 'lawcast_go_to_results_page', {
				expectedViewId: current.viewId,
				direction: 'next'
			})
		).toMatchObject({
			status: 'error',
			code: 'stale_view',
			nextAction: 'lawcast_get_page_context',
			retryable: false
		});
	});

	test('pagination respects boundaries and rejects arbitrary URLs before navigation', async ({
		page
	}) => {
		await installContractDouble(page);
		await page.goto('/notices?limit=10');
		const current = await context(page);
		expect(
			await callTool(page, 'lawcast_go_to_results_page', {
				expectedViewId: current.viewId,
				direction: 'previous'
			})
		).toMatchObject({ code: 'page_boundary' });
		expect(
			await callTool(page, 'lawcast_open_notice', {
				expectedViewId: current.viewId,
				noticeNumber: 2210001,
				url: 'https://example.com'
			})
		).toMatchObject({ code: 'invalid_input' });
		const next = await callTool(page, 'lawcast_go_to_results_page', {
			expectedViewId: current.viewId,
			direction: 'next'
		});
		expect(next.status).toBe('ok');
		await expect(page).toHaveURL(/page=2/);
		expect(next.data).toMatchObject({ pageNumber: 2 });
	});

	test('preserves dirty search drafts and open filter dialogs', async ({ page }) => {
		await installContractDouble(page);
		await page.goto('/notices');
		const current = await context(page);
		await page.getByTestId('notices-search-input').fill('제출하지 않은 검색');
		const before = page.url();
		expect(
			await callTool(page, 'lawcast_search_notices', {
				expectedViewId: current.viewId,
				query: '보호'
			})
		).toMatchObject({ code: 'pending_user_input' });
		expect(page.url()).toBe(before);
		await expect(page.getByTestId('notices-search-input')).toHaveValue('제출하지 않은 검색');
		await page.getByTestId('notices-search-input').fill('');
		await page.getByTestId('notices-filter-toggle').click();
		await expect(page.locator('dialog[open]')).toBeVisible();
		expect(
			await callTool(page, 'lawcast_open_notice', {
				expectedViewId: current.viewId,
				noticeNumber: 2210001
			})
		).toMatchObject({ code: 'pending_user_input' });
		await expect(page.locator('dialog[open]')).toBeVisible();
	});

	test('resets ordinary constraints without expanding the digest', async ({ page }) => {
		await installContractDouble(page);
		await page.goto(
			'/notices?digest=1&noticeNums=2210001,2210002&isDone=true&consultationStatus=ended&startDate=2024-01-01&proposer=abc'
		);
		const current = await context(page);
		expect(current.data).toMatchObject({
			capabilities: { searchModes: semanticEnabled ? ['auto', 'keyword', 'semantic'] : ['keyword'] }
		});
		const result = await callTool(page, 'lawcast_search_notices', {
			expectedViewId: current.viewId,
			filterPolicy: 'reset',
			query: '보호'
		});
		expect(result.status).toBe('ok');
		const params = new URL(page.url()).searchParams;
		for (const key of ['isDone', 'consultationStatus', 'startDate', 'proposer'])
			expect(params.has(key)).toBe(false);
		expect(params.get('noticeNums')).toBe('2210001,2210002');
		expect(params.get('digest')).toBe('1');
	});

	test('separates historical evidence from the stored notice summary', async ({ page }) => {
		await installContractDouble(page);
		await page.goto('/notices/2210001?rev=1');
		const current = await context(page);
		expect(current.data).toMatchObject({
			citationUrl: page.url(),
			officialSourceUrl: expect.stringMatching(/^https:\/\/(pal|likms)\.assembly\.go\.kr\//),
			summaryAvailable: false,
			summaryStatus: 'unverified_revision'
		});
		expect(
			(
				await callTool(page, 'lawcast_read_notice', {
					expectedViewId: current.viewId,
					section: 'summary'
				})
			).data
		).toMatchObject({ text: '', sourceKind: 'stored_ai_summary' });
	});

	test('history reads coalesce with the UI, reuse ready data and paginate one 20-record page', async ({
		page
	}) => {
		await installContractDouble(page);
		const requests: string[] = [];
		page.on('request', (request) => {
			if (/\/api\/notices\/2210010\/changes/.test(request.url())) requests.push(request.url());
		});
		await page.goto('/notices/2210010');
		const current = await context(page);
		expect(requests).toHaveLength(0);
		const first = await callTool(page, 'lawcast_open_history', { expectedViewId: current.viewId });
		expect(first.status).toBe('ok');
		expect(first.data).toMatchObject({ open: true, ready: true, loadedCount: 20, hasMore: true });
		await expect(page.getByTestId('revision-history')).toHaveAttribute('open', '');
		expect(requests).toHaveLength(1);
		expect(
			(await callTool(page, 'lawcast_open_history', { expectedViewId: current.viewId })).status
		).toBe('ok');
		expect(requests).toHaveLength(1);
		const older = await callTool(page, 'lawcast_load_older_history', {
			expectedViewId: current.viewId
		});
		expect(older.status).toBe('ok');
		expect(older.data).toMatchObject({ loadedCount: 40, hasMore: true });
		expect(requests).toHaveLength(2);
		expect(new URL(requests[1]).searchParams.get('limit')).toBe('20');
		expect(new URL(requests[1]).searchParams.get('beforeHeight')).toBe('106');
		const revisit = await callTool(page, 'lawcast_open_history', {
			expectedViewId: current.viewId,
			offset: 20
		});
		expect(revisit.data).toEqual(older.data);
		expect(requests).toHaveLength(2);
	});

	test('comparison requires available distinct revisions and updates the real comparison UI', async ({
		page
	}) => {
		await installContractDouble(page);
		await page.goto('/notices/2210004');
		const current = await context(page);
		expect(
			await callTool(page, 'lawcast_compare_revisions', {
				expectedViewId: current.viewId,
				fromRevision: 1,
				toRevision: 2
			})
		).toMatchObject({ code: 'history_needed' });
		expect(
			(await callTool(page, 'lawcast_open_history', { expectedViewId: current.viewId })).status
		).toBe('ok');
		expect(
			await callTool(page, 'lawcast_compare_revisions', {
				expectedViewId: current.viewId,
				fromRevision: 1,
				toRevision: 1
			})
		).toMatchObject({ code: 'invalid_comparison' });
		const result = await callTool(page, 'lawcast_compare_revisions', {
			expectedViewId: current.viewId,
			fromRevision: 1,
			toRevision: 2
		});
		expect(result.status).toBe('ok');
		expect(result.data).toMatchObject({
			fromRevision: 1,
			toRevision: 2,
			fromUrl: expect.stringContaining('?rev=1'),
			toUrl: expect.stringContaining('?rev=2'),
			fields: expect.arrayContaining([
				expect.objectContaining({ before: expect.any(Object), after: expect.any(Object) })
			])
		});
		const diff = result.data as {
			fields: { before: { truncated: boolean } | null; after: { truncated: boolean } | null }[];
			textTruncated: boolean;
			fieldsTruncated: boolean;
			truncated: boolean;
			totalChangedFields: number;
		};
		expect(diff.textTruncated).toBe(
			diff.fields.some((field) => field.before?.truncated || field.after?.truncated)
		);
		expect(diff.fieldsTruncated).toBe(diff.totalChangedFields > diff.fields.length);
		expect(diff.truncated).toBe(diff.textTruncated || diff.fieldsTruncated);
		expect(diff.textTruncated).toBe(true);
		await expect(page.getByTestId('revision-comparison')).toBeVisible();
		await expect(page.getByTestId('compare-from-select')).toHaveValue('1');
		await expect(page.getByTestId('compare-to-select')).toHaveValue('2');
		expect(result.viewId).not.toBe(current.viewId);
	});

	test('reused detail components reject old view tokens and read the new notice', async ({
		page
	}) => {
		await installContractDouble(page);
		await page.goto('/notices/2210001');
		const current = await context(page);
		expect(
			(
				await callTool(page, 'lawcast_open_notice', {
					expectedViewId: current.viewId,
					noticeNumber: 2210002
				})
			).status
		).toBe('ok');
		expect(
			await callTool(page, 'lawcast_read_notice', {
				expectedViewId: current.viewId,
				section: 'facts'
			})
		).toMatchObject({
			code: 'stale_view',
			nextAction: 'lawcast_get_page_context',
			retryable: false
		});
		const fresh = await context(page);
		expect(
			(
				await callTool(page, 'lawcast_read_notice', {
					expectedViewId: fresh.viewId,
					section: 'facts'
				})
			).data
		).toMatchObject({ noticeNumber: 2210002 });
	});

	test('normal UI remains usable without the draft API or when registration is rejected', async ({
		page
	}) => {
		await page.goto('/notices');
		await waitForHydratedThemeSwitch(page.getByRole('switch', { name: /테마로 전환/ }).first());
		await page.getByTestId('notices-search-input').fill('보호');
		await page.getByTestId('notices-search-submit').click();
		await expect(page.getByTestId('notices-search-input')).toHaveValue('보호');
		await expect(page).toHaveURL(/search=/);
		await installContractDouble(page, true);
		await page.goto('/notices/2210001');
		await waitForHydratedThemeSwitch(page.getByRole('switch', { name: /테마로 전환/ }).first());
		expect(await toolNames(page)).toEqual([]);
		await expect(page.getByTestId('notice-detail-content')).toBeVisible();
	});

	if (semanticEnabled) {
		test('audits every responsive case with mixed weak cards revealed', async ({ page }, info) => {
			test.setTimeout(360_000);
			await installContractDouble(page);
			await page.goto('/notices?search=' + encodeURIComponent('혼합 결과') + '&searchMode=auto');
			const hydrated = hydratedResponsivePage(page);
			const result = await auditResponsiveLayout(
				{
					...hydrated,
					reload: async () => {
						const response = await hydrated.reload();
						await page.getByTestId('notices-semantic-weak-tail').locator('summary').click();
						await expect(page.getByTestId(/^notices-weak-result-/)).toHaveCount(
							WEAK_RESULT_PAGE_SIZE
						);
						return response;
					}
				},
				info.outputPath('mixed-responsive')
			);
			expect(result.runs).toHaveLength(40);
			expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
		});
		for (const width of [390, 768, 1440]) {
			for (const theme of ['light', 'dark']) {
				test(`reads exactly the revealed mixed weak cards at ${width}px in ${theme}`, async ({
					page
				}) => {
					await page.setViewportSize({ width, height: 900 });
					await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
					await installContractDouble(page);
					await page.goto(
						'/notices?search=' + encodeURIComponent('혼합 결과') + '&searchMode=auto'
					);
					const current = await context(page);
					const assertMatches = async (weakCount: number) => {
						await expect(page.getByTestId(/^notices-weak-result-/)).toHaveCount(weakCount);
						const rendered = await page
							.locator('[data-testid^="notice-card-"], [data-testid^="notices-weak-result-"]')
							.evaluateAll((nodes) =>
								nodes.map((node) => Number(node.getAttribute('data-testid')!.match(/(\d+)$/)![1]))
							);
						const returned: number[] = [];
						let offset: number | null = 0;
						while (offset !== null) {
							const response = await callTool(page, 'lawcast_read_search_results', {
								expectedViewId: current.viewId,
								offset,
								count: 20
							});
							expect(response.status).toBe('ok');
							expect(response.data).toMatchObject({ visibleCount: rendered.length });
							const data = response.data as {
								items: { noticeNumber: number }[];
								nextOffset: number | null;
							};
							returned.push(...data.items.map((item) => item.noticeNumber));
							expect(data.items.length).toBeLessThanOrEqual(20);
							if (data.nextOffset !== null) expect(data.nextOffset).toBeGreaterThan(offset);
							offset = data.nextOffset;
						}
						expect(returned).toEqual(rendered);
					};
					await assertMatches(0);
					const tail = page.getByTestId('notices-semantic-weak-tail');
					await tail.locator('summary').click();
					await assertMatches(WEAK_RESULT_PAGE_SIZE);
					await page.getByTestId('notices-semantic-weak-tail-more').click();
					await assertMatches(12);
					await tail.locator('summary').click();
					await assertMatches(0);
					await tail.locator('summary').click();
					await assertMatches(WEAK_RESULT_PAGE_SIZE);
				});
			}
		}
		test('preserves semantic fallback and excludes hidden weak results until explicitly revealed', async ({
			page
		}) => {
			await installContractDouble(page);
			await page.goto(
				'/notices?search=' + encodeURIComponent('약한 결과 조회') + '&searchMode=auto'
			);
			const current = await context(page);
			const hidden = await callTool(page, 'lawcast_read_search_results', {
				expectedViewId: current.viewId
			});
			expect(hidden.data).toMatchObject({
				items: [],
				visibleCount: 0,
				search: { appliedMode: 'semantic', showingWeak: false }
			});
			await page.getByTestId('notices-semantic-show-weak').click();
			const revealed = await callTool(page, 'lawcast_read_search_results', {
				expectedViewId: current.viewId
			});
			expect((revealed.data as { items: object[] }).items.length).toBeGreaterThan(0);
			expect(revealed.data).toMatchObject({ search: { showingWeak: true } });
			await page.goto('/notices?search=' + encodeURIComponent('키워드 폴백') + '&searchMode=auto');
			const fallback = await context(page);
			expect(fallback.data).toMatchObject({
				search: { appliedMode: 'keyword', engineMode: 'keyword_fallback' }
			});
		});
	} else {
		test('rejects unavailable semantic modes without changing the URL', async ({ page }) => {
			await installContractDouble(page);
			await page.goto('/notices');
			const current = await context(page);
			const before = page.url();
			expect(
				await callTool(page, 'lawcast_search_notices', {
					expectedViewId: current.viewId,
					query: '보호',
					mode: 'semantic'
				})
			).toMatchObject({ code: 'mode_unavailable' });
			expect(page.url()).toBe(before);
		});
	}
});
