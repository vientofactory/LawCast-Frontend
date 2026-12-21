import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

type CpuNode = { id: number; callFrame: { functionName: string; url: string } };
type CpuProfile = { nodes: CpuNode[]; samples: number[]; timeDeltas: number[] };

export function readProcessCpu(pid: number): { cpuNs: number; source: string } {
	return JSON.parse(
		execFileSync(
			'python3',
			[fileURLToPath(new URL('worker-cpu.py', import.meta.url)), String(pid)],
			{ encoding: 'utf8' }
		)
	) as { cpuNs: number; source: string };
}

/** Measure the request without enabling the V8 sampler or its runtime thread. */
export async function measureProcessRequest(pid: number, request: () => Promise<void>) {
	const before = readProcessCpu(pid);
	const start = performance.now();
	await request();
	const wallMs = performance.now() - start;
	const after = readProcessCpu(pid);
	const cpuMs = (after.cpuNs - before.cpuNs) / 1e6;
	if (cpuMs < 0) throw new Error('Runtime CPU counter moved backwards');
	return { cpuMs, cpuSource: after.source, wallMs };
}

export async function measureWorkerRequest(request: () => Promise<void>) {
	const { pid } = JSON.parse(readFileSync('.svelte-kit/og-worker-bundle/runtime.json', 'utf8')) as {
		pid: number;
	};
	return measureProcessRequest(pid, request);
}

/** Record real process CPU independently of diagnostic V8 sample intervals, which can span parked I/O. */
export async function profileWorkerRequest(inspector: string, request: () => Promise<void>) {
	const target = inspector.startsWith('ws:')
		? inspector
		: (
				(await (await fetch(`${inspector}/json/list`)).json()) as Array<{
					webSocketDebuggerUrl: string;
				}>
			)[0].webSocketDebuggerUrl;
	const ws = new WebSocket(target, { origin: 'http://localhost', handshakeTimeout: 5000 });
	await new Promise<void>((done, fail) => {
		ws.addEventListener('open', () => done(), { once: true });
		ws.addEventListener('error', fail, { once: true });
	});
	let next = 0;
	const pending = new Map<
		number,
		{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }
	>();
	ws.addEventListener('message', (event) => {
		const message = JSON.parse(String(event.data)) as {
			id?: number;
			result?: unknown;
			error?: unknown;
		};
		if (message.id) {
			const p = pending.get(message.id);
			pending.delete(message.id);
			if (message.error) p?.reject(message.error);
			else p?.resolve(message.result);
		}
	});
	const send = (method: string, params?: unknown) =>
		new Promise<unknown>((done, fail) => {
			const id = ++next;
			pending.set(id, { resolve: done, reject: fail });
			ws.send(JSON.stringify({ id, method, params }));
		});
	try {
		await send('Profiler.enable');
		await send('Profiler.setSamplingInterval', { interval: 100 });
		await send('Profiler.start');
		const timing = await measureWorkerRequest(request);
		const { profile } = (await send('Profiler.stop')) as { profile: CpuProfile };
		const idle = new Set(
			profile.nodes.filter((n) => n.callFrame.functionName === '(idle)').map((n) => n.id)
		);
		let activeUs = 0;
		let idleUs = 0;
		for (let i = 0; i < profile.samples.length; i++) {
			if (idle.has(profile.samples[i])) idleUs += profile.timeDeltas[i];
			else activeUs += profile.timeDeltas[i];
		}
		return {
			...timing,
			sampledNonIdleWallMs: activeUs / 1000,
			sampledIdleWallMs: idleUs / 1000,
			profile
		};
	} finally {
		ws.terminate();
	}
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
	const [url, inspector, output] = process.argv.slice(2);
	if (!url || !inspector || !output)
		throw new Error('Usage: node scripts/og-cpu-profile.ts URL INSPECTOR_URL OUTPUT_DIR');
	await mkdir(output, { recursive: true });
	const rows = [];
	for (let i = 0; i < 5; i++) {
		let bytes = 0;
		const result = await profileWorkerRequest(inspector, async () => {
			const r = await fetch(url);
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			const b = new Uint8Array(await r.arrayBuffer());
			bytes = b.length;
			if (Buffer.from(b.subarray(0, 8)).toString('hex') !== '89504e470d0a1a0a')
				throw new Error('Invalid PNG');
		});
		const { profile, ...timing } = result;
		await writeFile(resolve(output, `${i}.cpuprofile`), JSON.stringify(profile));
		rows.push({ i, bytes, ...timing });
	}
	await writeFile(resolve(output, 'summary.json'), JSON.stringify(rows, null, 2) + '\n');
	console.log(JSON.stringify(rows, null, 2));
}
