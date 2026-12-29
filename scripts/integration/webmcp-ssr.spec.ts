import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parse } from 'svelte/compiler';
import { performance } from 'node:perf_hooks';
import { isolatePlaywright } from '../isolate-playwright.ts';
import type { NoticeChangeTimelineResponse } from '../../src/lib/types/api.ts';
import {
	mergeRevisionHistory,
	validateOlderRevisionPage
} from '../../src/lib/utils/revision-history.ts';

type Server = {
	init(options: { env: Record<string, string> }): Promise<void>;
	respond(request: Request, options: { getClientAddress(): string }): Promise<Response>;
};
type Sample = {
	status: number;
	bytes: number;
	ms: number;
	main: string;
	title: string;
	cacheControl: string | null;
	html: string;
};
type Measurement = {
	path: string;
	baseline: { bytes: number; medianMs: number; p95Ms: number };
	modified: { bytes: number; medianMs: number; p95Ms: number };
	mainEqual: boolean;
	mainSha256: string;
	bytesDelta: number;
	cacheControl: string | null;
};

const source = resolve(import.meta.dirname, '../..');
const reportDirectory = join(source, 'test-results/webmcp-server');
const fixedNow = Date.parse('2026-12-22T00:00:00.000Z');
const originalRandom = Math.random;
const originalFetch = globalThis.fetch;
const env = {
	SVELTE_ADAPTER: 'node',
	DIFFCHAIN_UI_MOCK: '1',
	BACKEND_VERSION: 'fixture',
	PUBLIC_SEMANTIC_SEARCH_ENABLED: '1',
	PUBLIC_GTM_CONTAINER_ID: '',
	API_BASE_URL: 'http://upstream.invalid/api',
	API_SERVICE_URL: '',
	API_SERVICE_TOKEN: ''
};
let workspace: ReturnType<typeof isolatePlaywright>;
let baseline: Server;
let modified: Server;
const externalReads: string[] = [];
const measurements: Measurement[] = [];
let requestCount = 0;

function runBuild(project: string, label: string) {
	const cleanEnv = { ...process.env };
	for (const key of Object.keys(cleanEnv))
		if (
			key.startsWith('E2E_') ||
			key.startsWith('PUBLIC_') ||
			key.startsWith('API_') ||
			key.startsWith('DIFFCHAIN_')
		)
			delete cleanEnv[key];
	const result = spawnSync('npm', ['run', 'build:node'], {
		cwd: project,
		env: { ...cleanEnv, ...env },
		encoding: 'utf8',
		timeout: 180000,
		maxBuffer: 16 * 1024 * 1024
	});
	writeFileSync(
		join(reportDirectory, `${label}-build.log`),
		(result.stdout ?? '') + (result.stderr ?? '')
	);
	assert.equal(
		result.status,
		0,
		`${label} production build failed: ${result.error?.message ?? result.stderr}`
	);
	const destination = join(project, `.webmcp-${label}/server`);
	cpSync(join(project, '.svelte-kit/output/server'), destination, { recursive: true });
	return destination;
}

async function loadServer(directory: string): Promise<Server> {
	const module = (await import(pathToFileURL(join(directory, 'index.js')).href)) as {
		create_server(manifest: unknown): Server;
	};
	const manifest = (await import(pathToFileURL(join(directory, 'manifest.js')).href)) as {
		manifest: unknown;
	};
	const server = module.create_server(manifest.manifest);
	await server.init({ env });
	return server;
}

