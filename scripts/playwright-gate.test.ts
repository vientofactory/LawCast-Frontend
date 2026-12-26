import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	mkdtempSync,
	writeFileSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	existsSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { playwrightSuites, suiteEnvironment, ciPlaywrightMatrix } from './playwright-matrix.ts';

const hook = resolve('.githooks/pre-commit');
// Hook tests must not inherit Git paths pointing at the caller's repository.
const fixtureEnv: NodeJS.ProcessEnv = Object.fromEntries(
	Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
);
const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
	scripts: Record<string, string>;
};

test('covers every Playwright config and both PWA runtimes without test filters', () => {
	assert.equal(
		manifest.scripts['test:e2e:all'],
		'npm run test:unit && npm run test:webmcp:server && npm run check:design && node scripts/run-playwright.ts'
	);
	assert.match(
		readFileSync('.github/workflows/web-vitals.yml', 'utf8'),
		/npm run test:webmcp:server/
	);
	const expected = readdirSync('playwright-configs').filter((name) => name.endsWith('.ts'));
	assert.deepEqual(
		[...new Set(playwrightSuites.map(({ config }) => config))].sort(),
		expected.sort()
	);
	assert.equal(new Set(playwrightSuites.map(({ id }) => id)).size, playwrightSuites.length);
	assert.equal(
		playwrightSuites.filter(({ config }) => config === 'playwright.pwa.config.ts').length,
		2
	);
	assert.deepEqual(
		playwrightSuites
			.filter(({ config }) => config === 'playwright.pwa.config.ts')
			.map((suite) => suite.env?.PWA_CLOUDFLARE)
			.sort(),
		['0', '1']
	);
	const runner = readFileSync('scripts/run-playwright.ts', 'utf8');
	assert.match(runner, /'--forbid-only',\s*'--retries=0'/);
	assert.match(runner, /required-tests-reporter/);
	assert.doesNotMatch(runner, /'--(?:grep|project|last-failed|only-changed)'/);
	assert.equal(
		suiteEnvironment(
			playwrightSuites.find(({ id }) => id === 'integration')!,
			{}
		).DIFFCHAIN_UI_MOCK,
		'0'
	);
	assert.match(
		readFileSync('playwright-configs/playwright.ip-forwarding.config.ts', 'utf8'),
		/DIFFCHAIN_UI_MOCK: '0'/
	);
});

