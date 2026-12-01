<script lang="ts">
	import * as env from '$app/env/public';
	import Header from '#lib/components/Header.svelte';
	import RecentNotices from '#lib/components/RecentNotices.svelte';
	import RecentDiscussions from '#lib/components/RecentDiscussions.svelte';
	import SeoHead from '#lib/components/SeoHead.svelte';
	import { formatDate } from '#lib/utils/helpers.ts';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { faDiscord } from '@fortawesome/free-brands-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faBullhorn,
		faChevronDown,
		faClock,
		faDatabase,
		faMagnifyingGlass,
		faRobot,
		faShieldHalved,
		faSpinner
	} from '@fortawesome/free-solid-svg-icons';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	function fitHomeViewport(shell: HTMLElement) {
		const hero = shell.querySelector<HTMLElement>('#home-overview')!;
		const updateOffset = () => {
			// Include the header, optional urgent banner, and main padding without scroll offsets.
			const offset = hero.getBoundingClientRect().top - shell.getBoundingClientRect().top;
			shell.style.setProperty('--lc-home-overview-offset', `${offset}px`);
		};
		const observer = new ResizeObserver(updateOffset);
		observer.observe(shell);
		observer.observe(shell.querySelector('header')!);
		updateOffset();
		return { destroy: () => observer.disconnect() };
	}

	let currentUrl = $state(page.url);
	let isQuickSearchLoading = $state(false);
	let showDiscordWidget = $state(false);

	beforeNavigate(({ to }) => {
		isQuickSearchLoading = !!to?.url && to.url.pathname.replace(/\/+$/, '') === '/notices';
	});

	afterNavigate(() => {
		currentUrl = new URL(page.url.href);
		isQuickSearchLoading = false;
	});

	let recentNotices = $derived(data.recentNotices);
	let stats = $derived(data.stats);
	let quickKeywords = $derived(data.quickKeywords);
	// Pinned notice chip: exactly one notice, served as a single item by the
	// home page loader (GET /api/announcements/top) — the full list never
	// reaches this route's SSR data.
	let pinnedNotice = $derived(data.pinnedNotice ?? null);
	let archiveTotalCount = $derived(stats?.archive?.count ?? 0);
	let archiveCountLabel = $derived(
		archiveTotalCount > 0 ? `${archiveTotalCount.toLocaleString('ko-KR')}건` : '기록 수집 중'
	);
	let aiSummaryEnabled = $derived(
		(stats as { aiSummaryEnabled?: boolean } | undefined)?.aiSummaryEnabled !== false
	);
	let comparableChangeTotal = $derived(
		(stats as { changeTracking?: { comparableEventTotal?: number } } | undefined)?.changeTracking
			?.comparableEventTotal ?? 0
	);
	let comparableChangeTotalLabel = $derived(`${comparableChangeTotal.toLocaleString('ko-KR')}건`);
	let aiReviewModeLabel = $derived(aiSummaryEnabled ? 'AI 요약 검토' : '원문 중심 검토');
	let pageTitle = $derived(
		`국회 입법예고 스냅샷 아카이브${
			archiveTotalCount > 0 ? ` | 전체 ${archiveTotalCount.toLocaleString('ko-KR')}건` : ''
		}`
	);
	let pageDescription = $derived(
		aiSummaryEnabled
			? '국회 입법예고의 최초 공개 상태를 스냅샷과 무결성 검증 기록으로 보존하고 AI 요약과 함께 빠르게 확인할 수 있습니다.'
			: '국회 입법예고의 최초 공개 상태를 스냅샷과 무결성 검증 기록으로 보존하고 원문 정보와 함께 빠르게 확인할 수 있습니다.'
	);
	let lastUpdatedLabel = $derived(
		stats?.cache?.lastUpdated ? formatDate(stats.cache.lastUpdated) : '업데이트 대기 중'
	);
	const fallbackHeroSearchSuggestions = ['중대재해', '개인정보', 'AI', '플랫폼', '근로기준'];
	let dynamicHeroSearchSuggestions = $derived(
		quickKeywords?.items
			?.map((item) => item.keyword)
			.filter(Boolean)
			.slice(0, 8) ?? []
	);
	let heroSearchSuggestions = $derived(
		dynamicHeroSearchSuggestions.length > 0
			? dynamicHeroSearchSuggestions
			: fallbackHeroSearchSuggestions
	);
	let quickKeywordUpdatedLabel = $derived(
		quickKeywords?.updatedAt ? formatDate(quickKeywords.updatedAt) : null
	);

	const discordCommunityUrl = env.PUBLIC_DISCORD_SERVER_URL?.trim() ?? null;
	const discordServerId = env.PUBLIC_DISCORD_SERVER_ID?.trim() ?? null;

	function buildQuickSearchHref(keyword: string): string {
		// `제안이유(원문)` matching is part of the default keyword search, so the quick
		// search needs no extra flags.
		const params = new URLSearchParams({ search: keyword });
		return `/notices?${params.toString()}`;
	}

	function safeJsonLd(data: object): string {
		return JSON.stringify(data)
			.replace(/</g, '\\u003c')
			.replace(/>/g, '\\u003e')
			.replace(/&/g, '\\u0026');
	}

	let pageUrl = $derived(currentUrl.origin + '/');
	let websiteJsonLd = $derived(
		safeJsonLd({
			'@context': 'https://schema.org',
			'@type': 'WebSite',
			name: 'LawCast',
			url: pageUrl,
			description: '국회 입법예고 스냅샷 무결성 검증 아카이브 서비스',
			inLanguage: 'ko',
			potentialAction: {
				'@type': 'SearchAction',
				target: {
					'@type': 'EntryPoint',
					urlTemplate: `${currentUrl.origin}/notices?search={search_term_string}`
				},
				'query-input': 'required name=search_term_string'
			}
		})
	);
