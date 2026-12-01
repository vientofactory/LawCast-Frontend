import { expect, type Locator } from '@playwright/test';

/** Confirm a client handler is active, then restore the original theme. */
export async function waitForHydratedThemeSwitch(control: Locator): Promise<void> {
	const initial = await control.getAttribute('aria-checked');
	await expect(async () => {
		if ((await control.getAttribute('aria-checked')) === initial) await control.click();
		await expect(control).not.toHaveAttribute('aria-checked', initial!, { timeout: 1000 });
	}).toPass();
	await control.click();
	await expect(control).toHaveAttribute('aria-checked', initial!);
}
