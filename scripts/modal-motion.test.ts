import test from 'node:test';
import assert from 'node:assert/strict';
import {
	animateNativeModal,
	mobileMenuPanel,
	SHEET_ENTER_MS,
	SHEET_EXIT_MS
} from '../src/lib/utils/modal-motion.ts';

function withMotion(reduce: boolean, run: () => void) {
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		value: { matchMedia: () => ({ matches: reduce }) }
	});
	try {
		run();
	} finally {
		if (previous) Object.defineProperty(globalThis, 'window', previous);
		else Reflect.deleteProperty(globalThis, 'window');
	}
}

function capture() {
	const calls: { frames: Keyframe[]; options: KeyframeAnimationOptions }[] = [];
	const node = {
		animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
			calls.push({ frames, options });
			return {} as Animation;
		}
	} as unknown as HTMLDialogElement;
	return { node, calls };
}

test('slides a native sheet from its full height without fading or scaling', () => {
	withMotion(false, () => {
		const { node, calls } = capture();
		animateNativeModal(node, true, undefined, { bottomSheet: true });
		assert.deepEqual(calls[0].frames, [
			{ opacity: '1', transform: 'translateY(100%)' },
			{ opacity: '1', transform: 'none' }
		]);
		assert.equal(calls[0].options.duration, SHEET_ENTER_MS);
		animateNativeModal(node, false, undefined, { bottomSheet: true });
		assert.equal(calls[1].options.duration, SHEET_EXIT_MS);
		assert.deepEqual(calls[1].frames[1], { opacity: '1', transform: 'translateY(100%)' });
	});
});

test('continues an interrupted native sheet from its rendered transform', () => {
	withMotion(false, () => {
		const { node, calls } = capture();
		const transform = 'matrix(1, 0, 0, 1, 0, 180)';
		animateNativeModal(node, false, { opacity: '1', transform }, { bottomSheet: true });
		assert.equal(calls[0].frames[0].transform, transform);
		animateNativeModal(node, true, { opacity: '1', transform }, { bottomSheet: true });
		assert.equal(calls[1].frames[0].transform, transform);
	});
});

test('preserves the centered native modal animation', () => {
	withMotion(false, () => {
		const { node, calls } = capture();
		animateNativeModal(node, true);
		assert.equal(calls[0].options.duration, 200);
		assert.equal(calls[0].frames[0].opacity, '0');
		assert.equal(calls[0].frames[0].transform, 'translateY(8px) scale(0.97)');
	});
});

test('does not start native sheet motion when reduced motion is requested', () => {
	withMotion(true, () => {
		const { node, calls } = capture();
		assert.equal(animateNativeModal(node, true, undefined, { bottomSheet: true }), null);
		assert.equal(calls.length, 0);
	});
});

test('uses actual menu placement and keeps bidirectional sheet content opaque', () => {
	withMotion(false, () => {
		const previous = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');
		let justifyContent = 'flex-end';
		Object.defineProperty(globalThis, 'getComputedStyle', {
			configurable: true,
			value: () => ({ justifyContent })
		});
		try {
			const node = { parentElement: {} } as Element;
			const sheet = mobileMenuPanel(node)();
			assert.equal(sheet.duration, SHEET_ENTER_MS);
			assert.equal(sheet.css(0), 'transform: translateY(100%);');
			assert.equal(sheet.css(1), 'transform: translateY(0%);');
			assert.equal(sheet.css(0.5), 'transform: translateY(50%);');
			const exit = mobileMenuPanel(node)({ direction: 'out' });
			assert.equal(exit.duration, SHEET_EXIT_MS);
			assert.ok(Math.abs(sheet.easing(0.5) - 0.839245) < 0.00001);
			assert.ok(Math.abs(exit.easing(0.5) - 0.324815) < 0.00001);
			for (const placement of ['end', 'flow-end']) {
				justifyContent = placement;
				assert.equal(mobileMenuPanel(node)().css(0), 'transform: translateY(100%);');
			}
			justifyContent = 'normal';
			const menu = mobileMenuPanel(node)();
			assert.equal(menu.duration, 180);
			assert.equal(menu.css(0), 'opacity: 0; transform: translateY(-16px);');
		} finally {
			if (previous) Object.defineProperty(globalThis, 'getComputedStyle', previous);
			else Reflect.deleteProperty(globalThis, 'getComputedStyle');
		}
	});
});

test('uses the reference-informed sheet timing and direction-specific curves', () => {
	assert.equal(SHEET_ENTER_MS, 250);
	assert.equal(SHEET_EXIT_MS, 200);
	withMotion(false, () => {
		const { node, calls } = capture();
		animateNativeModal(node, true, undefined, { bottomSheet: true });
		animateNativeModal(node, false, undefined, { bottomSheet: true });
		assert.equal(calls[0].options.easing, 'cubic-bezier(0, 0, 0.2, 1)');
		assert.equal(calls[1].options.easing, 'cubic-bezier(0.4, 0, 1, 1)');
	});
});
