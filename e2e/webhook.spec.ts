import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installRecaptchaMock } from './helpers/recaptcha.ts';
import {
	readModalTransitionSample,
	startModalTransitionSample
} from './helpers/modal-transition.ts';

const MOCK_PUSH_ENDPOINT = 'https://e2e.push.example.com/mock-endpoint';

/**
 * The "모든 웹 푸시 구독 해지" control only renders when the form detected a real
 * browser subscription, so stub PushManager before any page script runs. The app
 * reads it through `navigator.serviceWorker.register('/sw.js').pushManager`,
 * which resolves via ServiceWorkerRegistration.prototype.
 */
async function installPushSubscriptionStub(page: Page): Promise<void> {
	await page.addInitScript((endpoint) => {
		const fakeSubscription = {
			endpoint,
			expirationTime: null,
			toJSON() {
				return {
					endpoint,
					expirationTime: null,
					keys: { p256dh: 'mock-p256dh', auth: 'mock-auth' }
				};
			},
			unsubscribe: async () => true
		};
		const fakePushManager = {
			getSubscription: async () => fakeSubscription,
			subscribe: async () => fakeSubscription
		};

		try {
			Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
				configurable: true,
				get: () => fakePushManager
			});
		} catch (error) {
			console.error('Failed to stub PushManager:', error);
		}
	}, MOCK_PUSH_ENDPOINT);
}

test.describe('Webhook Settings Page', () => {
	test.beforeEach(async ({ page }, testInfo) => {
		// The error test installs listeners before its first navigation.
		if (testInfo.title === 'page loads without critical JavaScript errors') return;
		await page.goto('/webhook');
	});

	test('renders the page successfully', async ({ page }) => {
		await expect(page).toHaveTitle(/알림 설정/);
	});

	test('displays the main heading', async ({ page }) => {
		const heading = page.locator('h1, h2').first();
		await expect(heading).toBeVisible();
	});

	test('webhook registration form is present', async ({ page }) => {
		// The form should be visible
		const form = page.locator('form').first();
		await expect(form).toBeVisible();
	});

	test('web push consent section is present', async ({ page }) => {
		// Look for web push related content
		const body = await page.textContent('body');
		expect(body).toBeTruthy();
		await expect(
			page.getByText('로그인 없이 구독할 수 있습니다. 구독은 현재 브라우저에만 적용됩니다.', {
				exact: true
			})
		).toBeVisible();
	});

	test('page loads without critical JavaScript errors', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => {
			errors.push(error.message);
		});

		await page.goto('/webhook');
		await page.waitForTimeout(2000);

		const criticalErrors = errors.filter(
			(e) =>
				!e.includes('ResizeObserver') &&
				!e.includes('chunk') &&
				!e.includes('NetworkError') &&
				!e.includes('WebSocket closed without opened')
		);
		expect(criticalErrors).toHaveLength(0);
	});

	test('page content is not empty', async ({ page }) => {
		const body = await page.textContent('body');
		expect(body?.trim().length).toBeGreaterThan(0);
	});
});