</script>

<SeoHead
	title={pageTitle}
	description={pageDescription}
	url={pageUrl}
	keywords="LawCast, 입법예고, 국회 입법예고 알림, 국회 법률안, 법안 알림, 스냅샷 무결성 검증, 최초 상태 보존, 입법예고 아카이브, 법안 검색, 국회 의안 검색, 법률안 원문, 입법예고 변경 이력"
/>

<svelte:head>
	<link rel="describedby" href="/llms.txt" />
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<script type="application/ld+json">${websiteJsonLd}<` + `/script>`}
</svelte:head>

<div class="lc-page-shell" use:fitHomeViewport>
	<Header />

	<main id="main-content" class="lc-main" aria-labelledby="home-page-title" data-testid="home-main">
		<div class="flex flex-col gap-8">
			<section
				id="home-overview"
				class="lc-home-hero"
				aria-labelledby="home-page-title"
				data-testid="home-hero"
			>
				<div class="lc-home-hero-content">
					<div class="lc-home-hero-body" data-testid="home-hero-body">
						<div class="lc-home-introduction">
							<div class="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
								<span class="lc-home-kicker inline-flex rounded-md px-3 py-1 text-xs font-semibold">
									입법예고 기록 보관소
								</span>
								{#if pinnedNotice}
									<a
										href={`/announcements/${encodeURIComponent(pinnedNotice.id)}`}
										class="lc-home-notice-chip inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
										title={pinnedNotice.title}
										data-testid="pinned-notice-chip"
									>
										<FontAwesomeIcon icon={faBullhorn} class="h-3 w-3 shrink-0" />
										<span class="truncate">{pinnedNotice.title}</span>
									</a>
								{/if}
							</div>
							<div class="space-y-3">
								<h1
									id="home-page-title"
									class="lc-text-primary text-2xl leading-tight font-bold tracking-tight sm:text-4xl"
								>
									국회 입법예고
									<span class="lc-home-heading-accent">증거 수집 플랫폼</span>
								</h1>
								<p class="lc-text-secondary lc-home-description">
									LawCast는 입법예고 원문을 처음 수집한 모습 그대로 저장합니다. 나중에 내용이
									바뀌거나 사라져도 이전 기록과 비교해 확인할 수 있도록 남겨 둡니다.
								</p>
							</div>
						</div>

						<section
							id="home-quick-search"
							class="lc-home-search-shell"
							aria-labelledby="home-search-heading"
							data-testid="home-search-region"
						>
							<div class="flex flex-col gap-4">
								<div class="space-y-2">
									<h2 id="home-search-heading" class="sr-only">법률안 빠른 검색</h2>
									<p
										id="home-search-description"
										class="lc-text-secondary lc-home-search-description"
									>
										법률안 이름, 소관위원회, 본문 키워드를 한 번에 검색하고 결과 페이지에서 원문,
										저장된 기록, 변경 확인 정보{aiSummaryEnabled ? ', AI 요약' : ''}까지 이어서 볼
										수 있습니다.
									</p>
								</div>

								<form
									method="GET"
									action="/notices"
									class="lc-home-search-form"
									class:pointer-events-none={isQuickSearchLoading}
									class:opacity-80={isQuickSearchLoading}
									aria-busy={isQuickSearchLoading}
									aria-describedby="home-search-description"
									data-testid="home-search-form"
								>
									<label for="quick-search" class="sr-only">법률안 검색</label>
									<div class="lc-search-row">
										<input
											id="quick-search"
											type="text"
											name="search"
											placeholder="예: 중대재해, 개인정보, 플랫폼, 조세특례"
											disabled={isQuickSearchLoading}
											required
											data-testid="home-search-input"
											class="lc-home-search-input lc-input lc-input-focus w-full rounded-2xl border px-4 py-4 text-sm outline-hidden transition-colors"
										/>
										<button
											type="submit"
											aria-label="통합 검색"
											title="검색"
											disabled={isQuickSearchLoading}
											data-testid="home-search-submit"
											class="lc-home-search-submit lc-button-primary inline-flex shrink-0 cursor-pointer items-center justify-center rounded-2xl px-5 py-4 text-sm font-semibold whitespace-nowrap"
										>
											<span class="lc-home-search-submit-inner">
												<span
													class="lc-home-search-submit-label"
													class:opacity-0={isQuickSearchLoading}
													aria-hidden={isQuickSearchLoading}
												>
													<FontAwesomeIcon icon={faMagnifyingGlass} class="mr-2 h-4 w-4" />
													통합 검색
												</span>
												<span
													class="lc-home-search-submit-spinner"
													class:opacity-0={!isQuickSearchLoading}
													aria-hidden={!isQuickSearchLoading}
												>
													<FontAwesomeIcon icon={faSpinner} class="h-4 w-4 animate-spin" />
												</span>
											</span>
										</button>
									</div>
								</form>

								<section class="lc-home-keywords" aria-labelledby="home-quick-keywords-heading">
									<div class="lc-home-keywords-heading">
										<h3 id="home-quick-keywords-heading" class="lc-text-muted text-xs font-medium">
											빠른 키워드
										</h3>
										{#if quickKeywords?.sourceNoticeCount}
											<p class="lc-text-muted lc-home-keywords-meta">
												최근 {quickKeywords.sourceNoticeCount.toLocaleString('ko-KR')}건 기준
												{#if quickKeywordUpdatedLabel}
													· {quickKeywordUpdatedLabel} 갱신
												{/if}
											</p>
										{/if}
									</div>
									<div class="flex flex-wrap gap-2" data-testid="home-quick-keywords">
										{#each heroSearchSuggestions as suggestion (suggestion)}
											<a
												href={buildQuickSearchHref(suggestion)}
												data-testid={`home-quick-keyword-${suggestion}`}
												class="lc-home-search-chip rounded-full px-3 py-2 text-sm font-medium"
											>
												{suggestion}
											</a>
										{/each}
									</div>
								</section>

								<div
									class="lc-home-search-loading-shell"
									class:is-active={isQuickSearchLoading}
									role="status"
									aria-live="polite"
								>
									<span class="sr-only">불러오는 중...</span>
									<div class="lc-loading-track h-1.5 w-full overflow-hidden rounded-full">
										<div class="lc-loading-fill lc-loading-slide h-full w-1/3 rounded-full"></div>
									</div>
								</div>
							</div>
						</section>
						<section aria-labelledby="home-status-heading" data-testid="home-status-region">
							<h2 id="home-status-heading" class="sr-only">플랫폼 핵심 상태</h2>
							<ul class="lc-home-signal-grid" aria-label="플랫폼 핵심 상태">
								<li
									class="lc-home-signal-card group relative overflow-hidden transition-transform duration-200 focus-within:-translate-y-0.5 focus-within:shadow-lg focus-within:ring-2 focus-within:ring-sky-400/60 hover:-translate-y-0.5 hover:shadow-lg hover:ring-2 hover:ring-sky-400/50"
									data-testid="home-status-card-archive"
								>
									<a
										href="/notices"
										class="block rounded-xl transition-none focus-visible:outline-hidden"
										data-testid="home-status-link-archive"
									>
										<div class="lc-home-signal-head">
											<span
												class="lc-home-signal-icon transition-transform duration-200 group-focus-within:scale-110 group-focus-within:-rotate-6 group-hover:scale-110 group-hover:-rotate-6"
												aria-hidden="true"
											>
												<FontAwesomeIcon icon={faDatabase} class="h-3.5 w-3.5" />
											</span>
											<span class="lc-home-signal-tag">Archive</span>
										</div>
										<p
											class="lc-home-signal-value transition-colors duration-200 group-focus-within:text-sky-700 group-hover:text-sky-700"
										>
											{archiveCountLabel}
										</p>
										<p class="lc-home-signal-desc">처음 공개된 내용을 차곡차곡 보관</p>
										<p
											class="lc-text-accent mt-1 inline-flex items-center gap-1 text-xs font-semibold"
										>
											입법예고 보기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
										</p>
									</a>
								</li>

								<li
									class="lc-home-signal-card group relative overflow-hidden transition-transform duration-200 focus-within:-translate-y-0.5 focus-within:shadow-lg focus-within:ring-2 focus-within:ring-sky-400/60 hover:-translate-y-0.5 hover:shadow-lg hover:ring-2 hover:ring-sky-400/50"
									data-testid="home-status-card-changes"
								>
									<a
										href="/notices/changes"
										class="block rounded-xl transition-none focus-visible:outline-hidden"
										data-testid="home-status-link-changes"
									>
										<div class="lc-home-signal-head">
											<span
												class="lc-home-signal-icon transition-transform duration-200 group-focus-within:scale-110 group-focus-within:-rotate-6 group-hover:scale-110 group-hover:-rotate-6"
												aria-hidden="true"
											>
												<FontAwesomeIcon icon={faShieldHalved} class="h-3.5 w-3.5" />
											</span>
											<span class="lc-home-signal-tag">Integrity</span>
										</div>
										<p
											class="lc-home-signal-value transition-colors duration-200 group-focus-within:text-sky-700 group-hover:text-sky-700"
										>
											{comparableChangeTotalLabel}
										</p>
										<p class="lc-home-signal-desc">비교 가능한 변경 추적 보기</p>
										<p
											class="lc-text-accent mt-1 inline-flex items-center gap-1 text-xs font-semibold"
										>
											변경 내역 보기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
										</p>
									</a>
								</li>

								<li class="lc-home-signal-card" data-testid="home-status-card-sync">
									<div class="lc-home-signal-head">
										<span class="lc-home-signal-icon" aria-hidden="true">
											<FontAwesomeIcon icon={faClock} class="h-3.5 w-3.5" />
										</span>
										<span class="lc-home-signal-tag">Sync</span>
									</div>
									<p class="lc-home-signal-value">{lastUpdatedLabel}</p>
									<p class="lc-home-signal-desc">최근에 새로 가져온 시각</p>
								</li>

								<li class="lc-home-signal-card" data-testid="home-status-card-review">
									<div class="lc-home-signal-head">
										<span class="lc-home-signal-icon" aria-hidden="true">
											<FontAwesomeIcon icon={faRobot} class="h-3.5 w-3.5" />
										</span>
										<span class="lc-home-signal-tag">Review</span>
									</div>
									<p class="lc-home-signal-value">{aiReviewModeLabel}</p>
									<p class="lc-home-signal-desc">검색 결과에서 원문과 요약을 함께 보기</p>
								</li>
							</ul>
						</section>
					</div>
					<nav
						aria-label="홈 섹션 바로가기"
						class="lc-home-section-navigation"
						data-testid="home-section-navigation"
					>
						<ul>
							<li><a href="#home-overview">소개</a></li>
							<li><a href="#home-quick-search">빠른 검색</a></li>
							<li><a href="#recent-notices">최근 입법예고</a></li>
							<li><a href="#recent-discussions">최근 토론</a></li>
						</ul>
					</nav>

					<a href="#recent-notices" class="lc-home-scroll-cue" data-testid="home-scroll-cue">
						<span>최근 입법예고 보기</span>
						<FontAwesomeIcon icon={faChevronDown} class="h-4 w-4" />
					</a>
				</div>
			</section>

			<!-- Recent Notices -->
			<section
				id="recent-notices"
				tabindex="-1"
				aria-labelledby="recent-notices-heading"
				data-testid="recent-notices-region"
				class="lc-defer-render"
			>
				<h2 id="recent-notices-heading" class="sr-only">최근 입법예고</h2>
				<RecentNotices notices={recentNotices} {stats} />
			</section>

			<!-- Recent Discussions -->
			<section
				id="recent-discussions"
				aria-labelledby="recent-discussions-heading"
				data-testid="recent-discussions-region"
				class="lc-defer-render"
			>
				<h2 id="recent-discussions-heading" class="sr-only">최근 토론</h2>
				<RecentDiscussions />
			</section>

			{#if discordCommunityUrl}
				<section
					id="home-discord-community"
					aria-labelledby="home-discord-community-heading"
					data-testid="home-discord-community"
					class="lc-defer-render"
				>
					<div class="lc-section">
						<div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
							<div class="space-y-3">
								<p class="lc-text-muted text-xs font-semibold tracking-[0.12em] uppercase">
									Community
								</p>
								<h2
									id="home-discord-community-heading"
									class="lc-text-primary text-2xl font-bold tracking-tight"
								>
									LawCast 디스코드 커뮤니티에 참여해 보세요
								</h2>
								<p class="lc-text-secondary max-w-2xl text-sm leading-7 sm:text-base">
									입법예고에서 달라진 내용을 함께 공유하고 기능 제안이나 개선 아이디어를 실시간으로
									남길 수 있습니다. 운영 공지와 서비스 업데이트도 가장 빠르게 받아보세요.
								</p>
								{#if discordServerId}
									<div
										class="flex h-[500px] w-full max-w-[350px] items-center justify-center"
										data-testid="discord-widget-region"
									>
										{#if showDiscordWidget}
											<iframe
												title="Discord 커뮤니티 위젯"
												src={`https://discord.com/widget?id=${encodeURIComponent(discordServerId)}&theme=dark`}
												width={350}
												height={500}
												class="h-full w-full border-0"
												data-testid="discord-widget"
												sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
											></iframe>
										{:else}
											<div class="space-y-3 text-center">
												<p class="lc-text-secondary text-sm">
													실시간 커뮤니티 정보를 보려면 위젯을 불러오세요.
												</p>
												<button
													type="button"
													class="lc-button-primary cursor-pointer rounded-lg px-4 py-3 text-sm font-semibold"
													data-testid="discord-widget-load"
													onclick={() => (showDiscordWidget = true)}>Discord 위젯 불러오기</button
												>
											</div>
										{/if}
									</div>
								{/if}
							</div>

							<a
								href={discordCommunityUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="lc-button-primary inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold sm:w-auto"
								aria-label="디스코드 참여하기 — LawCast 커뮤니티"
							>
								<FontAwesomeIcon icon={faDiscord} class="h-4 w-4" />
								디스코드 참여하기
							</a>
						</div>
					</div>
				</section>
			{/if}
		</div>
	</main>
</div>

<style>
	:global(.group:hover .transition-colors) {
		transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
	}
</style>
