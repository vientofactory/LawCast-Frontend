import type { ConsultationKind } from '#lib/utils/notice-consultation.ts';
import { browser } from '$app/env';
import { isSemanticSearchKValid, SEMANTIC_SEARCH_K_ERROR } from '#lib/utils/semantic-search.ts';
import {
	parseBackendTiming,
	SEARCH_TIMING_HEADER,
	SEARCH_TRACE_HEADER,
	type SearchTiming
} from '#lib/utils/search-timing.ts';
import * as env from '$app/env/public';
import NProgress from 'nprogress';
import {
	getFailureKind,
	getFailureRetryAfter,
	getFailureStatus,
	parseRetryAfter,
	PROXY_CONNECTION_FAILURE_HEADER
} from '#lib/utils/request-failure.ts';
import {
	isChallengeStatus,
	isCloudflareChallengeHeader,
	isJsonContentType,
	isUnderAttackReloadEnabled
} from '#lib/utils/cloudflare-challenge.ts';
import type {
	Notice,
	NoticeDetail,
	NoticeChangeTimelineResponse,
	RecentNoticeChangesResponse,
	ComparableChangeSummary,
	ChangeEventType,
	ArchiveNoticeListResponse,
	BoardSearchMode,
	QuickKeywordSuggestionsResponse,
	SearchNoticesResult,
	SemanticSearchResponse,
	SemanticEngineHealthResponse,
	SystemStats,
	HomeStats,
	SystemHealth,
	ApiResponse,
	AdminNoticeListResponse,
	AdminNoticeTopResponse,
	WebhookRegistrationRequest,
	WebPushPublicConfig,
	WebPushSubscriptionRequest,
	DiscussionWebPushStatus,
	WebPushNoticeStatus,
	ApiError,
	CrawlingTransparencyData,
	ProposalStatisticsData,
	ProposalStatisticsGranularity,
	DiscussionThread,
	DiscussionComment,
	DiscussionThreadStatus,
	DiscussionThreadListResponse,
	DiscussionThreadWithNoticeListResponse,
	DiscussionThreadDetailResponse,
	CreateThreadPayload,
	CreateCommentPayload,
	UpdateCommentPayload,
	DeleteCommentPayload,
	UpdateThreadStatusPayload
} from '../types/api';

const BASE_URL = '/api';

type Fetch = typeof fetch;

export type { SearchTiming } from '#lib/utils/search-timing.ts';

type RecordSearchTiming = (timing: SearchTiming) => void;

let activeRequests = 0;

const CLOUDFLARE_CHALLENGE_ERROR_CODE = 'LC_CF_CHALLENGE_DETECTED';
const CF_CHALLENGE_FEATURE_ENABLED = isUnderAttackReloadEnabled(
	env.PUBLIC_CF_UNDER_ATTACK_RELOAD_ENABLED
);

function startProgress() {
	if (browser) {
		if (activeRequests === 0) {
			NProgress.start();
		}
		activeRequests++;
	}
}

function stopProgress() {
	if (browser) {
		activeRequests--;
		if (activeRequests <= 0) {
			activeRequests = 0;
			NProgress.done();
		}
	}
}

function isSemanticSearchRequest(path: string): boolean {
	const [route, query] = path.split('?', 2);
	if (route === '/notices/semantic-search') return true;
	if (route !== '/notices/archive') return false;
	const params = new URLSearchParams(query);
	const mode = params.get('searchMode');
	return (
		(mode === 'auto' || mode === 'semantic') &&
		!!params.get('search')?.trim() &&
		!params.has('noticeNums')
	);
}

