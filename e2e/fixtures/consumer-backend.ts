import { createServer } from 'node:http';
import { gzipSync, brotliCompressSync } from 'node:zlib';
const backendContract = process.env.E2E_BACKEND_CONTRACT === '1';
let requests: string[] = [];
let failHome = false;
let failChanges = false;
let delayChanges = 0;
let historyCount = 0;
let historyWindow = false;
let noFields = false;
let delayDiscussions = 0;
let delayUrgent = 0;
let discussionCount = 0;
let urgent = false;
let failDetail = 0;
let failDiscussions = 0;
let failUrgent = false;
let detailContent = '';
createServer((request, response) => {
	const url = new URL(request.url ?? '/', 'http://127.0.0.1:4327');
	response.setHeader('content-type', 'application/json');
	if (backendContract) response.setHeader('x-lawcast-fixture', 'backend-contract');
	if (url.pathname === '/control') {
		requests = [];
		failHome = url.searchParams.get('failHome') === '1';
		failChanges = url.searchParams.get('failChanges') === '1';
		delayChanges = Number(url.searchParams.get('delayChanges') || 0);
		historyCount = Number(url.searchParams.get('historyCount') || 0);
		historyWindow = url.searchParams.get('historyWindow') === '1';
		noFields = url.searchParams.get('noFields') === '1';
		delayDiscussions = Number(url.searchParams.get('delayDiscussions') || 0);
		delayUrgent = Number(url.searchParams.get('delayUrgent') || 0);
		discussionCount = Number(url.searchParams.get('discussionCount') || 0);
		urgent = url.searchParams.get('urgent') === '1';
		failDetail = Number(url.searchParams.get('failDetail') || 0);
		failDiscussions = Number(url.searchParams.get('failDiscussions') || 0);
		failUrgent = url.searchParams.get('failUrgent') === '1';
		detailContent = url.searchParams.get('detailContent') ?? '';
		response.end('{}');
		return;
	}
	if (url.pathname === '/requests') {
		response.end(JSON.stringify(requests));
		return;
	}
	requests.push(url.pathname + url.search);
	const encoding = /^\/api\/proxy-encoding\/(gzip|br|identity)$/.exec(url.pathname)?.[1];
	if (encoding) {
		const status = url.searchParams.get('status') === '429' ? 429 : 200;
		const raw = Buffer.from(
			JSON.stringify({ success: status === 200, data: { text: '압축 응답 검증', encoding } })
		);
		const payload =
			encoding === 'gzip' ? gzipSync(raw) : encoding === 'br' ? brotliCompressSync(raw) : raw;
		response.statusCode = status;
		response.setHeader('cache-control', 'no-store');
		if (encoding !== 'identity') response.setHeader('content-encoding', encoding);
		response.setHeader('content-length', payload.length);
		if (status === 429) response.setHeader('retry-after', '3');
		response.end(payload);
		return;
	}
	const isDiscussion =
		/\/discussions$/.test(url.pathname) || url.pathname === '/api/discussions/threads';
	const isUrgent =
		url.pathname === '/api/announcements/top' && url.searchParams.get('urgent') === 'true';
	const forcedStatus = isDiscussion
		? failDiscussions
		: isUrgent && failUrgent
			? 503
			: /\/detail$/.test(url.pathname)
				? failDetail
				: 0;
	if (forcedStatus) {
		response.statusCode = forcedStatus;
		if (forcedStatus === 429) response.setHeader('retry-after', '1');
		response.end(JSON.stringify({ success: false, message: 'fixture failure' }));
		return;
	}
	const threadData = {
		items: discussionCount
			? [
					{
						id: 99,
						noticeNum: 2210001,
						title: `Live thread ${discussionCount}`,
						status: 'open',
						authorNickname: 'fixture',
						authorIpMasked: '127.*',
						commentCount: discussionCount,
						createdAt: '2026-11-12T00:00:00Z',
						updatedAt: '2026-11-12T00:00:00Z'
					}
				]
			: [],
		total: discussionCount,
		page: 1,
		limit: 20
	};
	let data: unknown;
	if (url.pathname === '/api/stats') {
		if (url.searchParams.get('view') === 'home') {
			if (failHome) {
				response.statusCode = 503;
				response.end('{}');
				return;
			}
			data = {
				archive: { count: 123 },
				cache: { lastUpdated: '2026-10-28T12:00:00Z' },
				changeTracking: { comparableEventTotal: 19 },
				aiSummaryEnabled: true
			};
		} else
			data = {
				webhooks: { total: 3, active: 2, inactive: 1 },
				cache: { size: 4, maxSize: 5000, isInitialized: true, lastUpdated: '2026-10-28T12:00:00Z' },
				archive: { count: 123 }
			};
	} else if (url.pathname === '/api/notices/archive' && backendContract) {
		const page = Number(url.searchParams.get('page') || 1);
		const limit = Number(url.searchParams.get('limit') || 20);
		const items = Array.from({ length: 4 }, (_, index) => ({
			num: 2210001 + index,
			subject: '페이지 이동 테스트 법률안',
			proposerCategory: '의원',
			committee: '',
			link: 'https://example.com/bill',
			attachments: {},
			isDone: false
		}));
		if (url.searchParams.get('sortOrder') !== 'asc') items.reverse();
		data = {
			page,
			limit,
			total: items.length,
			totalPages: Math.ceil(items.length / limit),
			items: items.slice((page - 1) * limit, page * limit)
		};
	} else if (url.pathname === '/api/notices/archive') {
		data = {
			page: Number(url.searchParams.get('page') || 1),
			limit: 20,
			total: 22180,
			totalPages: 1109,
			items: [
				{
					num: 2210001,
					subject: '페이지 이동 테스트 법률안',
					proposerCategory: '의원',
					committee: '',
					link: 'https://example.com/bill',
					attachments: {},
					isDone: false
				}
			]
		};
	} else if (/^\/api\/notices\/(2210001|2210002|2210003|2210004)\/detail$/.test(url.pathname)) {
		data = {
			notice: {
				num: Number(url.pathname.split('/')[3]),
				subject:
					detailContent === 'unsafe'
						? '<script>alert("metadata")</script>&<'
						: '변경 기록 테스트 법률안',
				...(detailContent === 'blank-summary' ? { aiSummary: ' \n\t ' } : {}),
				...(detailContent === 'disabled-summary' ? { aiSummary: '숨겨진 AI 요약' } : {}),
				proposerCategory: '의원',
				committee: '',
				link: 'https://example.com/bill',
				attachments: {}
			},
			originalContent: {
				title: '변경 기록 테스트 법률안',
				proposalReason: detailContent === 'empty' ? '' : '제안이유 원문',
				...(detailContent === 'empty'
					? { billNumber: '2210001', proposer: '김선민의원 등 11인', proposalDate: '2026-12-16' }
					: {}),
				contentId: ''
			},
			archiveMetadata: {
				archivedAt: '2026-10-31T12:00:00Z',
				sourceHtmlSha256: '',
				sourceHtmlSize: 0,
				integrity: {},
				http: {}
			},
			aiSummaryEnabled: detailContent !== 'disabled-summary',
			screenshotMeta: { hasScreenshot: false },
			revision: {
				headRev: historyWindow ? 5 : historyCount,
				resolvedRev: historyWindow ? 5 : historyCount,
				requestedRev: null,
				hasDiffchain: historyCount > 0,
				isHistorical: false
			}
		};
	} else if (/^\/api\/notices\/(2210001|2210002|2210003|2210004)\/changes$/.test(url.pathname)) {
		if (failChanges) {
			response.statusCode = 503;
			response.end(JSON.stringify({ success: false, message: '변경 기록 조회 실패' }));
			return;
		}
		const candidates = Array.from({ length: historyCount }, (_, i) => ({
			id: i + 1,
			noticeNum: 2210001,
			eventHeight: historyWindow ? i + 4 : i + 1,
			detectedAt: '2026-10-31T12:00:00Z',
			eventType: 'updated',
			source: null,
			eventHash: `fixture-${i}`,
			prevEventHash: null,
			hashAlgo: 'sha256',
			canonVersion: 1,
			changedFieldCount: 0,
			diffSummary: null,
			details: noFields
				? []
				: [
						{
							id: i + 1,
							fieldPath: 'subject',
							changeType: 'modified',
							beforeValue: '변경 기록 테스트 법률안',
							afterValue: '변경 기록 테스트 법률안',
							beforeHash: null,
							afterHash: null
						}
					]
		}));
		const beforeHeight = Number(url.searchParams.get('beforeHeight') || Infinity);
		const limit = Math.min(Number(url.searchParams.get('limit') || 20), 100);
		const available = candidates
			.filter((item) => item.eventHeight < beforeHeight)
			.sort((a, b) => b.eventHeight - a.eventHeight);
		const items = available.slice(0, limit);
		const hasMore = available.length > limit;
		data = {
			noticeNum: 2210001,
			count: items.length,
			items,
			hasMore,
			nextBeforeHeight: hasMore ? items.at(-1)!.eventHeight : null
		};
	} else if (
		/^\/api\/notices\/(2210001|2210002|2210003|2210004)\/discussions$/.test(url.pathname)
	) {
		data = threadData;
	} else if (url.pathname === '/api/announcements/top')
		data = {
			item: isUrgent && urgent ? { id: 'urgent-fixture', title: 'Live urgent notice' } : null
		};
	else if (url.pathname === '/api/notices/recent') data = [];
	else if (url.pathname === '/api/notices/keywords')
		data = { items: [], updatedAt: null, sourceNoticeCount: 0 };
	else if (url.pathname === '/api/discussions/threads') data = threadData;
	else if (url.pathname === '/api/push/public-key')
		data = { enabled: true, publicKey: 'BFakeE2EVapidPublicKey' };
	else if (url.pathname === '/api/packages')
		data = [
			{ name: '@nestjs/core', version: '12.4.0', license: 'MIT' },
			{ name: 'rxjs', version: '7.8.2', license: 'Apache-2.0' }
		];
	else if (url.pathname === '/api/version')
		data = { version: backendContract ? '0.0.0-fixture' : 'fixture' };
	else if (url.pathname === '/api/health' && backendContract)
		data = {
			version: '0.0.0-fixture',
			status: 'ok',
			dependencies: { redis: 'up', ollama: 'disabled' }
		};
	else {
		response.statusCode = 404;
		data = null;
	}
	const payload = JSON.stringify({ success: response.statusCode === 200, data });
	const delay = isDiscussion
		? delayDiscussions
		: isUrgent
			? delayUrgent
			: /\/changes$/.test(url.pathname)
				? delayChanges
				: 0;
	if (delay) setTimeout(() => response.end(payload), delay);
	else response.end(payload);
}).listen(4327, '127.0.0.1');
