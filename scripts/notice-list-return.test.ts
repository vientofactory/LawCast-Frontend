import test from 'node:test';
import assert from 'node:assert/strict';
import {
	legacyNoticeListReturn,
	resolveNoticeListReturn
} from '../src/lib/utils/notice-list-return.ts';

const detail = new URL('https://law.viento.me/notices/2210003');
const source = new URL(
	'https://law.viento.me/notices?page=2&limit=10&search=AI&isDone=false&proposer=Kim&searchMode=keyword#results'
);
const expected = source.pathname + source.search + source.hash;

test('preserves every list parameter from SPA navigation and native-tab referrers', () => {
	assert.equal(resolveNoticeListReturn(detail, { from: source }), expected);
	assert.equal(resolveNoticeListReturn(detail, { referrer: source.href }), expected);
	assert.equal(resolveNoticeListReturn(detail, { stored: expected }), expected);
	assert.equal(
		resolveNoticeListReturn(detail, { from: source, stored: '/notices?page=8' }),
		expected
	);
});

test('pins revision navigation to its history entry without inheriting another detail context', () => {
	assert.equal(resolveNoticeListReturn(detail, { from: detail, previous: expected }), expected);
	assert.equal(
		resolveNoticeListReturn(detail, {
			from: new URL('/notices/2210004', detail),
			previous: expected
		}),
		'/notices'
	);
	assert.equal(
		resolveNoticeListReturn(detail, { from: new URL('/', detail), referrer: source.href }),
		'/notices'
	);
});

test('rejects unsafe, malformed and unrelated return destinations', () => {
	for (const stored of [
		'https://evil.example/notices',
		'//evil.example/notices',
		'/webhook',
		'/notices/2210003',
		'javascript:alert(1)',
		'https://user:pass@law.viento.me/notices',
		{},
		42,
		null,
		'https://['
	]) {
		assert.equal(
			resolveNoticeListReturn(detail, { stored, referrer: 'https://evil.example/notices' }),
			'/notices'
		);
	}
});

test('keeps legacy list returns separate from revision and comparison flags', () => {
	const old = new URL(
		'/notices/2210003?page=2&limit=10&search=AI&startDate=2026-01-01&sortOrder=asc&rev=1&cmpFrom=1&timeline=1',
		detail
	);
	assert.equal(
		legacyNoticeListReturn(old),
		'/notices?page=2&limit=10&search=AI&startDate=2026-01-01&sortOrder=asc'
	);
	assert.equal(resolveNoticeListReturn(old, {}), legacyNoticeListReturn(old));
});

test('restores the destination entry instead of the board being left on popstate', () => {
	const from = new URL('/notices', detail);
	assert.equal(
		resolveNoticeListReturn(detail, { from, stored: expected, restoreHistory: true }),
		expected
	);
	assert.equal(resolveNoticeListReturn(detail, { from, stored: expected }), '/notices');
	assert.equal(
		resolveNoticeListReturn(detail, {
			from,
			stored: '//evil.example/notices',
			restoreHistory: true
		}),
		'/notices'
	);
});
