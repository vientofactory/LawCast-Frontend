import { expect, test } from '@playwright/test';

test('preserves the thread draft, prevents duplicate submission and obtains a fresh token on retry', async ({
	context,
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => localStorage.setItem('lawcast-theme', 'dark'));
	let attempts = 0;
	let writes = 0;
	let release: () => void = () => {};
	const pending = new Promise<void>((resolve) => {
		release = resolve;
	});
	await context.route('https://www.google.com/recaptcha/api.js?*', (route) =>
		route.fulfill({
			contentType: 'application/javascript',
			body: `window.grecaptcha = { ready: cb => cb(), execute: () => window.mintToken() };`
		})
	);
	await page.exposeFunction('mintToken', async () => {
		attempts++;
		if (attempts === 1) {
			await pending;
			throw new Error('Verification unavailable');
		}
		return `fresh-${attempts}`;
	});
	await page.route('**/api/notices/2210001/discussions', async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		writes++;
		expect(route.request().postDataJSON().proof).toBe(`fresh-${attempts}`);
		await route.fulfill({
			status: 400,
			json: { success: false, message: '검증 토큰이 만료되었습니다. 다시 시도해주세요.' }
		});
	});
	await page.goto('/notices/2210001');
	await expect(async () => {
		await page.getByTestId('discussion-new-thread-button').click();
		await expect(page.getByTestId('discussion-new-thread-title')).toBeVisible({ timeout: 1000 });
	}).toPass();
	await page.getByTestId('discussion-new-thread-title').fill('보안 검증 토론');
	await page.getByTestId('discussion-new-thread-password').fill('password');
	await page.getByTestId('discussion-new-thread-content').fill('실패해도 유지할 의견입니다.');
	const submit = page.getByTestId('discussion-new-thread-submit');
	await submit.click();
	await expect(page.getByTestId('discussion-security-status')).toContainText('reCAPTCHA 보안 검증');
	await expect(submit).toBeDisabled();
	await expect(page.getByTestId('discussion-new-thread-title')).toBeDisabled();
	await expect.poll(() => attempts).toBe(1);
	await page
		.getByTestId('discussion-new-thread-modal')
		.locator('form')
		.evaluate((form) =>
			form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
		);
	expect(attempts).toBe(1);
	expect(writes).toBe(0);

	release();
	await expect(submit).toBeEnabled();
	await expect(page.locator('#thread-validation-error')).toBeVisible();
	await expect(page.getByTestId('discussion-new-thread-content')).toHaveValue(
		'실패해도 유지할 의견입니다.'
	);
	for (const count of [2, 3]) {
		await submit.click();
		await expect.poll(() => attempts).toBe(count);
		await expect(submit).toBeEnabled();
		await expect(page.locator('#thread-validation-error')).toBeVisible();
	}
	expect(writes).toBe(2);
});

for (const mode of [
	'success',
	'empty',
	'reject',
	'timeout',
	'script-error',
	'not-ready',
	'sync-throw'
]) {
	test(`handles reCAPTCHA ${mode} without falling back to unverified submission`, async ({
		page
	}) => {
		await page.route('https://www.google.com/recaptcha/api.js?*', async (route) => {
			if (mode === 'script-error') return route.abort();
			await route.fulfill({
				contentType: 'application/javascript',
				body: `window.recaptchaCalls = []; window.grecaptcha = {
			ready: cb => ${mode === 'not-ready' ? 'undefined' : 'cb()'},
			execute: ${mode === 'sync-throw' ? '' : 'async'} (key, {action}) => { window.recaptchaCalls.push({key, action}); ${mode === 'reject' || mode === 'sync-throw' ? "throw new Error('unavailable');" : mode === 'timeout' ? 'return new Promise(() => {});' : mode === 'empty' ? "return '';" : "return 'fresh-' + window.recaptchaCalls.length;"} }
		};`
			});
		});
		await page.goto('/');
		const result = await page.evaluate(async () => {
			// @ts-expect-error Vite serves this module only inside the browser fixture.
			const { executeRecaptcha } = await import('/src/lib/recaptcha.ts');
			try {
				const tokens = await Promise.all([
					executeRecaptcha('discussion-comment'),
					executeRecaptcha('webhook-registration')
				]);
				return {
					tokens,
					error: '',
					scripts: document.querySelectorAll('script[src*="recaptcha/api.js"]').length
				};
			} catch (error) {
				return { tokens: [], error: String(error), scripts: 0 };
			}
		});
		if (mode === 'success') {
			expect(result.tokens).toEqual(['fresh-1', 'fresh-2']);
			expect(result.scripts).toBe(1);
			expect(
				await page.evaluate(
					() => (window as unknown as { recaptchaCalls: unknown[] }).recaptchaCalls
				)
			).toEqual([
				{ key: '6LfIj0AuAAAAAG4qsFmYDAKSnJ_IgfCmDr89E9eL', action: 'discussion_comment' },
				{ key: '6LfIj0AuAAAAAG4qsFmYDAKSnJ_IgfCmDr89E9eL', action: 'webhook_registration' }
			]);
		} else {
			expect(result.tokens).toEqual([]);
			expect(result.error).toContain('보안 검증');
		}
	});
}

