import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { isolatePlaywright } from './isolate-playwright.ts';
import { playwrightSuites, suiteEnvironment, ciPlaywrightMatrix } from './playwright-matrix.ts';

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--list') {
	console.log(JSON.stringify({ suite: playwrightSuites.map(({ id }) => id) }));
} else if (args.length === 1 && args[0] === '--list-ci') {
	console.log(JSON.stringify(ciPlaywrightMatrix()));
} else {
	const shard = args.length === 4 && args[2] === '--shard' ? args[3] : undefined;
	const partition = shard
		? ciPlaywrightMatrix().include.find((run) => run.suite === args[1] && run.shard === shard)
		: undefined;
	if (shard && !partition) throw new Error('Unknown required CI shard.');
	const selected =
		args.length === 0
			? playwrightSuites
			: (args.length === 2 || (args.length === 4 && partition)) && args[0] === '--suite'
				? playwrightSuites.filter(({ id }) => id === args[1])
				: [];
	if (!selected.length)
		throw new Error(
			'Usage: run-playwright.ts [--list | --list-ci | --suite ID [--shard INDEX/TOTAL]]'
		);
	const workspace = isolatePlaywright(process.cwd());
	console.log(`Isolated Playwright workspace: ${workspace.project}`);
	try {
		for (const suite of selected) {
			if (suite.id === 'load-failures')
				console.log(
					'::notice title=Intentional HTTP failures::This suite injects HTTP 429 and other failures through a local fixture. Application error logs are expected; every Playwright assertion must still pass.'
				);
			const env = suiteEnvironment(suite, process.env);
			const output = resolve('test-results/gate', partition?.id ?? suite.id);
			mkdirSync(output, { recursive: true });
			env.PLAYWRIGHT_JSON_OUTPUT_NAME = resolve(output, 'report.json');
			console.log(
				`Required suite: ${suite.id}; backend: ${env.PLAYWRIGHT_BACKEND_URL ?? env.API_BASE_URL ?? 'http://localhost:3001/api'}`
			);
			if (partition) {
				const discovery = spawnSync(
					process.execPath,
					[
						'node_modules/@playwright/test/cli.js',
						'test',
						'--config',
						`playwright-configs/${suite.config}`,
						'--forbid-only',
						'--list',
						'--reporter=json'
					],
					{
						cwd: workspace.project,
						env: { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: resolve(output, 'expected.json') },
						stdio: 'inherit'
					}
				);
				if (discovery.error) throw discovery.error;
				if (discovery.status !== 0) {
					process.exitCode = discovery.status ?? 1;
					break;
				}
			}
			const result = spawnSync(
				process.execPath,
				[
					'node_modules/@playwright/test/cli.js',
					'test',
					'--config',
					`playwright-configs/${suite.config}`,
					'--forbid-only',
					'--retries=0',
					...(partition ? ['--shard', partition.shard] : []),
					'--reporter=list,./scripts/required-tests-reporter.ts,json',
					'--output',
					resolve(output, 'artifacts')
				],
				{ cwd: workspace.project, env, stdio: 'inherit' }
			);
			if (result.error) throw result.error;
			if (result.status !== 0) {
				process.exitCode = result.status ?? 1;
				break;
			}
		}
	} finally {
		workspace.dispose();
	}
}
