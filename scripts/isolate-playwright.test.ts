import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	mkdtempSync,
	mkdirSync,
	writeFileSync,
	readFileSync,
	existsSync,
	symlinkSync,
	readlinkSync,
	statSync,
	rmSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolatePlaywright } from './isolate-playwright.ts';

test('isolates generated environment, dependencies and credentials from the development checkout', () => {
	const source = mkdtempSync(join(tmpdir(), 'lawcast-isolation-test-'));
	let workspace: ReturnType<typeof isolatePlaywright> | undefined;
	try {
		for (const dir of [
			'.git',
			'.svelte-kit',
			'build',
			'node_modules/.bin',
			'node_modules/example/dist',
			'src'
		])
			mkdirSync(join(source, dir), { recursive: true });
		writeFileSync(join(source, '.env'), 'API_BASE_URL=developer\n');
		writeFileSync(join(source, '.svelte-kit/env.ts'), 'developer');
		writeFileSync(join(source, 'src/app.ts'), 'source');
		writeFileSync(join(source, 'node_modules/example/dist/cli.js'), 'dependency');
		symlinkSync('../example/dist/cli.js', join(source, 'node_modules/.bin/example'));
		workspace = isolatePlaywright(source);
		for (const path of ['.env', '.git', '.svelte-kit', 'build'])
			assert.equal(existsSync(join(workspace.project, path)), false, path);
		assert.equal(
			readlinkSync(join(workspace.project, 'node_modules/.bin/example')),
			'../example/dist/cli.js'
		);
		const dependency = 'node_modules/example/dist/cli.js';
		assert.notEqual(
			statSync(join(source, dependency)).ino,
			statSync(join(workspace.project, dependency)).ino
		);
		writeFileSync(join(workspace.project, dependency), 'test cache');
		assert.equal(readFileSync(join(source, dependency), 'utf8'), 'dependency');
		mkdirSync(join(workspace.project, '.svelte-kit'));
		writeFileSync(join(workspace.project, '.svelte-kit/env.ts'), 'fixture');
		assert.equal(readFileSync(join(source, '.svelte-kit/env.ts'), 'utf8'), 'developer');
	} finally {
		workspace?.dispose();
		if (workspace) assert.equal(existsSync(workspace.project), false);
		rmSync(source, { recursive: true, force: true });
	}
});
