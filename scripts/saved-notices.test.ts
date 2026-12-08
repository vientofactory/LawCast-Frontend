import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { savedNoticeRecord, SAVED_NOTICE_CACHE } from '../src/lib/utils/saved-notices.ts';

test('whitelists only explicit public bill text and save metadata', () => {
	const input = {
		num: 2210001,
		title: '법률안',
		content: '<script>literal original text</script>\n원문',
		revision: 2,
		author: 'private',
		comments: ['private']
	};
	const record = savedNoticeRecord(input);
	assert.deepEqual(Object.keys(record).sort(), ['content', 'num', 'revision', 'savedAt', 'title']);
	assert.equal(record.content, input.content);
	assert.ok(Number.isFinite(Date.parse(record.savedAt)));
});

test('rejects invalid identifiers, empty originals and oversized saves', () => {
	const input = { num: 2210001, title: '법률안', content: '원문', revision: null };
	for (const change of [
		{ num: -1 },
		{ num: Number.NaN },
		{ title: '' },
		{ content: ' ' },
		{ revision: -1 },
		{ content: '가'.repeat(400000) }
	])
		assert.throws(() => savedNoticeRecord({ ...input, ...change }));
});

test('keeps the static offline reader on the same isolated cache schema', () => {
	assert.ok(readFileSync('static/offline.html', 'utf8').includes(SAVED_NOTICE_CACHE));
	assert.ok(!SAVED_NOTICE_CACHE.startsWith('lawcast-pwa-'));
});
