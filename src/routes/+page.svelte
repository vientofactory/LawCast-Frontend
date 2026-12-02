<script lang="ts">
	import * as env from '$app/env/public';
	import Header from '#lib/components/Header.svelte';
	import RecentNotices from '#lib/components/RecentNotices.svelte';
	import HomeChangeExample from '#lib/components/HomeChangeExample.svelte';
	import RecentDiscussions from '#lib/components/RecentDiscussions.svelte';
	import SeoHead from '#lib/components/SeoHead.svelte';
	import { formatDate } from '#lib/utils/helpers.ts';
	import { useUrgentNotice } from '#lib/utils/urgent-notice.svelte.ts';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { faDiscord } from '@fortawesome/free-brands-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faBullhorn,
		faChevronDown,
		faDatabase,
		faMagnifyingGlass,
		faShieldHalved,
		faSpinner
	} from '@fortawesome/free-solid-svg-icons';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const urgentNoticeRead = useUrgentNotice();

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
	// Pinned notice read: at most one notice, served as a single item by the
	// home page loader (GET /api/announcements/top) — the full list never
	// reaches this route's SSR data.
	let pinnedNotice = $derived(data.pinnedNotice ?? null);
	// The Header uses the same read; retain the SSR chip until its matching banner is present.
	let pinnedNoticeAlreadyInBanner = $derived(
		!!pinnedNotice && urgentNoticeRead?.data?.item?.id === pinnedNotice.id
	);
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
		`국회 입법활동의 투명한 기록${
			archiveTotalCount > 0 ? ` | 전체 ${archiveTotalCount.toLocaleString('ko-KR')}건` : ''
		}`
	);
	let pageDescription = $derived(
		aiSummaryEnabled
			? '입법예고 전 법률안 선제 감지부터 원문 보존, 변경 기록, 실시간 알림까지. 국회 입법활동을 투명하게 살펴보고 AI 요약과 함께 확인하세요.'
			: '입법예고 전 법률안 선제 감지부터 원문 보존, 변경 기록, 실시간 알림까지. 국회 입법활동을 투명하게 살펴보고 수집된 원문을 확인하세요.'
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
			description:
				'법률안 선제 감지, 원문 보존, 변경 기록과 알림을 연결해 국회 입법활동을 투명하게 살펴보는 서비스',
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

<div class="lc-page-shell">
	<Header />

	<main id="main-content" class="lc-main" aria-labelledby="home-page-title" data-testid="home-main">
		<div class="lc-home-flow">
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
									국회 입법활동 기록 플랫폼
								</span>
								{#if pinnedNotice && !pinnedNoticeAlreadyInBanner}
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
									국회 입법활동,
									<span class="lc-home-heading-accent">투명한 기록으로 남기다</span>
								</h1>
								<p class="lc-text-secondary lc-home-description">
									LawCast는 입법예고 전 법률안부터 공개 이후의 변화까지 추적합니다. 바뀌거나
									사라지는 내용도 기록으로 남깁니다. 누구나 이 기록으로 입법의 과정을 확인할 수
									있습니다.
								</p>
								<a
									href="#home-features"
									class="lc-link inline-flex min-h-11 items-center gap-2 text-sm font-semibold"
									data-testid="home-features-link"
								>
									LawCast가 기록하는 방법 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
								</a>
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
									<h2 id="home-search-heading" class="lc-section-heading">관심 있는 법률안 찾기</h2>
									<p
										id="home-search-description"
										class="lc-text-secondary lc-home-search-description"
									>
										법률안 이름이나 본문 키워드로 검색하세요. 원문과 변경 이력{aiSummaryEnabled
											? ', AI 요약'
											: ''}을 함께 확인할 수 있습니다.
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
											class="lc-home-search-input lc-input lc-input-focus w-full rounded-2xl border px-4 py-4 text-sm transition-colors"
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

								<a
									href="/notices"
									class="lc-link inline-flex min-h-11 items-center gap-2 text-sm font-semibold"
									data-testid="home-browse-link"
								>
									전체 법률안 살펴보기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
								</a>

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
								<li class="lc-home-signal-card" data-testid="home-status-card-archive">
									<a
										href="/notices"
										class="block rounded-xl transition-none"
										data-testid="home-status-link-archive"
									>
										<div class="lc-home-signal-head">
											<span class="lc-home-signal-icon" aria-hidden="true">
												<FontAwesomeIcon icon={faDatabase} class="h-3.5 w-3.5" />
											</span>
											<span class="lc-home-signal-tag">보존한 입법예고</span>
										</div>
										<p class="lc-home-signal-value">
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

								<li class="lc-home-signal-card" data-testid="home-status-card-changes">
									<a
										href="/notices/changes"
										class="block rounded-xl transition-none"
										data-testid="home-status-link-changes"
									>
										<div class="lc-home-signal-head">
											<span class="lc-home-signal-icon" aria-hidden="true">
												<FontAwesomeIcon icon={faShieldHalved} class="h-3.5 w-3.5" />
											</span>
											<span class="lc-home-signal-tag">비교 가능한 변경</span>
										</div>
										<p class="lc-home-signal-value">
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
							</ul>
							<details class="lc-home-operational-info" data-testid="home-operational-info">
								<summary data-testid="home-operational-toggle">수집·검토 정보</summary>
								<dl>
									<div data-testid="home-status-card-sync">
										<dt>최근 동기화</dt>
										<dd>{lastUpdatedLabel}</dd>
									</div>
									{#if quickKeywordUpdatedLabel}<div>
											<dt>키워드 갱신</dt>
											<dd>{quickKeywordUpdatedLabel}</dd>
										</div>{/if}
									<div data-testid="home-status-card-review">
										<dt>검토 방식</dt>
										<dd>{aiReviewModeLabel}</dd>
									</div>
								</dl>
							</details>
						</section>
					</div>
					<nav
						aria-label="홈 섹션 바로가기"
						class="lc-home-section-navigation"
						data-testid="home-section-navigation"
					>
						<ul>
							<li><a href="#home-overview" data-testid="home-nav-home-overview">소개</a></li>
							<li>
								<a href="#home-quick-search" data-testid="home-nav-home-quick-search">빠른 검색</a>
							</li>
							<li><a href="#home-features" data-testid="home-features-nav">핵심 기능</a></li>
							<li>
								<a href="#recent-notices" data-testid="home-nav-recent-notices">최근 입법예고</a>
							</li>
							<li>
								<a href="#recent-discussions" data-testid="home-nav-recent-discussions">최근 토론</a
								>
							</li>
						</ul>
					</nav>

					<a href="#recent-notices" class="lc-home-scroll-cue" data-testid="home-scroll-cue">
						<span>최근 입법예고 보기</span>
						<FontAwesomeIcon icon={faChevronDown} class="h-4 w-4" />
					</a>
				</div>
			</section>

			<section
				id="home-features"
				tabindex="-1"
				class="lc-home-features"
				aria-labelledby="home-features-heading"
				data-testid="home-features"
			>
				<div class="lc-home-features-heading">
					<p class="lc-text-muted text-sm font-semibold">감지부터 기록, 알림까지</p>
					<h2 id="home-features-heading" class="lc-section-heading">
						찾아 기록하고 소식도 놓치지 않도록
					</h2>
					<p class="lc-text-secondary max-w-2xl text-sm leading-7">
						입법예고 전부터 공개 이후까지. LawCast는 세 가지 방식으로 입법활동을 기록하고 그 기록을
						알림으로 연결합니다.
					</p>
				</div>
				<ol class="lc-home-feature-grid">
					<li data-testid="home-feature-detection">
						<p class="lc-text-muted text-sm font-semibold">01 / 선제 감지</p>
						<h3 class="lc-text-primary text-lg font-semibold">입법예고가 시작되기 전부터</h3>
						<p class="lc-text-secondary text-sm leading-7">
							의안정보시스템에 공개된 법률안을 입법예고 등록 전부터 수집합니다. 입법예고 전인
							법률안도 함께 검색하고 공개 이후의 진행 상황을 이어서 확인하세요.
						</p>
						<a href="/notices" class="lc-link" data-testid="home-feature-detection-link"
							>법률안 살펴보기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" /></a
						>
					</li>
					<li data-testid="home-feature-history">
						<p class="lc-text-muted text-sm font-semibold">02 / 변경 기록</p>
						<h3 class="lc-text-primary text-lg font-semibold">달라진 내용도, 사라진 원문도</h3>
						<p class="lc-text-secondary text-sm leading-7">
							처음 수집한 원문과 이후 감지한 변경을 기록으로 보존합니다. 원문이 바뀌거나 삭제되어도
							수집된 기록을 확인하고 비교 가능한 변경은 전후 내용을 살펴보세요.
						</p>
						<a href="/notices/changes" class="lc-link" data-testid="home-feature-history-link"
							>변경 기록 확인하기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" /></a
						>
					</li>
					<li data-testid="home-feature-notification">
						<p class="lc-text-muted text-sm font-semibold">03 / 실시간 알림</p>
						<h3 class="lc-text-primary text-lg font-semibold">직접 찾아보지 않아도 알 수 있게</h3>
						<p class="lc-text-secondary text-sm leading-7">
							새 입법예고와 변경 소식을 디스코드 웹훅과 브라우저 푸시로 받아보세요. 알림을 설정하면
							LawCast가 감지한 소식을 원하는 방식으로 확인할 수 있습니다.
						</p>
						<a href="/webhook" class="lc-link" data-testid="home-feature-notification-link"
							>알림 설정하기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" /></a
						>
					</li>
				</ol>
				<p class="lc-text-secondary lc-home-principle text-sm leading-7">
					기록은 남기고 판단은 시민에게. 수집한 원문과 변경 이력을 직접 확인하세요.
				</p>
				<HomeChangeExample />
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

			<section
				class="lc-home-next-step"
				aria-labelledby="home-next-step-heading"
				data-testid="home-next-step"
			>
				<div>
					<p class="lc-text-muted mb-3 text-sm font-semibold">다음 변화도 놓치지 않도록</p>
					<h2 id="home-next-step-heading" class="lc-section-heading">
						매번 찾는 대신, 소식으로 받아보세요.
					</h2>
					<p class="lc-text-secondary mt-3 max-w-2xl text-sm leading-7">
						디스코드 웹훅과 브라우저 푸시로 새 입법예고와 변경 소식을 받아볼 수 있습니다. 원하는
						알림 방식을 설정하세요.
					</p>
				</div>
				<a
					href="/webhook"
					class="lc-button-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold"
					data-testid="home-next-step-link"
					>알림 설정하기 <FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" /></a
				>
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
								<p class="lc-text-muted text-sm font-semibold">함께 만드는 기록</p>
								<h2 id="home-discord-community-heading" class="lc-section-heading">
									입법의 변화를 함께 이야기해요
								</h2>
								<p class="lc-text-secondary max-w-2xl text-sm leading-7">
									입법예고의 변화와 서비스 개선 아이디어를 나누고, 운영 소식을 받아보세요.
								</p>
								{#if discordServerId}
									<div class="lc-home-community-widget" data-testid="discord-widget-region">
										{#if showDiscordWidget}
											<iframe
												title="Discord 커뮤니티 위젯"
												src={`https://discord.com/widget?id=${encodeURIComponent(discordServerId)}&theme=dark`}
												width={350}
												height={500}
												class="h-[500px] w-full border-0"
												data-testid="discord-widget"
												sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
											></iframe>
										{:else}
											<div class="space-y-3">
												<button
													type="button"
													class="lc-button-neutral cursor-pointer rounded-lg px-4 py-3 text-sm font-semibold"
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
								data-testid="home-discord-community-link"
								target="_blank"
								rel="noopener noreferrer"
								class="lc-button-neutral inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold sm:w-auto"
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
	.lc-home-flow > section > :global(.lc-section) {
		margin-block: 0;
		padding-top: 2rem;
		padding-bottom: 0;
	}
	.lc-home-principle {
		margin-top: 2rem;
	}
	.lc-home-operational-info {
		margin-top: 0.75rem;
		font-size: 0.875rem;
		color: var(--lc-text-secondary);
	}
	.lc-home-operational-info summary {
		min-height: 2.75rem;
		padding-block: 0.75rem;
		cursor: pointer;
	}
	.lc-home-operational-info dl {
		display: grid;
		gap: 1rem 2rem;
		margin-block: 1rem;
	}
	.lc-home-operational-info dt {
		color: var(--lc-text-muted);
	}
	.lc-home-operational-info dd {
		margin: 0.5rem 0 0;
	}
	@media (min-width: 640px) {
		.lc-home-operational-info dl {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	.lc-home-community-widget {
		max-width: 22rem;
		margin-top: 1rem;
	}

	.lc-home-flow {
		display: flex;
		flex-direction: column;
		gap: 4rem;
	}
	.lc-home-next-step {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1.5rem;
		padding-block: 2rem 0;
		border-top: 2px solid var(--lc-border-strong);
	}
	@media (min-width: 1024px) {
		.lc-home-flow {
			gap: 5rem;
		}
		.lc-home-next-step {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
		}
		.lc-home-next-step > a {
			flex-shrink: 0;
		}
	}

	.lc-home-features {
		padding-block: 2.5rem 0;
		scroll-margin-top: 7rem;
		border-top: 1px solid var(--lc-border-soft);
	}
	.lc-home-features-heading {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 2.5rem;
	}
	.lc-home-feature-grid {
		display: grid;
		gap: 2.5rem;
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.lc-home-feature-grid li {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1rem;
		min-width: 0;
		border-top: 1px solid var(--lc-border-soft);
		padding-top: 1.5rem;
	}
	.lc-home-features :is(h2, h3, p) {
		word-break: keep-all;
		overflow-wrap: anywhere;
	}
	.lc-home-features a {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-size: 0.875rem;
		font-weight: 600;
	}
	.lc-home-feature-grid a {
		margin-top: auto;
	}
	@media (min-width: 1024px) {
		.lc-home-feature-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 3.5rem;
		}
	}
</style>