function fixture(
	action: (root: string, run: (script: string) => ReturnType<typeof spawnSync>) => void
) {
	const root = mkdtempSync(join(tmpdir(), 'lawcast-gate-'));
	try {
		assert.equal(spawnSync('git', ['init', '-q'], { cwd: root, env: fixtureEnv }).status, 0);
		writeFileSync(join(root, 'source.txt'), 'baseline\n');
		assert.equal(spawnSync('git', ['add', 'source.txt'], { cwd: root, env: fixtureEnv }).status, 0);
		const bin = join(root, '.git', 'stub-bin');
		mkdirSync(bin);
		const run = (script: string) => {
			writeFileSync(
				join(bin, 'npm'),
				`#!/bin/sh\nprintf '%s\\n' "$*" > .git/npm-call\n${script}\n`,
				{ mode: 0o755 }
			);
			return spawnSync('sh', [hook], {
				cwd: root,
				env: { ...fixtureEnv, PATH: `${bin}:${fixtureEnv.PATH}` },
				encoding: 'utf8'
			});
		};
		action(root, run);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test('blocks the commit gate when any Playwright command fails', () =>
	fixture((root, run) => {
		const result = run('exit 42');
		assert.equal(result.status, 1);
		assert.match(String(result.stderr), /Commit blocked: fix/);
		assert.equal(readFileSync(join(root, '.git/npm-call'), 'utf8').trim(), 'run test:e2e:all');
	}));

test('accepts only a successful complete matrix on unchanged staged source', () =>
	fixture((_root, run) => {
		assert.equal(run('exit 0').status, 0);
	}));

test('blocks unstaged source without running Playwright', () =>
	fixture((root, run) => {
		writeFileSync(join(root, 'source.txt'), 'unstaged\n');
		assert.equal(run('exit 0').status, 1);
		assert.equal(existsSync(join(root, '.git/npm-call')), false);
	}));

test('blocks untracked source without running Playwright', () =>
	fixture((root, run) => {
		writeFileSync(join(root, 'untracked.ts'), 'export {};\n');
		assert.equal(run('exit 0').status, 1);
		assert.equal(existsSync(join(root, '.git/npm-call')), false);
	}));

test('invalidates a passing run when the staged source changes during tests', () =>
	fixture((_root, run) => {
		const result = run("printf 'changed\\n' > source.txt\ngit add source.txt\nexit 0");
		assert.equal(result.status, 1);
		assert.match(String(result.stderr), /staged source changed/);
	}));

test('invalidates a passing run when unstaged source changes during tests', () =>
	fixture((_root, run) => {
		assert.equal(run("printf 'changed\\n' > source.txt\nexit 0").status, 1);
	}));

test('Git rejects a signed commit attempt when the installed hook sees a failing suite', () =>
	fixture((root, run) => {
		run('exit 42');
		const result = spawnSync(
			'git',
			[
				'-c',
				`core.hooksPath=${resolve('.githooks')}`,
				'-c',
				'user.name=Gate fixture',
				'-c',
				'user.email=gate@example.invalid',
				'commit',
				'-S',
				'-m',
				'test: reject a failing Playwright matrix'
			],
			{
				cwd: root,
				env: { ...fixtureEnv, PATH: `${join(root, '.git/stub-bin')}:${fixtureEnv.PATH}` },
				encoding: 'utf8'
			}
		);
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, /Commit blocked: fix/);
		assert.notEqual(
			spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, env: fixtureEnv }).status,
			0
		);
	}));

test('keeps fixture UI coverage in the mock runner and owns real API checks in integration', () => {
	const integration = readFileSync('playwright-configs/playwright.config.integration.ts', 'utf8');
	const generic = readFileSync('playwright-configs/playwright.config.ts', 'utf8');
	assert.match(integration, /testMatch: 'backend-integration\.spec\.ts'/);
	assert.match(integration, /DIFFCHAIN_UI_MOCK: '0'/);
	assert.match(integration, /PLAYWRIGHT_BACKEND_URL/);
	assert.ok(generic.includes("'backend-integration.spec.ts'"));
	assert.ok(generic.includes("'proxy-encoding.spec.ts'"));
	for (const config of ['consumers', 'framework-cloudflare'])
		assert.ok(
			readFileSync(`playwright-configs/playwright.${config}.config.ts`, 'utf8').includes(
				"'proxy-encoding.spec.ts'"
			)
		);
	for (const name of [
		'a11y-fixes.spec.ts',
		'discussion-comment-design.spec.ts',
		'readability-actions.spec.ts'
	]) {
		assert.ok(!generic.includes(name));
	}
});

test('uses a static readiness probe when the rate-limit fixture intentionally has no upstream', () => {
	const source = readFileSync('playwright-configs/playwright.rate-limit.config.ts', 'utf8');
	assert.ok(source.includes('url: `${baseURL}/offline.html`'));
	assert.ok(source.includes("API_BASE_URL: 'http://127.0.0.1:1/api'"));
	assert.ok(source.includes("'/api/notices/keywords:90'"));
	assert.ok(source.includes("'/api/announcements/top:90'"));
	assert.ok(source.includes("DIFFCHAIN_UI_MOCK: '0'"));
	assert.ok(existsSync('static/offline.html'));
});

