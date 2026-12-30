<script lang="ts">
	import { provideMobileTools } from '#lib/utils/mobile-tools.svelte.ts';
	provideMobileTools();
	import { onMount } from 'svelte';
	import { attachAppViewport } from '#lib/utils/app-viewport.ts';
	onMount(attachAppViewport);
	import '../app.css';
	import AppConnectionStatus from '#lib/components/AppConnectionStatus.svelte';
	import ServerOfflineState from '#lib/components/ServerOfflineState.svelte';
	import { isServerUnavailable } from '#lib/utils/request-failure.ts';
	import { refreshAll } from '$app/navigation';
	import { provideNotifications } from '#lib/utils/notifications.ts';
	import NotificationViewport from '#lib/components/NotificationViewport.svelte';
	import { provideUrgentNotice } from '#lib/utils/urgent-notice.svelte.ts';
	import '#lib/styles/layout.css';
	import PwaInstallPrompt from '#lib/components/PwaInstallPrompt.svelte';
	import CloudflareChallengeReload from '#lib/components/CloudflareChallengeReload.svelte';
	import CookieConsentBanner from '#lib/components/CookieConsentBanner.svelte';
	import Footer from '#lib/components/Footer.svelte';
	import SearchTimingDock from '#lib/components/SearchTimingDock.svelte';
	import type { SearchTiming } from '#lib/utils/search-timing.ts';
	import NProgress from 'nprogress';
	import { page } from '$app/state';
	import { navigating } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { GTM_CONTAINER_ID, pushGtmPageView } from '#lib/utils/gtm.ts';
	import { buildGtmHeadHtml } from '#lib/utils/gtm-bootstrap.ts';
	import { config } from '@fortawesome/fontawesome-svg-core';

	provideNotifications();
	provideUrgentNotice();

	config.autoAddCss = false;

	NProgress.configure({
		showSpinner: false,
		barSelector: '.bar',
		template:
			'<div role="region" aria-label="페이지 로딩 상태"><div class="bar" role="progressbar" aria-label="페이지 불러오는 중" data-testid="navigation-progress"><div class="peg"></div></div></div>'
	});

	$effect(() => {
		if (navigating.to) {
			NProgress.start();
		} else {
			NProgress.done();
		}
	});

	afterNavigate((navigation) => {
		if (navigation.shallow && navigation.type === 'goto') return;

		// SvelteKit owns normal, noScroll, hash and history scroll restoration.

		// Report initial and SPA page views only after analytics consent.
		if (!GTM_CONTAINER_ID) return;
		const path = navigation.to?.url.pathname
			? `${navigation.to.url.pathname}${navigation.to.url.search}`
			: window.location.pathname + window.location.search;
		pushGtmPageView(path);
	});

	let { children, data = { frontendVersion: 'unknown', backendVersion: 'unknown' } } = $props();
	const routePath = $derived(page.url.pathname);
	const routeId = $derived(
		routePath === '/' ? 'home' : routePath.replace(/^\//, '').replace(/[/]+/g, '-')
	);

	// Consent defaults and returning-visitor updates must precede GTM bootstrap.
	const isGtmEnabled = /^GTM-[A-Za-z0-9]+$/.test(GTM_CONTAINER_ID);

	const gtmHeadHtml = buildGtmHeadHtml(GTM_CONTAINER_ID);
	let serverFailure = $derived(
		page.status < 400 && page.data.loadError && isServerUnavailable(page.data.loadError)
			? page.data.loadError
			: null
	);
	let hideSiteChrome = $derived(
		Boolean(serverFailure) || (page.status >= 400 && page.error?.kind === 'network')
	);
	let retryingServer = $state(false);
	let searchTimingWidth = $state<number>();
	async function retryServer() {
		if (retryingServer) return;
		retryingServer = true;
		try {
			await refreshAll();
		} finally {
			retryingServer = false;
		}
	}
</script>

<svelte:head>
	<meta
		name="robots"
		content={serverFailure ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}
	/>
	{#if serverFailure}<title>서버 연결 안내 | LawCast</title>{/if}
	<meta property="og:site_name" content="LawCast" />
	<meta property="og:locale" content="ko_KR" />
	<meta name="twitter:card" content="summary_large_image" />
	{#if isGtmEnabled}
		<!-- The markup string is built only from the allowlist-validated
			container ID above plus static inline JS, so raw HTML injection is
			safe here. -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		{@html gtmHeadHtml}
	{/if}
</svelte:head>

<CloudflareChallengeReload {navigating} />

<!-- A noscript tracking iframe cannot read the visitor's stored consent. -->

<a
	data-testid="routes-layout-a-114"
	href="#main-content"
	class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[9999] focus:rounded-lg focus:bg-[var(--lc-surface-primary)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--lc-text-accent)] focus:ring-2 focus:ring-[var(--lc-border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
	>메인 콘텐츠로 건너뛰기</a
>

<div
	data-route-path={routePath}
	data-route-id={routeId}
	data-testid="app-route-container"
	style:--lc-search-timing-width={import.meta.env.DEV && searchTimingWidth !== undefined
		? `${searchTimingWidth}px`
		: undefined}
>
	{#if serverFailure}
		<main
			id="main-content"
			class="lc-main lc-main--form flex min-h-svh items-center"
			data-testid="server-offline-page"
		>
			<div class="w-full">
				<ServerOfflineState
					error={serverFailure}
					onRetry={retryServer}
					isRetrying={retryingServer}
					headingLevel={1}
				/>
			</div>
		</main>
	{:else}
		{@render children()}
	{/if}
</div>
<CookieConsentBanner>
	{#snippet footer(cookieSettings)}
		{#if !hideSiteChrome}
			<Footer
				frontendVersion={data.frontendVersion}
				backendVersion={data.backendVersion}
				{cookieSettings}
			/>
		{/if}
	{/snippet}
</CookieConsentBanner>

<PwaInstallPrompt />

<AppConnectionStatus />
<NotificationViewport />

{#if import.meta.env.DEV}
	<SearchTimingDock
		bind:width={searchTimingWidth}
		timing={page.data.searchTiming as SearchTiming | undefined}
		visible={/^\/notices(?:\/semantic-search)?\/?$/.test(routePath)}
	/>
{/if}
