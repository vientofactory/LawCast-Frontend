import { constants, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';

const generated = new Set([
	'.git',
	'.svelte-kit',
	'build',
	'.wrangler',
	'test-results',
	'playwright-report',
	'blob-report',
	'lighthouse-reports',
	'.DS_Store'
]);

/** Snapshot source and dependencies; never share generated env or writable modules with dev. */
export function isolatePlaywright(source: string) {
	const directory = mkdtempSync(join(tmpdir(), 'lawcast-playwright-'));
	const project = join(directory, 'frontend');
	try {
		cpSync(source, project, {
			recursive: true,
			verbatimSymlinks: true,
			mode: constants.COPYFILE_FICLONE,
			filter(path) {
				const name = relative(source, path);
				return name.includes('/') || (!generated.has(name) && !basename(name).startsWith('.env'));
			}
		});
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		throw error;
	}
	return { project, dispose: () => rmSync(directory, { recursive: true, force: true }) };
}
