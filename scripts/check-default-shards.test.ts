import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDefaultShards } from './check-default-shards.ts';

function report(titles: string[], status = 'passed', retry = 0, errors: unknown[] = []) {
	return {
		errors,
		stats: { expected: titles.length, skipped: 0, unexpected: 0, flaky: 0 },
		suites: [
			{
				title: 'fixture.spec.ts',
				suites: [],
				specs: titles.map((title) => ({
					file: 'fixture.spec.ts',
					title,
					tests: [
						{
							projectName: 'chromium',
							expectedStatus: 'passed',
							status: 'expected',
							results: [{ status, retry, errors: [] }]
						}
					]
				}))
			}
		]
	};
}
function fixture(
	action: (directory: string, shard: (index: number, file: string) => string) => void
) {
	const directory = mkdtempSync(join(tmpdir(), 'lawcast-default-shards-'));
	const shard = (index: number, file: string) =>
		join(directory, `shared-ui-default-summary-default-${index}-of-2`, file);
	try {
		for (const index of [1, 2]) {
			mkdirSync(join(directory, `shared-ui-default-summary-default-${index}-of-2`));
			writeFileSync(shard(index, 'expected.json'), JSON.stringify(report(['one', 'two'])));
			writeFileSync(
				shard(index, 'report.json'),
				JSON.stringify(report([index === 1 ? 'one' : 'two']))
			);
		}
		action(directory, shard);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

test('accepts two complete disjoint partitions of the same discovery', () =>
	fixture((dir) => {
		assert.deepEqual(checkDefaultShards(dir), { tests: 2, shards: 2 });
	}));
test('rejects missing shard artifacts', () =>
	fixture((dir, shard) => {
		unlinkSync(shard(2, 'report.json'));
		assert.throws(() => checkDefaultShards(dir), /ENOENT/);
	}));
test('rejects duplicate shard assignments', () =>
	fixture((dir, shard) => {
		writeFileSync(shard(2, 'report.json'), JSON.stringify(report(['one'])));
		assert.throws(() => checkDefaultShards(dir), /Duplicate default/);
	}));
test('rejects omissions from the full discovery', () =>
	fixture((dir, shard) => {
		for (const i of [1, 2])
			writeFileSync(shard(i, 'expected.json'), JSON.stringify(report(['one', 'two', 'three'])));
		assert.throws(() => checkDefaultShards(dir), /Missing default/);
	}));
test('rejects extra cases and inconsistent discovery', () =>
	fixture((dir, shard) => {
		writeFileSync(shard(2, 'report.json'), JSON.stringify(report(['three'])));
		assert.throws(() => checkDefaultShards(dir), /Unexpected default/);
		writeFileSync(shard(2, 'expected.json'), JSON.stringify(report(['one', 'three'])));
		assert.throws(() => checkDefaultShards(dir), /disagree/);
	}));
for (const status of ['failed', 'skipped', 'timedOut', 'interrupted']) {
	test(`rejects ${status} executions`, () =>
		fixture((dir, shard) => {
			writeFileSync(shard(2, 'report.json'), JSON.stringify(report(['two'], status)));
			assert.throws(() => checkDefaultShards(dir), /Failed/);
		}));
}
test('rejects retries and expected failures', () =>
	fixture((dir, shard) => {
		writeFileSync(shard(2, 'report.json'), JSON.stringify(report(['two'], 'passed', 1)));
		assert.throws(() => checkDefaultShards(dir), /retried/);
		const data = report(['two']);
		data.suites[0].specs[0].tests[0].expectedStatus = 'failed';
		writeFileSync(shard(2, 'report.json'), JSON.stringify(data));
		assert.throws(() => checkDefaultShards(dir), /expected-failure/);
	}));
test('rejects malformed empty error and mismatched-stat reports', () =>
	fixture((dir, shard) => {
		for (const data of [
			{},
			report([]),
			report(['two'], 'passed', 0, ['fixture error']),
			{ ...report(['two']), stats: { expected: 2 } }
		]) {
			writeFileSync(shard(2, 'report.json'), JSON.stringify(data));
			assert.throws(() => checkDefaultShards(dir));
		}
	}));
