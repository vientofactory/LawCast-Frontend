import { expect, test } from '@playwright/test';
import { measureWorkerRequest } from '../scripts/og-cpu-profile.ts';
import { writeFile } from 'node:fs/promises';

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

test('keeps first and warm real workerd proxy requests below the local Free CPU budget', async ({
	baseURL
}, info) => {
	expect(baseURL).toBe(origin);
	await fetch(`${control}/control`);
	// The diagnostic CLI keeps V8 profiles separate; the budget includes no sampler overhead.
	const rows = [];
	for (let i = 0; i < 6; i++) {
		const timing = await measureWorkerRequest(() => png());
		rows.push(timing);
		await writeFile(info.outputPath('cpu-summary.json'), JSON.stringify(rows, null, 2) + '\n');
		expect(timing.cpuMs, `request ${i}; OS process CPU, not network latency`).toBeLessThan(10);
	}
	await writeFile(info.outputPath('cpu-summary.json'), JSON.stringify(rows, null, 2) + '\n');
});

test('does not accumulate native work for same-key and distinct-key concurrent edge requests', async ({
	baseURL
}, info) => {
	expect(baseURL).toBe(origin);
	for (const distinct of [false, true]) {
		await fetch(`${control}/control`);
		const timing = await measureWorkerRequest(async () => {
			await Promise.all(
				Array.from({ length: 16 }, (_, i) =>
					png(`/notices/${distinct ? 2210001 + i : 2210004}/og.png`)
				)
			);
		});
		await writeFile(
			info.outputPath(`${distinct ? 'distinct' : 'same'}-cpu.json`),
			JSON.stringify(timing)
		);
		// A batch measurement bounds aggregate work; it is not a per-invocation maximum.
		expect(timing.cpuMs).toBeLessThan(16 * 10);
		expect((await (await fetch(`${control}/stats`)).json()).requests).toBe(16);
	}
});
