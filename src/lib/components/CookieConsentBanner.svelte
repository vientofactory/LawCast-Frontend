<script lang="ts">
	import { tick, onDestroy, type Snippet } from 'svelte';
	let { footer }: { footer?: Snippet<[Snippet]> } = $props();
	import { floatingPrompt } from '#lib/utils/floating-prompt-motion.ts';
	import {
		getCookieConsent,
		setCookieConsent,
		initConsentMode,
		pushConsentUpdate,
		type CookieConsentStatus
	} from '#lib/utils/consent.ts';
	import { GTM_CONTAINER_ID, pushGtmPageView } from '#lib/utils/gtm.ts';

	// Measurement policy shown in the banner. Kept as a plain constant so
	// the linked document can be swapped without touching the markup.
	const ANALYTICS_POLICY_URL = 'https://marketingplatform.google.com/about/analytics/terms/kr/';

	// Null means undecided — the banner must be shown.
	let consent = $state<CookieConsentStatus | null>(null);
	let bannerVisible = $state(false);
	let bannerRendered = $state(false);
	let restoreBannerFocus = false;
	let openedFromSettings = false;
	// Rendered height of the banner container (card plus its bottom padding),
	// published as `--lc-consent-banner-height` for floating corner controls.
	let bannerHeight = $state(0);

	// When no valid container ID (`GTM-XXXXXXX`) is configured at build
	// time, analytics is disabled and none of the consent code below runs.
	const isAnalyticsEnabled = /^GTM-[A-Za-z0-9]+$/.test(GTM_CONTAINER_ID);

	$effect(() => {
		if (!isAnalyticsEnabled) return;
		consent = getCookieConsent();
		bannerVisible = consent === null;
		// Restore the stored choice without resetting Google consent defaults.
		initConsentMode();
	});

	// The banner owns the bottom-right corner while it is up. Publishing its
	// height lets fixed corner controls (the semantic engine status pill) move
	// above it instead of hiding behind a z-index they cannot win against.
	$effect(() => {
		const height = isAnalyticsEnabled && (bannerVisible || bannerRendered) ? bannerHeight : 0;
		document.documentElement.style.setProperty('--lc-consent-banner-height', `${height}px`);
	});

	function choose(status: CookieConsentStatus): void {
		if (!bannerVisible) return;
		const previousConsent = getCookieConsent();
		if (!setCookieConsent(status)) return;
		consent = status;
		restoreBannerFocus =
			openedFromSettings ||
			(document.activeElement instanceof HTMLElement &&
				!!document.activeElement.closest('[data-testid="cookie-consent-banner"]'));
		bannerVisible = false;
		pushConsentUpdate(status);
		if (status === 'accepted' && previousConsent !== 'accepted') {
			// Report this page once when consent is newly granted.
			pushGtmPageView(window.location.pathname + window.location.search);
		}
	}

	function retainBanner(_node: HTMLElement) {
		bannerRendered = true;
		return {
			destroy() {
				bannerRendered = false;
				void tick().then(() => {
					if (
						restoreBannerFocus &&
						(document.activeElement === document.body ||
							document.activeElement?.closest('[data-testid="cookie-consent-banner"]'))
					) {
						const settings = openedFromSettings
							? document.querySelector<HTMLElement>('[data-testid="cookie-settings-button"]')
							: null;
						const target = settings ?? document.getElementById('main-content');
						if (target) {
							if (target.id === 'main-content' && !target.hasAttribute('tabindex')) {
								target.setAttribute('tabindex', '-1');
								target.addEventListener('blur', () => target.removeAttribute('tabindex'), {
									once: true
								});
							}
							target.focus({ preventScroll: true });
						}
					}
					restoreBannerFocus = false;
					openedFromSettings = false;
				});
			}
		};
	}
	onDestroy(() => {
		if (typeof document !== 'undefined')
			document.documentElement.style.removeProperty('--lc-consent-banner-height');
	});

	function reopen(): void {
		openedFromSettings = true;
		bannerVisible = true;
		void tick().then(() => {
			document
				.querySelector<HTMLElement>('[data-testid="cookie-consent-decline"]')
				?.focus({ preventScroll: true });
		});
	}
</script>

{#snippet settingsLink()}
	{#if isAnalyticsEnabled}
		<button
			type="button"
			data-testid="cookie-settings-button"
			class="lc-link inline-flex min-h-12 items-center text-sm disabled:cursor-not-allowed disabled:opacity-60"
			aria-label="쿠키 설정 열기"
			aria-expanded={bannerVisible}
			aria-controls={bannerVisible || bannerRendered ? 'cookie-consent-banner' : undefined}
			disabled={bannerVisible || bannerRendered}
			onclick={reopen}>쿠키 설정</button
		>
	{/if}
{/snippet}

{@render footer?.(settingsLink)}

{#if isAnalyticsEnabled && bannerVisible}
	<div
		bind:clientHeight={bannerHeight}
		use:retainBanner
		transition:floatingPrompt
		inert={!bannerVisible}
		id="cookie-consent-banner"
		data-testid="cookie-consent-banner"
		role="region"
		aria-live="polite"
		aria-label="쿠키 사용 동의"
		class="lc-cookie-consent pointer-events-none fixed inset-x-0 bottom-0 z-[9990] flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-6 sm:pb-6"
	>
		<div
			class="lc-cookie-consent-card pointer-events-auto max-h-[calc(var(--lc-viewport-height,100dvh)-var(--lc-app-nav-height,0px)-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--lc-border-soft)] bg-[var(--lc-surface-elevated)] p-4 sm:max-w-md sm:p-5"
		>
			<p class="lc-text-secondary text-sm leading-relaxed">
				LawCast는 서비스 개선을 위해 익명으로 방문 기록을 수집합니다. 동의하시면 방문한 페이지 등의
				기록이 수집됩니다. 자세한 내용은
				<a
					href={ANALYTICS_POLICY_URL}
					target="_blank"
					rel="noopener noreferrer"
					data-testid="cookie-policy-link"
					class="lc-link underline"
				>
					수집 정책
				</a>에서 확인할 수 있습니다.
			</p>
			<div class="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:flex sm:justify-end">
				<button
					type="button"
					data-testid="cookie-consent-decline"
					disabled={!bannerVisible}
					class="min-h-[44px] flex-1 cursor-pointer rounded-lg border border-[var(--lc-border-soft)] px-4 py-2 text-sm font-semibold text-[var(--lc-text-secondary)] transition-all duration-200 hover:bg-[var(--lc-surface-hover)] sm:flex-none sm:px-5"
					onclick={() => choose('declined')}
				>
					거부
				</button>
				<button
					type="button"
					data-testid="cookie-consent-accept"
					disabled={!bannerVisible}
					class="lc-button-primary min-h-[44px] flex-1 cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 sm:flex-none sm:px-5"
					onclick={() => choose('accepted')}
				>
					동의
				</button>
			</div>
		</div>
	</div>
{/if}
