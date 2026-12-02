import { openNoticeFilters, openStatisticsSettings } from './helpers/filter-dialog.ts';
import { expect, test } from '@playwright/test';
import { noticeDetailRoute, routes, viewports } from './helpers/responsive-contracts.ts';
import { discoverFirstNotice } from './helpers/notice-list.ts';
import {
	expectRouteWithinBounds,
	maxTextNodeLines,
	prepareResponsivePage
} from './helpers/responsive-layout.ts';
import { expectResponsiveNavigation } from './helpers/responsive-navigation.ts';

test.describe('Responsive layouts', () => {
	for (const viewport of viewports) {
		test(`${viewport.name} (${viewport.width}x${viewport.height})`, async ({ page }) => {
			await prepareResponsivePage(page, viewport);

			const notice = await discoverFirstNotice(page);
			if (!notice) {
				test.skip(true, 'No notices available to exercise the detail route.');
				return;
			}

			for (const route of [...routes, noticeDetailRoute(notice.num)]) {
				await page.goto(route.path);
				if (route.path === '/') {
					await expect(page.getByTestId('home-status-card-sync')).toBeHidden();
					await page.getByTestId('home-operational-toggle').focus();
					await page.keyboard.press('Enter');
				}
				if (route.path.startsWith('/notices?')) await openNoticeFilters(page);
				if (route.path === '/proposals') await openStatisticsSettings(page);
				for (const selector of route.visible) {
					await expect(page.locator(selector), `${route.path}: ${selector}`).toBeVisible();
				}
				for (const { selector, maxLines } of route.text) {
					const targets = page.locator(selector);
					const count = await targets.count();
					expect(count, `${route.path}: expected representative text ${selector}`).toBeGreaterThan(
						0
					);
					for (let index = 0; index < count; index += 1) {
						expect(
							await maxTextNodeLines(targets.nth(index)),
							`${route.path}: text wraps in ${selector} (${index + 1})`
						).toBeLessThanOrEqual(maxLines);
					}
				}
				if (route.path.startsWith('/notices?')) await page.keyboard.press('Escape');
				await expectRouteWithinBounds(page, route.path);
			}

			await expectResponsiveNavigation(page, viewport.width);
		});
	}
});
