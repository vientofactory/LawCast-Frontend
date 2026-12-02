import { test, expect } from '@playwright/test';

for (const viewport of [
	{ width: 320, height: 844 },
	{ width: 390, height: 844 },
	{ width: 820, height: 1180 },
	{ width: 1440, height: 600 },
	{ width: 1440, height: 1080 },
	{ width: 1920, height: 1440 },
	{ width: 2560, height: 1600 }
]) {
	test(`home prioritizes search without clipping at ${viewport.width}x${viewport.height}`, async ({
		page
	}) => {
		await page.setViewportSize(viewport);
		await page.goto('/');
		await page.evaluate(() => document.fonts.ready);
		const hero = page.getByTestId('home-hero');
		const introduction = page.locator('.lc-home-introduction');
		const search = page.getByTestId('home-search-region');
		const status = page.getByTestId('home-status-region');
		const cue = page.getByTestId('home-scroll-cue');
		await expect(page.getByTestId('home-search-input')).toBeVisible();
		const [heroBox, introBox, searchBox, statusBox, cueBox] = await Promise.all([
			hero.boundingBox(),
			introduction.boundingBox(),
			search.boundingBox(),
			status.boundingBox(),
			cue.boundingBox()
		]);
		expect(cueBox!.y + cueBox!.height).toBeLessThanOrEqual(heroBox!.y + heroBox!.height + 1);
		expect(statusBox!.y).toBeGreaterThanOrEqual(searchBox!.y + searchBox!.height - 1);
		if (viewport.width >= 1024) {
			expect(searchBox!.x).toBeGreaterThanOrEqual(introBox!.x + introBox!.width);
			expect(searchBox!.y).toBeLessThan(introBox!.y + introBox!.height);
			await expect(page.getByTestId('home-search-submit')).toBeInViewport();
			// Taller screens reveal subsequent content rather than stretching the hero.
			expect(heroBox!.height).toBeLessThan(850);
		} else {
			expect(searchBox!.y).toBeGreaterThanOrEqual(introBox!.y + introBox!.height);
		}
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true
		);
		await cue.click();
		await expect(page).toHaveURL(/#recent-notices$/);
		await expect(page.getByTestId('recent-notices-region')).toBeInViewport();
	});
}
