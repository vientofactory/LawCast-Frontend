import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureProcessRequest, readProcessCpu } from './og-cpu-profile.ts';

test('calibrates OS CPU units against Node CPU accounting and excludes parked time', async () => {
	const before = readProcessCpu(process.pid);
	await new Promise((resolve) => setTimeout(resolve, 100));
	const idle = readProcessCpu(process.pid);
	const referenceStart = process.cpuUsage();
	let reference = process.cpuUsage(referenceStart);
	let n = 0;
	while (reference.user + reference.system < 60_000) {
		for (let i = 0; i < 10000; i++) n++;
		reference = process.cpuUsage(referenceStart);
	}
	const busy = readProcessCpu(process.pid);
	const busyMs = (busy.cpuNs - idle.cpuNs) / 1e6;
	const referenceMs = (reference.user + reference.system) / 1000;
	assert.ok(n > 0);
	assert.ok(busyMs > referenceMs * 0.7);
	assert.ok(busyMs < referenceMs * 2);
	assert.ok(idle.cpuNs - before.cpuNs < busy.cpuNs - idle.cpuNs);
});

test('measures an unprofiled request once and preserves its failure', async () => {
	let calls = 0;
	const result = await measureProcessRequest(process.pid, async () => {
		calls++;
		await new Promise((resolve) => setTimeout(resolve, 10));
	});
	assert.equal(calls, 1);
	assert.ok(result.cpuMs >= 0);
	assert.ok(result.wallMs >= 8);
	assert.ok(result.cpuSource.length > 0);
	const failure = new Error('request failure');
	await assert.rejects(
		measureProcessRequest(process.pid, async () => {
			throw failure;
		}),
		(error) => error === failure
	);
});
