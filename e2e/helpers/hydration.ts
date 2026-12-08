import { expectResponsiveNavigation } from './responsive-navigation.ts';
import type { ResponsivePage } from 'lawcast-frontend-mcp/responsive-audit';
import { expect, type Locator, type Page } from '@playwright/test';

/** Confirm a client handler is active, then restore the original theme. */
export async function waitForHydratedThemeSwitch(control: Locator): Promise<void> {
	const paintedTheme = await control.page().locator('html').getAttribute('data-theme');
	const initial =
		paintedTheme === 'dark'
			? 'true'
			: paintedTheme === 'light'
				? 'false'
				: await control.getAttribute('aria-checked');
	// SSR control state can lag the inline paint theme until client bindings attach.
	await expect(control).toHaveAttribute('aria-checked', initial!, { timeout: 10_000 });
	await expect(async () => {
		if ((await control.getAttribute('aria-checked')) === initial) await control.click();
		await expect(control).not.toHaveAttribute('aria-checked', initial!, { timeout: 1000 });
	}).toPass({ timeout: 10_000 });
	await control.click();
	await expect(control).toHaveAttribute('aria-checked', initial!);
}

/** Keep the app interactive before each fixed-matrix reload starts scrolling. */
export function hydratedResponsivePage(page: Page): ResponsivePage {
	return {
		setViewportSize: page.setViewportSize.bind(page),
		viewportSize: page.viewportSize.bind(page),
		emulateMedia: page.emulateMedia.bind(page),
		evaluate: page.evaluate.bind(page),
		reload: async () => {
			const response = await page.reload();
			const savedTheme = await page.evaluate(() => localStorage.getItem('lawcast-theme'));
			try {
				const width = page.viewportSize()?.width ?? 1280;
				if (
					width < 768 &&
					(await page.locator('button[aria-controls="mobile-menu-panel"]').count())
				) {
					await expectResponsiveNavigation(page, width);
					await page.keyboard.press('Escape');
					await expect(page.getByTestId('mobile-navigation')).toBeHidden();
				} else {
					await waitForHydratedThemeSwitch(
						page.getByRole('switch', { name: /테마로 전환/ }).first()
					);
				}
				await page.evaluate(() => {
					if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
				});
				await page.mouse.move(0, 0);
			} finally {
				await page.evaluate((saved) => {
					if (saved === null) localStorage.removeItem('lawcast-theme');
					else localStorage.setItem('lawcast-theme', saved);
				}, savedTheme);
			}
			return response;
		},
		url: page.url.bind(page),
		screenshot: page.screenshot.bind(page)
	};
}
