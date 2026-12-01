import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

function workerCpuMs(): number | null {
	const pids = process.env.SSR_WORKER_PIDS;
	if (!pids) return null;
	return execFileSync('ps', ['-p', pids, '-o', 'time='], { encoding: 'utf8' })
		.trim()
		.split('\n')
		.reduce((sum, line) => {
			const fields = line.trim().split(':').map(Number);
			return sum + fields.reduce((seconds, value) => seconds * 60 + value, 0) * 1000;
		}, 0);
}

const [base, inspector, directory, label] = process.argv.slice(2);
if (!base || !inspector || !directory || !label)
	throw new Error('Usage: profile-detail-ssr.ts BASE INSPECTOR OUTPUT_DIR LABEL');
mkdirSync(directory, { recursive: true });
const targets = (await (await fetch(`${inspector}/json/list`)).json()) as {
	webSocketDebuggerUrl: string;
}[];
const NodeWebSocket = createRequire(import.meta.url)('ws') as {
	new (url: string, options: { origin: string }): WebSocket & { terminate(): void };
};
const socket = new NodeWebSocket(targets[0].webSocketDebuggerUrl, { origin: inspector });
await new Promise<void>((resolve, reject) => {
	socket.onopen = () => resolve();
	socket.onerror = reject;
});
let sequence = 0;
const pending = new Map<
	number,
	{ resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
socket.onmessage = (event) => {
	const message = JSON.parse(String(event.data)) as {
		id?: number;
		result?: unknown;
		error?: unknown;
	};
	if (!message.id) return;
	const waiter = pending.get(message.id);
	pending.delete(message.id);
	if (message.error) waiter?.reject(new Error(JSON.stringify(message.error)));
	else waiter?.resolve(message.result);
};
function command(method: string, params = {}): Promise<unknown> {
	const id = ++sequence;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		socket.send(JSON.stringify({ id, method, params }));
	});
}
interface Profile {
	nodes: { id: number; callFrame: { functionName: string } }[];
	samples: number[];
	timeDeltas: number[];
}
const rows = [];
try {
	await command('Profiler.enable');
	await command('Profiler.setSamplingInterval', { interval: 100 });
	for (const num of [2219321, 2200016, 2218362]) {
		const url = `${base}/notices/${num}`;
		for (let i = 0; i < 30; i++) await (await fetch(url)).text();
		const response = await fetch(url);
		assert.equal(response.status, 200);
		const html = await response.text();
		assert.match(html, /<h1/);
		assert.match(html, /application\/ld\+json/);
		assert.match(html, /rel="canonical"/);
		writeFileSync(resolve(directory, `${label}-${num}.html`), html);
		await fetch('http://127.0.0.1:4328/control');
		for (let batch = 0; batch < 5; batch++) {
			const cpuStart = workerCpuMs();
			await command('Profiler.start');
			const start = performance.now();
			const count = 100;
			for (let i = 0; i < count; i++) {
				const result = await fetch(url);
				assert.equal(result.status, 200);
				await result.text();
			}
			const wallMs = performance.now() - start;
			const { profile } = (await command('Profiler.stop')) as { profile: Profile };
			const cpuEnd = workerCpuMs();
			writeFileSync(
				resolve(directory, `${label}-${num}-${batch}.cpuprofile`),
				JSON.stringify(profile)
			);
			const names = new Map(profile.nodes.map((node) => [node.id, node.callFrame.functionName]));
			let activeUs = 0;
			let idleUs = 0;
			let programUs = 0;
			profile.samples.forEach((id, index) => {
				const delta = profile.timeDeltas[index] ?? 0;
				if (names.get(id) === '(idle)') idleUs += delta;
				else activeUs += delta;
				if (names.get(id) === '(program)') programUs += delta;
			});
			rows.push({
				processCpuMsPerRequest:
					cpuStart !== null && cpuEnd !== null ? (cpuEnd - cpuStart) / count : null,
				num,
				batch,
				count,
				htmlBytes: Buffer.byteLength(html),
				gzipBytes: gzipSync(html).length,
				wallMsPerRequest: wallMs / count,
				sampledActiveMsPerRequest: activeUs / 1000 / count,
				idleMs: idleUs / 1000,
				programMs: programUs / 1000
			});
		}
		const requests = await (await fetch('http://127.0.0.1:4328/requests')).json();
		writeFileSync(resolve(directory, `${label}-${num}-requests.json`), JSON.stringify(requests));
	}
} finally {
	socket.terminate();
}
const result = {
	label,
	method:
		'Local native workerd V8 sampling at 100us; 30 warmups, 5 batches of 100 serial uncached SSR requests per notice. Active excludes (idle), includes (program). Not Cloudflare billed CPU or a production percentile.',
	rows
};
writeFileSync(resolve(directory, `${label}-metrics.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