test.describe('Full unsubscribe confirm modal', () => {
	test('opens with an intro transition, closes without a request and unsubscribes on confirm', async ({
		page
	}) => {
		let deleteCalls = 0;
		let deletedEndpoint: string | null = null;

		await installPushSubscriptionStub(page);
		await page.route('**/api/push/public-key', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					success: true,
					data: { enabled: true, publicKey: 'BFakeE2EVapidPublicKey' }
				})
			})
		);
		await page.route('**/api/push/subscriptions', async (route) => {
			if (route.request().method() !== 'DELETE') {
				await route.fallback();
				return;
			}

			deleteCalls += 1;
			deletedEndpoint = (route.request().postDataJSON() as { endpoint?: string }).endpoint ?? null;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ success: true, data: { success: true } })
			});
		});
		await page.route('**/api/push/subscriptions/notice-status*', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ success: true, data: { enabled: true } })
			})
		);

		await page.goto('/webhook');

		// The advanced section only renders once the (stubbed) subscription is detected.
		const advancedToggle = page.getByRole('button', {
			name: '고급 설정: 브라우저 구독 전체 해지'
		});
		await expect(advancedToggle).toBeVisible();
		await advancedToggle.click();

		const openConfirm = async () => {
			await page.getByRole('button', { name: '모든 웹 푸시 구독 해지' }).click();
		};

		await startModalTransitionSample(page);
		await openConfirm();

		// Scoped by test id: the cookie consent banner is also role="dialog", so
		// an unscoped role query is ambiguous while consent is undecided.
		const dialog = page.getByTestId('full-unsubscribe-modal');
		await expect(dialog).toContainText('모든 웹 푸시 구독을 해지할까요?');
		await expect(dialog).toHaveAttribute('aria-modal', 'true');
		for (let i = 0; i < 10; i++) {
			await page.keyboard.press('Tab');
			expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
				true
			);
		}
		expect(
			await page.getByTestId('app-route-container').evaluate((element) => {
				const main = element.querySelector('main');
				return !!main?.querySelector('[inert]');
			})
		).toBe(true);
		const labelledBy = await dialog.getAttribute('aria-labelledby');
		expect(labelledBy).toBeTruthy();
		await expect(dialog.locator(`#${labelledBy}`)).toContainText('모든 웹 푸시 구독을 해지할까요?');
		await expect(dialog).toContainText(
			'입법예고 알림과 모든 토론 인용 알림이 이 브라우저에서 함께 해지됩니다.'
		);

		// The first open lazy-loads the modal chunk: the intro transition must still play.
		await page.waitForTimeout(300);
		const firstOpenSample = await readModalTransitionSample(page);
		expect(firstOpenSample.seen).toBe(true);
		expect(firstOpenSample.minBackdropOpacity).toBeLessThan(0.9);
		expect(firstOpenSample.minDialogScale).toBeLessThan(0.99);

		// Escape closes without touching the API.
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(
			page.getByRole('button', { name: '모든 웹 푸시 구독 해지', exact: true })
		).toBeFocused();
		expect(deleteCalls).toBe(0);

		// Cancelling also closes without touching the API.
		await openConfirm();
		await dialog.getByRole('button', { name: '취소' }).click();
		await expect(dialog).toHaveCount(0);
		expect(deleteCalls).toBe(0);

		// Confirm unsubscribes the browser and unregisters the endpoint exactly once.
		await openConfirm();
		await dialog.getByRole('button', { name: '전체 해지' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('모든 웹 푸시 구독이 해지되었습니다.')).toBeVisible();
		expect(deleteCalls).toBe(1);
		expect(deletedEndpoint).toBe(MOCK_PUSH_ENDPOINT);

		// isSubscribed is false afterwards, so the advanced section disappears.
		await expect(advancedToggle).toHaveCount(0);
	});
});