async function request<T>(
	path: string,
	options: RequestInit = {},
	customFetch: Fetch = fetch,
	recordSearchTiming?: RecordSearchTiming
): Promise<T> {
	const url = `${BASE_URL}${path}`;
	const traceId =
		import.meta.env.DEV && !browser && isSemanticSearchRequest(path)
			? crypto.randomUUID()
			: undefined;
	const traceStarted = traceId ? performance.now() : 0;
	let traceStatus: number | undefined;
	let fetchStartedMs: number | undefined;
	let headersReceivedMs: number | undefined;
	let backendTiming: SearchTiming['backend'];
	let traceSucceeded = false;

	// Dev-only request logging
	if (import.meta.env.DEV) {
		console.log(`API Request: ${options.method || 'GET'} ${url}`);
	}

	const defaultHeaders = {
		'Content-Type': 'application/json'
	};

	startProgress();
	const controller = new AbortController();
	let timedOut = false;
	const cancel = () => controller.abort(options.signal?.reason);
	if (options.signal?.aborted) cancel();
	else options.signal?.addEventListener('abort', cancel, { once: true });
	let rejectDeadline: (reason: Error) => void;
	const deadline = new Promise<never>((_resolve, reject) => {
		rejectDeadline = reject;
	});
	const timeout = setTimeout(() => {
		timedOut = true;
		// An injected fetch may ignore abort; bound the complete response/body read independently.
		rejectDeadline(new Error('API request deadline exceeded'));
		controller.abort();
	}, 30000);

	try {
		const result = await Promise.race([
			(async () => {
				if (traceId) fetchStartedMs = performance.now() - traceStarted;
				const response = await customFetch(url, {
					...options,
					signal: controller.signal,
					headers: {
						...defaultHeaders,
						...options.headers,
						...(traceId ? { [SEARCH_TRACE_HEADER]: traceId } : {})
					}
				});
				if (traceId) {
					headersReceivedMs = performance.now() - traceStarted;
					traceStatus = response.status;
					backendTiming = parseBackendTiming(response.headers.get(SEARCH_TIMING_HEADER), traceId);
				}

				// Dev-only response logging
				if (import.meta.env.DEV) {
					console.log(`API Response: ${response.status} ${url}`);
				}

				const proxyFailureKind = response.headers.get(PROXY_CONNECTION_FAILURE_HEADER);
				if (
					response.status === 502 &&
					(proxyFailureKind === 'network' || proxyFailureKind === 'timeout')
				) {
					throw { kind: proxyFailureKind, message: 'Backend transport failed' };
				}

				const contentType = response.headers.get('content-type') || '';
				const isJsonResponse = isJsonContentType(contentType);
				const retryAfter =
					response.status === 429
						? parseRetryAfter(response.headers.get('retry-after'))
						: undefined;

				if (CF_CHALLENGE_FEATURE_ENABLED && isChallengeStatus(response.status)) {
					if (isCloudflareChallengeHeader(response) || !isJsonResponse) {
						throw {
							status: response.status || 503,
							message: CLOUDFLARE_CHALLENGE_ERROR_CODE
						};
					}
				}

				if (!isJsonResponse) {
					const textPayload = await response.text();

					if (!response.ok) {
						throw {
							status: response.status,
							retryAfter,
							message: textPayload?.slice(0, 300) || 'Unexpected non-JSON API response'
						};
					}

					throw {
						status: response.status,
						message: 'Unexpected non-JSON API response'
					};
				}

				let data;
				try {
					data = await response.json();
				} catch {
					throw {
						status: response.status,
						retryAfter,
						kind: 'invalid-response',
						message: 'Unexpected invalid JSON API response'
					};
				}

				if (!response.ok) {
					// Build the error payload
					const errorData = {
						status: response.status,
						// Rate limits use the standard Korean message instead of the server's English text.
						message: response.status === 429 ? undefined : data?.message,
						errors: data?.errors,
						retryAfter:
							response.status === 429
								? (retryAfter ?? parseRetryAfterValue(data?.retryAfter))
								: undefined
					};
					throw errorData;
				}

				const envelope = data as ApiResponse<T>;
				if (envelope && typeof envelope === 'object' && 'success' in envelope) {
					if (envelope.success === false)
						throw {
							status: response.status,
							kind: 'invalid-response',
							message: 'Unsuccessful API envelope'
						};
					if (envelope.data !== undefined) {
						return envelope.data;
					}

					return data as T;
				}

				return data as T;
			})(),
			deadline
		]);
		traceSucceeded = true;
		return result;
	} catch (error) {
		throw normalizeError(timedOut ? { name: 'TimeoutError', kind: 'timeout' } : error);
	} finally {
		if (traceId) {
			const [route, queryParams] = path.split('?', 2);
			const params = new URLSearchParams(queryParams);
			const timing: SearchTiming = {
				traceId,
				path: route,
				query: params.get('query') ?? params.get('search') ?? '',
				recordedAt: Date.now(),
				sveltekitMs: Number((performance.now() - traceStarted).toFixed(2)),
				fetchStartedMs,
				headersReceivedMs,
				status: traceStatus,
				backend: backendTiming,
				outcome: timedOut ? 'timeout' : traceSucceeded ? 'success' : 'error'
			};
			const { query: _query, ...diagnostics } = timing;
			console.log('[SemanticSearchTiming]', { ...diagnostics, timedOut });
			recordSearchTiming?.(timing);
		}
		clearTimeout(timeout);
		options.signal?.removeEventListener('abort', cancel);
		stopProgress();
	}
}

