import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateTimeKST, formatDateOnlyKST } from '../src/lib/utils/helpers.ts';
import { toNoticeDetailPage } from '../src/lib/server/ssr-cards.ts';
import type { NoticeDetail } from '../src/lib/types/api.ts';

test('reused KST formatters preserve date, time, invalid input and day-boundary output', () => {
	for (const value of [
		null,
		undefined,
		'',
		'invalid',
		'2026-12-01T00:00:00Z',
		'2026-12-01T15:00:00Z',
		new Date('2000-02-29T01:02:03Z')
	]) {
		const parsed = value instanceof Date ? value : new Date(value ?? '');
		const valid = !!value && !Number.isNaN(parsed.getTime());
		assert.equal(
			formatDateTimeKST(value),
			valid ? parsed.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : 'N/A'
		);
		assert.equal(
			formatDateOnlyKST(value),
			valid
				? new Intl.DateTimeFormat('en-CA', {
						timeZone: 'Asia/Seoul',
						year: 'numeric',
						month: '2-digit',
						day: '2-digit'
					}).format(parsed)
				: 'N/A'
		);
	}
});

test('detail page view preserves primary content and consumed diagnostics without mutating the API object', () => {
	const detail: NoticeDetail = {
		notice: {
			num: 1,
			subject: 'title',
			proposerCategory: 'member',
			committee: 'committee',
			link: 'https://example.com',
			attachments: { pdfFile: 'bill.pdf', hwpFile: '' }
		},
		originalContent: {
			contentId: 'id',
			title: 'title',
			proposalReason: 'primary text',
			billNumber: '1',
			proposer: 'member',
			proposalDate: '2026-12-01',
			committee: 'committee',
			referralDate: null,
			noticePeriod: null,
			proposalSession: null
		},
		archiveMetadata: {
			archivedAt: '2026-12-01',
			sourceHtmlSha256: 'stored-hash',
			sourceHtmlSize: 100,
			integrity: {
				status: 'passed',
				checkedAt: '2026-12-01',
				passed: true,
				calculatedSha256: 'calculated-hash'
			},
			http: {
				fetchedAt: '2026-12-01',
				statusCode: 200,
				contentType: 'text/html',
				etag: 'export-only',
				lastModified: 'yesterday',
				requestUrl: 'https://example.com/source'
			}
		},
		screenshotMeta: {
			hasScreenshot: true,
			format: 'png',
			captureStatus: 'ready',
			captureError: null
		},
		revision: {
			requestedRev: 2,
			resolvedRev: 2,
			headRev: 3,
			hasDiffchain: true,
			isHistorical: true
		},
		changes: { noticeNum: 1, items: [], count: 0 }
	};
	const original = structuredClone(detail);
	const page = toNoticeDetailPage(detail);
	assert.deepEqual(page.notice, detail.notice);
	assert.deepEqual(page.originalContent, detail.originalContent);
	assert.deepEqual(page.revision, detail.revision);
	assert.equal(page.archiveMetadata.sourceHtmlSha256, 'stored-hash');
	assert.equal(page.archiveMetadata.integrity.status, 'passed');
	assert.deepEqual(page.archiveMetadata.http, { fetchedAt: '2026-12-01', statusCode: 200 });
	assert.equal(page.screenshotMeta.format, 'png');
	assert.ok(!('changes' in page));
	assert.ok(!('calculatedSha256' in page.archiveMetadata.integrity));
	assert.ok(!('captureStatus' in page.screenshotMeta));
	assert.deepEqual(detail, original);
});
