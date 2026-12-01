import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getNoticeConsultation } from '../src/lib/utils/notice-consultation.ts';

for (const [name, input, expected] of [
	['completed without identifier', { contentId: null, isDone: true }, 'ended'],
	[
		'expired without identifier',
		{ contentId: null, isDone: false, noticePeriod: '2020.1.1 ~ 2020.1.15' },
		'ended'
	],
	[
		'expired with omitted identifier',
		{ isDone: false, noticePeriod: '2020-01-01 ~ 2020-01-15' },
		'ended'
	],
	['genuine pre-notice', { contentId: null, isDone: false }, 'pre_notice'],
	['missing evidence', {}, 'unknown'],
	[
		'malformed evidence',
		{ contentId: null, isDone: false, noticePeriod: 'not a period' },
		'unknown'
	],
	[
		'scheduled without identifier',
		{ contentId: null, isDone: false, noticePeriod: '2099/1/1 ~ 2099/1/15' },
		'scheduled'
	],
	['invalid date', { contentId: null, isDone: false, noticePeriod: '2026-02-30' }, 'unknown']
] as const) {
	test(name, () => assert.equal(getNoticeConsultation(input).kind, expected));
}

import { classifyConsultation } from '../src/lib/utils/consultation-kind.ts';

test('keeps the closing day open through KST midnight and rejects reversed ranges', () => {
	const notice = { contentId: null, isDone: false, noticePeriod: '2026-12-01 ~ 2026-12-02' };
	assert.equal(classifyConsultation(notice, '2026-12-01'), 'open');
	assert.equal(classifyConsultation(notice, '2026-12-02'), 'open');
	assert.equal(classifyConsultation(notice, '2026-12-03'), 'ended');
	assert.equal(
		classifyConsultation({ ...notice, noticePeriod: '2026-12-02 ~ 2026-12-01' }, '2026-12-03'),
		'unknown'
	);
	assert.equal(
		classifyConsultation({ ...notice, noticePeriod: '2026-02-30 ~ 2026-03-01' }, '2026-02-20'),
		'unknown'
	);
});