function getErrorMessage(error: unknown): string {
	const err = error as { message?: string; errors?: string[]; status?: number; name?: string };

	if (err?.message === CLOUDFLARE_CHALLENGE_ERROR_CODE) return err.message;
	const kind = getFailureKind(error);
	if (kind === 'rate-limit') return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
	if (kind === 'timeout') return '요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.';
	if (kind === 'network') return '서버에 연결하지 못했습니다. 연결 상태를 확인해 주세요.';
	if (kind === 'server') return '서버에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.';
	if (kind === 'invalid-response')
		return '올바른 서버 응답을 받지 못했습니다. 잠시 후 다시 시도해 주세요.';

	if (err?.errors && Array.isArray(err.errors) && err.errors.length > 0)
		return err.errors.join(' ');
	if (err?.message) return err.message;

	switch (err?.status) {
		case 400:
			return '입력 데이터가 올바르지 않습니다.';
		case 401:
			return '인증이 필요합니다.';
		case 403:
			return '접근 권한이 없습니다.';
		case 404:
			return '요청한 리소스를 찾을 수 없습니다.';
		case 409:
			return '이미 존재하는 데이터입니다.';
		case 429:
			return '너무 많은 요청입니다. 잠시 후 다시 시도해 주세요.';
		case 500:
		case 502:
		case 503:
		case 504:
			return '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
		default:
			// Network errors and similar
			if (error instanceof Error) {
				if (error.name === 'TimeoutError' || error.message.includes('timeout')) {
					return '요청 시간이 초과되었습니다. 다시 시도해 주세요.';
				}
				if (error.message.includes('Network Error') || error.message.includes('fetch')) {
					return '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해 주세요.';
				}
				return error.message;
			}
			return '알 수 없는 오류가 발생했습니다.';
	}
}

function normalizeError(error: unknown): ApiError {
	const message = getErrorMessage(error);
	const apiError: ApiError = new Error(message);
	apiError.kind = getFailureKind(error);
	apiError.status = getFailureStatus(error);
	apiError.retryAfter = apiError.status === 429 ? getFailureRetryAfter(error) : undefined;
	// The original response/data can be attached here when needed
	return apiError;
}

