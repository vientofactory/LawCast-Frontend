<script module lang="ts">
	let navigationOwner: HTMLElement | undefined;
</script>

<script lang="ts">
	import { useMobileTools } from '#lib/utils/mobile-tools.svelte.ts';
	const tools = useMobileTools();
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import { onMount } from 'svelte';
	import { modalFocus } from '#lib/utils/modal-focus.ts';
	import { mobileMenuPanel, modalBackdrop } from '#lib/utils/modal-motion.ts';
	import { page } from '$app/state';
	import { theme } from '#lib/theme.ts';
	import UrgentNoticeBanner from '#lib/components/UrgentNoticeBanner.svelte';
	import BrandLogo from '#lib/components/BrandLogo.svelte';
	import ModalCloseButton from '#lib/components/ModalCloseButton.svelte';
	import { useUrgentNotice } from '#lib/utils/urgent-notice.svelte.ts';
	const urgentNoticeRead = useUrgentNotice();
	import {
		faFileLines,
		faHouse,
		faBars,
		faCodeCompare,
		faComments,
		faMoon,
		faSun,
		faBell,
		faChartBar
	} from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';

	type HeaderMenuItem = {
		href: string;
		label: string;
		icon: typeof faHouse;
	};

	const menuItems: HeaderMenuItem[] = [
		{ href: '/', label: '홈', icon: faHouse },
		{ href: '/notices', label: '입법예고', icon: faFileLines },
		{ href: '/notices/changes', label: '변경 내역', icon: faCodeCompare },
		{ href: '/discussions', label: '토론', icon: faComments },
		{ href: '/proposals', label: '발의 통계', icon: faChartBar },
		{ href: '/webhook', label: '알림 설정', icon: faBell }
	];

	function isActive(href: string): boolean {
		const currentPath = page.url.pathname.replace(/\/+$/, '') || '/';
		const isNoticeDiscussionPath = /^\/notices\/[^/]+\/discussions(?:\/|$)/.test(currentPath);
		if (href === '/') return currentPath === '/';
		if (href === '/notices/changes') {
			return currentPath === '/notices/changes' || currentPath.startsWith('/notices/changes/');
		}
		if (href === '/discussions') {
			return (
				isNoticeDiscussionPath ||
				currentPath === '/discussions' ||
				currentPath.startsWith('/discussions/')
			);
		}
		if (href === '/notices') {
			return (
				currentPath === '/notices' ||
				(currentPath.startsWith('/notices/') &&
					!isNoticeDiscussionPath &&
					currentPath !== '/notices/changes' &&
					!currentPath.startsWith('/notices/changes/'))
			);
		}
		return currentPath === href || currentPath.startsWith(`${href}/`);
	}

	let mobileMenuOpen = $state(false);
	let headerScrolled = $state(false);
	let headerCompact = $state(false);
	let menuButton = $state<HTMLButtonElement>();
	let menuInvoker = $state<HTMLButtonElement>();

	onMount(() => {
		const updateHeaderScrollState = () => {
			headerScrolled = window.scrollY > 10;
			// Keep the thresholds farther apart than the header height change to avoid scroll anchoring loops.
			if (window.scrollY > 160) headerCompact = true;
			else if (window.scrollY < 48) headerCompact = false;
		};

		updateHeaderScrollState();
		window.addEventListener('scroll', updateHeaderScrollState, { passive: true });
		const resize = new ResizeObserver(() => {
			const desktop = menuButton?.parentElement?.querySelector('.lc-desktop-navigation');
			if (mobileMenuOpen && desktop && getComputedStyle(desktop).display !== 'none')
				closeMobileMenu();
		});
		if (menuButton?.parentElement) resize.observe(menuButton.parentElement);

		return () => {
			window.removeEventListener('scroll', updateHeaderScrollState);
			resize.disconnect();
		};
	});

	function toggleMobileMenu(event: MouseEvent) {
		menuInvoker = event.currentTarget as HTMLButtonElement;
		mobileMenuOpen = !mobileMenuOpen;
	}
	function revisitNotices(event: MouseEvent, href: string) {
		if (
			href !== '/notices' ||
			page.url.pathname !== href ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		const form = document.getElementById('archive-filter-form');
		if (!form) return;
		event.preventDefault();
		form.scrollIntoView({ block: 'start', behavior: 'instant' });
	}
	function closeMobileMenu() {
		mobileMenuOpen = false;
	}

	let isDarkTheme = $derived($theme === 'dark');

	// Layout load exposes ONE urgent notice on every route (GET
	// /api/announcements/top?urgent=true — first `긴급` row in display order),
	// null when no urgent notice exists. The full list stays off global SSR.
	const urgentNotice = $derived(urgentNoticeRead?.data?.item ?? null);

	function trapFocus(node: HTMLElement) {
		const focus = modalFocus(node, {
			returnFocus: menuInvoker ?? menuButton,
			onClose: closeMobileMenu
		});
		const escape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeMobileMenu();
			}
		};
		node.addEventListener('keydown', escape);
		return {
			destroy() {
				node.removeEventListener('keydown', escape);
				focus.destroy();
			}
		};
	}

	function navigationPressFeedback(node: HTMLElement) {
		let pressed: HTMLElement | undefined;
		const clear = () => {
			pressed?.removeAttribute('data-pressed');
			pressed = undefined;
		};
		const start = (event: PointerEvent) => {
			clear();
			if (!event.isPrimary || event.button !== 0) return;
			const control =
				event.target instanceof Element ? event.target.closest<HTMLElement>('a,button') : null;
			if (
				!control ||
				control.parentElement !== node ||
				control.matches(':disabled,[aria-disabled="true"]')
			)
				return;
			pressed = control;
			control.dataset.pressed = 'true';
		};
		const move = (event: PointerEvent) => {
			if (!pressed) return;
			const box = pressed.getBoundingClientRect();
			if (
				event.clientX < box.left ||
				event.clientX > box.right ||
				event.clientY < box.top ||
				event.clientY > box.bottom
			)
				clear();
		};
		// Native touch can defer :active until release; preserve native navigation and gestures.
		node.addEventListener('pointerdown', start);
		node.addEventListener('pointermove', move);
		node.addEventListener('pointerleave', clear);
		node.addEventListener('dragstart', clear);
		window.addEventListener('pointerup', clear, true);
		window.addEventListener('pointercancel', clear, true);
		window.addEventListener('blur', clear);
		return {
			destroy() {
				clear();
				node.removeEventListener('pointerdown', start);
				node.removeEventListener('pointermove', move);
				node.removeEventListener('pointerleave', clear);
				node.removeEventListener('dragstart', clear);
				window.removeEventListener('pointerup', clear, true);
				window.removeEventListener('pointercancel', clear, true);
				window.removeEventListener('blur', clear);
			}
		};
	}

	function reserveAppNavigation(node: HTMLElement) {
		const root = document.documentElement;
		navigationOwner = node;
		const update = () => {
			if (navigationOwner !== node) return;
			const rect = node.getBoundingClientRect();
			// Reserve the floating surface and its bottom gap, not only the painted bar.
			const height = `${rect.height > 0 ? Math.max(0, window.innerHeight - rect.top) : 0}px`;
			if (root.style.getPropertyValue('--lc-app-nav-height') !== height)
				root.style.setProperty('--lc-app-nav-height', height);
		};
		const observer = new ResizeObserver(update);
		observer.observe(node);
		window.addEventListener('resize', update);
		update();
		return {
			destroy() {
				observer.disconnect();
				window.removeEventListener('resize', update);
				// An outgoing route must not clear the incoming header's reservation.
				if (navigationOwner === node) {
					navigationOwner = undefined;
					root.style.removeProperty('--lc-app-nav-height');
				}
			}
		};
	}
