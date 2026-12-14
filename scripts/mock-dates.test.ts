import assert from 'node:assert/strict';
import test from 'node:test';
import { kstDateFromNow, mockDaysAgo } from '../src/lib/server/mock-dates.ts';

test('rolls archive and consultation dates across KST midnight after module initialization', (t) => {
	const before = new Date('2026-12-12T14:59:59.999Z');
	const after = new Date('2026-12-12T15:00:00.000Z');
	t.mock.timers.enable({ apis: ['Date'], now: before });
	assert.equal(mockDaysAgo(6), '2026-12-06T14:59:59.999Z');
	assert.equal(kstDateFromNow(-6), '2026-12-06');
	t.mock.timers.setTime(after.getTime());
	assert.equal(mockDaysAgo(6), '2026-12-06T15:00:00.000Z');
	assert.equal(kstDateFromNow(-6), '2026-12-07');
	assert.equal(kstDateFromNow(3), '2026-12-16');
	assert.equal(mockDaysAgo(6, before.getTime()), '2026-12-06T14:59:59.999Z');
});

test('preserves six in-range notices and the excluded seventh day on both sides of midnight', (t) => {
	const before = new Date('2026-12-12T14:59:59.999Z');
	t.mock.timers.enable({ apis: ['Date'], now: before });
	for (const now of [before.getTime(), before.getTime() + 1]) {
		t.mock.timers.setTime(now);
		const start = new Date(`${kstDateFromNow(-6)}T00:00:00+09:00`).getTime();
		const end = new Date(`${kstDateFromNow(0)}T23:59:59+09:00`).getTime();
		const included = [1, 2, 3, 4, 5, 6, 7].filter((days) => {
			const timestamp = new Date(mockDaysAgo(days, now)).getTime();
			return timestamp >= start && timestamp <= end;
		});
		assert.deepEqual(included, [1, 2, 3, 4, 5, 6]);
	}
});
