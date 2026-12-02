import { test, expect } from '@playwright/test';
import { findSectionDividers } from './helpers/section-dividers.ts';

for (const gap of [0, 80, 160, 500]) {
	test(`rejects duplicate section dividers across an empty ${gap}px gap`, async ({ page }) => {
		await page.setContent(
			`<main style="width:720px;max-width:100%"><section style="height:80px;border-bottom:1px solid black">First</section><section style="margin-top:${gap}px;border-top:2px solid black">Second</section></main>`
		);
		const result = await page.evaluate(findSectionDividers);
		expect(result.pairs).toHaveLength(1);
	});
}

test('does not call intervening visual content an empty boundary', async ({ page }) => {
	await page.setContent(
		'<main style="width:720px;max-width:100%"><section style="border-bottom:1px solid black">First</section><img alt="Record preview" width="400" height="40" src="data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27/%3E"><section style="border-top:1px solid black">Second</section></main>'
	);
	expect((await page.evaluate(findSectionDividers)).pairs).toEqual([]);
});

test('does not treat enclosed panel outlines or intervening text as duplicate rules', async ({
	page
}) => {
	await page.setContent(
		'<main style="width:720px;max-width:100%"><section style="border:1px solid black;padding:20px">Panel</section><p>Meaningful intervening content</p><section style="border:1px solid black;padding:20px">Panel</section></main>'
	);
	expect((await page.evaluate(findSectionDividers)).pairs).toEqual([]);
});

test('fails closed without a main region and reports horizontal overflow', async ({ page }) => {
	await page.setContent('<p>No main</p>');
	expect((await page.evaluate(findSectionDividers)).passed).toBe(false);
	await page.setContent('<main></main>');
	expect((await page.evaluate(findSectionDividers)).passed).toBe(false);
	await page.setContent('<main><div style="width:3000px">Overflow</div></main>');
	const result = await page.evaluate(findSectionDividers);
	expect(result.overflow).toBe(true);
	expect(result.passed).toBe(false);
});

test('ignores hidden rules but catches coincident duplicate boundary owners', async ({ page }) => {
	await page.setContent(
		'<main style="width:720px;max-width:100%"><section style="border-bottom:1px solid black">First</section><section style="display:none;border-top:1px solid black">Hidden</section><section style="border-top:1px solid black">Second</section></main>'
	);
	expect((await page.evaluate(findSectionDividers)).pairs).toHaveLength(1);
});

for (const theme of ['light', 'dark'] as const) {
	for (const width of [390, 1440]) {
		test(`audits complete home boundaries in ${theme} at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			await page.goto('/');
			await page.evaluate(() => document.fonts.ready);
			await expect(page.getByTestId('home-example-loading')).toHaveCount(0);
			await expect(page.getByTestId('home-discussions-loading')).toHaveCount(0);
			await page.addStyleTag({
				content:
					'.lc-defer-render,.lc-defer-render-sm,.lc-defer-render-lg { content-visibility:visible!important;contain-intrinsic-size:none!important; }'
			});
			const result = await page.evaluate(findSectionDividers);
			expect(result.pairs).toEqual([]);
			expect(result.passed).toBe(true);
			expect(result.rules.every((rule) => rule.color && rule.style)).toBe(true);
		});
	}
}

test('ignores table grids and transparent HR spacers', async ({ page }) => {
	await page.setContent(
		'<main style="width:720px;max-width:100%"><table style="width:100%;border-collapse:collapse"><tbody><tr style="border-bottom:1px solid black"><td>Row</td></tr><tr style="border-top:1px solid black"><td>Row</td></tr></tbody></table><hr style="border:0;background:transparent;height:1px"><p>Content</p></main>'
	);
	const result = await page.evaluate(findSectionDividers);
	expect(result.rules).toEqual([]);
	expect(result.passed).toBe(true);
});

for (const theme of ['light', 'dark'] as const) {
	for (const width of [390, 1440]) {
		test(`reviews conditional comparison frames in ${theme} at ${width}px`, async ({
			page
		}, testInfo) => {
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			for (const comparing of [false, true]) {
				await page.goto(`/notices/2210004?timeline=1${comparing ? '&cmpFrom=1&cmpTo=2' : ''}`);
				const selection = page.getByTestId('revision-selection');
				await expect(selection).toBeVisible();
				await expect(selection).toHaveAttribute('aria-busy', 'false');
				await expect(page.getByTestId('navigation-progress')).toBeHidden();
				await page.evaluate(() => document.fonts.ready);
				const edges = await selection.evaluate((node) => {
					const style = getComputedStyle(node);
					return [
						style.borderTopWidth,
						style.borderRightWidth,
						style.borderBottomWidth,
						style.borderLeftWidth
					];
				});
				expect(edges).toEqual(comparing ? Array(4).fill('1px') : ['1px', '0px', '1px', '0px']);
				await page.addStyleTag({
					content:
						'.lc-defer-render,.lc-defer-render-sm,.lc-defer-render-lg { content-visibility:visible!important;contain-intrinsic-size:none!important; }'
				});
				const report = await page.evaluate(findSectionDividers);
				expect(report.pairs).toEqual([]);
				expect(report.passed).toBe(true);
				await page.evaluate(() => window.scrollTo(0, 0));
				await page.screenshot({
					path: testInfo.outputPath(`comparison-${comparing ? 'active' : 'idle'}.png`),
					fullPage: true
				});
			}
		});
	}
}
