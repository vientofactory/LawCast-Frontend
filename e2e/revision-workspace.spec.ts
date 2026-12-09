import { auditResponsiveLayout } from 'lawcast-frontend-mcp/responsive-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Consent UI has its own suite; these flows model a visitor who declined analytics.
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lawcast-cookie-consent', 'declined'));
});

for (const width of [320, 390, 768, 1440]) {
	for (const theme of ['light', 'dark']) {
		test(`keeps comparison actions available at ${width}px in ${theme}`, async ({
			page
		}, testInfo) => {
			await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await page.addInitScript((value) => {
				localStorage.setItem('lawcast-theme', value);
				Reflect.deleteProperty(window, 'PushManager');
			}, theme);
			await page.goto('/notices/2210001?cmpFrom=1&cmpTo=2&search=law');
			const history = page.getByTestId('revision-history');
			const result = page.getByTestId('revision-comparison');
			await expect(result).toBeVisible();
			await expect(history.locator('[data-testid="revision-comparison"]')).toHaveCount(1);
			await page.evaluate(() => document.fonts.ready);
			const assertActions = async () => {
				await expect
					.poll(() =>
						page.getByTestId('compare-clear').evaluate((node) => {
							const r = node.getBoundingClientRect();
							const h = document.querySelector('.lc-header-shell')!.getBoundingClientRect();
							return (
								r.top >= h.bottom - 1 && r.bottom <= innerHeight && r.width >= 44 && r.height >= 44
							);
						})
					)
					.toBe(true);
			};
			await assertActions();
			if (width < 1024) {
				await expect(page.getByTestId('revision-records')).toBeHidden();
				await page.getByTestId('history-show-records').click();
				await expect(page.getByTestId('revision-records')).toBeVisible();
				await expect(result).toBeHidden();
				await page.getByTestId('revision-record-2').scrollIntoViewIfNeeded();
				const before = await page.evaluate(() => scrollY);
				await assertActions();
				await page.getByTestId('history-show-comparison').click();
				await expect(result).toBeVisible();
				await page.getByTestId('history-show-records').click();
				expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(3);
				await page.getByTestId('history-show-comparison').click();
				await page.getByTestId('revision-diff-isDone').scrollIntoViewIfNeeded();
			} else {
				const list = await page.getByTestId('revision-records').boundingBox();
				const diff = await result.boundingBox();
				expect(list!.x + list!.width).toBeLessThan(diff!.x);
				const reader = page.getByRole('region', { name: '비교 결과 읽기' });
				await reader.focus();
				await page.keyboard.press('PageDown');
				await expect.poll(() => reader.evaluate((n) => n.scrollTop)).toBeGreaterThan(0);
				await page.getByTestId('revision-record-1').scrollIntoViewIfNeeded();
			}
			await assertActions();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
				true
			);
			await page.screenshot({ path: testInfo.outputPath(`workspace-${width}-${theme}.png`) });
			const audit = await new AxeBuilder({ page })
				.include('[data-testid="revision-history"]')
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
				.analyze();
			expect(audit.violations).toEqual([]);
			await page.getByTestId('compare-swap').click();
			await expect(page.getByTestId('compare-from-select')).toHaveValue('2');
			await expect(page.getByTestId('compare-to-select')).toHaveValue('1');
			await assertActions();
			if (width >= 1024) await expect(page.getByTestId('compare-latest')).toBeVisible();
			if (width >= 1024) {
				await expect
					.poll(() =>
						page.getByRole('region', { name: '비교 결과 읽기' }).evaluate((n) => n.scrollTop)
					)
					.toBe(0);
			}
			await page.getByTestId('compare-clear').click();
			await expect(result).toHaveCount(0);
			await expect(page.getByTestId('revision-records')).toBeVisible();
			await expect(page).not.toHaveURL(/cmpFrom|cmpTo/);
			await expect(page).toHaveURL(/search=law/);
		});
	}
}

