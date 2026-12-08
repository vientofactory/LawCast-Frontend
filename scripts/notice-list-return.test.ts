import test from 'node:test';
import assert from 'node:assert/strict';
import {
	legacyNoticeListReturn,
	noticeListPosition,
	rememberNoticeListPosition,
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

test('keeps bounded tab-local positions and tolerates unavailable storage', () => {
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
	let saved = '';
	Object.defineProperty(globalThis, 'sessionStorage', {
		configurable: true,
		value: {
			getItem: () => saved || null,
			setItem: (_key: string, value: string) => {
				saved = value;
			}
		}
	});
	try {
		for (let i = 0; i < 25; i++)
			rememberNoticeListPosition(new URL(`/notices?page=${i}`, detail), 0, i * 100);
		assert.equal(JSON.parse(saved).length, 20);
		assert.equal(noticeListPosition('/notices?page=0', detail), null);
		assert.deepEqual(noticeListPosition('/notices?page=24', detail), {
			href: '/notices?page=24',
			x: 0,
			y: 2400
		});
		assert.equal(noticeListPosition('https://evil.example/notices?page=24', detail), null);
		rememberNoticeListPosition(source, 0, -1);
		assert.equal(noticeListPosition(expected, detail), null);
		saved = '[{"href":"/notices","x":0,"y":"500"}]';
		assert.equal(noticeListPosition('/notices', detail), null);
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			get() {
				throw new Error('Blocked');
			}
		});
		assert.doesNotThrow(() => rememberNoticeListPosition(source, 0, 500));
		assert.equal(noticeListPosition(expected, detail), null);
	} finally {
		if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
		else Reflect.deleteProperty(globalThis, 'sessionStorage');
	}
});
