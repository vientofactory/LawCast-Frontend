import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { auditButtonCursors } from 'lawcast-frontend-mcp/cursor-audit';
import { hydratedResponsivePage } from './helpers/hydration.ts';

const routes = [
	'/',
	'/notices',
	'/notices/2210004',
	'/notices/2210004?timeline=1&cmpFrom=1&cmpTo=2',
	'/notices/2210001/discussions/221000101',
	'/notices/changes',
	'/discussions',
	'/webhook',
	'/announcements',
	'/announcements/mock-announcement-2',
	'/license',
	'/proposals',
	'/status',
	'/crawling-transparency',
	'/cursor-not-found'
];
for (const route of routes) {
	test(`shows pointer cursors on all rendered buttons for ${route}`, async ({ page }, info) => {
		test.setTimeout(120_000);
		const reports = [];
		await page.goto(route);
		for (const theme of ['light', 'dark']) {
			for (const width of [390, 768, 1440]) {
				await page.setViewportSize({ width, height: 900 });
				await page.evaluate((value) => localStorage.setItem('lawcast-theme', value), theme);
				await hydratedResponsivePage(page).reload();
				const report = await page.evaluate(auditButtonCursors);
				reports.push({ width, ...report });
			}
		}
		await writeFile(info.outputPath('cursor-inventory.json'), JSON.stringify(reports, null, 2));
		await info.attach('cursor-inventory', {
			body: JSON.stringify(reports, null, 2),
			contentType: 'application/json'
		});
		expect(
			reports.filter((r) => !r.passed),
			JSON.stringify(reports.filter((r) => !r.passed))
		).toEqual([]);
	});
}

test('preserves pointer feedback in filter dialogs and mobile menus', async ({ page }, info) => {
	await page.goto('/notices');
	await hydratedResponsivePage(page).reload();
	const filter = page.getByRole('button', { name: '상세 필터', exact: true });
	await filter.hover();
	await expect(filter).toHaveCSS('cursor', 'pointer');
	await filter.click();
	await expect(page.locator('dialog[open]')).toBeVisible();
	await expect(page.locator('dialog[open]')).not.toHaveAttribute('data-modal-phase', 'opening');
	await page.locator('dialog[open]').getByRole('button', { name: '상세 필터 닫기' }).hover();
	const dialog = await page.evaluate(auditButtonCursors);
	expect(dialog.passed, JSON.stringify(dialog.violations)).toBe(true);
	await expect(filter).toHaveCSS('cursor', 'pointer');
	await page.keyboard.press('Escape');
	await page.setViewportSize({ width: 390, height: 900 });
	await hydratedResponsivePage(page).reload();
	await page.getByTestId('app-nav-more').click();
	await expect(page.getByTestId('mobile-navigation')).toBeVisible();
	await page.getByTestId('mobile-menu-close').hover();
	const menu = await page.evaluate(auditButtonCursors);
	expect(menu.passed, JSON.stringify(menu.violations)).toBe(true);
	await writeFile(
		info.outputPath('transient-cursors.json'),
		JSON.stringify({ dialog, menu }, null, 2)
	);
	await info.attach('transient-cursors', {
		body: JSON.stringify({ dialog, menu }),
		contentType: 'application/json'
	});
});

test('detects computed cursor overrides and preserves disabled and loading semantics', async ({
	page
}) => {
	await page.goto('/');
	await page.evaluate(() => {
		const fixture = document.createElement('div');
		fixture.id = 'cursor-fixture';
		fixture.innerHTML =
			'<button data-testid="cursor-active">Active <span>text</span></button><button disabled>Disabled</button><button disabled class="disabled:cursor-wait">Loading</button><input type="text" value="Editable"><div inert><button>Inert</button></div>';
		document.body.append(fixture);
	});
	const active = page.getByTestId('cursor-active');
	await expect(active).toHaveCSS('cursor', 'pointer');
	await active.hover();
	await expect(active.locator('span')).toHaveCSS('cursor', 'pointer');
	await expect(page.locator('#cursor-fixture button:disabled').first()).toHaveCSS(
		'cursor',
		'not-allowed'
	);
	await expect(page.locator('#cursor-fixture button:disabled').last()).toHaveCSS('cursor', 'wait');
	await expect(page.locator('#cursor-fixture input')).not.toHaveCSS('cursor', 'pointer');
	await active.locator('span').evaluate((node) => {
		node.style.cursor = 'default';
	});
	const invalid = await page.evaluate(auditButtonCursors);
	expect(invalid.violations.some((v) => v.selector.includes('cursor-active'))).toBe(true);
	await active.locator('span').evaluate((node) => {
		node.style.removeProperty('cursor');
	});
	const fixed = await page.evaluate(auditButtonCursors);
	expect(fixed.violations.some((v) => v.selector.includes('cursor-active'))).toBe(false);
});

test('keeps standalone offline buttons consistent without network CSS', async ({ page }, info) => {
	await page.goto('/offline.html');
	await page.evaluate(async () => {
		const cache = await caches.open('lawcast-saved-notices-v1');
		await cache.put(
			'/__saved-notices/2210001',
			new Response(
				JSON.stringify({
					num: 2210001,
					title: '커서 검증용 저장 법안',
					content: '저장 원문',
					savedAt: '2026-12-12T00:00:00.000Z',
					revision: null
				})
			)
		);
	});
	await page.goto('/offline.html#saved');
	await page.reload();
	await expect(page.getByTestId('open-saved-2210001')).toBeVisible();
	await page.getByTestId('open-saved-2210001').hover();
	const result = await page.evaluate(auditButtonCursors);
	await writeFile(info.outputPath('offline-cursors.json'), JSON.stringify(result, null, 2));
	expect(result.passed, JSON.stringify(result)).toBe(true);
});