</script>

<header
	class:lc-header-compact={headerCompact}
	data-compact={headerCompact}
	class={`lc-header-shell border-b ${headerScrolled ? 'is-scrolled' : 'is-at-top'}`}
	data-testid="site-header"
>
	<div
		class="lc-header-container"
		data-loading-region
		aria-busy={Boolean(urgentNoticeRead?.loading)}
		data-testid="urgent-notice-loading"
	>
		<div class="lc-header-row">
			<a
				href="/"
				data-testid="site-brand"
				class="text-decoration-none group flex items-center gap-4 transition-none"
			>
				<div class="lc-brand-heading" data-testid="brand-heading">
					<BrandLogo animate />
					<div class="lc-header-caption" aria-hidden={headerCompact}>
						<p
							class="lc-brand-tagline text-sm font-medium text-[var(--lc-text-secondary)]"
							data-testid="brand-tagline"
						>
							국회 입법예고 스냅샷 아카이브
						</p>
					</div>
				</div>
			</a>

			<div class="lc-header-theme items-center">
				<button
					data-testid="lib-components-header-button-145"
					type="button"
					onclick={() => theme.toggle()}
					class="lc-theme-switch inline-flex cursor-pointer items-center rounded-full transition-[background-color,color] duration-200"
					role="switch"
					aria-checked={isDarkTheme}
					aria-label={isDarkTheme ? '라이트 테마로 전환' : '다크 테마로 전환'}
					title={isDarkTheme ? '라이트 테마' : '다크 테마'}
				>
					<span class={`lc-theme-switch-track ${isDarkTheme ? 'is-dark' : ''}`} aria-hidden="true">
						<span class={`lc-theme-switch-thumb ${isDarkTheme ? 'is-dark' : ''}`}>
							{#if isDarkTheme}
								<FontAwesomeIcon icon={faMoon} class="h-3 w-3" />
							{:else}
								<FontAwesomeIcon icon={faSun} class="h-3 w-3" />
							{/if}
						</span>
					</span>
				</button>
			</div>

			<!-- Hamburger/close button -->
			<button
				data-testid="lib-components-header-button-167"
				bind:this={menuButton}
				class="lc-header-menu-toggle ml-auto inline-flex items-center justify-center rounded-md border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2 text-[var(--lc-text-secondary)] transition-[background-color,color] duration-200 hover:bg-[var(--lc-surface-hover)] hover:text-[var(--lc-text-primary)]"
				aria-label={mobileMenuOpen ? '메뉴 닫기' : '메뉴 열기'}
				onclick={toggleMobileMenu}
				aria-expanded={mobileMenuOpen}
				aria-controls="mobile-menu-panel"
			>
				<FontAwesomeIcon
					icon={faBars}
					class={`h-6 w-6 transition-transform duration-200 ${mobileMenuOpen ? 'rotate-90 opacity-60' : ''}`}
				/>
				<span class="sr-only">{mobileMenuOpen ? '메뉴 닫기' : '메뉴 열기'}</span>
			</button>

			<!-- Desktop menu -->
			<nav class="lc-desktop-navigation" aria-label="주요 메뉴" data-testid="primary-navigation">
				<ul class="flex flex-nowrap items-center justify-center gap-1 text-sm font-semibold">
					{#each menuItems as item (item.href)}
						<li>
							<a
								href={item.href}
								aria-current={isActive(item.href) ? 'page' : undefined}
								data-testid={`nav-link-${item.href === '/' ? 'home' : item.href.replace(/^\//, '').replace(/[/]+/g, '-')}`}
								data-nav-target={item.href}
								title={item.label}
								aria-label={item.label}
								class={`lc-nav-link group/menu inline-flex items-center gap-2 rounded-md px-2.5 py-2.5 whitespace-nowrap transition-[background-color,color] duration-200 lg:px-3 lg:py-3 ${
									isActive(item.href)
										? 'border border-[var(--lc-border-strong)] bg-[var(--lc-surface-accent)] text-[var(--lc-text-primary)]'
										: 'text-[var(--lc-text-secondary)] hover:bg-[var(--lc-surface-hover)] hover:text-[var(--lc-text-accent)]'
								}`}
								style="min-height:44px"
							>
								<span
									class="inline-flex shrink-0 items-center justify-center text-(--lc-text-accent)"
								>
									<FontAwesomeIcon icon={item.icon} class="h-3.5 w-3.5" />
								</span>
								<span class="lc-desktop-nav-label">{item.label}</span>
							</a>
						</li>
					{/each}
				</ul>
			</nav>
		</div>
	</div>
	<AsyncReadStatus
		pending={Boolean(urgentNoticeRead?.loading)}
		label="공지를 확인하는 중…"
		testId="urgent-notice-read-status"
		visuallyHidden
	/>
</header>

<nav
	class="lc-app-navigation"
	aria-label="앱 메뉴"
	data-testid="app-navigation"
	use:reserveAppNavigation
	use:navigationPressFeedback
>
	{#if tools?.enabled && tools.reader}
		{@render (tools.comparison ?? tools.reader)()}
		<button
			type="button"
			data-testid="reader-navigation"
			onclick={() => {
				if (tools) tools.enabled = false;
			}}>탐색</button
		>
	{:else}
		{#each menuItems.slice(1, 4) as item (item.href)}
			{#if item.href === '/notices/changes' && tools?.comparisonExit}
				<button
					type="button"
					data-testid="app-compare-clear"
					onclick={() => tools?.comparisonExit?.()}
				>
					<span>비교 해제</span>
				</button>
			{:else}
				<a
					href={item.href}
					onclick={(event) => revisitNotices(event, item.href)}
					title={item.href === '/notices' && page.url.pathname === item.href
						? '검색과 필터로 이동'
						: undefined}
					aria-current={isActive(item.href) ? 'page' : undefined}
					aria-label={item.label}
					data-testid={`app-nav-${item.href.replace(/[/]+/g, '-')}`}
				>
					<span>{item.label}</span>
				</a>
			{/if}
		{/each}
		<button
			type="button"
			onclick={toggleMobileMenu}
			aria-expanded={mobileMenuOpen}
			aria-controls="mobile-menu-panel"
			data-testid="app-nav-more"
		>
			<span>더보기</span>
		</button>
	{/if}
</nav>

{#if urgentNotice}
	<UrgentNoticeBanner notice={urgentNotice} />
{/if}

<!-- The existing menu becomes a bottom sheet on phones in either display mode. -->
{#if mobileMenuOpen}
	<div class="lc-mobile-menu-overlay fixed inset-0 z-1100 flex flex-col">
		<!-- Overlay -->
		<button
			data-testid="lib-components-header-button-224"
			type="button"
			class="lc-overlay-backdrop absolute inset-0"
			transition:modalBackdrop
			aria-label="메뉴 닫기"
			tabindex="-1"
			onclick={closeMobileMenu}
		></button>
		<!-- Menu panel -->
		<nav
			id="mobile-menu-panel"
			use:trapFocus
			class="lc-mobile-menu-panel relative z-10 w-full border-b border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] p-4 pt-6"
			aria-label="모바일 메뉴"
			data-testid="mobile-navigation"
			transition:mobileMenuPanel
		>
			<div class="mb-4 flex items-center justify-between">
				<ModalCloseButton label="메뉴 닫기" testId="mobile-menu-close" onclick={closeMobileMenu} />
				<button
					data-testid="lib-components-header-button-242"
					type="button"
					onclick={() => theme.toggle()}
					class="lc-theme-switch inline-flex cursor-pointer items-center rounded-full border p-1 transition-[background-color,color] duration-200"
					role="switch"
					aria-checked={isDarkTheme}
					aria-label={isDarkTheme ? '라이트 테마로 전환' : '다크 테마로 전환'}
				>
					<span class={`lc-theme-switch-track ${isDarkTheme ? 'is-dark' : ''}`} aria-hidden="true">
						<span class={`lc-theme-switch-thumb ${isDarkTheme ? 'is-dark' : ''}`}>
							{#if isDarkTheme}
								<FontAwesomeIcon icon={faMoon} class="h-3 w-3" />
							{:else}
								<FontAwesomeIcon icon={faSun} class="h-3 w-3" />
							{/if}
						</span>
					</span>
				</button>
			</div>
			<a
				href="/offline.html#saved"
				class="lc-link mb-3 inline-flex min-h-11 items-center"
				data-testid="mobile-saved-notices">저장한 법안 보기</a
			>
			<ul class="flex flex-col gap-2 text-base font-semibold">
				{#each menuItems as item (item.href)}
					<li>
						<a
							href={item.href}
							aria-current={isActive(item.href) ? 'page' : undefined}
							data-testid={`mobile-nav-link-${item.href === '/' ? 'home' : item.href.replace(/^\//, '').replace(/[/]+/g, '-')}`}
							data-nav-target={item.href}
							class={`lc-nav-link group/menu inline-flex items-center gap-2 rounded-xl px-3 py-3 transition-[background-color,color] duration-200 ${
								isActive(item.href)
									? 'border border-[var(--lc-border-strong)] bg-[var(--lc-surface-accent)] text-[var(--lc-text-primary)] '
									: 'text-[var(--lc-text-secondary)] hover:bg-[var(--lc-surface-hover)] hover:text-[var(--lc-text-accent)]'
							}`}
							style="min-height:48px"
							onclick={closeMobileMenu}
						>
							<span
								class="inline-flex shrink-0 items-center justify-center text-(--lc-text-accent)"
							>
								<FontAwesomeIcon icon={item.icon} class="h-3.5 w-3.5" />
							</span>
							<span>{item.label}</span>
						</a>
					</li>
				{/each}
			</ul>
			<button
				type="button"
				class="lc-button-neutral sticky bottom-0 mt-3 w-full border px-4 py-3"
				data-testid="mobile-menu-close-bottom"
				onclick={closeMobileMenu}>메뉴 닫기</button
			>
		</nav>
	</div>
{/if}

<style>
	.lc-mobile-menu-panel {
		border-radius: 0 0 0.5rem 0.5rem;
		max-height: var(--lc-viewport-height, 100dvh);
		overflow-y: auto;
		padding-bottom: max(1rem, env(safe-area-inset-bottom));
	}
	.lc-app-navigation {
		display: none;
	}
	@media (max-width: 767px) {
		:global(html[data-app-display]:not([data-keyboard-visible='true'])) .lc-app-navigation {
			display: flex;
		}
		.lc-mobile-menu-overlay {
			justify-content: flex-end;
		}
		.lc-mobile-menu-panel {
			border-radius: 0.5rem 0.5rem 0 0;
		}
		.lc-mobile-menu-panel :is(:global(button), a) {
			min-height: 48px;
		}
		.lc-mobile-menu-panel :global(button) {
			min-width: 48px;
		}
		.lc-header-menu-toggle {
			display: none;
		}
	}
	.lc-app-navigation {
		position: fixed;
		inset-inline-start: max(0.75rem, env(safe-area-inset-left));
		inset-inline-end: max(0.75rem, env(safe-area-inset-right));
		bottom: max(0.75rem, env(safe-area-inset-bottom));
		z-index: 1000;
		max-width: 36rem;
		margin-inline: auto;
		border: 1px solid var(--lc-border-soft);
		border-radius: 0.5rem;
		background: var(--lc-surface-elevated);
		padding: 0.125rem;
	}
	.lc-app-navigation > :global(:is(a, button)) {
		display: flex;
		flex: 1;
		min-width: 0;
		min-height: 48px;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		border: 0;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--lc-text-secondary);
		font-size: 0.875rem;
		font-weight: 500;
		text-align: center;
		cursor: pointer;
		transition: none;
	}
	.lc-app-navigation > :global(:is(a[aria-current='page'], button[aria-expanded='true'])) {
		color: var(--lc-text-accent);
		background: var(--lc-surface-accent);
		font-weight: 600;
	}

	.lc-app-navigation
		> :global(:is(a, button):focus-visible:active:not(:disabled):not([aria-disabled='true'])),
	.lc-app-navigation > :global(:is(a, button)[data-pressed='true']) {
		background: var(--lc-surface-hover);
	}

	@media (prefers-reduced-motion: no-preference) {
		.lc-app-navigation > :global(:is(a, button)) {
			transition: background-color 180ms ease-out;
		}
		.lc-app-navigation
			> :global(:is(a, button):focus-visible:active:not(:disabled):not([aria-disabled='true'])),
		.lc-app-navigation > :global(:is(a, button)[data-pressed='true']) {
			transition-duration: 60ms;
		}
	}

	a {
		text-decoration: none;
		color: inherit;
	}
	a:hover {
		color: inherit;
	}

	.lc-header-shell {
		position: sticky;
		top: 0;
		z-index: 1000;
		background: var(--lc-header-gradient);
		border-color: var(--lc-border-soft);
		backdrop-filter: none;
		-webkit-backdrop-filter: none;
		transition:
			background-color 180ms ease,
			border-color 180ms ease,
			box-shadow 200ms ease,
			backdrop-filter 200ms ease;
	}

	.lc-header-shell.is-at-top {
		box-shadow: none;
	}

	.lc-header-shell.is-scrolled {
		background: var(--lc-header-gradient);
		border-color: var(--lc-border-soft);
		box-shadow: none;
		backdrop-filter: none;
		-webkit-backdrop-filter: none;
	}

	/* Scroll density stays local to the shared header. */
	.lc-header-row {
		transition:
			min-height 220ms ease,
			padding-block 220ms ease,
			gap 220ms ease;
	}
	.lc-header-row [data-testid='site-brand'] :global(.lc-brand-logo) {
		transition: width 220ms ease;
	}
	.lc-header-caption {
		display: grid;
		grid-template-rows: 1fr;
		margin-top: 0.25rem;
		visibility: visible;
		transition:
			grid-template-rows 220ms ease,
			margin-top 220ms ease,
			visibility 0s;
	}
	.lc-header-caption > .lc-brand-tagline {
		transition: none;
		min-height: 0;
		overflow: hidden;
	}
	.lc-header-compact .lc-header-row {
		min-height: 4rem;
		padding-block: 0.5rem;
		gap: 0.75rem;
	}
	.lc-header-compact [data-testid='site-brand'] :global(.lc-brand-logo) {
		width: calc(2rem * 259 / 64);
	}
	.lc-header-compact .lc-header-caption {
		grid-template-rows: 0fr;
		margin-top: 0;
		visibility: hidden;
		transition:
			grid-template-rows 220ms ease,
			margin-top 220ms ease,
			visibility 0s 220ms;
	}
	@container lc-header (min-width: 60rem) {
		.lc-desktop-navigation .lc-nav-link {
			padding-block: 0.5rem;
		}
		.lc-desktop-navigation .lc-nav-link > span:first-child {
			width: 0.875rem;
			margin-inline-end: 0;
			overflow: hidden;
			opacity: 1;
			transition:
				width 220ms ease,
				margin-inline-end 220ms ease,
				opacity 180ms ease;
		}
		.lc-header-compact .lc-desktop-navigation .lc-nav-link > span:first-child {
			width: 0;
			margin-inline-end: -0.5rem;
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.lc-header-shell .lc-header-row,
		.lc-header-shell [data-testid='site-brand'] :global(.lc-brand-logo),
		.lc-header-shell .lc-header-caption,
		.lc-header-shell .lc-desktop-navigation .lc-nav-link > span:first-child {
			transition: none;
		}
	}
</style>
