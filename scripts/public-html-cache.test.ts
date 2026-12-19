import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPublicHtmlCachePolicy } from '../src/lib/server/public-html-cache.ts';

const cdn = 'cloudflare-cdn-cache-control';

function run({
	path = '/',
	routeId = '/',
	method = 'GET',
	request = {},
	headers = {},
	type = 'text/html; charset=utf-8',
	status = 200,
	isDataRequest = false
}: {
	path?: string;
	routeId?: string | null;
	method?: string;
	request?: HeadersInit;
	headers?: Record<string, string>;
	type?: string;
	status?: number;
	isDataRequest?: boolean;
} = {}) {
	return applyPublicHtmlCachePolicy(
		new Request('https://lawcast.example' + path, { method, headers: request }),
		routeId,
		isDataRequest,
		new Response(method === 'HEAD' ? null : 'fixture', {
			status,
			headers: { 'content-type': type, ...headers }
		})
	);
}

for (const [path, routeId] of [
	['/', '/'],
	['/proposals', '/proposals'],
	['/crawling-transparency', '/crawling-transparency'],
	['/announcements', '/announcements'],
	['/announcements/1', '/announcements/[id]'],
	['/webhook', '/webhook'],
	['/license', '/license'],
	['/legal', '/legal'],
	['/notices/123?rev=2', '/notices/[num]']
]) {
	test('opts in public document ' + path, async () => {
		const result = run({ path, routeId });
		assert.equal(result.headers.get(cdn), 'public, s-maxage=300');
		assert.equal(result.headers.get('cache-control'), 'private, no-store');
		assert.equal(await result.text(), 'fixture');
	});
}

test('keeps opt-out documents out of browser storage on public routes', () => {
	const result = run({ request: { cookie: 'session=fixture' } });
	assert.equal(result.headers.get('cache-control'), 'private, no-store');
	assert.equal(result.headers.get(cdn), 'no-store');
});

test('supports HEAD and a single clearance cookie without altering content', () => {
	const result = run({ method: 'HEAD', request: { cookie: 'cf_clearance=one_opaque.value-2' } });
	assert.equal(result.headers.get(cdn), 'public, s-maxage=300');
	assert.equal(result.body, null);
});

for (const [name, options] of [
	['unknown route', { routeId: null }],
	['archive list', { routeId: '/notices' }],
	['legal revision', { routeId: '/legal/versions/[version]' }],
	['discussion', { routeId: '/notices/[num]/discussions/[threadId]' }],
	['POST', { method: 'POST' }],
	['authorization header', { request: { authorization: 'fixture' } }],
	['session cookie', { request: { cookie: 'session=fixture' } }],
	['mixed cookies', { request: { cookie: 'cf_clearance=one; theme=dark' } }],
	[
		'duplicate cookie fields',
		{
			request: [
				['cookie', 'cf_clearance=one'],
				['cookie', 'cf_clearance=two']
			]
		}
	],
	['wrong case', { request: { cookie: 'CF_CLEARANCE=one' } }],
	['empty clearance', { request: { cookie: 'cf_clearance=' } }],
	['response cookie', { headers: { 'set-cookie': 'session=fixture' } }],
	['explicit origin opt-out', { headers: { 'cache-control': 'private, no-store' } }],
	['generic CDN policy', { headers: { 'cdn-cache-control': 'public, s-maxage=999' } }],
	['vary by language', { headers: { vary: 'Accept-Language' } }],
	['unexpected content type', { type: 'application/json' }],
	['redirect', { status: 302 }],
	['not found', { status: 404 }],
	['degraded origin', { status: 503 }]
] satisfies Array<[string, NonNullable<Parameters<typeof run>[0]>]>) {
	test('does not opt in ' + name, () => {
		const result = run(options);
		assert.equal(result.headers.get(cdn), 'no-store');
		assert.equal(result.status, options.status ?? 200);
		if (options.headers?.['set-cookie'])
			assert.equal(result.headers.get('set-cookie'), options.headers['set-cookie']);
	});
}

test('leaves sitemap and SvelteKit data response headers untouched', () => {
	for (const result of [
		run({
			routeId: '/sitemap.xml',
			type: 'application/xml',
			headers: { 'cache-control': 'public, s-maxage=123' }
		}),
		run({
			type: 'application/json',
			isDataRequest: true,
			headers: { 'cache-control': 'private, no-store' }
		})
	]) {
		assert.equal(result.headers.get(cdn), null);
		assert.ok(result.headers.has('cache-control'));
	}
});
