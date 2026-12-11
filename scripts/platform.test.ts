import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIosPlatform } from '../src/lib/utils/platform.ts';

test('recognizes iPhone and desktop-mode iPad without treating touch Macs or Android as iOS', () => {
	assert.equal(isIosPlatform({ userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5 }), true);
	assert.equal(
		isIosPlatform({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }),
		true
	);
	assert.equal(
		isIosPlatform({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 }),
		false
	);
	assert.equal(
		isIosPlatform({ userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5 }),
		false
	);
});