test.describe('Expired push subscription recovery', () => {
	const replacementEndpoint = 'https://e2e.push.example.com/replacement';

	async function setupRecovery(
		page: Page,
		options: {
			requiresResubscription?: boolean;
			statusFails?: boolean;
			unsubscribeFails?: boolean;
			failRegistrationOnce?: boolean;
		} = {}
	) {
		await installRecaptchaMock(page.context());
		await page.context().addInitScript(
			({ oldEndpoint, newEndpoint, unsubscribeFails }) => {
				if (!('PushManager' in window))
					Object.defineProperty(window, 'PushManager', { value: class {} });
				Object.defineProperty(Notification, 'permission', {
					configurable: true,
					get: () => 'granted'
				});
				Object.defineProperty(Notification, 'requestPermission', {
					configurable: true,
					value: async () => 'granted'
				});
				const identity = (endpoint: string) => ({
					endpoint,
					p256dh: endpoint === oldEndpoint ? 'old-key' : 'new-key',
					auth: endpoint === oldEndpoint ? 'old-auth' : 'new-auth'
				});
				const subscription = (endpoint: string) => ({
					endpoint,
					toJSON: () => ({ endpoint, keys: identity(endpoint) }),
					unsubscribe: async () => {
						localStorage.setItem(
							'stub-unsubscribes',
							String(Number(localStorage.getItem('stub-unsubscribes')) + 1)
						);
						if (unsubscribeFails) return false;
						localStorage.setItem('stub-subscription', 'none');
						return true;
					}
				});
				const manager = {
					getSubscription: async () => {
						const endpoint = localStorage.getItem('stub-subscription') ?? oldEndpoint;
						return endpoint === 'none' ? null : subscription(endpoint);
					},
					subscribe: async () => {
						localStorage.setItem(
							'stub-subscribes',
							String(Number(localStorage.getItem('stub-subscribes')) + 1)
						);
						localStorage.setItem('stub-subscription', newEndpoint);
						return subscription(newEndpoint);
					}
				};
				Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
					configurable: true,
					get: () => manager
				});
			},
			{
				oldEndpoint: MOCK_PUSH_ENDPOINT,
				newEndpoint: replacementEndpoint,
				unsubscribeFails: options.unsubscribeFails
			}
		);
		await page
			.context()
			.route('**/api/push/public-key', (route) =>
				route.fulfill({ json: { success: true, data: { enabled: true, publicKey: 'BAAAAAAA' } } })
			);
		await page.context().route('**/api/push/subscriptions/notice-status*', (route) =>
			route.fulfill(
				options.statusFails
					? { status: 503, json: { success: false, message: '상태 확인 실패' } }
					: {
							json: {
								success: true,
								data: {
									enabled: false,
									requiresResubscription: options.requiresResubscription ?? true
								}
							}
						}
			)
		);
		const registrations: Record<string, unknown>[] = [];
		await page.context().route('**/api/push/subscriptions', (route) => {
			registrations.push(route.request().postDataJSON() as Record<string, unknown>);
			return route.fulfill(
				options.failRegistrationOnce && registrations.length === 1
					? { status: 503, json: { success: false, message: '구독 등록 실패' } }
					: { json: { success: true, data: { id: 7 } } }
			);
		});
		await page.goto('/webhook');
		if (options.statusFails) {
			await expect(page.getByTestId('push-state-read-retry')).toBeVisible();
		} else {
			await expect(page.getByRole('switch', { name: '입법예고 알림 켜기' })).toBeVisible();
		}
		return registrations;
	}

	test('renews a provider-invalid subscription and transfers its previous identity', async ({
		page
	}) => {
		const registrations = await setupRecovery(page);
		await page.getByRole('switch', { name: '입법예고 알림 켜기' }).click();
		await expect(page.getByRole('switch', { name: '입법예고 알림 끄기' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		expect(registrations).toHaveLength(1);
		expect(registrations[0]).toMatchObject({
			endpoint: replacementEndpoint,
			previousSubscription: { endpoint: MOCK_PUSH_ENDPOINT, p256dh: 'old-key', auth: 'old-auth' }
		});
		expect(await page.evaluate(() => localStorage.getItem('stub-unsubscribes'))).toBe('1');
		expect(
			await page.evaluate(() => localStorage.getItem('lawcast-pending-push-replacement'))
		).toBeNull();
	});

	test('reuses a healthy subscription when only notice delivery was disabled', async ({ page }) => {
		const registrations = await setupRecovery(page, { requiresResubscription: false });
		await page.getByRole('switch', { name: '입법예고 알림 켜기' }).click();
		await expect(page.getByRole('switch', { name: '입법예고 알림 끄기' })).toBeVisible();
		expect(registrations[0]).toMatchObject({ endpoint: MOCK_PUSH_ENDPOINT });
		expect(registrations[0]).not.toHaveProperty('previousSubscription');
		expect(await page.evaluate(() => localStorage.getItem('stub-unsubscribes'))).toBeNull();
	});

	test('does not unsubscribe when subscription status is unavailable', async ({ page }) => {
		const registrations = await setupRecovery(page, { statusFails: true });
		await expect(page.getByRole('switch', { name: '입법예고 알림 켜기' })).toHaveCount(0);
		await page.getByTestId('push-state-read-retry').click();
		await expect(
			page.getByText('서버에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.').first()
		).toBeVisible();
		await expect(page.getByTestId('push-state-read-retry')).toBeEnabled();
		await expect(page.getByRole('switch', { name: '입법예고 알림 켜기' })).toHaveCount(0);
		expect(registrations).toHaveLength(0);
		expect(await page.evaluate(() => localStorage.getItem('stub-unsubscribes'))).toBeNull();
	});

	test('does not register or report success when browser unsubscription fails', async ({
		page
	}) => {
		const registrations = await setupRecovery(page, { unsubscribeFails: true });
		await page.getByRole('switch', { name: '입법예고 알림 켜기' }).click();
		await expect(
			page.getByText('만료된 브라우저 구독을 해지하지 못했습니다. 다시 시도해 주세요.').first()
		).toBeVisible();
		expect(registrations).toHaveLength(0);
		expect(await page.evaluate(() => localStorage.getItem('stub-subscribes'))).toBeNull();
	});

	test('retains recovery identity and the new subscription after closing and reopening the tab', async ({
		page
	}) => {
		const registrations = await setupRecovery(page, { failRegistrationOnce: true });
		await page.getByRole('switch', { name: '입법예고 알림 켜기' }).click();
		await expect(
			page.getByText('서버에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.').first()
		).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem('stub-subscription'))).toBe(
			replacementEndpoint
		);
		// The replacement has not been invalidated; retry the same registration.
		await page.context().route('**/api/push/subscriptions/notice-status*', (route) =>
			route.fulfill({
				json: { success: true, data: { enabled: false, requiresResubscription: false } }
			})
		);
		const context = page.context();
		await page.close();
		page = await context.newPage();
		await page.goto('/webhook');
		await page.getByRole('switch', { name: '입법예고 알림 켜기' }).click();
		await expect(page.getByRole('switch', { name: '입법예고 알림 끄기' })).toBeVisible();
		expect(registrations).toHaveLength(2);
		expect(registrations[1]).toMatchObject({
			endpoint: replacementEndpoint,
			previousSubscription: { endpoint: MOCK_PUSH_ENDPOINT, auth: 'old-auth' }
		});
		expect(await page.evaluate(() => localStorage.getItem('stub-unsubscribes'))).toBe('1');
		expect(await page.evaluate(() => localStorage.getItem('stub-subscribes'))).toBe('1');
	});
	test('does not destroy the old subscription when recovery storage is unavailable', async ({
		page
	}) => {
		await setupRecovery(page);
		await page.evaluate(() => {
			const original = Storage.prototype.setItem;
			Storage.prototype.setItem = function (key, value) {
				if (key === 'lawcast-pending-push-replacement')
					throw new Error('Recovery storage unavailable');
				return original.call(this, key, value);
			};
		});
		await page.getByTestId('notice-push-toggle').click();
		await expect(page.getByText('Recovery storage unavailable').first()).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem('stub-unsubscribes'))).toBeNull();
	});

	test('can enable an ordinary subscription when recovery storage cleanup is blocked', async ({
		page
	}) => {
		await setupRecovery(page, { requiresResubscription: false });
		await page.evaluate(() => {
			const original = Storage.prototype.removeItem;
			Storage.prototype.removeItem = function (key) {
				if (key === 'lawcast-pending-push-replacement')
					throw new Error('Recovery storage unavailable');
				return original.call(this, key);
			};
		});
		await page.getByTestId('notice-push-toggle').click();
		await expect(page.getByTestId('notice-push-toggle')).toHaveAttribute('aria-checked', 'true');
	});

	for (const theme of ['light', 'dark']) {
		for (const width of [320, 1280]) {
			test(`keeps recovery controls accessible at ${width}px in ${theme} mode`, async ({
				page
			}, testInfo) => {
				await page.setViewportSize({ width, height: 900 });
				await page
					.context()
					.addInitScript((value) => localStorage.setItem('lawcast-theme', value), theme);
				await setupRecovery(page);
				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				const toggle = page.getByTestId('notice-push-toggle');
				await toggle.focus();
				await expect(toggle).toBeFocused();
				await toggle.press('Space');
				await expect(toggle).toHaveAttribute('aria-checked', 'true');
				const result = await new AxeBuilder({ page })
					.include('[data-testid="web-push-consent"]')
					.analyze();
				expect(result.violations).toEqual([]);
				expect(
					await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
				).toBe(true);
				await page
					.getByTestId('web-push-consent')
					.screenshot({ path: testInfo.outputPath('push-recovery.png') });
			});
		}
	}
});
