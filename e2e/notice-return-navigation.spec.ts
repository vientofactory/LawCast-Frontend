import { expect, test } from '@playwright/test';

const listPath = '/notices?page=1&limit=10&sortOrder=asc&isDone=false&searchMode=keyword';

test('uses clean detail links and restores the complete list after reload and history traversal', async ({
	page
}) => {
	await page.goto(listPath);
	const link = page.locator('[data-testid^="notice-detail-link-"]').first();
	await expect(link).toBeVisible();
	const id = (await link.getAttribute('data-testid'))!.replace('notice-detail-link-', '');
	await expect(link).toHaveAttribute('href', `/notices/${id}`);
	await link.click();
	await expect(page).toHaveURL(new RegExp(`/notices/${id}$`));
	const back = page.getByTestId('notice-detail-back-link');
	await expect(back).toHaveAttribute('href', listPath);
	await page.reload();
	await expect(back).toHaveAttribute('href', listPath);
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(listPath.replace(/[?]/g, '\\?') + '$'));
	await expect(page.getByTestId('notices-status-filter-active')).toHaveClass(/lc-chip-success/);
	await expect(page.getByTestId('notices-results-summary')).toContainText('6건');
	await page.goForward();
	await expect(back).toHaveAttribute('href', listPath);
	await back.click();
	await expect(page).toHaveURL(new RegExp(listPath.replace(/[?]/g, '\\?') + '$'));
});

test('keeps clean URLs and the source list in a native new tab', async ({ page, context }) => {
	await page.goto(listPath);
	const link = page.locator('[data-testid^="notice-detail-link-"]').first();
	await expect(link).toHaveAttribute('href', /^\/notices\/\d+$/);
	const popupPromise = context.waitForEvent('page');
	await link.click({ button: 'middle' });
	const popup = await popupPromise;
	await expect(popup).toHaveURL(/\/notices\/\d+$/);
	await expect(popup.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
	await expect(page).toHaveURL(new RegExp(listPath.replace(/[?]/g, '\\?') + '$'));
	await popup.close();
});

test('uses the default list for a direct visit without leaking another tab context', async ({
	page,
	context
}) => {
	await page.goto(listPath);
	const direct = await context.newPage();
	await direct.goto('/notices/2210003');
	await expect(direct.getByTestId('notice-detail-back-link')).toHaveAttribute('href', '/notices');
	await direct.close();
});

test('preserves legacy return parameters and revision query behavior', async ({ page }) => {
	await page.goto('/notices/2210003?page=2&limit=10&search=AI&sortOrder=asc&rev=1');
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute(
		'href',
		'/notices?page=2&limit=10&search=AI&sortOrder=asc'
	);
	await expect(page).toHaveURL(/rev=1/);
});

test('renders canonical detail anchors before JavaScript executes', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await page.goto(listPath);
	await expect(page.locator('[data-testid^="notice-detail-link-"]').first()).toHaveAttribute(
		'href',
		/^\/notices\/\d+$/
	);
	await context.close();
});

test('restores a non-first list page with keyword and date filters intact', async ({ page }) => {
	const paths = [
		'/notices?page=2&limit=10&sortOrder=asc',
		'/notices?page=1&limit=10&search=AI&startDate=2000-01-01&endDate=2099-12-31&sortOrder=asc&searchMode=keyword'
	];
	for (const path of paths) {
		await page.goto(path);
		await page.locator('[data-testid^="notice-detail-link-"]').first().click();
		const back = page.getByTestId('notice-detail-back-link');
		await expect(back).toHaveAttribute('href', path);
		await back.click();
		await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
		await expect(page.getByTestId('notices-results-list')).toBeVisible();
	}
});

test('keeps independent history entries for the same notice from different lists', async ({
	page
}) => {
	await page.goto(listPath);
	await page.getByTestId('notice-detail-link-2210003').click();
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
	const otherList = '/notices?limit=20&sortOrder=desc';
	await page.goto(otherList);
	await page.getByTestId('notice-detail-link-2210003').click();
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', otherList);
	await page.goBack();
	await expect(page).toHaveURL(/\/notices\?limit=20&sortOrder=desc$/);
	await page.goBack();
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
});

test('retains the list return across revision links and comparison navigation', async ({
	page
}) => {
	await page.goto(listPath);
	await page.getByTestId('notice-detail-link-2210003').click();
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
	await page.getByTestId('revision-history-toggle').click();
	const revision = page.locator('a[data-testid^="revision-view-"]').first();
	await expect(revision).toHaveAttribute('href', /^\/notices\/2210003\?rev=\d+$/);
	await revision.click();
	await expect(page).toHaveURL(/\?rev=/);
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
	if ((await page.getByTestId('revision-history').getAttribute('open')) === null) {
		await page.getByTestId('revision-history-toggle').click();
	}
	await page.getByTestId('compare-from-select').selectOption('1');
	await expect(page.getByTestId('compare-from-select')).toHaveValue('1');
	await page.getByTestId('compare-to-select').selectOption('3');
	await expect(page.getByTestId('compare-to-select')).toHaveValue('3');
	await expect(page.getByTestId('revision-comparison')).toBeVisible();
	await expect(page).toHaveURL(/cmpFrom=/);
	await page.reload();
	await expect(page.getByTestId('notice-detail-back-link')).toHaveAttribute('href', listPath);
});

test('restores the saved entry after visiting the board through the header', async ({ page }) => {
	await page.goto(listPath);
	await page.getByTestId('notice-detail-link-2210003').click();
	const back = page.getByTestId('notice-detail-back-link');
	await expect(back).toHaveAttribute('href', listPath);
	await page
		.getByRole('navigation', { name: '주요 메뉴' })
		.getByRole('link', { name: '입법예고', exact: true })
		.click();
	await expect(page).toHaveURL(/\/notices$/);
	await page.goBack();
	await expect(back).toHaveAttribute('href', listPath);
	await back.click();
	await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(listPath);
});