test('retries a failed script load instead of caching its rejection', async ({ page }) => {
	let loads = 0;
	await page.route('https://www.google.com/recaptcha/api.js?*', async (route) => {
		if (++loads === 1) return route.abort();
		await route.fulfill({
			contentType: 'application/javascript',
			body: `window.grecaptcha = {ready: cb => cb(), execute: async () => 'retry-token'};`
		});
	});
	await page.goto('/');
	const result = await page.evaluate(async () => {
		// @ts-expect-error Vite serves this module only inside the browser fixture.
		const { executeRecaptcha } = await import('/src/lib/recaptcha.ts');
		await executeRecaptcha('discussion-thread').catch(() => {});
		return executeRecaptcha('discussion-thread');
	});
	expect(result).toBe('retry-token');
	expect(loads).toBe(2);
});

test('ignores an obsolete script failure after a successful retry', async ({ page }) => {
	let loads = 0;
	await page.route('https://www.google.com/recaptcha/api.js?*', async (route) => {
		loads++;
		await route.fulfill({
			contentType: 'application/javascript',
			body: `window.grecaptcha = { ready: cb => cb(), execute: async () => 'token' };`
		});
	});
	await page.goto('/');
	await page.clock.install();
	const result = await page.evaluate(async () => {
		// @ts-expect-error Vite serves this module only inside the browser fixture.
		const { executeRecaptcha } = await import('/src/lib/recaptcha.ts');
		const originalAppend = document.head.append.bind(document.head);
		let firstScript: HTMLScriptElement | undefined;
		document.head.append = (...nodes: (Node | string)[]) => {
			const script = nodes[0];
			if (!firstScript && script instanceof HTMLScriptElement) {
				firstScript = script;
				(window as unknown as { lateFailure: () => void }).lateFailure = () =>
					script.dispatchEvent(new Event('error'));
				return;
			}
			originalAppend(...nodes);
		};
		const first = executeRecaptcha('discussion-thread').catch(() => 'timed-out');
		(window as unknown as { pendingFirst: Promise<string> }).pendingFirst = first;
		return !!firstScript;
	});
	expect(result).toBe(true);
	await page.clock.fastForward(15001);
	await expect
		.poll(() =>
			page.evaluate(() => (window as unknown as { pendingFirst: Promise<string> }).pendingFirst)
		)
		.toBe('timed-out');
	const tokens = await page.evaluate(async () => {
		// @ts-expect-error Vite serves this module only inside the browser fixture.
		const { executeRecaptcha } = await import('/src/lib/recaptcha.ts');
		const token = await executeRecaptcha('discussion-thread');
		const first = document.querySelector('script[src*="recaptcha/api.js"]');
		// Trigger the retired attempt's handler, not the successful retry's node.
		const lateFailure = (window as unknown as { lateFailure?: () => void }).lateFailure;
		lateFailure?.();
		return [token, await executeRecaptcha('discussion-comment'), !!first];
	});
	expect(tokens).toEqual(['token', 'token', true]);
	expect(loads).toBe(1);
});
