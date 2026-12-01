import { parseConsultationKind } from '#lib/utils/notice-consultation.ts';
import * as env from '$app/env/public';
import { apiClient, type SearchTiming } from '#lib/api/client.ts';
import {
	isDiffchainUiMockEnabled,
	getMockArchiveNoticesResponse
} from '#lib/server/diffchain-ui-mock.ts';
import { toLoadErrorPayload } from '#lib/server/load-error.ts';
import { PER_REQUEST_HTML_CACHE_CONTROL } from '#lib/server/ssr-cache-policy.ts';
import { toNoticeCard } from '#lib/server/ssr-cards.ts';
import {
	isSemanticSearchEnabled,
	normalizeBoardSearchMode,
	pickExampleQueries
} from '#lib/utils/semantic-search.ts';
import type {
	ArchiveNoticeCardListResponse,
	ArchiveNoticeListResponse,
	BoardSearchMode
} from '#lib/types/api.ts';
import type { PageServerLoad } from '../$types';

const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
const DEFAULT_PAGE_SIZE = 20;

/**
 * The board renders NoticeCard fields only — unused scalars
 * (archiveStartedAt, lastUpdatedAt, sourceDeletedAt, contentId) stay off the
 * serialized SSR payload.
 */
function toCardList(archive: ArchiveNoticeListResponse): ArchiveNoticeCardListResponse {
	return { ...archive, items: archive.items.map(toNoticeCard) };
}

function parseNoticeNums(raw: string | null): number[] {
	if (!raw) {
		return [];
	}

	return Array.from(
		new Set(
			raw
				.split(',')
				.map((value) => Number.parseInt(value.trim(), 10))
				.filter((value) => Number.isInteger(value) && value > 0)
		)
	);
}

export const load: PageServerLoad = async ({ fetch, url, setHeaders }) => {
	// The example-query chips are drawn per request, so this HTML must never be
	// replayed from a shared cache (see the policy module for why).
	setHeaders({ 'cache-control': PER_REQUEST_HTML_CACHE_CONTROL });

	const requestedPage = Number(url.searchParams.get('page') || '1');
	const requestedLimit = Number(url.searchParams.get('limit') || String(DEFAULT_PAGE_SIZE));
	const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
	const limit =
		Number.isFinite(requestedLimit) &&
		PAGE_SIZE_OPTIONS.includes(requestedLimit as (typeof PAGE_SIZE_OPTIONS)[number])
			? requestedLimit
			: DEFAULT_PAGE_SIZE;
	const search = (url.searchParams.get('search') || '').trim();
	const proposer = (url.searchParams.get('proposer') || '').trim();
	const startDate = (url.searchParams.get('startDate') || '').trim();
	const endDate = (url.searchParams.get('endDate') || '').trim();
	const sortOrder = url.searchParams.get('sortOrder') === 'asc' ? 'asc' : 'desc';
	const consultationStatus = parseConsultationKind(url.searchParams.get('consultationStatus'));
	const isDoneParam = url.searchParams.get('isDone');
	const isDone = isDoneParam === 'true' ? true : isDoneParam === 'false' ? false : undefined;
	const noticeNums = parseNoticeNums(url.searchParams.get('noticeNums'));
	const isDigestContext =
		url.searchParams.get('digest') === '1' || url.searchParams.get('digest') === 'true';
	// The board's search mode follows the feature flag: `auto` (semantic-first)
	// when enabled, `keyword` otherwise. The backend treats an absent
	// `searchMode` as keyword, so the loader sends the effective mode explicitly.
	const semanticEnabled = isSemanticSearchEnabled(env.PUBLIC_SEMANTIC_SEARCH_ENABLED);
	const searchMode: BoardSearchMode = normalizeBoardSearchMode(
		url.searchParams.get('searchMode'),
		semanticEnabled
	);
	// Everyday-language examples teach a first-time visitor what this box accepts.
	// Picked here (not in the component) so the SSR HTML already carries the set;
	// drawing them on the client would swap the chips right after first paint.
	const exampleQueries = semanticEnabled ? pickExampleQueries() : [];

	if (isDiffchainUiMockEnabled()) {
		return {
			archive: toCardList(
				getMockArchiveNoticesResponse({
					page,
					limit,
					search,
					proposer,
					startDate,
					endDate,
					sortOrder,
					isDone,
					consultationStatus,
					searchMode
				})
			),
			exampleQueries,
			digestContext: {
				isDigestContext,
				noticeNums
			}
		};
	}

	const diagnostics: { searchTiming?: SearchTiming } = {};
	try {
		const archive = await apiClient.getArchivedNotices(
			{
				page,
				limit,
				search,
				proposer,
				startDate,
				endDate,
				sortOrder,
				isDone,
				consultationStatus,
				noticeNums,
				searchMode
			},
			fetch,
			import.meta.env.DEV ? (timing) => (diagnostics.searchTiming = timing) : undefined
		);

		return {
			archive: toCardList(archive),
			...diagnostics,
			exampleQueries,
			digestContext: {
				isDigestContext,
				noticeNums
			}
		};
	} catch (err) {
		console.error('Failed to load notices:', err);
		const loadError = toLoadErrorPayload(err, '입법예고 데이터를 불러오는데 실패했습니다.');
		return {
			archive: {
				items: [],
				page,
				limit,
				total: 0,
				totalPages: 1,
				search,
				proposer,
				startDate,
				endDate,
				sortOrder,
				stats: {
					cacheCount: 0,
					matchedCacheCount: 0,
					archiveCount: 0,
					totalArchiveCount: 0,
					mergedCount: 0
				},
				searchMode,
				semantic: null
			},
			exampleQueries,
			digestContext: {
				isDigestContext,
				noticeNums
			},
			loadError,
			...diagnostics
		};
	}
};