test('starts a mobile comparison from a record and returns to the same action on exit', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	// Hold the deep-link scroll until the reader has deliberately focused a record.
	await page.addInitScript(() => {
		const ready = document.fonts.ready;
		let release!: (fonts: FontFaceSet) => void;
		const held = new Promise<FontFaceSet>((resolve) => (release = resolve));
		Object.defineProperty(document.fonts, 'ready', { get: () => held });
		Reflect.set(window, 'releaseHistoryFonts', async () => release(await ready));
	});
	await page.goto('/notices/2210001?timeline=true');
	const action = page.getByTestId('revision-previous-2');
	await action.focus();
	const before = await page.evaluate(() => ({
		scroll: scrollY,
		header: document.querySelector('[data-testid="site-header"]')!.getBoundingClientRect().height,
		action: document.querySelector('[data-testid="revision-previous-2"]')!.getBoundingClientRect()
			.top
	}));
	async function expectReadingPosition() {
		const after = await page.evaluate(() => ({
			scroll: scrollY,
			header: document.querySelector('[data-testid="site-header"]')!.getBoundingClientRect().height,
			action: document.querySelector('[data-testid="revision-previous-2"]')!.getBoundingClientRect()
				.top
		}));
		// Native anchoring compensates for the intentional header height change.
		expect(Math.abs(after.scroll - before.scroll - (after.header - before.header))).toBeLessThan(3);
		expect(Math.abs(after.action - before.action)).toBeLessThan(3);
	}
	await page.evaluate(async () => {
		await Reflect.get(window, 'releaseHistoryFonts')();
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
			)
		);
	});
	await expectReadingPosition();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await expect(page.getByTestId('revision-records')).toBeHidden();
	await page.getByTestId('compare-clear').click();
	await expect(action).toBeFocused();
	// Style invalidation after a pane switch can finish after focus restoration.
	await expect(async () => {
		await expectReadingPosition();
	}).toPass({ timeout: 5000 });
});

test('retains selection and visible actions across responsive layout changes', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/notices/2210001?cmpFrom=1&cmpTo=2');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByTestId('revision-records')).toBeHidden();
	await page.getByTestId('history-show-records').click();
	await page.setViewportSize({ width: 1440, height: 900 });
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await expect(page.getByTestId('revision-records')).toBeVisible();
	await expect(page.getByTestId('compare-from-select')).toHaveValue('1');
});

test('keeps an exit and reading space available with enlarged text on a short mobile screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/notices/2210001?cmpFrom=1&cmpTo=2');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	await page.evaluate(() => document.fonts.ready);
	await expect(async () => {
		// Re-measure native reveal geometry after upstream deferred sections resize.
		await page.getByTestId('revision-diff-isDone').scrollIntoViewIfNeeded();
		expect(
			await page.getByTestId('compare-clear').evaluate((n) => {
				const r = n.getBoundingClientRect();
				const h = document.querySelector('.lc-header-shell')!.getBoundingClientRect();
				return r.top >= h.bottom - 1 && r.bottom <= innerHeight - 100;
			})
		).toBe(true);
	}).toPass();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByTestId('compare-from-select').focus();
	await expect
		.poll(() =>
			page
				.getByTestId('compare-from-select')
				.evaluate(
					(n) =>
						n.getBoundingClientRect().top >=
						document.querySelector('.lc-header-shell')!.getBoundingClientRect().bottom - 1
				)
		)
		.toBe(true);
	await page.getByTestId('compare-clear').focus();
	await expect
		.poll(() =>
			page
				.getByTestId('compare-clear')
				.evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight)
		)
		.toBe(true);
	await page.getByTestId('compare-clear').click();
	await expect(page.getByTestId('revision-comparison')).toHaveCount(0);
});

