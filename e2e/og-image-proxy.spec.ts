import { expect, test } from '@playwright/test';
const origin = 'http://127.0.0.1:4193';
const control = 'http://127.0.0.1:4333';
async function png(path = '/notices/2210004/og.png') {
	const response = await fetch(origin + path);
	expect(response.status).toBe(200);
	expect(response.headers.get('content-type')).toBe('image/png');
	const body = Buffer.from(await response.arrayBuffer());
	expect(body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
	expect(body.readUInt32BE(16)).toBe(1200);
	expect(body.readUInt32BE(20)).toBe(630);
}

for (const mode of ['404', '429', '503', 'redirect', 'html', 'private', 'reset', 'vary-cookie']) {
	test(`preserves uncached ${mode} failures and recovers without cached poisoning`, async ({
		request
	}) => {
		await fetch(`${control}/control?mode=${mode}`);
		const response = await request.get('/notices/2210004/og.png');
		expect(response.status()).toBe(['404', '429', '503'].includes(mode) ? Number(mode) : 502);
		expect(response.headers()['cache-control']).toContain('no-store');
		await fetch(`${control}/control`);
		await png();
	});
}
test('bounds origin waits and permits later retry', async ({ request }) => {
	await fetch(`${control}/control?delay=11000`);
	const response = await request.get('/notices/2210004/og.png');
	expect(response.status()).toBe(502);
	expect(response.headers()['cache-control']).toContain('no-store');
	await fetch(`${control}/control`);
	await png();
});
test('rejects malformed identifiers before issuing a backend read', async ({ request }) => {
	await fetch(`${control}/control`);
	for (const raw of ['0', '01', '2210004suffix', '9007199254740992'])
		expect((await request.get(`/notices/${raw}/og.png`)).status()).toBe(400);
	expect((await (await fetch(`${control}/stats`)).json()).requests).toBe(0);
});

test('preserves bodyless HEAD metadata without edge rasterization', async ({ request }) => {
	await fetch(`${control}/control`);
	const response = await request.head('/notices/2210004/og.png');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toBe('image/png');
	expect((await response.body()).length).toBe(0);
});
test('keeps the existing latest-image contract for irrelevant query variants', async ({
	request
}) => {
	await fetch(`${control}/control`);
	const first = await request.get('/notices/2210004/og.png?rev=1');
	const second = await request.get('/notices/2210004/og.png?ignored=other');
	expect(first.status()).toBe(200);
	expect(second.status()).toBe(200);
	expect(await first.body()).toEqual(await second.body());
});

test('streams the public PNG through real CORS response metadata', async ({ request }) => {
	await fetch(`${control}/control`);
	const response = await request.get('/notices/2210004/og.png', {
		headers: { Origin: 'http://localhost:5173' }
	});
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toBe('image/png');
	expect(response.headers()['cache-control']).toBe('public, max-age=300');
	expect(response.headers()['access-control-allow-origin']).toBeUndefined();
	expect(response.headers()['access-control-allow-credentials']).toBeUndefined();
	expect((await response.body()).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
});
