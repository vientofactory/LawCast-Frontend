import { expect, type Locator, type Page } from '@playwright/test';

export type Grip = 'left' | 'right';

/** A deterministic offset/finger-pad model, not a measurement of human reach. */
export async function thumbTap(page: Page, target: Locator, grip: Grip, lowerZone = false) {
	await expect(target).toBeVisible();
	await expect(target).toBeEnabled();
	await expect(async () => {
		const box = await target.boundingBox();
		expect(box).not.toBeNull();
		expect(box!.height).toBeGreaterThanOrEqual(48);
		expect(box!.width).toBeGreaterThanOrEqual(48);
		if (lowerZone) expect(box!.y).toBeGreaterThan(page.viewportSize()!.height * 0.55);
		const ownership = await target.evaluate((node, side) => {
			const box = node.getBoundingClientRect();
			const x = box.x + box.width * (side === 'left' ? 0.35 : 0.65);
			const y = box.y + box.height / 2;
			return [-6, 0, 6].every((dx) =>
				[-6, 0, 6].every((dy) => node.contains(document.elementFromPoint(x + dx, y + dy)))
			);
		}, grip);
		expect(
			ownership,
			'The modeled finger pad must belong to the target, not an overlay or neighbor'
		).toBe(true);
	}).toPass();
	const box = (await target.boundingBox())!;
	await target.tap({
		position: { x: box.width * (grip === 'left' ? 0.35 : 0.65), y: box.height / 2 }
	});
}

/** Dispatch trusted touchscreen scrolling in Chromium; other engines use labeled layout modeling. */
export async function handheldScroll(page: Page, engine: string, grip: Grip) {
	const { width, height } = page.viewportSize()!;
	if (engine !== 'chromium') {
		await page.evaluate((distance) => window.scrollBy(0, distance), height * 0.45);
		return 'deterministic-layout-scroll';
	}
	const cdp = await page.context().newCDPSession(page);
	const x = Math.round(width * (grip === 'left' ? 0.3 : 0.7));
	try {
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [{ x, y: height * 0.75, radiusX: 7, radiusY: 7, force: 1 }]
		});
		for (let step = 1; step <= 12; step++) {
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x, y: height * (0.75 - step * 0.035), radiusX: 7, radiusY: 7, force: 1 }]
			});
			await page.waitForTimeout(16);
		}
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	} finally {
		await cdp.detach();
	}
	// A fixed target can look stable while a compositor fling consumes the next tap.
	// Reuse the reading-position barrier to await fonts, geometry and document scroll.
	await settleHandheldTarget(page.locator('body'));
	return 'trusted-cdp-touch-scroll';
}

/** Wait for scroll anchoring and compact-header movement before capturing a return position. */
export async function settleHandheldTarget(target: Locator) {
	await target.evaluate(async (node) => {
		await document.fonts.ready;
		let previous: number[] | undefined;
		let stable = 0;
		for (let frame = 0; frame < 120; frame++) {
			await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
			const box = node.getBoundingClientRect();
			const current = [box.y, box.height, scrollY];
			stable =
				previous && current.every((value, index) => Math.abs(value - previous![index]) < 0.25)
					? stable + 1
					: 0;
			if (stable >= 8) return;
			previous = current;
		}
		throw new Error('The reading target never reached a settled touch position');
	});
}
