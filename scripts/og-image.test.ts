import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchBillOgImage, parseOgNoticeNumber } from '../src/lib/server/og-image.ts';

for (const raw of [
	'0',
	'-1',
	' 1',
	'1 ',
	'01',
	'1suffix',
	'1.5',
	'1e5',
	'9007199254740992',
	'9999999999999999999999999999999999',
	''
]) {
	test(`rejects noncanonical notice number ${JSON.stringify(raw)}`, () =>
		assert.equal(parseOgNoticeNumber(raw), null));
}
test('accepts positive safe canonical identifiers', () => {
	assert.equal(parseOgNoticeNumber('2222755'), 2222755);
	assert.equal(parseOgNoticeNumber('9007199254740991'), Number.MAX_SAFE_INTEGER);
});

test('streams backend PNG bytes and exposes only public image headers', async () => {
	const upstream = new Response(new Uint8Array([1, 2, 3]), {
		headers: {
			'content-type': 'image/png',
			'cache-control': 'public, max-age=300',
			'x-internal-secret': 'hidden'
		}
	});
	const fetcher: typeof fetch = async (path, init) => {
		assert.equal(path, '/api/notices/1/og.png');
		assert.equal(init?.redirect, 'manual');
		assert.ok(init?.signal);
		return upstream;
	};
	const response = await fetchBillOgImage('/api/notices/1/og.png', fetcher);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
	assert.equal(response.headers.get('x-internal-secret'), null);
	assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]));
});
for (const status of [400, 404, 429, 503, 500, 401, 403, 302]) {
	test(`keeps upstream ${status} failures uncached and never follows redirects`, async () => {
		const response = await fetchBillOgImage(
			'/api/notices/1/og.png',
			async () => new Response('internal', { status, headers: { 'retry-after': '3' } })
		);
		assert.equal(response.status, [400, 404, 429, 503].includes(status) ? status : 502);
		assert.match(response.headers.get('cache-control')!, /no-store/);
		assert.equal(response.headers.get('retry-after'), '3');
		assert.ok(!(await response.text()).includes('internal'));
	});
}
const unsafeHeaders: Record<string, string>[] = [
	{ 'content-type': 'text/html' },
	{ 'content-type': 'image/png', 'cache-control': 'private, no-store' },
	{ 'content-type': 'image/png', 'set-cookie': 'session=private' },
	{ 'content-type': 'image/png', 'cloudflare-cdn-cache-control': 'no-store' },
	{ 'content-type': 'image/png', vary: 'Cookie' }
];
for (const headers of unsafeHeaders) {
	test(`rejects an ambiguous successful origin representation ${JSON.stringify(headers)}`, async () => {
		const response = await fetchBillOgImage(
			'/api/notices/1/og.png',
			async () => new Response('not a public PNG', { headers })
		);
		assert.equal(response.status, 502);
		assert.match(response.headers.get('cache-control')!, /no-store/);
	});
}
test('network and timeout failures remain retryable instead of poisoning later calls', async () => {
	const failed = await fetchBillOgImage('/api/notices/1/og.png', async () => {
		throw new DOMException('timed out', 'TimeoutError');
	});
	assert.equal(failed.status, 502);
	assert.match(failed.headers.get('cache-control')!, /no-store/);
	const success = await fetchBillOgImage(
		'/api/notices/1/og.png',
		async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
	);
	assert.equal(success.status, 200);
});

for (const vary of ['Origin', 'origin', ' Accept-Encoding , ORIGIN ', 'Origin, Accept-Encoding']) {
	test(`streams public CORS PNGs without exposing origin metadata for ${vary}`, async () => {
		const response = await fetchBillOgImage('/api/notices/1/og.png', async (_path, init) => {
			assert.equal(init?.credentials, 'omit');
			return new Response(new Uint8Array([1, 2, 3]), {
				headers: {
					'content-type': 'image/png',
					'cache-control': 'public, max-age=300',
					vary,
					'access-control-allow-origin': 'http://localhost:5173',
					'access-control-allow-credentials': 'true'
				}
			});
		});
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('vary'), null);
		assert.equal(response.headers.get('access-control-allow-origin'), null);
		assert.equal(response.headers.get('access-control-allow-credentials'), null);
		assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]));
	});
}
for (const vary of ['Origin, Cookie', '*', 'Origin, Authorization', 'Origin, Accept-Language']) {
	test(`rejects body-dependent variation even alongside CORS metadata for ${vary}`, async () => {
		const response = await fetchBillOgImage(
			'/api/notices/1/og.png',
			async () => new Response('private image', { headers: { 'content-type': 'image/png', vary } })
		);
		assert.equal(response.status, 502);
		assert.match(response.headers.get('cache-control')!, /no-store/);
	});
}
