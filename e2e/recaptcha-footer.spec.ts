import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lawcast-cookie-consent', 'declined'));
});

for (const path of ['/', '/webhook', '/notices/2210001']) {
	test(`renders the Google reCAPTCHA disclosure and policy links on ${path}`, async ({ page }) => {
		await page.goto(path);
		const notice = page.getByTestId('footer-recaptcha-notice');
		await notice.scrollIntoViewIfNeeded();
		await expect(notice).toBeVisible();
		await expect(notice).toContainText('이 사이트는 reCAPTCHA로 보호되며');
		await expect(notice).toContainText('적용됩니다.');
		for (const [name, href] of [
			['개인정보처리방침', 'https://policies.google.com/privacy'],
			['서비스 약관', 'https://policies.google.com/terms']
		]) {
			const link = notice.getByRole('link', { name });
			await expect(link).toHaveAttribute('href', href);
			await expect(link).toHaveAttribute('target', '_blank');
			await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
			await link.focus();
			await expect(link).toBeFocused();
		}
	});
}

for (const theme of ['light', 'dark']) {
	for (const width of [320, 768, 1440]) {
		test(`keeps the reCAPTCHA footer readable at ${width}px in ${theme}`, async ({
			page
		}, testInfo) => {
			await page.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
			await page.setViewportSize({ width, height: 900 });
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
			await page.getByTestId('footer-recaptcha-notice').scrollIntoViewIfNeeded();
			await expect(page.getByTestId('footer-recaptcha-notice')).toBeVisible();
			const result = await new AxeBuilder({ page }).include('footer').analyze();
			expect(result.violations).toEqual([]);
			await page
				.locator('footer')
				.screenshot({ path: testInfo.outputPath(`footer-${theme}-${width}.png`) });
		});
	}
}