before(
	async () => {
		mkdirSync(reportDirectory, { recursive: true });
		workspace = isolatePlaywright(source);
		// SvelteKit defaults version.name to the build timestamp; control it in the copies so bootstrap identifiers cannot skew byte comparisons.
		const configPath = join(workspace.project, 'vite.config.ts');
		const config = readFileSync(configPath, 'utf8');
		assert.equal(
			config.split('sveltekit({').length,
			2,
			'Expected one SvelteKit configuration owner'
		);
		writeFileSync(
			configPath,
			config.replace('sveltekit({', "sveltekit({version: { name: 'webmcp-ssr-fixture' },")
		);
		const pages = ['src/routes/notices/+page.svelte', 'src/routes/notices/[num]/+page.svelte'];
		for (const file of pages) {
			// Hold the UI constant even when the candidate intentionally changes SSR markup.
			const path = join(workspace.project, file);
			const current = readFileSync(path, 'utf8');
			const script = parse(current, { modern: true }).instance;
			assert.ok(script);
			const statements = script.content.body
				.map((node) => {
					assert.ok('start' in node && typeof node.start === 'number');
					assert.ok('end' in node && typeof node.end === 'number');
					return { node, start: node.start, end: node.end };
				})
				.filter(({ node, start, end }) => {
					if (node.type === 'ImportDeclaration')
						return String(node.source.value).startsWith('#lib/webmcp/');
					return (
						node.type === 'ExpressionStatement' &&
						node.expression.type === 'CallExpression' &&
						node.expression.callee.type === 'Identifier' &&
						node.expression.callee.name === 'onMount' &&
						current.slice(start, end).includes('return registerTools(')
					);
				});
			assert.equal(
				statements.filter(({ node }) => node.type === 'ExpressionStatement').length,
				1,
				`Expected one WebMCP registration in ${file}`
			);
			let control = current;
			for (const { start, end } of statements.reverse()) {
				control = control.slice(0, start) + control.slice(end);
			}
			assert.doesNotMatch(control, /registerTools|#lib\/webmcp\//);
			writeFileSync(path, control);
		}
		const baselineDirectory = runBuild(workspace.project, 'baseline');
		for (const file of pages) cpSync(join(source, file), join(workspace.project, file));
		const modifiedDirectory = runBuild(workspace.project, 'modified');
		// Freeze only public fixture clocks/draws; no authentication or cryptographic randomness is replaced.
		mock.timers.enable({ apis: ['Date'], now: fixedNow });
		Math.random = () => 0.42;
		globalThis.fetch = async (input) => {
			externalReads.push(input instanceof Request ? input.url : String(input));
			throw new Error('Unexpected external read in isolated SSR fixture');
		};
		baseline = await loadServer(baselineDirectory);
		modified = await loadServer(modifiedDirectory);
	},
	{ timeout: 240000 }
);

after(() => {
	mock.timers.reset();
	Math.random = originalRandom;
	globalThis.fetch = originalFetch;
	writeFileSync(
		join(reportDirectory, 'measurements.json'),
		JSON.stringify(
			{
				kind: 'in-process SvelteKit Request/Response SSR; no TCP, browser, hydration or native WebMCP',
				baselineChange:
					'Only WebMCP imports and registration callbacks are removed from the current notice pages',
				fixture:
					'existing UI mock; fixed build version, public clock and example-query draw; no live backend',
				requestCount,
				completedPaths: measurements.length,
				expectedPaths: paths.length,
				externalReads,
				measurements
			},
			null,
			2
		) + '\n'
	);
	workspace?.dispose();
});

async function request(server: Server, path: string) {
	requestCount++;
	return server.respond(new Request('http://localhost' + path), {
		getClientAddress: () => '127.0.0.1'
	});
}

async function sample(server: Server, path: string): Promise<Sample> {
	const start = performance.now();
	const response = await request(server, path);
	const html = await response.text();
	return {
		status: response.status,
		bytes: Buffer.byteLength(html),
		ms: performance.now() - start,
		main: html.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? '',
		title: html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '',
		cacheControl: response.headers.get('cache-control'),
		html
	};
}

function summary(samples: Sample[]) {
	const times = samples.map((item) => item.ms).sort((a, b) => a - b);
	return {
		bytes: samples.at(-1)!.bytes,
		medianMs:
			times.length % 2
				? times[Math.floor(times.length / 2)]
				: (times[times.length / 2 - 1] + times[times.length / 2]) / 2,
		p95Ms: times[Math.ceil(times.length * 0.95) - 1]
	};
}

const paths = [
	'/notices?limit=10',
	'/notices?page=2&limit=10',
	'/notices?search=' + encodeURIComponent('보호') + '&searchMode=keyword',
	'/notices?search=' + encodeURIComponent('약한 결과 조회') + '&searchMode=auto',
	'/notices?search=' + encodeURIComponent('키워드 폴백') + '&searchMode=auto',
	'/notices/2210001',
	'/notices/2210010',
	'/notices/2210001?rev=1',
	'/notices/2210001?cmpFrom=1&cmpTo=2'
];

for (const path of paths) {
	test(`preserves SSR content and cache headers for ${path}`, async () => {
		const oldSamples: Sample[] = [];
		const newSamples: Sample[] = [];
		// The first paired sample is cold and excluded from warm timing statistics.
		for (let round = 0; round < 7; round++) {
			let oldResult: Sample;
			let newResult: Sample;
			if (round % 2) {
				newResult = await sample(modified, path);
				oldResult = await sample(baseline, path);
			} else {
				oldResult = await sample(baseline, path);
				newResult = await sample(modified, path);
			}
			assert.equal(oldResult.status, 200);
			assert.equal(newResult.status, 200);
			assert.ok(oldResult.main.length > 100, 'The primary SSR region must render');
			assert.equal(newResult.main, oldResult.main, 'WebMCP must not alter primary SSR HTML');
			assert.equal(
				newResult.html.match(/__sveltekit_[a-z0-9]+/)?.[0],
				oldResult.html.match(/__sveltekit_[a-z0-9]+/)?.[0],
				'Paired builds must use the same controlled bootstrap identifier'
			);
			assert.equal(newResult.bytes, oldResult.bytes, 'SSR response bytes must remain unchanged');
			assert.equal(newResult.title, oldResult.title);
			assert.equal(newResult.cacheControl, oldResult.cacheControl);
			assert.doesNotMatch(newResult.html, /__webmcpContract|lawcast_get_page_context/);
			if (path.includes('/2210010'))
				assert.doesNotMatch(newResult.html, /page-event-|data-testid="revision-record-\d+"/);
			if (round) {
				oldSamples.push(oldResult);
				newSamples.push(newResult);
			}
		}
		measurements.push({
			path,
			baseline: summary(oldSamples),
			modified: summary(newSamples),
			mainEqual: true,
			mainSha256: createHash('sha256').update(newSamples.at(-1)!.main).digest('hex'),
			bytesDelta: newSamples.at(-1)!.bytes - oldSamples.at(-1)!.bytes,
			cacheControl: newSamples.at(-1)!.cacheControl
		});
	});
}

test('serves exactly one bounded history page per explicit in-process HTTP request', async () => {
	const before = requestCount;
	const firstResponse = await request(modified, '/api/notices/2210010/changes');
	assert.equal(firstResponse.status, 200);
	const first = (await firstResponse.json()) as { data: NoticeChangeTimelineResponse };
	assert.equal(first.data.items.length, 20);
	assert.equal(first.data.items[0].eventHeight, 125);
	const cursor = validateOlderRevisionPage(first.data, 2210010, Infinity);
	assert.equal(cursor.nextBeforeHeight, 106);
	const secondResponse = await request(
		modified,
		'/api/notices/2210010/changes?limit=20&beforeHeight=106'
	);
	assert.equal(secondResponse.status, 200);
	const second = (await secondResponse.json()) as { data: NoticeChangeTimelineResponse };
	const next = validateOlderRevisionPage(second.data, 2210010, 106);
	assert.equal(next.nextBeforeHeight, 86);
	assert.equal(second.data.items.length, 20);
	assert.equal(mergeRevisionHistory(first.data.items, second.data.items).length, 40);
	assert.equal(requestCount - before, 2);
});

test('rejects invalid history cursors through the real compiled API route', async () => {
	for (const cursor of ['-1', '1.5', '9007199254740992', 'not-a-number']) {
		assert.equal(
			(await request(modified, '/api/notices/2210010/changes?beforeHeight=' + cursor)).status,
			400
		);
	}
});

test('does not make external backend reads while rendering the controlled mock pages', () => {
	assert.deepEqual(externalReads, []);
});