test.describe('Attached change navigation', () => {
	test.skip(process.env.DIFFCHAIN_UI_MOCK !== '1', 'Requires pinned comparison records.');
	for (const [width, height] of [
		[320, 900],
		[390, 844],
		[768, 900],
		[1440, 900],
		[1440, 600],
		[844, 390]
	] as const) {
		for (const theme of ['light', 'dark'] as const) {
			test(`embeds change navigation at ${width}x${height} in ${theme}`, async ({
				page
			}, testInfo) => {
				await page.setViewportSize({ width, height });
				await page.emulateMedia({ reducedMotion: 'reduce' });
				await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
				await page.goto('/notices/2210004?cmpFrom=1&cmpTo=2');
				await hydratedResponsivePage(page).reload();
				const field = page.getByTestId('text-diff-proposalReason');
				const navigation = field.getByTestId('diff-navigation');
				await expect(navigation).toBeVisible();
				const surface = await navigation.evaluate((node) => {
					const style = getComputedStyle(node);
					return {
						position: style.position,
						radius: style.borderRadius,
						edges: [style.borderTopWidth, style.borderRightWidth, style.borderLeftWidth],
						bottom: style.borderBottomWidth,
						shadow: style.boxShadow,
						height: node.getBoundingClientRect().height
					};
				});
				expect(surface.position).toBe('sticky');
				expect(surface.radius).toBe('0px');
				expect(surface.edges).toEqual(['0px', '0px', '0px']);
				expect(surface.bottom).toBe('1px');
				expect(surface.shadow).toBe('none');
				expect(surface.height).toBeLessThanOrEqual(56);
				for (const button of await navigation.getByRole('button').all()) {
					const box = (await button.boundingBox())!;
					expect(box.height).toBeGreaterThanOrEqual(44);
					expect(box.width).toBeGreaterThanOrEqual(44);
				}
				await field.getByTestId('diff-fold').nth(1).locator('summary').click();
				await navigation.getByRole('button', { name: '다음 변경' }).click();
				await expect(field.getByTestId('diff-hunk').nth(1)).toBeFocused();
				await expect(navigation.getByRole('status')).toHaveText('변경 2 / 2');
				await expect(async () => {
					const geometry = await navigation.evaluate((node) => {
						const reader = node.closest('.lc-history-result-pane')!;
						const nav = node.getBoundingClientRect();
						const hunk = node
							.closest('[data-testid^="text-diff-"]')!
							.querySelectorAll('[data-diff-hunk]')[1]
							.getBoundingClientRect();
						const ownScroll = getComputedStyle(reader).overflowY === 'auto';
						const edge = ownScroll
							? reader.getBoundingClientRect().top
							: Math.max(
									document.querySelector('.lc-header-shell')!.getBoundingClientRect().bottom,
									document.querySelector('.lc-history-selection')!.getBoundingClientRect().bottom
								);
						return { top: nav.top, bottom: nav.bottom, edge, hunkTop: hunk.top };
					});
					expect(Math.abs(geometry.top - geometry.edge)).toBeLessThanOrEqual(2);
					expect(geometry.hunkTop).toBeGreaterThanOrEqual(geometry.bottom + 8);
				}).toPass({ timeout: 5000 });
				await page.screenshot({ path: testInfo.outputPath('attached-navigation.png') });
				await navigation.getByRole('button', { name: '이전 변경' }).focus();
				await page.keyboard.press('Enter');
				await expect(field.getByTestId('diff-hunk').first()).toBeFocused();
				await expect(navigation.getByRole('status')).toHaveText('변경 1 / 2');
				await expect(navigation.getByRole('button', { name: '이전 변경' })).toBeDisabled();
				const audit = await new AxeBuilder({ page })
					.include('[data-testid="revision-comparison"]')
					.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
					.analyze();
				expect(audit.violations).toEqual([]);
			});
		}
	}

	for (const pair of ['cmpFrom=1&cmpTo=2', 'cmpFrom=2&cmpTo=1']) {
		test(`audits every responsive case for attached navigation with ${pair}`, async ({
			page
		}, testInfo) => {
			test.setTimeout(360_000);
			await page.goto(`/notices/2210004?${pair}`);
			const result = await auditResponsiveLayout(
				hydratedResponsivePage(page),
				testInfo.outputPath('attached-responsive')
			);
			expect(result.runs).toHaveLength(40);
			expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
		});
	}
});