test('writes default theme reports into ignored output rather than the config source directory', () => {
	const source = readFileSync('playwright-configs/playwright.theme-states.config.ts', 'utf8');
	assert.ok(source.includes("new URL('../test-results/theme-states.json', import.meta.url)"));
	const env = suiteEnvironment(
		playwrightSuites.find(({ id }) => id === 'theme-states')!,
		{
			THEME_REPORT_PATH: 'source.ts',
			PLAYWRIGHT_BASE_URL: 'https://stale.invalid',
			WEB_VITALS_BASE_URL: 'https://stale.invalid',
			E2E_FORCE_429_PATHS: '/api/version',
			PWA_CLOUDFLARE: '1'
		}
	);
	for (const name of [
		'THEME_REPORT_PATH',
		'PLAYWRIGHT_BASE_URL',
		'WEB_VITALS_BASE_URL',
		'E2E_FORCE_429_PATHS',
		'PWA_CLOUDFLARE'
	])
		assert.equal(env[name], undefined);
	assert.ok(readFileSync('.gitignore', 'utf8').includes('/test-results/'));
});

test('CI consumes the same complete matrix and requires every dependency to succeed', () => {
	const workflow = readFileSync('.github/workflows/web-vitals.yml', 'utf8');
	assert.match(workflow, /node scripts\/run-playwright.ts --list/);
	assert.match(workflow, /args=\(--suite "\$REQUIRED_SUITE"\)/);
	assert.match(workflow, /node scripts\/run-playwright.ts "\$\{args\[@\]\}"/);
	assert.match(workflow, /fromJSON\(needs.matrix.outputs.suites\)/);
	assert.match(workflow, /--list-ci/);
	assert.match(workflow, /SHARD: \$\{\{ matrix\.shard \}\}/);
	assert.match(workflow, /check-default-shards\.ts/);
	assert.match(workflow, /SHARDS: \$\{\{ needs\.default-coverage\.result \}\}/);
	assert.match(workflow, /if: \$\{\{ always\(\) \}\}/);
	assert.match(workflow, /test "\$result" = success/);
	assert.match(workflow, /npm run check:design/);
	assert.doesNotMatch(workflow, /PLAYWRIGHT_BACKEND_URL|API_SERVICE_/);
});

test('required reporter rejects skips, expected failures and empty runs', async () => {
	const { default: RequiredReporter } = await import('./required-tests-reporter.ts');
	for (const testCase of [
		undefined,
		{ expectedStatus: 'passed', results: [{ status: 'skipped' }] },
		{ expectedStatus: 'failed', results: [{ status: 'failed' }] },
		{ expectedStatus: 'passed', results: [{ status: 'passed' }, { status: 'passed' }] }
	]) {
		const reporter = new RequiredReporter();
		reporter.onBegin({}, {
			allTests: () => (testCase ? [{ ...testCase, titlePath: () => ['case'] }] : [])
		} as unknown as import('@playwright/test/reporter').Suite);
		assert.equal(
			(await reporter.onEnd({ status: 'passed' } as import('@playwright/test/reporter').FullResult))
				.status,
			'failed'
		);
	}
	const reporter = new RequiredReporter();
	reporter.onBegin({}, {
		allTests: () => [
			{ expectedStatus: 'passed', results: [{ status: 'passed' }], titlePath: () => ['case'] }
		]
	} as unknown as import('@playwright/test/reporter').Suite);
	assert.equal(
		(await reporter.onEnd({ status: 'passed' } as import('@playwright/test/reporter').FullResult))
			.status,
		'passed'
	);
});

