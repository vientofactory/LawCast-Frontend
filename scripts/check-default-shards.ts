import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ciPlaywrightMatrix } from './playwright-matrix.ts';

function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new Error('Invalid Playwright report object.');
	return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] {
	if (!Array.isArray(value)) throw new Error('Invalid Playwright report array.');
	return value;
}

/** Match project/file/title identities independently of temporary checkout paths. */
function cases(value: unknown, completed: boolean): Set<string> {
	const report = object(value);
	if (array(report.errors).length) throw new Error('Playwright report contains errors.');
	const found = new Set<string>();
	function visit(value: unknown, parents: string[]) {
		const suite = object(value);
		for (const item of array(suite.specs)) {
			const spec = object(item);
			if (typeof spec.file !== 'string' || typeof spec.title !== 'string')
				throw new Error('Missing test file/title identity.');
			for (const item of array(spec.tests)) {
				const test = object(item);
				if (typeof test.projectName !== 'string') throw new Error('Missing project identity.');
				const key = JSON.stringify([test.projectName, spec.file, ...parents, spec.title]);
				if (found.has(key)) throw new Error('Duplicate test identity inside a report.');
				found.add(key);
				if (completed) {
					const results = array(test.results);
					if (
						test.expectedStatus !== 'passed' ||
						test.status !== 'expected' ||
						results.length !== 1
					)
						throw new Error('Incomplete, skipped or expected-failure default test.');
					const result = object(results[0]);
					if (result.status !== 'passed' || result.retry !== 0 || array(result.errors).length)
						throw new Error('Failed or retried default test.');
				}
			}
		}
		for (const child of array(suite.suites ?? [])) {
			const group = object(child);
			if (typeof group.title !== 'string') throw new Error('Missing suite identity.');
			visit(child, [...parents, group.title]);
		}
	}
	for (const suite of array(report.suites)) visit(suite, []);
	if (!found.size) throw new Error('Empty default test report.');
	if (completed) {
		const stats = object(report.stats);
		if (
			stats.expected !== found.size ||
			stats.skipped !== 0 ||
			stats.unexpected !== 0 ||
			stats.flaky !== 0
		)
			throw new Error('Incomplete default shard statistics.');
	}
	return found;
}

/** Require both native partitions to execute the complete discovery exactly once. */
export function checkDefaultShards(directory: string) {
	const runs = ciPlaywrightMatrix().include.filter(({ suite }) => suite === 'default');
	let expected: Set<string> | undefined;
	const seen = new Set<string>();
	for (const run of runs) {
		const root = join(directory, `shared-ui-default-summary-${run.id}`);
		const manifest = cases(JSON.parse(readFileSync(join(root, 'expected.json'), 'utf8')), false);
		if (
			expected &&
			(expected.size !== manifest.size || [...expected].some((key) => !manifest.has(key)))
		)
			throw new Error('Default shards disagree about complete discovery.');
		expected ??= manifest;
		const executed = cases(JSON.parse(readFileSync(join(root, 'report.json'), 'utf8')), true);
		for (const key of executed) {
			if (!expected.has(key)) throw new Error('Unexpected default test.');
			if (seen.has(key)) throw new Error('Duplicate default test across shards.');
			seen.add(key);
		}
	}
	if (!expected || seen.size !== expected.size) throw new Error('Missing default tests.');
	return { tests: seen.size, shards: runs.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const directory = process.argv[2];
	if (!directory || process.argv.length !== 3)
		throw new Error('Usage: check-default-shards.ts REPORT_DIRECTORY');
	const result = checkDefaultShards(directory);
	console.log(
		`Default shard coverage: ${result.tests} tests; ${result.shards} shards; missing=0 duplicate=0`
	);
}