function parseRetryAfterValue(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function isRateLimitError(error: unknown): error is ApiError {
	return (error as { status?: number } | undefined)?.status === 429;
}

export function getRateLimitRetryAfter(error: unknown, fallbackSeconds = 60): number {
	return getFailureRetryAfter(error, fallbackSeconds);
}

export function getRateLimitErrorMessage(retryAfter?: number): string {
	if (retryAfter !== undefined && retryAfter > 0) {
		return `요청이 너무 많습니다. ${retryAfter}초 후 다시 시도해 주세요.`;
	}
	return '너무 많은 요청입니다. 잠시 후 다시 시도해 주세요.';
}

/**
 * Fetches the recent legislative notices.
 */
export async function getRecentNotices(customFetch?: Fetch): Promise<Notice[]> {
	try {
		return await request<Notice[]>('/notices/recent', { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load recent notices:', error);
		throw normalizeError(error);
	}
}

export async function getQuickKeywordSuggestions(
	params: { limit?: number } = {},
	customFetch?: Fetch
): Promise<QuickKeywordSuggestionsResponse> {
	try {
		const query = new URLSearchParams();
		if (params.limit && params.limit > 0) {
			query.set('limit', String(params.limit));
		}
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<QuickKeywordSuggestionsResponse>(
			`/notices/keywords${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load quick keyword suggestions:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches the archived notice list (search/pagination).
 */
export async function getArchivedNotices(
	params: {
		page?: number;
		limit?: number;
		search?: string;
		proposer?: string;
		startDate?: string;
		endDate?: string;
		sortOrder?: 'asc' | 'desc';
		isDone?: boolean;
		consultationStatus?: ConsultationKind;
		noticeNums?: number[];
		/** Board search mode; omitted keeps the keyword path. */
		searchMode?: BoardSearchMode;
	} = {},
	customFetch?: Fetch,
	recordSearchTiming?: RecordSearchTiming
): Promise<ArchiveNoticeListResponse> {
	try {
		const query = new URLSearchParams();

		if (params.page && params.page > 0) {
			query.set('page', String(params.page));
		}

		if (params.limit && params.limit > 0) {
			query.set('limit', String(params.limit));
		}

		if (params.search?.trim()) {
			query.set('search', params.search.trim());
		}

		if (params.proposer?.trim()) {
			query.set('proposer', params.proposer.trim());
		}

		if (params.startDate?.trim()) {
			query.set('startDate', params.startDate.trim());
		}

		if (params.endDate?.trim()) {
			query.set('endDate', params.endDate.trim());
		}

		if (params.sortOrder === 'asc' || params.sortOrder === 'desc') {
			query.set('sortOrder', params.sortOrder);
		}

		if (params.consultationStatus) query.set('consultationStatus', params.consultationStatus);

		if (params.isDone !== undefined) {
			query.set('isDone', String(params.isDone));
		}

		if (params.noticeNums && params.noticeNums.length > 0) {
			const deduped = Array.from(
				new Set(
					params.noticeNums
						.map((value) => Number(value))
						.filter((value) => Number.isInteger(value) && value > 0)
				)
			);

			if (deduped.length > 0) {
				query.set('noticeNums', deduped.join(','));
			}
		}

		if (params.searchMode === 'semantic' || params.searchMode === 'auto') {
			query.set('searchMode', params.searchMode);
		}

		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<ArchiveNoticeListResponse>(
			`/notices/archive${suffix}`,
			{ method: 'GET' },
			customFetch,
			recordSearchTiming
		);
	} catch (error) {
		console.error('Failed to load archived notices:', error);
		throw normalizeError(error);
	}
}

/**
 * Unified legislative-notice search (archive DB + live crawler fallback).
 */
export async function searchNotices(
	params: {
		q: string;
		page?: number;
		limit?: number;
		includeDone?: boolean;
	},
	customFetch?: Fetch
): Promise<SearchNoticesResult> {
	try {
		const query = new URLSearchParams();
		query.set('q', params.q.trim());
		if (params.page && params.page > 0) query.set('page', String(params.page));
		if (params.limit && params.limit > 0) query.set('limit', String(params.limit));
		if (params.includeDone === false) query.set('includeDone', 'false');
		return await request<SearchNoticesResult>(
			`/notices/search?${query.toString()}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to search notices:', error);
		throw normalizeError(error);
	}
}

/**
 * Performs a semantic search (backend /api/notices/semantic-search).
 * On sidecar failure the backend answers with mode=keyword_fallback.
 */
export async function semanticSearch(
	params: { query: string; k?: number },
	customFetch?: Fetch,
	recordSearchTiming?: RecordSearchTiming
): Promise<SemanticSearchResponse> {
	try {
		const query = new URLSearchParams();
		query.set('query', params.query.trim());
		if (params.k !== undefined) {
			const k = String(params.k);
			if (!isSemanticSearchKValid(k)) throw new Error(SEMANTIC_SEARCH_K_ERROR);
			query.set('k', k);
		}
		return await request<SemanticSearchResponse>(
			`/notices/semantic-search?${query.toString()}`,
			{ method: 'GET' },
			customFetch,
			recordSearchTiming
		);
	} catch (error) {
		console.error('Failed to run semantic search:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches the semantic engine status (backend /api/notices/semantic-search/health):
 * chunk index count, last update time and last refresh run time from the
 * sidecar /health.
 */
export async function semanticEngineHealth(
	customFetch?: Fetch
): Promise<SemanticEngineHealthResponse> {
	try {
		return await request<SemanticEngineHealthResponse>(
			'/notices/semantic-search/health',
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load semantic engine health:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches one notice's detail (original text included).
 */
export async function getNoticeDetail(
	noticeNum: number,
	params: { rev?: number } = {},
	customFetch?: Fetch
): Promise<NoticeDetail> {
	try {
		const query = new URLSearchParams();
		if (params.rev && params.rev > 0) {
			query.set('rev', String(params.rev));
		}
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<NoticeDetail>(
			`/notices/${noticeNum}/detail${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error(`Failed to load notice detail (${noticeNum}):`, error);
		throw normalizeError(error);
	}
}

/**
 * Fetches the change-tracking timeline for a bill number.
 */
export async function getNoticeChanges(
	noticeNum: number,
	params: { limit?: number; beforeHeight?: number; signal?: AbortSignal } = {},
	customFetch?: Fetch
): Promise<NoticeChangeTimelineResponse> {
	try {
		const query = new URLSearchParams();
		if (params.limit && params.limit > 0) {
			query.set('limit', String(params.limit));
		}
		if (params.beforeHeight !== undefined) {
			query.set('beforeHeight', String(params.beforeHeight));
		}

		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<NoticeChangeTimelineResponse>(
			`/notices/${noticeNum}/changes${suffix}`,
			{ method: 'GET', signal: params.signal },
			customFetch
		);
	} catch (error) {
		if (!params.signal?.aborted)
			console.error(`Failed to load notice changes (${noticeNum}):`, error);
		throw normalizeError(error);
	}
}

/**
 * Lists change events across all bills.
 */
export async function getRecentNoticeChanges(
	params: {
		page?: number;
		limit?: number;
		search?: string;
		noticeNum?: number;
		eventType?: ChangeEventType;
		sortOrder?: 'asc' | 'desc';
		excludeLegacyGenesisSource?: boolean;
		excludeIsDoneEvents?: boolean;
		comparableOnly?: boolean;
		fromEventId?: number;
		toEventId?: number;
		fromDetectedAt?: string;
		toDetectedAt?: string;
		anchorEventId?: number;
		cursor?: string;
	} = {},
	customFetch?: Fetch
): Promise<RecentNoticeChangesResponse> {
	try {
		const query = new URLSearchParams();
		if (params.page && params.page > 0) query.set('page', String(params.page));
		if (params.limit && params.limit > 0) query.set('limit', String(params.limit));
		if (params.search?.trim()) query.set('search', params.search.trim());
		if (params.noticeNum && params.noticeNum > 0) query.set('noticeNum', String(params.noticeNum));
		if (params.eventType) query.set('eventType', params.eventType);
		if (params.sortOrder === 'asc' || params.sortOrder === 'desc') {
			query.set('sortOrder', params.sortOrder);
		}
		if (params.excludeLegacyGenesisSource === true) query.set('excludeLegacyGenesisSource', 'true');
		if (params.excludeIsDoneEvents === true) query.set('excludeIsDoneEvents', 'true');
		if (params.comparableOnly === true) query.set('comparableOnly', 'true');
		if (params.fromEventId && params.fromEventId > 0) {
			query.set('fromEventId', String(params.fromEventId));
		}
		if (params.toEventId && params.toEventId > 0) {
			query.set('toEventId', String(params.toEventId));
		}
		if (params.fromDetectedAt?.trim()) {
			query.set('fromDetectedAt', params.fromDetectedAt.trim());
		}
		if (params.toDetectedAt?.trim()) {
			query.set('toDetectedAt', params.toDetectedAt.trim());
		}
		if (params.anchorEventId && params.anchorEventId > 0) {
			query.set('anchorEventId', String(params.anchorEventId));
		}
		if (params.cursor?.trim()) query.set('cursor', params.cursor.trim());

		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<RecentNoticeChangesResponse>(
			`/notices/changes${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load recent notice changes:', error);
		throw normalizeError(error);
	}
}

export async function getComparableNoticeChangesSummary(
	customFetch?: Fetch
): Promise<ComparableChangeSummary> {
	try {
		return await request<ComparableChangeSummary>(
			'/notices/changes/summary',
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load comparable notice changes summary:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches system statistics.
 */
export async function getSystemStats(customFetch?: Fetch): Promise<SystemStats> {
	try {
		return await request<SystemStats>('/stats', { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load system stats:', error);
		throw normalizeError(error);
	}
}

/** Fetches only the statistics rendered by the home page, without a health probe. */
export async function getHomeStats(customFetch?: Fetch): Promise<HomeStats> {
	return request<HomeStats>('/stats?view=home', { method: 'GET' }, customFetch);
}

/**
 * Fetches system health status.
 */
export async function getSystemHealth(customFetch?: Fetch): Promise<SystemHealth> {
	try {
		return await request<SystemHealth>('/webhooks/system-health', { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load system health:', error);
		throw normalizeError(error);
	}
}

/**
 * Registers a webhook.
 */
export async function registerWebhook(
	requestData: WebhookRegistrationRequest,
	customFetch?: Fetch
): Promise<{ success: boolean; message?: string }> {
	try {
		const response = await request<{ success: boolean; message?: string }>(
			'/webhooks',
			{
				method: 'POST',
				body: JSON.stringify(requestData)
			},
			customFetch
		);
		return response;
	} catch (error) {
		const err = error as { status?: number; message?: string };
		// eslint-disable-next-line no-useless-assignment
		let message = '';
		if (err?.status === 409) {
			message = '이미 등록된 웹훅 URL입니다.';
		} else if (err?.status === 429) {
			message = '너무 많은 웹훅이 등록되어 있습니다.';
		} else {
			// The error may already be normalized by request()
			message = error instanceof Error ? error.message : getErrorMessage(error);
		}

		const apiError: ApiError = new Error(message);
		apiError.status = err?.status;
		throw apiError;
	}
}

export async function getWebPushPublicConfig(customFetch?: Fetch): Promise<WebPushPublicConfig> {
	try {
		return await request<WebPushPublicConfig>('/push/public-key', { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load web push public config:', error);
		throw normalizeError(error);
	}
}

export async function registerWebPushSubscription(
	requestData: WebPushSubscriptionRequest,
	customFetch?: Fetch
): Promise<{ id: number }> {
	try {
		return await request<{ id: number }>(
			'/push/subscriptions',
			{
				method: 'POST',
				body: JSON.stringify(requestData)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to register web push subscription:', error);
		throw normalizeError(error);
	}
}

export async function getDiscussionWebPushStatus(
	threadId: number,
	endpoint: string,
	customFetch?: Fetch
): Promise<DiscussionWebPushStatus> {
	try {
		return await request<DiscussionWebPushStatus>(
			`/push/subscriptions/discussions/${threadId}/status?endpoint=${encodeURIComponent(endpoint)}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load discussion web push status:', error);
		throw normalizeError(error);
	}
}

export async function getWebPushNoticeStatus(
	endpoint: string,
	customFetch?: Fetch
): Promise<WebPushNoticeStatus> {
	try {
		return await request<WebPushNoticeStatus>(
			`/push/subscriptions/notice-status?endpoint=${encodeURIComponent(endpoint)}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load notice web push status:', error);
		throw normalizeError(error);
	}
}

export async function updateWebPushNoticePreference(
	endpoint: string,
	enabled: boolean,
	customFetch?: Fetch
): Promise<void> {
	try {
		await request(
			'/push/subscriptions/preferences',
			{
				method: 'PATCH',
				body: JSON.stringify({ endpoint, noticeNotificationsEnabled: enabled })
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to update notice web push preference:', error);
		throw normalizeError(error);
	}
}

export async function unregisterDiscussionWebPushBinding(
	threadId: number,
	endpoint: string,
	customFetch?: Fetch
): Promise<void> {
	try {
		await request(
			`/push/subscriptions/discussions/${threadId}`,
			{
				method: 'DELETE',
				body: JSON.stringify({ endpoint })
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to unregister discussion web push binding:', error);
		throw normalizeError(error);
	}
}

export async function unregisterWebPushSubscription(
	endpoint: string,
	customFetch?: Fetch
): Promise<void> {
	try {
		await request<{ success: boolean }>(
			'/push/subscriptions',
			{
				method: 'DELETE',
				body: JSON.stringify({ endpoint })
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to unregister web push subscription:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches crawling transparency statistics.
 */
export async function getCrawlingTransparency(
	customFetch?: Fetch
): Promise<CrawlingTransparencyData> {
	try {
		return await request<CrawlingTransparencyData>(
			'/crawling-transparency',
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load crawling transparency:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches bill proposal statistics.
 */
export async function getProposalStatistics(
	params: {
		granularity?: ProposalStatisticsGranularity;
		startDate?: string;
		endDate?: string;
	} = {},
	customFetch?: Fetch
): Promise<ProposalStatisticsData> {
	try {
		const query = new URLSearchParams();
		if (params.granularity) {
			query.set('granularity', params.granularity);
		}
		if (params.startDate?.trim()) {
			query.set('startDate', params.startDate.trim());
		}
		if (params.endDate?.trim()) {
			query.set('endDate', params.endDate.trim());
		}
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<ProposalStatisticsData>(
			`/stats/proposals${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load proposal statistics:', error);
		throw normalizeError(error);
	}
}

// ── Discussions API ─────────────────────────────────────────────────────

/**
 * Lists discussion threads for one legislative notice.
 */
export async function getNoticeDiscussions(
	noticeNum: number,
	params: { page?: number; limit?: number } = {},
	customFetch?: Fetch
): Promise<DiscussionThreadListResponse> {
	try {
		const query = new URLSearchParams();
		if (params.page && params.page > 0) query.set('page', String(params.page));
		if (params.limit && params.limit > 0) query.set('limit', String(params.limit));
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<DiscussionThreadListResponse>(
			`/notices/${noticeNum}/discussions${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load notice discussions:', error);
		throw normalizeError(error);
	}
}

/**
 * Lists discussion threads across all legislative notices.
 */
export async function getAllDiscussionThreads(
	params: { page?: number; limit?: number; status?: DiscussionThreadStatus } = {},
	customFetch?: Fetch
): Promise<DiscussionThreadWithNoticeListResponse> {
	try {
		const query = new URLSearchParams();
		if (params.page && params.page > 0) query.set('page', String(params.page));
		if (params.limit && params.limit > 0) query.set('limit', String(params.limit));
		if (params.status) query.set('status', params.status);
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<DiscussionThreadWithNoticeListResponse>(
			`/discussions/threads${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load all discussion threads:', error);
		throw normalizeError(error);
	}
}

/**
 * Opens a new discussion thread and registers its first comment (#1).
 */
export async function createNoticeDiscussion(
	noticeNum: number,
	payload: CreateThreadPayload,
	customFetch?: Fetch
): Promise<DiscussionThreadDetailResponse> {
	try {
		return await request<DiscussionThreadDetailResponse>(
			`/notices/${noticeNum}/discussions`,
			{
				method: 'POST',
				body: JSON.stringify(payload)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to create notice discussion:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetches a thread detail with its comment page.
 */
export async function getDiscussionThread(
	threadId: number,
	params: { cursor?: number; limit?: number } = {},
	customFetch?: Fetch
): Promise<DiscussionThreadDetailResponse> {
	try {
		const query = new URLSearchParams();
		if (params.cursor !== undefined && params.cursor >= 0) {
			query.set('cursor', String(params.cursor));
		}
		if (params.limit !== undefined && params.limit > 0) {
			query.set('limit', String(params.limit));
		}
		const suffix = query.toString() ? `?${query.toString()}` : '';
		return await request<DiscussionThreadDetailResponse>(
			`/discussions/threads/${threadId}${suffix}`,
			{ method: 'GET' },
			customFetch
		);
	} catch (error) {
		console.error('Failed to load discussion thread:', error);
		throw normalizeError(error);
	}
}

/**
 * Registers a new comment (#N) on a thread.
 */
export async function addDiscussionComment(
	threadId: number,
	payload: CreateCommentPayload,
	customFetch?: Fetch
): Promise<DiscussionComment> {
	try {
		return await request<DiscussionComment>(
			`/discussions/threads/${threadId}/comments`,
			{
				method: 'POST',
				body: JSON.stringify(payload)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to add discussion comment:', error);
		throw normalizeError(error);
	}
}

/**
 * Updates a comment (password match required).
 */
export async function updateDiscussionComment(
	commentId: number,
	payload: UpdateCommentPayload,
	customFetch?: Fetch
): Promise<DiscussionComment> {
	try {
		return await request<DiscussionComment>(
			`/discussions/comments/${commentId}`,
			{
				method: 'PATCH',
				body: JSON.stringify(payload)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to update discussion comment:', error);
		throw normalizeError(error);
	}
}

/**
 * Soft-deletes a comment (password match required).
 */
export async function deleteDiscussionComment(
	commentId: number,
	payload: DeleteCommentPayload,
	customFetch?: Fetch
): Promise<DiscussionComment> {
	try {
		return await request<DiscussionComment>(
			`/discussions/comments/${commentId}`,
			{
				method: 'DELETE',
				body: JSON.stringify(payload)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to delete discussion comment:', error);
		throw normalizeError(error);
	}
}

/**
 * Toggles a thread between open/closed status.
 */
export async function updateDiscussionThreadStatus(
	threadId: number,
	payload: UpdateThreadStatusPayload,
	customFetch?: Fetch
): Promise<DiscussionThread> {
	try {
		return await request<DiscussionThread>(
			`/discussions/threads/${threadId}/status`,
			{
				method: 'PATCH',
				body: JSON.stringify(payload)
			},
			customFetch
		);
	} catch (error) {
		console.error('Failed to update discussion thread status:', error);
		throw normalizeError(error);
	}
}

// ── Admin notices (Notion-backed notice board, served at /api/announcements) ────────

/**
 * Fetch published admin notices (read-only — CRUD happens only in Notion)
 */
export async function getAdminNotices(customFetch?: Fetch): Promise<AdminNoticeListResponse> {
	try {
		return await request<AdminNoticeListResponse>('/announcements', { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load admin notices:', error);
		throw normalizeError(error);
	}
}

/**
 * Fetch ONE notice instead of the full list: the top display-order notice
 * (home hero pinned chip) or, with `urgent: true`, the first urgent notice
 * (site-wide banner). Keeps global SSR payloads off the whole list.
 */
export async function getTopAdminNotice(
	options: { urgent?: boolean } = {},
	customFetch?: Fetch
): Promise<AdminNoticeTopResponse> {
	const path = options.urgent ? '/announcements/top?urgent=true' : '/announcements/top';
	try {
		return await request<AdminNoticeTopResponse>(path, { method: 'GET' }, customFetch);
	} catch (error) {
		console.error('Failed to load top admin notice:', error);
		throw normalizeError(error);
	}
}

// Object export kept for backward compatibility with existing code
export const apiClient = {
	getRecentNotices,
	getQuickKeywordSuggestions,
	getArchivedNotices,
	searchNotices,
	semanticSearch,
	semanticEngineHealth,
	getNoticeDetail,
	getNoticeChanges,
	getRecentNoticeChanges,
	getComparableNoticeChangesSummary,
	getSystemStats,
	getHomeStats,
	getSystemHealth,
	getAdminNotices,
	getTopAdminNotice,
	registerWebhook,
	getWebPushPublicConfig,
	registerWebPushSubscription,
	getDiscussionWebPushStatus,
	getWebPushNoticeStatus,
	updateWebPushNoticePreference,
	unregisterDiscussionWebPushBinding,
	unregisterWebPushSubscription,
	getCrawlingTransparency,
	getProposalStatistics,
	getNoticeDiscussions,
	getAllDiscussionThreads,
	createNoticeDiscussion,
	getDiscussionThread,
	addDiscussionComment,
	updateDiscussionComment,
	deleteDiscussionComment,
	updateDiscussionThreadStatus
};
