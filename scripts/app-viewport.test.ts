import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportGeometry } from '../src/lib/utils/app-viewport.ts';

test('uses the layout viewport without a visual viewport', () => {
	assert.deepEqual(viewportGeometry(900), { height: 900, offsetTop: 0, keyboardInset: 0 });
});

test('accounts for keyboards and viewport panning without negative insets', () => {
	assert.deepEqual(viewportGeometry(900, { height: 500, offsetTop: 40, scale: 1 }), {
		height: 500,
		offsetTop: 40,
		keyboardInset: 360
	});
	assert.deepEqual(viewportGeometry(900, { height: 920, offsetTop: 0, scale: 1 }), {
		height: 920,
		offsetTop: 0,
		keyboardInset: 0
	});
});

test('does not mistake pinch zoom for an open keyboard', () => {
	assert.deepEqual(viewportGeometry(900, { height: 450, offsetTop: 100, scale: 2 }), {
		height: 900,
		offsetTop: 0,
		keyboardInset: 0
	});
});