test('real Playwright exits nonzero for a skipped case through the required reporter', () => {
	mkdirSync('test-results', { recursive: true });
	const root = mkdtempSync(join(resolve('test-results'), 'required-reporter-'));
	try {
		writeFileSync(
			join(root, 'playwright.config.ts'),
			`export default { testDir: '.', testMatch: 'probe.spec.ts', outputDir: './artifacts' };`
		);
		writeFileSync(
			join(root, 'probe.spec.ts'),
			`import { test } from '@playwright/test'; test.skip('required probe', async () => {});`
		);
		const result = spawnSync(
			process.execPath,
			[
				'node_modules/@playwright/test/cli.js',
				'test',
				'--config',
				join(root, 'playwright.config.ts'),
				'--reporter=./scripts/required-tests-reporter.ts',
				'--forbid-only',
				'--retries=0'
			],
			{ encoding: 'utf8', env: fixtureEnv }
		);
		assert.equal(result.status, 1, result.stderr);
		assert.match(result.stderr, /Required-test gate failed/);
		assert.ok(
			existsSync(join(root, 'probe.spec.ts')),
			'The reporter probe must not delete sibling source or browser evidence'
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('isolates authenticated origin credentials from every fixture suite', () => {
	const inherited = {
		API_SERVICE_URL: 'https://origin.example/api',
		API_SERVICE_TOKEN: 'fixture-secret'
	};
	for (const suite of playwrightSuites) {
		const env = suiteEnvironment(suite, inherited);
		if (suite.id === 'integration') {
			assert.equal(env.API_SERVICE_URL, inherited.API_SERVICE_URL);
			assert.equal(env.API_SERVICE_TOKEN, inherited.API_SERVICE_TOKEN);
		} else {
			assert.equal(env.API_SERVICE_URL, undefined, suite.id);
			assert.equal(env.API_SERVICE_TOKEN, undefined, suite.id);
		}
	}
	assert.equal(inherited.API_SERVICE_TOKEN, 'fixture-secret');
});

test('CI uses the local backend contract while the commit gate retains live integration', () => {
	const workflow = readFileSync('.github/workflows/web-vitals.yml', 'utf8');
	assert.ok(ciPlaywrightMatrix().include.every(({ suite }) => suite !== 'integration'));
	assert.match(workflow, /--list-ci/);
	assert.doesNotMatch(workflow, /API_SERVICE_|PLAYWRIGHT_BACKEND_URL|ci-integration|secrets\./);
	assert.doesNotMatch(workflow, / {2}integration:/);
	const contract = playwrightSuites.find(({ id }) => id === 'backend-contract')!;
	assert.equal(suiteEnvironment(contract, {}).DIFFCHAIN_UI_MOCK, '0');
	assert.equal(suiteEnvironment(contract, {}).E2E_BACKEND_CONTRACT, '1');
	const live = playwrightSuites.find(({ id }) => id === 'integration')!;
	assert.equal(
		suiteEnvironment(live, { E2E_BACKEND_CONTRACT: '1' }).E2E_BACKEND_CONTRACT,
		undefined
	);
	const config = readFileSync('playwright-configs/playwright.backend-contract.config.ts', 'utf8');
	assert.match(config, /import integration from/);
	assert.match(config, /API_BASE_URL: 'http:\/\/127\.0\.0\.1:4327\/api'/);
	assert.match(config, /API_SERVICE_URL: ''/);
	assert.match(config, /API_SERVICE_TOKEN: ''/);
	assert.match(config, /reuseExistingServer: false/);
});

test('isolates the default mock backend and preserves the explicit live opt-out', () => {
	for (const mode of ['1', '0']) {
		const result = spawnSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				"import config from './playwright-configs/playwright.config.ts'; process.stdout.write(JSON.stringify(config.webServer));"
			],
			{
				encoding: 'utf8',
				env: { ...fixtureEnv, DIFFCHAIN_UI_MOCK: mode, API_BASE_URL: 'http://127.0.0.1:1/api' }
			}
		);
		assert.equal(result.status, 0, result.stderr);
		const servers = JSON.parse(result.stdout) as {
			command: string;
			env?: Record<string, string>;
		}[];
		const frontend = servers.at(-1)!;
		assert.equal(servers.length, mode === '1' ? 2 : 1);
		if (mode === '1') {
			assert.match(servers[0].command, /consumer-backend\.ts/);
			assert.equal(frontend.env?.API_BASE_URL, 'http://127.0.0.1:4327/api');
			assert.equal(frontend.env?.API_SERVICE_URL, '');
			assert.equal(frontend.env?.API_SERVICE_TOKEN, '');
			assert.equal(frontend.env?.PUBLIC_SEMANTIC_SEARCH_ENABLED, '0');
		} else {
			assert.equal(frontend.env?.API_BASE_URL, undefined);
			assert.equal(frontend.env?.PUBLIC_SEMANTIC_SEARCH_ENABLED, undefined);
		}
	}
});

test('delegates all template audits to an independently required suite without skipping them', async () => {
	const { default: shared } = await import('../playwright-configs/playwright.config.ts');
	const { default: templates } =
		await import('../playwright-configs/playwright.templates.config.ts');
	assert.ok(Array.isArray(shared.testIgnore) && shared.testIgnore.includes('mcp-cleanup.spec.ts'));
	assert.deepEqual(templates.testMatch, ['mcp-cleanup.spec.ts', 'revision-responsive.spec.ts']);
	assert.ok(shared.testIgnore.includes('revision-responsive.spec.ts'));
	const { default: framework } =
		await import('../playwright-configs/playwright.framework-cloudflare.config.ts');
	assert.ok(Array.isArray(framework.testMatch));
	assert.ok(framework.testMatch.includes('revision-workspace.spec.ts'));
	assert.ok(framework.testMatch.includes('revision-responsive.spec.ts'));
	const revision = readFileSync('e2e/revision-responsive.spec.ts', 'utf8');
	assert.ok(revision.includes("['cmpFrom=1&cmpTo=2', 'cmpFrom=2&cmpTo=1']"));
	assert.match(revision, /expect\(result\.runs\)\.toHaveLength\(40\)/);
	assert.match(revision, /expect\(result\.passed/);
	assert.deepEqual(templates.testIgnore, []);
	assert.equal(shared.workers, 1);
	assert.equal(templates.workers, 1);
	assert.ok(
		playwrightSuites.some(
			({ id, config }) => id === 'templates' && config === 'playwright.templates.config.ts'
		)
	);
	assert.ok(
		manifest.scripts['test:e2e'].includes(
			'--config playwright-configs/playwright.templates.config.ts'
		)
	);
});

test('requires both default shards and every other mock suite while keeping local integration', () => {
	const matrix = ciPlaywrightMatrix().include;
	assert.equal(new Set(matrix.map(({ id }) => id)).size, matrix.length);
	assert.deepEqual(
		matrix.filter(({ suite }) => suite === 'default').map(({ shard }) => shard),
		['1/2', '2/2']
	);
	assert.deepEqual(
		[...new Set(matrix.map(({ suite }) => suite))].sort(),
		playwrightSuites
			.filter(({ id }) => id !== 'integration')
			.map(({ id }) => id)
			.sort()
	);
	for (const suite of playwrightSuites.filter(({ id }) => !['default', 'integration'].includes(id)))
		assert.deepEqual(
			matrix.filter(({ suite: id }) => id === suite.id),
			[{ id: suite.id, suite: suite.id, shard: '' }]
		);
	assert.ok(playwrightSuites.some(({ id }) => id === 'integration'));
});

test('rejects unknown shards and shard requests outside the configured default partitions', () => {
	for (const args of [
		['--suite', 'default', '--shard', '3/2'],
		['--suite', 'templates', '--shard', '1/2'],
		['--suite', 'integration', '--shard', '1/2']
	]) {
		const result = spawnSync(process.execPath, ['scripts/run-playwright.ts', ...args], {
			encoding: 'utf8'
		});
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, /Unknown required CI shard/);
	}
});

test('keeps history scrolling regressions in the existing cross-engine theme suite', () => {
	const source = readFileSync('playwright-configs/playwright.theme-states.config.ts', 'utf8');
	assert.ok(source.includes("'revision-workspace.spec.ts'"));
	assert.ok(source.includes('History scroll access'));
	assert.ok(source.includes('after expanding context with motion'));
	assert.ok(source.includes('preserves a newer focus'));
	assert.ok(source.includes('320x568'));
	assert.ok(source.includes('768x900'));
});
