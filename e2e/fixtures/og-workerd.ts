import { Miniflare, convertV4MiniflareOptions, Response as RuntimeResponse } from 'miniflare';
import { readFile, readdir, writeFile, mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const output = resolve('.svelte-kit/og-worker-bundle');
const project = resolve(process.env.OG_WORKER_PROJECT || '.');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const config = JSON.parse(await readFile('e2e/fixtures/og-worker.wrangler.json', 'utf8')) as {
	main: string;
};
config.main = resolve(project, '.svelte-kit/cloudflare/_worker.js');
await writeFile(resolve(output, 'wrangler.json'), JSON.stringify(config));
const bundled = spawnSync(
	process.execPath,
	[
		'node_modules/wrangler/bin/wrangler.js',
		'deploy',
		'--dry-run',
		'--config',
		resolve(output, 'wrangler.json'),
		'--outdir',
		output
	],
	{ stdio: 'inherit' }
);
if (bundled.status !== 0) throw new Error('Local Worker bundling failed');
const files = (await readdir(output)).filter((name) => /\.(js|wasm)$/.test(name));
files.sort((a, b) => (a === '_worker.js' ? -1 : b === '_worker.js' ? 1 : a.localeCompare(b)));
const modules = await Promise.all(
	files.map(async (name) => ({
		type: name.endsWith('.wasm') ? ('CompiledWasm' as const) : ('ESModule' as const),
		path: resolve(output, name),
		contents: await readFile(resolve(output, name))
	}))
);
const png = await readFile(resolve(project, 'static/og/lawcast-blueprint.png'));
const font = await readFile(resolve(project, 'static/og/fonts/Pretendard-Regular.otf'));
// Bundle the actual adapter output with Wrangler, without its development-only Pages routing shim.
const mf = new Miniflare(
	convertV4MiniflareOptions({
		name: 'og-budget',
		port: 4193,
		host: '127.0.0.1',
		inspectorPort: 9243,
		modules,
		modulesRoot: output,
		compatibilityDate: '2026-08-14',
		compatibilityFlags: ['nodejs_compat'],
		bindings: {
			DIFFCHAIN_UI_MOCK: process.env.OG_BENCHMARK_MOCK === '1' ? '1' : '0',
			API_BASE_URL: 'http://127.0.0.1:4333/api',
			API_SERVICE_URL: '',
			API_SERVICE_TOKEN: ''
		},
		serviceBindings: {
			ASSETS: async (request) =>
				new RuntimeResponse(new URL(request.url).pathname.endsWith('.otf') ? font : png, {
					headers: {
						'content-type': new URL(request.url).pathname.endsWith('.otf')
							? 'font/otf'
							: 'image/png'
					}
				})
		}
	})
);
await mf.ready;
const children = spawnSync('pgrep', ['-P', String(process.pid), '-f', 'workerd'], {
	encoding: 'utf8'
});
const pids = children.stdout.trim().split(/\s+/).map(Number).filter(Number.isFinite);
if (pids.length !== 1 || pids[0] <= 0)
	throw new Error('Expected exactly one owned workerd runtime');
await writeFile(resolve(output, 'runtime.json'), JSON.stringify({ pid: pids[0] }));
console.log('OG workerd ready');
for (const signal of ['SIGINT', 'SIGTERM'] as const)
	process.once(signal, () => {
		void mf.dispose();
	});
