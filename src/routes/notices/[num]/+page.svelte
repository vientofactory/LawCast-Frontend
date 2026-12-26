<script lang="ts">
	import { useMobileTools } from '#lib/utils/mobile-tools.svelte.ts';
	const mobileTools = useMobileTools();
	$effect(() => {
		if (!mobileTools) return;
		mobileTools.reader = readerTools;
		return () => {
			if (mobileTools.reader === readerTools) {
				mobileTools.reader = null;
				mobileTools.enabled = false;
			}
		};
	});
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import SaveNoticeButton from '#lib/components/SaveNoticeButton.svelte';
	import {
		legacyNoticeListReturn,
		noticeListPosition,
		restoreNoticeListPosition,
		type NoticeListPosition,
		resolveNoticeListReturn
	} from '#lib/utils/notice-list-return.ts';
	import { getNoticeConsultation } from '#lib/utils/notice-consultation.ts';
	import NoticeConsultationStatus from '#lib/components/NoticeConsultationStatus.svelte';
	import type { LoadErrorPayload } from '#lib/utils/request-failure.ts';
	import Alert from '#lib/components/Alert.svelte';
	import DisclosureIndicator from '#lib/components/DisclosureIndicator.svelte';
	import { disclosureMotion, syncDisclosure } from '#lib/utils/disclosure-motion.ts';
	import Header from '#lib/components/Header.svelte';
	import AIBriefingCard from '#lib/components/AIBriefingCard.svelte';
	import LoadFailureState from '#lib/components/LoadFailureState.svelte';
	import { openExternalLink } from '#lib/utils/helpers.ts';
	import { buildOpinionSubmissionUrlForContentId } from '#lib/utils/opinion-submission-url.util.ts';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { page, navigating } from '$app/state';
	import {
		comparisonExcerpts,
		officialSource,
		createViewTracker,
		textChunk,
		ToolError
	} from '#lib/webmcp/contracts.ts';
	import {
		createToolScope,
		hasPendingInteraction,
		registerTools
	} from '#lib/webmcp/runtime.client.ts';
	import SeoHead from '#lib/components/SeoHead.svelte';
	import { buildNoticeDescription } from '#lib/utils/notice-seo.ts';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { apiClient } from '#lib/api/client.ts';
	import {
		mergeRevisionHistory,
		revisionHistoryCursor,
		validateOlderRevisionPage,
		REVISION_HISTORY_PAGE_SIZE
	} from '#lib/utils/revision-history.ts';
	import NoticeChangeTimeline from '#lib/components/NoticeChangeTimeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faBell,
		faCheck,
		faClock,
		faComments,
		faDownload,
		faFingerprint,
		faExternalLink,
		faFileLines,
		faImage,
		faLock,
		faPaperPlane,
		faScaleBalanced,
		faShieldHalved,
		faShareNodes,
		faRotate,
		faTriangleExclamation,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import type { NoticeDetailPage, NoticeChangeTimelineResponse } from '#lib/types/api.ts';
	import { RetryCountdown } from '#lib/utils/retry-countdown.util.ts';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import {
		buildRevisionSnapshots,
		compareRevisionSnapshots
	} from '#lib/utils/revision-comparison.ts';
	import { formatDateTimeKST } from '#lib/utils/helpers.ts';
	import {
		buildNoticeDeadline,
		formatNoticeDeadlineSuffix,
		type NoticeDeadline
	} from '#lib/utils/notice-deadline.util.ts';
	import NoticeDiscussions from '#lib/components/discussions/NoticeDiscussions.svelte';
	import NoticeScreenshotModal from '#lib/components/NoticeScreenshotModal.svelte';

	let {
		data
	}: {
		data: {
			detail: NoticeDetailPage;
			loadError?: LoadErrorPayload;
		};
	} = $props();

	let detail = $derived(data.detail);
	let discussionTotal = $state<number | null>(null);
	let historyOwner = $state<number | null>(null);
	let historyItems = $state.raw<NoticeChangeTimelineResponse['items']>([]);
	let historyHasMore = $state(false);
	let historyBeforeHeight = $state<number | null>(null);
	let historyLoading = $state(false);
	let historyPageError = $state('');
	let historyReady = $state(false);
	let historyError = $state('');
	let historyInitialPromise: Promise<void> | null = null;
	let historyGeneration = 0;
	let historyController: AbortController | null = null;
	let changes = $derived({
		noticeNum: detail.notice.num,
		items: historyOwner === detail.notice.num ? historyItems : [],
		count: historyOwner === detail.notice.num ? historyItems.length : 0,
		hasMore: historyHasMore,
		nextBeforeHeight: historyBeforeHeight
	});

	$effect(() => {
		const noticeNum = detail.notice.num;
		untrack(() => {
			if (historyOwner === noticeNum) return;
			historyGeneration++;
			historyController?.abort();
			historyInitialPromise = null;
			historyOwner = noticeNum;
			historyItems = [];
			historyLoading = false;
			historyReady = false;
			historyError = '';
			historyPageError = '';
			historyHasMore = false;
			historyBeforeHeight = null;
		});
	});

	$effect(() => {
		if (
			isChangeTimelineOpen &&
			historyOwner === detail.notice.num &&
			!historyReady &&
			!historyError
		)
			untrack(() => void loadInitialHistory());
	});

	function loadInitialHistory(): Promise<void> {
		if (historyReady || historyOwner !== detail.notice.num) return Promise.resolve();
		if (historyInitialPromise) return historyInitialPromise;
		const noticeNum = detail.notice.num;
		const generation = historyGeneration;
		const controller = new AbortController();
		historyController = controller;
		historyLoading = true;
		historyError = '';
		const pending = (async () => {
			try {
				const initial = await apiClient.getNoticeChanges(noticeNum, { signal: controller.signal });
				if (generation !== historyGeneration || controller.signal.aborted) return;
				const cursor = validateOlderRevisionPage(initial, noticeNum, Infinity);
				historyItems = mergeRevisionHistory([], initial.items);
				historyHasMore = cursor.hasMore;
				historyBeforeHeight = cursor.nextBeforeHeight;
				historyReady = true;
			} catch {
				if (generation === historyGeneration && !controller.signal.aborted)
					historyError = '변경 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
			} finally {
				if (generation === historyGeneration) {
					historyLoading = false;
					historyInitialPromise = null;
				}
				if (historyController === controller) historyController = null;
			}
		})();
		historyInitialPromise = pending;
		return pending;
	}

	onDestroy(() => historyController?.abort());

	async function loadOlderHistory(): Promise<void> {
		if (
			historyLoading ||
			!historyHasMore ||
			historyBeforeHeight === null ||
			historyOwner !== detail.notice.num
		)
			return;
		const noticeNum = historyOwner;
		const beforeHeight = historyBeforeHeight;
		const generation = historyGeneration;
		const originalUrl = page.url.href;
		const focusedControl =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const controller = new AbortController();
		historyController = controller;
		historyLoading = true;
		historyPageError = '';
		try {
			const next = await apiClient.getNoticeChanges(noticeNum, {
				limit: REVISION_HISTORY_PAGE_SIZE,
				beforeHeight,
				signal: controller.signal
			});
			if (
				generation !== historyGeneration ||
				detail.notice.num !== noticeNum ||
				controller.signal.aborted
			)
				return;
			const cursor = validateOlderRevisionPage(next, noticeNum, beforeHeight);
			historyItems = mergeRevisionHistory(historyItems, next.items);
			historyHasMore = cursor.hasMore;
			historyBeforeHeight = cursor.nextBeforeHeight;
		} catch {
			if (
				generation === historyGeneration &&
				detail.notice.num === noticeNum &&
				!controller.signal.aborted
			) {
				historyPageError =
					'이전 기록을 불러오지 못했습니다. 기존 기록은 그대로 유지됩니다. 다시 시도해 주세요.';
			}
		} finally {
			if (generation === historyGeneration) {
				historyLoading = false;
				await tick();
				if (page.url.href === originalUrl && document.activeElement === document.body) {
					if (focusedControl?.isConnected) focusedControl.focus({ preventScroll: true });
					else if (focusedControl?.dataset.testid?.startsWith('revision-history-load-older')) {
						document
							.querySelector<HTMLElement>('[data-testid="revision-history-complete"]')
							?.focus({ preventScroll: true });
					}
				}
			}
			if (historyController === controller) historyController = null;
		}
	}
	let loadError = $derived(data.loadError);
	let aiSummaryEnabled = $derived(detail.aiSummaryEnabled !== false);

	let countdown = $state(0);
	let isRetrying = $state(false);
	const retry = new RetryCountdown(
		() => refreshAll(),
		(v) => {
			countdown = v;
		},
		(v) => {
			isRetrying = v;
		}
	);
	onDestroy(() => retry.destroy());

	$effect(() => retry.sync(loadError));

	// Must be $state: every URL-derived value below (compare selection, timeline
	// query flags, revision links, back link) recomputes only when this updates
	// after client-side navigation. A plain let stays stale forever in runes mode.
	let currentUrl = $state<URL>(new URL(page.url.href));
	let backLink = $state(legacyNoticeListReturn(new URL(page.url.href)));
	let backPosition = $state.raw<NoticeListPosition | null>(null);

	afterNavigate(({ shallow, type, from }) => {
		if (shallow && type === 'goto') return;

		currentUrl = new URL(page.url.href);
		backLink = resolveNoticeListReturn(currentUrl, {
			stored: page.state.noticeListReturnTo,
			restoreHistory: type === 'popstate',
			from: from?.url,
			referrer: document.referrer,
			previous: backLink
		});
		const storedPosition = page.state.noticeListReturnPosition;
		backPosition =
			from?.url.pathname === '/notices'
				? noticeListPosition(backLink, currentUrl)
				: storedPosition?.href === backLink
					? storedPosition
					: from?.url.pathname === currentUrl.pathname
						? backPosition
						: null;
		if (
			page.state.noticeListReturnTo !== backLink ||
			page.state.noticeListReturnPosition !== backPosition
		) {
			// SvelteKit owns history metadata; persist only this entry's return destination.
			void goto(currentUrl, {
				shallow: true,
				replace: true,
				persistState: true,
				state: {
					...page.state,
					noticeListReturnTo: backLink,
					noticeListReturnPosition: backPosition ?? undefined
				}
			});
		}
		const token = ++timelineScrollToken;
		// Comparison controls explicitly preserve the user's current reading position.
		if (!comparisonPending) void scrollToRequestedHistory(new URL(page.url.href), token);
	});

	async function returnToList(event: MouseEvent) {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		const position = backPosition ?? noticeListPosition(backLink, page.url);
		if (!position) return;
		event.preventDefault();
		await navigateToList(position);
	}

	async function navigateToList(position = backPosition ?? noticeListPosition(backLink, page.url)) {
		await goto(backLink, { reset: !position });
		if (position) await restoreNoticeListPosition(position);
	}

	function formatDateTime(value: string | null): string {
		return formatDateTimeKST(value);
	}

	type DisplayContent = {
		title: string;
		proposalReason: string;
		billNumber: string | null;
		proposer: string | null;
		proposerCategory: string | null;
		proposalDate: string | null;
		committee: string | null;
		referralDate: string | null;
		noticePeriod: string | null;
		proposalSession: string | null;
		isDone: boolean | null;
		lifecycleStatus: string | null;
		sourceDeletedAt: string | null;
	};

	function buildDisplayContentFromDetail(input: NoticeDetailPage): DisplayContent {
		return {
			title: input.notice.subject,
			proposalReason: input.originalContent.proposalReason,
			billNumber: input.originalContent.billNumber,
			proposer: input.originalContent.proposer,
			proposerCategory: input.notice.proposerCategory,
			proposalDate: input.originalContent.proposalDate,
			committee: input.originalContent.committee ?? input.notice.committee,
			referralDate: input.originalContent.referralDate,
			noticePeriod: input.originalContent.noticePeriod,
			proposalSession: input.originalContent.proposalSession,
			isDone: input.notice.isDone ?? null,
			lifecycleStatus: input.notice.lifecycleStatus ?? null,
			sourceDeletedAt: input.notice.sourceDeletedAt ?? null
		};
	}

	let displayContent = $derived(buildDisplayContentFromDetail(detail));
	// D-day/deadline chip payload parsed from the raw notice-period string.
	let deadline = $derived(
		buildNoticeDeadline(displayContent.noticePeriod, displayContent.isDone ?? null)
	);
	let opinionContentId = $derived(
		(detail.notice.contentId ?? detail.originalContent.contentId ?? '').trim()
	);
	let consultationInput = $derived({
		...displayContent,
		contentId: opinionContentId || null
	});
	let consultation = $derived(getNoticeConsultation(consultationInput));
	let isPreTransfer = $derived(!loadError && consultation.kind === 'pre_notice');
	let opinionGuidanceText = $derived(
		consultation.kind === 'ended'
			? '입법예고 의견 제출 기간이 종료되어 더 이상 의견을 제출할 수 없습니다. 법률안의 계류·의결 여부와는 별개입니다.'
			: isPreTransfer
				? '아직 입법예고 전입니다. 의안정보시스템에는 시민 의견 수렴 페이지가 없어 의견을 제출할 수 없습니다. 입법예고로 이관되면 의견 제출이 가능합니다.'
				: consultation.kind === 'open' && !opinionContentId
					? '입법예고 기간은 확인되었지만 의견 제출 페이지 주소를 확인하지 못했습니다. 국회 페이지에서 최신 정보를 확인해 주세요.'
					: consultation.kind === 'open'
						? `입법예고 의견수렴 중입니다. ${displayContent.noticePeriod ? `의견 제출 가능 기간: ${displayContent.noticePeriod}. ` : ''}누구나 국회 홈페이지에서 의견을 제출할 수 있습니다.`
						: consultation.kind === 'scheduled'
							? `아직 의견 제출 기간이 시작되지 않았습니다. 입법예고 기간: ${displayContent.noticePeriod}`
							: '현재 의견수렴 상태를 확인하지 못했습니다. 국회 페이지에서 최신 상태를 확인해 주세요.'
	);

	/** "2026-06-14 ~ 2026-06-28 · 2026-06-28 마감 (D-3)" combined display style for the facts row. */
	function withDeadlineSuffix(period: string | null, deadline: NoticeDeadline): string | null {
		if (!period) {
			return period;
		}
		const suffix = formatNoticeDeadlineSuffix(deadline);
		return suffix ? `${period} · ${suffix}` : period;
	}
	let pageTitle = $derived(`${displayContent.title} - 제안이유 및 주요내용 원문`);

	let pageDescription = $derived(buildNoticeDescription(detail));

	function safeJsonLd(data: object): string {
		return JSON.stringify(data)
			.replace(/</g, '\\u003c')
			.replace(/>/g, '\\u003e')
			.replace(/&/g, '\\u0026');
	}

	let pageUrl = $derived(currentUrl.origin + currentUrl.pathname);
	let publishedTime = $derived(
		detail.archiveMetadata.archivedAt ?? detail.notice.archiveStartedAt ?? null
	);
	let modifiedTime = $derived(detail.notice.lastUpdatedAt ?? publishedTime);
	let pageKeywords = $derived(
		[
			displayContent.title,
			displayContent.committee,
			displayContent.proposer,
			displayContent.billNumber,
			'입법예고',
			'국회 법률안',
			'제안이유 및 주요내용',
			'법률안 원문',
			'의안번호'
		]
			.filter(Boolean)
			.join(', ')
	);
	let noticeJsonLd = $derived(
		safeJsonLd({
			'@context': 'https://schema.org',
			'@graph': [
				{
					'@type': 'BreadcrumbList',
					itemListElement: [
						{
							'@type': 'ListItem',
							position: 1,
							name: '홈',
							item: `${currentUrl.origin}/`
						},

						{
							'@type': 'ListItem',
							position: 2,
							name: '전체 입법예고',
							item: `${currentUrl.origin}/notices`
						},
						{
							'@type': 'ListItem',
							position: 3,
							name: detail.notice.subject,
							item: pageUrl
						}
					]
				},
				{
					'@type': 'WebPage',
					name: displayContent.title,
					description: pageDescription,
					url: pageUrl,
					...(publishedTime ? { datePublished: publishedTime } : {}),
					...(modifiedTime ? { dateModified: modifiedTime } : {}),
					mainEntity: {
						'@type': 'Legislation',
						name: displayContent.title,
						legislationType: '법률안',
						...(displayContent.billNumber?.trim()
							? { legislationIdentifier: displayContent.billNumber.trim() }
							: {}),
						inLanguage: 'ko'
					},
					publisher: { '@type': 'Organization', name: 'LawCast' },
					inLanguage: 'ko',
					isPartOf: {
						'@type': 'WebSite',
						name: 'LawCast',
						url: `${currentUrl.origin}/`
					}
				}
			]
		})
	);

	let shouldShowAIBriefing = $derived(
		aiSummaryEnabled &&
			(detail.notice.aiSummaryStatus === 'ready' || detail.notice.aiSummaryStatus === 'unavailable')
	);
	let integrityStatus = $derived(
		detail.archiveMetadata.integrity.status ??
			(detail.archiveMetadata.integrity.passed === true
				? 'passed'
				: detail.archiveMetadata.integrity.passed === false
					? 'failed'
					: 'pending')
	);
	let integrityStatusLabel = $derived(
		integrityStatus === 'passed'
			? '검증 통과'
			: integrityStatus === 'failed'
				? '검증 실패'
				: integrityStatus === 'skipped'
					? '검증 건너뜀'
					: '검증 대기'
	);
	let lifecycleStatus = $derived(displayContent.lifecycleStatus ?? 'active');
	let isSourceDeleted = $derived(lifecycleStatus === 'source_deleted');
	let isRenumbered = $derived(lifecycleStatus === 'renumbered');

	let contentFacts = $derived(
		[
			{ label: '의안번호', value: displayContent.billNumber },
			// Remove unnecessary prefix from proposer field if present
			{ label: '제안자', value: displayContent.proposer?.replace('제안자목록', '').trim() },
			{ label: '제안일', value: displayContent.proposalDate },
			{ label: '소관위원회', value: displayContent.committee },
			{ label: '회부일', value: displayContent.referralDate },
			{
				label: '입법예고기간',
				value: ['open', 'ended'].includes(consultation.kind)
					? withDeadlineSuffix(displayContent.noticePeriod, deadline)
					: displayContent.noticePeriod
			},
			{ label: '제안회기', value: displayContent.proposalSession }
		].filter((item) => !!item.value)
	);

	let currentRevision = $derived(detail.revision);
	let headRevision = $derived(currentRevision?.headRev ?? null);
	let activeRevision = $derived(currentRevision?.resolvedRev ?? null);
	let isHistoricalView = $derived(currentRevision?.isHistorical ?? false);
	let activeRevisionForUi = $derived(activeRevision ?? headRevision);
	let hasLegacyGenesisBoundary = $derived(currentRevision?.hasLegacyGenesisBoundary ?? false);
	let legacyGenesisBoundaryAt = $derived(currentRevision?.legacyGenesisBoundaryAt ?? null);

	let isArchiveMetaOpen = $state(false);
	let isScreenshotModalOpen = $state(false);
	let screenshotTrigger = $state<HTMLButtonElement>();
	let isExportingArchive = $state(false);
	let shareState: 'idle' | 'copied' = $state('idle');
	let exportArchiveError: string | null = $state(null);
	let timelineSectionElement: HTMLElement | null = null;
	let timelineScrollToken = 0;
	let timelineVisibilityRequests = 0;
	onDestroy(() => timelineScrollToken++);

	async function scrollToRequestedHistory(url: URL, token: number): Promise<void> {
		const wantsComparison = ['cmpFrom', 'cmpTo', 'cmpShowAll'].some((key) =>
			url.searchParams.has(key)
		);

		if (
			(!wantsComparison &&
				parseBooleanParam(url.searchParams.get('timeline')) !== true &&
				!['#change-tracking-timeline', '#revision-comparison'].includes(url.hash)) ||
			(url.hash && !['#change-tracking-timeline', '#revision-comparison'].includes(url.hash))
		)
			return;

		isChangeTimelineOpen = true;
		await tick();
		await loadInitialHistory();
		await tick();
		const section = timelineSectionElement;
		if (!section) return;
		// Deferred, offscreen content can pause its disclosure animations indefinitely.
		timelineVisibilityRequests++;
		section.style.contentVisibility = 'visible';
		try {
			await Promise.all(
				section
					.getAnimations({ subtree: true })
					.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
					.map((animation) => animation.finished.catch(() => {}))
			);
		} finally {
			timelineVisibilityRequests--;
			if (timelineVisibilityRequests === 0) section.style.removeProperty('content-visibility');
		}
		await document.fonts.ready;
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
		);
		// A reader who focused a history control owns the reading position now.
		if (
			token !== timelineScrollToken ||
			page.url.href !== url.href ||
			!section.isConnected ||
			section.contains(document.activeElement)
		)
			return;
		const target = wantsComparison
			? (section.querySelector<HTMLElement>('#revision-comparison') ?? section)
			: section;
		const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
		// Scroll the document only after restoring deferred rendering and clearing slide clips.
		window.scrollTo({
			left: 0,
			top: scrollY + target.getBoundingClientRect().top - margin,
			behavior: 'instant'
		});
	}

	function parseBooleanParam(value: string | null): boolean | null {
		if (!value) {
			return null;
		}

		const normalized = value.trim().toLowerCase();
		if (['1', 'true', 'yes', 'on', 'open'].includes(normalized)) {
			return true;
		}

		if (['0', 'false', 'no', 'off', 'close', 'closed'].includes(normalized)) {
			return false;
		}

		return null;
	}

	function getArchiveFileName(contentDisposition: string | null, noticeNum: number): string {
		const fallbackName = `notice-${noticeNum}-archive.zip`;

		if (!contentDisposition) {
			return fallbackName;
		}

		const encodedNameMatch = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
		if (encodedNameMatch?.[1]) {
			try {
				return decodeURIComponent(encodedNameMatch[1]);
			} catch {
				return encodedNameMatch[1];
			}
		}

		const plainNameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
		if (plainNameMatch?.[1]) {
			return plainNameMatch[1];
		}

		return fallbackName;
	}

	async function downloadArchiveZip(): Promise<void> {
		if (isExportingArchive) {
			return;
		}

		isExportingArchive = true;
		exportArchiveError = null;

		try {
			const response = await fetch(`/api/notices/${detail.notice.num}/export`, {
				method: 'GET',
				headers: {
					Accept: 'application/zip'
				}
			});

			if (!response.ok) {
				throw new Error('ZIP 파일을 준비하지 못했습니다.');
			}

			const zipBlob = await response.blob();
			const blobUrl = URL.createObjectURL(zipBlob);
			const fileName = getArchiveFileName(
				response.headers.get('content-disposition'),
				detail.notice.num
			);

			const downloadLink = document.createElement('a');
			downloadLink.href = blobUrl;
			downloadLink.download = fileName;
			document.body.appendChild(downloadLink);
			downloadLink.click();
			downloadLink.remove();
			URL.revokeObjectURL(blobUrl);
		} catch {
			exportArchiveError = '자료 반출 다운로드에 실패했습니다. 잠시 후 다시 시도해 주세요.';
		} finally {
			isExportingArchive = false;
		}
	}

	async function shareNotice(): Promise<void> {
		const text = [
			detail.notice.aiSummary,
			'LawCast에서 법률안 상세 내용을 확인하고 토론에 참여해 보세요.'
		].join('\n');
		const shareData = {
			title: pageTitle,
			url: pageUrl,
			text
		};

		if (navigator.share && navigator.canShare?.(shareData)) {
			try {
				await navigator.share(shareData);
				return;
			} catch {
				// User cancelled or share failed — fall through to clipboard
			}
		}

		try {
			await navigator.clipboard.writeText(pageUrl);
			shareState = 'copied';
			setTimeout(() => {
				shareState = 'idle';
			}, 2000);
		} catch {
			// Clipboard API unavailable — silently ignore
		}
	}

	let screenshotUrl = $derived(`/api/notices/${detail.notice.num}/screenshot`);
	let hasScreenshot = $derived(detail.screenshotMeta?.hasScreenshot ?? false);
	let screenshotCaptureError = $derived(detail.screenshotMeta?.captureError ?? null);

	let isChangeTimelineOpen = $state(false);

	function getPositiveIntQueryParam(raw: string | null): number | null {
		if (!raw) {
			return null;
		}

		if (!/^[1-9]\d*$/.test(raw)) return null;
		const parsed = Number(raw);
		if (!Number.isSafeInteger(parsed) || parsed <= 0) {
			return null;
		}

		return parsed;
	}

	$effect(() => {
		const timelineFromQuery = parseBooleanParam(currentUrl.searchParams.get('timeline'));
		if (['cmpFrom', 'cmpTo', 'cmpShowAll'].some((key) => currentUrl.searchParams.has(key))) {
			isChangeTimelineOpen = true;
		} else if (timelineFromQuery !== null) {
			isChangeTimelineOpen = timelineFromQuery;
		}

		const archiveFromQuery = parseBooleanParam(currentUrl.searchParams.get('archive'));
		if (archiveFromQuery !== null) {
			isArchiveMetaOpen = archiveFromQuery;
		}

		const screenshotFromQuery = parseBooleanParam(currentUrl.searchParams.get('screenshot'));
		const openScreenshot = screenshotFromQuery === true && hasScreenshot;
		isScreenshotModalOpen = openScreenshot;
		if (openScreenshot) isArchiveMetaOpen = true;
	});

	function closeScreenshotModal() {
		isScreenshotModalOpen = false;
		if (currentUrl.searchParams.has('screenshot')) {
			const url = new URL(currentUrl);
			url.searchParams.delete('screenshot');
			goto(url, { shallow: true, replace: true, state: page.state });
			currentUrl = url;
		}
	}

	let snapshotsByRevision = $derived(buildRevisionSnapshots(changes.items));
	let selectedFromRev = $derived(getPositiveIntQueryParam(currentUrl.searchParams.get('cmpFrom')));
	let selectedToRev = $derived(getPositiveIntQueryParam(currentUrl.searchParams.get('cmpTo')));
	let showAllCompareFields = $derived(
		currentUrl.searchParams.get('cmpShowAll') === '1' ||
			currentUrl.searchParams.get('cmpShowAll') === 'true'
	);
	let comparisonPending = $state(false);
	let comparisonError = $state('');
	let selectionIssue = $derived.by(() => {
		if (!historyReady) return '';
		for (const key of ['cmpFrom', 'cmpTo']) {
			const raw = currentUrl.searchParams.get(key);
			if (raw !== null) {
				const revision = getPositiveIntQueryParam(raw);
				if (revision === null || !snapshotsByRevision[revision]) {
					return revision !== null &&
						revision < (changes.items.at(-1)?.eventHeight ?? 0) &&
						historyHasMore
						? '선택한 기록은 아직 불러오지 않았습니다. 이전 기록을 더 불러오면 비교할 수 있습니다.'
						: '선택한 기록이 현재 목록에 없습니다. 아래 목록에서 비교할 기록을 다시 선택해 주세요.';
				}
			}
		}
		return selectedFromRev !== null && selectedFromRev === selectedToRev
			? '서로 다른 두 기록을 선택해 주세요.'
			: '';
	});
	let isCompareMode = $derived(
		historyReady && !selectionIssue && selectedFromRev !== null && selectedToRev !== null
	);
	let revisionDiffItems = $derived(
		isCompareMode
			? compareRevisionSnapshots(
					snapshotsByRevision[selectedFromRev!],
					snapshotsByRevision[selectedToRev!]
				)
			: []
	);

	async function navigateComparison(params: SvelteURLSearchParams): Promise<void> {
		if (comparisonPending) return;
		comparisonPending = true;
		comparisonError = '';
		const focusedControl =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		try {
			const query = params.toString();
			await goto(query ? `${currentUrl.pathname}?${query}` : currentUrl.pathname, {
				replace: true,
				reset: false,
				persistState: true,
				state: page.state
			});
		} catch {
			comparisonError = '비교할 기록을 선택하지 못했습니다. 잠시 후 다시 시도해 주세요.';
		} finally {
			comparisonPending = false;
			await tick();
			if (document.activeElement === document.body && focusedControl?.isConnected) {
				focusedControl.focus({ preventScroll: true });
			}
		}
	}

	function buildRevisionLink(rev: number | null): string {
		const params = new SvelteURLSearchParams(currentUrl.searchParams.toString());

		if (rev && rev > 0) {
			params.set('rev', String(rev));
		} else {
			params.delete('rev');
		}

		params.delete('cmpFrom');
		params.delete('cmpTo');
		params.delete('cmpShowAll');

		const query = params.toString();
		return query ? `${currentUrl.pathname}?${query}` : currentUrl.pathname;
	}

	async function toggleCompareShowAll(): Promise<void> {
		const next = !showAllCompareFields;
		const params = new SvelteURLSearchParams(currentUrl.searchParams.toString());

		if (next) {
			params.set('cmpShowAll', '1');
		} else {
			params.delete('cmpShowAll');
		}

		await navigateComparison(params);
	}

	async function updateCompareQuery(fromRev: number | null, toRev: number | null): Promise<void> {
		const params = new SvelteURLSearchParams(currentUrl.searchParams.toString());

		if (fromRev && fromRev > 0) {
			params.set('cmpFrom', String(fromRev));
		} else {
			params.delete('cmpFrom');
		}

		if (toRev && toRev > 0) {
			params.set('cmpTo', String(toRev));
		} else {
			params.delete('cmpTo');
		}

		params.delete('cmpShowAll');

		await navigateComparison(params);
	}

	let factsElement = $state<HTMLDetailsElement>();
	onMount(() => {
		const wide = window.matchMedia('(min-width: 1024px)');
		const update = () => {
			if (factsElement) syncDisclosure(factsElement, wide.matches);
		};
		if (wide.matches) update();
		wide.addEventListener('change', update);
		return () => wide.removeEventListener('change', update);
	});

	onMount(() => {
		const trackView = createViewTracker();
		const viewId = () => trackView(data.detail, page.url.href);
		const tool = createToolScope();
		const actions = [
			'lawcast_get_page_context',
			'lawcast_open_notice',
			'lawcast_read_notice',
			'lawcast_return_to_results',
			'lawcast_open_history',
			'lawcast_load_older_history',
			'lawcast_compare_revisions'
		];
		const result = (value: unknown) => ({
			status: 'ok' as const,
			viewId: viewId(),
			url: page.url.pathname + page.url.search,
			data: value
		});
		function guard(expected: string, changesPage = false) {
			if (expected !== viewId()) throw new ToolError('stale_view');
			if (navigating.to || comparisonPending || isRetrying) throw new ToolError('busy');
			if (loadError) throw new ToolError('page_unavailable');
			if (changesPage && (isScreenshotModalOpen || hasPendingInteraction()))
				throw new ToolError('pending_user_input');
		}
		const summaryText = () =>
			aiSummaryEnabled &&
			!detail.revision?.isHistorical &&
			detail.notice.aiSummaryStatus === 'ready'
				? (detail.notice.aiSummary ?? '')
				: '';
		const facts = () => ({
			canonicalUrl: pageUrl,
			citationUrl: detail.revision?.resolvedRev
				? pageUrl + '?rev=' + detail.revision.resolvedRev
				: pageUrl,
			officialSourceUrl: officialSource(detail.notice.link),
			lifecycleStatus,
			summaryAvailable: !!summaryText(),

			noticeNumber: detail.notice.num,
			title: displayContent.title,
			billNumber: displayContent.billNumber,
			proposer: displayContent.proposer,
			proposalDate: displayContent.proposalDate,
			committee: displayContent.committee,
			noticePeriod: displayContent.noticePeriod,
			consultation,
			archivedAt: detail.archiveMetadata.archivedAt,
			revision: detail.revision ?? null,
			summaryStatus: detail.revision?.isHistorical
				? 'unverified_revision'
				: aiSummaryEnabled
					? (detail.notice.aiSummaryStatus ?? 'unavailable')
					: 'disabled'
		});
		const history = (start = 0) => {
			if (start > changes.items.length) throw new ToolError('invalid_offset');
			const items = changes.items.slice(start, start + REVISION_HISTORY_PAGE_SIZE);
			return {
				open: isChangeTimelineOpen,
				ready: historyReady,
				loading: historyLoading,
				loadedCount: changes.items.length,
				hasMore: historyHasMore,
				error: historyError || historyPageError || null,
				nextOffset: start + items.length < changes.items.length ? start + items.length : null,
				items: items.map((item) => ({
					revision: item.eventHeight,
					detectedAt: item.detectedAt,
					eventType: item.eventType,
					changedFieldCount: item.changedFieldCount
				}))
			};
		};
		return registerTools([
			tool('lawcast_get_page_context', () =>
				result({
					page: 'notice',
					resultsUrl: backLink,
					capabilities: {
						canLoadOlderHistory:
							isChangeTimelineOpen && historyReady && !historyLoading && historyHasMore,
						canCompareRevisions:
							historyReady && !historyLoading && Object.keys(snapshotsByRevision).length >= 2
					},
					actions,
					loading: !!navigating.to || comparisonPending,
					error: loadError?.kind ?? null,
					...facts(),
					history: {
						open: isChangeTimelineOpen,
						ready: historyReady,
						loading: historyLoading,
						hasMore: historyHasMore,
						loadedCount: changes.items.length
					}
				})
			),
			tool('lawcast_read_notice', (input) => {
				guard(input.expectedViewId);
				if (input.section === 'facts') return result(facts());
				const summary = input.section === 'summary';
				const text = summary ? summaryText() : displayContent.proposalReason;
				return result({
					...facts(),
					sourceKind: summary ? 'stored_ai_summary' : 'archived_original',
					...textChunk(text, input.offset, input.count)
				});
			}),
			tool('lawcast_return_to_results', async (input) => {
				guard(input.expectedViewId, true);
				await navigateToList();
				await tick();
				if (
					page.url.pathname !== '/notices' ||
					page.error ||
					page.status >= 400 ||
					page.data.loadError
				)
					throw new ToolError('page_unavailable');
				return {
					status: 'ok',
					url: page.url.pathname + page.url.search,
					data: { navigation: 'completed', nextAction: 'lawcast_get_page_context' }
				};
			}),
			tool('lawcast_open_notice', async (input) => {
				guard(input.expectedViewId, true);
				const destination = `/notices/${input.noticeNumber}`;
				const href =
					input.noticeNumber === detail.notice.num
						? buildRevisionLink(input.revision ?? null)
						: destination + (input.revision ? `?rev=${input.revision}` : '');
				await goto(href);
				await tick();
				if (page.url.pathname !== destination || page.error || page.status >= 400 || data.loadError)
					throw new ToolError('page_unavailable');
				return result({ navigation: 'completed', nextAction: 'lawcast_get_page_context' });
			}),
			tool('lawcast_open_history', async (input, signal) => {
				guard(input.expectedViewId, true);
				if (input.offset !== undefined) {
					if (!historyReady) throw new ToolError('history_needed');
					return result(history(input.offset));
				}
				isChangeTimelineOpen = true;
				await loadInitialHistory();
				await tick();
				if (signal.aborted) throw new ToolError('canceled');
				guard(input.expectedViewId);
				if (historyError || !historyReady) throw new ToolError('history_unavailable');
				return result(history());
			}),
			tool('lawcast_load_older_history', async (input, signal) => {
				guard(input.expectedViewId, true);
				if (!isChangeTimelineOpen || !historyReady) throw new ToolError('history_needed');
				if (historyLoading) throw new ToolError('busy');
				if (!historyHasMore) throw new ToolError('history_boundary');
				const previousCount = changes.items.length;
				await loadOlderHistory();
				if (signal.aborted) throw new ToolError('canceled');
				guard(input.expectedViewId);
				if (historyPageError) throw new ToolError('history_unavailable');
				return result(history(previousCount));
			}),
			tool('lawcast_compare_revisions', async (input) => {
				guard(input.expectedViewId, true);
				if (!historyReady || historyLoading) throw new ToolError('history_needed');
				if (input.fromRevision === input.toRevision) throw new ToolError('invalid_comparison');
				if (!snapshotsByRevision[input.fromRevision] || !snapshotsByRevision[input.toRevision])
					throw new ToolError('history_needed');
				await updateCompareQuery(input.fromRevision, input.toRevision);
				await tick();
				if (
					comparisonError ||
					!isCompareMode ||
					selectedFromRev !== input.fromRevision ||
					selectedToRev !== input.toRevision ||
					page.error ||
					loadError
				)
					throw new ToolError('comparison_unavailable');
				const changed = revisionDiffItems.filter((item) => item.changeType !== 'unchanged');
				return result({
					fromRevision: selectedFromRev,
					toRevision: selectedToRev,
					fromUrl: pageUrl + '?rev=' + selectedFromRev,
					toUrl: pageUrl + '?rev=' + selectedToRev,
					...comparisonExcerpts(changed)
				});
			})
		]);
	});
</script>

{#snippet readerTools()}
	<a href={backLink} onclick={returnToList} data-testid="reader-back">목록</a>
	<button type="button" onclick={shareNotice} data-testid="reader-share">공유</button>
	<button
		type="button"
		data-testid="reader-save"
		onclick={() => {
			const control = document.querySelector<HTMLElement>('[data-testid="save-notice"]');
			control?.scrollIntoView({ block: 'center', behavior: 'instant' });
			control?.focus({ preventScroll: true });
		}}>저장으로</button
	>
{/snippet}

<SeoHead
	title={pageTitle}
	description={pageDescription}
	url={pageUrl}
	keywords={pageKeywords}
	image={`${currentUrl.origin}/notices/${detail.notice.num}/og.png`}
/>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<script type="application/ld+json">${noticeJsonLd}<` + `/script>`}
</svelte:head>

<div class="lc-page-shell">
	<Header />

	<main
		id="main-content"
		class="lc-main lc-main--detail"
		aria-labelledby="notice-detail-title"
		data-testid="notice-detail-main"
	>
		<nav
			class="mb-4 flex flex-wrap items-center gap-2 text-sm"
			aria-label="이동 경로"
			data-testid="notice-detail-breadcrumb"
		>
			<a
				href={backLink}
				data-testid="notice-detail-back-link"
				onclick={returnToList}
				class="lc-button-neutral inline-flex items-center rounded-lg border px-3 py-2 transition-all duration-200"
			>
				<FontAwesomeIcon icon={faArrowLeft} class="mr-2 h-4 w-4" />
				전체 입법예고
			</a>
			<span class="lc-text-dim" aria-hidden="true">/</span>
			<span class="lc-text-secondary font-semibold">법률안 원문 조회</span>
		</nav>

		{#if loadError}
			<LoadFailureState
				error={loadError}
				retryAfter={countdown}
				onRetry={() => retry.retry()}
				{isRetrying}
			/>
		{/if}

		{#if isHistoricalView && activeRevision !== null}
			<div
				class="lc-banner-warning mb-6 rounded-xl border px-4 py-3 text-sm"
				data-testid="historical-revision-banner"
			>
				기록 #{activeRevision}에 보존된 내용을 열람 중입니다. 현재 정보와 다를 수 있습니다.
				{#if headRevision !== null}
					<a
						href={buildRevisionLink(null)}
						class="lc-link ml-2 font-semibold"
						data-testid="notice-latest-revision-link"
					>
						최신 기록 #{headRevision} 보기
					</a>
				{/if}
			</div>
		{/if}

		{#if isSourceDeleted}
			<div
				class="lc-banner-warning mb-6 flex items-start gap-3 rounded-xl border px-5 py-4"
				role="status"
				aria-label="소스 삭제 감지 안내"
			>
				<div class="lc-text-warning mt-0.5 inline-flex shrink-0">
					<FontAwesomeIcon icon={faTriangleExclamation} class="h-4 w-4" />
				</div>
				<div>
					<p class="text-sm font-semibold">보존 상태로 전환됨</p>
					<p class="mt-0.5 text-sm">
						원본 소스에서 현재 확인되지 않아 아카이브에 보존 처리됩니다.
						{#if displayContent.sourceDeletedAt}
							(감지 시각: {formatDateTime(displayContent.sourceDeletedAt)})
						{/if}
					</p>
				</div>
			</div>
		{:else if isRenumbered}
			<div
				class="lc-banner-muted mb-6 flex items-start gap-3 rounded-xl border px-5 py-4"
				role="status"
				aria-label="의안번호 변경 안내"
			>
				<div class="lc-text-muted mt-0.5 inline-flex shrink-0">
					<FontAwesomeIcon icon={faRotate} class="h-4 w-4" />
				</div>
				<div>
					<p class="lc-text-secondary text-sm font-semibold">의안번호 변경 이력</p>
					<p class="lc-text-muted mt-0.5 text-sm">
						기존 번호 기준 체인은 무효화(invalidated) 이벤트로 보존되며 현재 번호에서 이력이
						이어집니다.
					</p>
				</div>
			</div>
		{/if}

		<div class="lc-detail-grid">
			<div class="lc-detail-reading">
				<section
					class="lc-detail-summary"
					aria-labelledby="notice-detail-title"
					data-testid="notice-detail-summary"
				>
					<div class="mb-4 flex flex-wrap items-start justify-between gap-3">
						<div>
							<div class="mb-2 flex flex-wrap items-center gap-2">
								<div
									class="lc-chip-blue inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold"
								>
									<FontAwesomeIcon icon={faScaleBalanced} class="mr-1.5 h-3.5 w-3.5" />
									의안번호 {detail.notice.num}
								</div>
								<NoticeConsultationStatus
									notice={consultationInput}
									testId="notice-detail-consultation-status"
								/>
								{#if deadline.kind !== 'none' && ['open', 'ended'].includes(consultation.kind)}
									<div
										class={`${deadline.kind === 'open' ? 'lc-chip-danger' : 'lc-chip-muted'} inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold`}
										data-testid="notice-detail-deadline-chip"
									>
										<FontAwesomeIcon icon={faClock} class="h-2.5 w-2.5" />
										{deadline.label}
									</div>
								{/if}
								{#if isSourceDeleted}
									<div
										class="lc-chip-warning inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
									>
										소스 미존재(보존)
									</div>
								{:else if isRenumbered}
									<div
										class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
									>
										번호 변경 이력
									</div>
								{/if}
							</div>
							<h1
								id="notice-detail-title"
								class={`text-2xl leading-snug font-bold ${'lc-text-primary'}`}
							>
								{displayContent.title}
							</h1>

							<div class="lc-text-secondary mt-3 flex flex-wrap gap-3 text-sm">
								<span class="lc-chip-muted inline-flex items-center rounded-md px-2 py-1">
									<FontAwesomeIcon icon={faUser} class="mr-1.5 h-3.5 w-3.5" />
									제안자 구분: {displayContent.proposerCategory}
								</span>
								{#if displayContent.committee}
									<span class="lc-chip-muted inline-flex items-center rounded-md px-2 py-1">
										<FontAwesomeIcon icon={faBell} class="mr-1.5 h-3.5 w-3.5" />
										{displayContent.committee}
									</span>
								{/if}
								<span class="lc-chip-success inline-flex items-center rounded-md px-2 py-1">
									<FontAwesomeIcon icon={faClock} class="mr-1.5 h-3.5 w-3.5" />
									아카이브: {formatDateTime(detail.archiveMetadata.archivedAt)}
								</span>
							</div>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							<a
								href="#notice-discussions"
								data-testid="notice-detail-discussions-anchor"
								class="lc-button-neutral inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
							>
								<FontAwesomeIcon icon={faComments} class="mr-2 h-4 w-4" />
								<span>토론</span>
								{#if discussionTotal !== null && discussionTotal > 0}
									<span
										class="lc-chip-blue ml-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-bold"
									>
										{discussionTotal}
									</span>
								{/if}
							</a>
							<button
								onclick={shareNotice}
								data-testid="notice-detail-share"
								class="lc-button-neutral inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
							>
								<FontAwesomeIcon
									icon={shareState === 'copied' ? faCheck : faShareNodes}
									class="mr-2 h-4 w-4"
								/>
								{shareState === 'copied' ? '링크 복사됨' : '공유'}
							</button>
							<button
								type="button"
								class="lc-reader-tools-toggle lc-button-neutral mb-3 min-h-12 border px-4 py-2"
								data-testid="reader-tools-toggle"
								aria-pressed={mobileTools?.enabled ?? false}
								onclick={() => {
									if (mobileTools) mobileTools.enabled = !mobileTools.enabled;
								}}>읽기 도구</button
							>
							<!-- Utility link-out: kept neutral so the opinion CTA below owns the
					     page's single primary emphasis (both open the same URL). -->
							<button
								onclick={() => openExternalLink(detail.notice.link)}
								data-testid="notice-detail-open-source"
								class="lc-button-neutral inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
							>
								<FontAwesomeIcon icon={faExternalLink} class="mr-2 h-4 w-4" />
								국회 페이지 열기
							</button>
						</div>
					</div>

					{#if aiSummaryEnabled}<p class="lc-text-muted mt-4 text-xs">
							AI 요약은 참고용이며 오류가 있을 수 있습니다. 아래 원문을 최종 기준으로 확인해 주세요.
						</p>{/if}
					{#if shouldShowAIBriefing}
						<AIBriefingCard
							summary={detail.notice.aiSummary ?? null}
							status={detail.notice.aiSummaryStatus ?? 'unavailable'}
						/>
					{/if}
				</section>

				<!-- Opinion submission entry CTA: the notice period is the opinion window.
		     Rendered as its own section below the header so the primary action
		     stays visually separated from the title metadata. The CTA links the
		     PAL opinion page built from the contentId, never the archived
		     source link, which may still point at the pre-transfer system. -->
				<section
					class="lc-opinion-section"
					aria-label="의견 제출"
					data-testid="notice-opinion-section"
				>
					<div
						class="lc-opinion-action flex flex-col items-start gap-3"
						data-testid="notice-opinion-cta"
					>
						{#if consultation.kind === 'ended'}
							<button
								type="button"
								disabled
								data-testid="notice-opinion-submit"
								class="lc-button-neutral inline-flex cursor-not-allowed items-center rounded-lg border px-4 py-2 text-sm font-semibold opacity-70"
							>
								<FontAwesomeIcon icon={faLock} class="mr-2 h-4 w-4" />
								제출 기간 종료
							</button>
						{:else if consultation.kind !== 'open' || !opinionContentId}
							<button
								type="button"
								disabled
								data-testid="notice-opinion-submit"
								class="lc-button-neutral inline-flex cursor-not-allowed items-center rounded-lg border px-4 py-2 text-sm font-semibold opacity-70"
							>
								<FontAwesomeIcon icon={faLock} class="mr-2 h-4 w-4" />
								의견 제출 불가
							</button>
						{:else}
							<button
								type="button"
								onclick={() =>
									openExternalLink(buildOpinionSubmissionUrlForContentId(opinionContentId))}
								data-testid="notice-opinion-submit"
								class="lc-button-primary inline-flex cursor-pointer items-center rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap"
							>
								<FontAwesomeIcon icon={faPaperPlane} class="mr-2 h-4 w-4" />
								의견 제출하기
							</button>
						{/if}
						<div class="space-y-2">
							<p class="lc-text-secondary text-sm" data-testid="notice-opinion-guidance">
								{opinionGuidanceText}
							</p>
							<p class="lc-text-secondary text-sm" data-testid="notice-stage-explanation">
								법률안의 계류·의결 등 국회 처리 상태와 입법예고 의견수렴 상태는 별개입니다.
							</p>
						</div>
					</div>
				</section>

				<section
					class="lc-reading-content"
					aria-labelledby="notice-detail-content-heading"
					data-testid="notice-detail-content"
				>
					<div class="mb-4 flex items-center gap-2">
						<FontAwesomeIcon icon={faFileLines} class="lc-text-purple h-5 w-5" />
						<h2 id="notice-detail-content-heading" class="lc-text-primary text-lg font-bold">
							제안이유 및 주요내용 원문
						</h2>
					</div>

					{#if displayContent.proposalReason}
						<p
							class="lc-text-primary text-sm leading-7 whitespace-pre-line"
							data-testid="notice-detail-proposal-reason"
						>
							{displayContent.proposalReason}
						</p>
					{:else}
						<div class="lc-banner-warning flex items-start gap-3 rounded-lg border p-4">
							<FontAwesomeIcon
								icon={faTriangleExclamation}
								class="lc-text-warning mt-0.5 h-4 w-4 shrink-0"
							/>
							<p class="text-sm">
								원문 데이터를 웹사이트에서 확인하지 못했습니다. 국회 페이지에서 직접 확인하시기
								바랍니다.
							</p>
						</div>
					{/if}
					<SaveNoticeButton
						num={detail.notice.num}
						title={displayContent.title}
						content={displayContent.proposalReason}
						revision={detail.revision?.resolvedRev ?? null}
					/>
				</section>
			</div>
			<aside aria-label="입법예고 상세정보">
				{#if contentFacts.length > 0}
					<details
						use:disclosureMotion
						bind:this={factsElement}
						class="lc-facts-disclosure"
						aria-labelledby="notice-detail-facts-heading"
						data-testid="notice-detail-facts"
					>
						<summary class="lc-disclosure-trigger" data-testid="notice-detail-facts-trigger">
							<FontAwesomeIcon icon={faScaleBalanced} class="lc-text-accent h-5 w-5" />
							<h2 id="notice-detail-facts-heading" class="lc-text-primary text-lg font-bold">
								입법예고 정보
							</h2>
							<DisclosureIndicator />
						</summary>
						<dl class="lc-facts-list">
							{#each contentFacts as fact (fact.label)}
								<div class="lc-fact-row" data-testid={`notice-fact-${fact.label}`}>
									<dt class="lc-text-muted text-xs font-semibold">{fact.label}</dt>
									<dd class="lc-text-primary mt-1 text-sm font-medium">{fact.value}</dd>
								</div>
							{/each}
						</dl>
					</details>
				{/if}
			</aside>
		</div>

		<NoticeDiscussions
			noticeNum={detail.notice.num}
			onTotalChange={(total) => (discussionTotal = total)}
		/>

		<section
			id="change-tracking-timeline"
			bind:this={timelineSectionElement}
			aria-labelledby="notice-detail-timeline-heading"
			data-testid="notice-detail-timeline"
			class="lc-history-section scroll-mt-40"
		>
			<h2 id="notice-detail-timeline-heading" class="sr-only">변경 기록</h2>
			{#if hasLegacyGenesisBoundary}
				<div class="lc-banner-muted mb-4 rounded-xl border px-4 py-3 text-sm">
					변경 추적 이력은
					<strong>
						{legacyGenesisBoundaryAt ? formatDateTime(legacyGenesisBoundaryAt) : '도입 기준 시점'}
					</strong>
					이후부터 보장됩니다. 그 이전 변경 이력은 복원 대상에서 제외됩니다.
				</div>
			{/if}

			<NoticeChangeTimeline
				bind:isOpen={isChangeTimelineOpen}
				{changes}
				hasMore={revisionHistoryCursor(changes).hasMore}
				loadingMore={historyLoading}
				loadMoreError={historyPageError}
				onLoadMore={loadOlderHistory}
				{historyError}
				{historyReady}
				initialLoading={historyLoading && !historyReady}
				onRetryHistory={loadInitialHistory}
				{activeRevisionForUi}
				{buildRevisionLink}
				{isCompareMode}
				{selectedFromRev}
				{selectedToRev}
				{showAllCompareFields}
				{comparisonPending}
				comparisonError={comparisonError || selectionIssue}
				onToggleCompareShowAll={toggleCompareShowAll}
				{revisionDiffItems}
				onSelectCompare={updateCompareQuery}
			/>
		</section>

		<details
			use:disclosureMotion={{ onOpenChange: (open) => (isArchiveMetaOpen = open) }}
			bind:open={isArchiveMetaOpen}
			class="lc-archive-disclosure lc-defer-render group"
			data-testid="notice-detail-archive-meta"
		>
			<summary class="lc-disclosure-trigger" data-testid="notice-detail-archive-trigger">
				<span class="flex items-center gap-2">
					<FontAwesomeIcon icon={faShieldHalved} class="lc-text-success h-5 w-5" />
					<h2 id="notice-detail-archive-heading" class="lc-text-primary text-lg font-bold">
						아카이브 상세정보
					</h2>
				</span>
				<DisclosureIndicator />
			</summary>

			{#if isArchiveMetaOpen}
				<div>
					<div class="mt-4">
						<div class="mb-3 flex flex-wrap justify-end gap-2">
							{#if hasScreenshot}
								<button
									type="button"
									bind:this={screenshotTrigger}
									aria-haspopup="dialog"
									onclick={() => (isScreenshotModalOpen = true)}
									data-testid="notice-detail-screenshot-toggle"
									class="lc-button-neutral inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
									aria-expanded={isScreenshotModalOpen}
								>
									<FontAwesomeIcon icon={faImage} class="mr-1.5 h-3.5 w-3.5" />
									국회 페이지 미리보기
								</button>
							{/if}
							<button
								type="button"
								onclick={downloadArchiveZip}
								disabled={isExportingArchive}
								data-testid="notice-detail-download-archive"
								class="lc-button-neutral inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
							>
								<FontAwesomeIcon icon={faDownload} class="mr-1.5 h-3.5 w-3.5" />
								{isExportingArchive ? 'ZIP 준비 중...' : '자료 반출 요청(ZIP)'}
							</button>
							<AsyncReadStatus
								pending={isExportingArchive}
								label="ZIP 자료를 준비하는 중…"
								testId="archive-export-read-status"
							/>
						</div>
						{#if exportArchiveError}
							<Alert
								type="error"
								message={exportArchiveError}
								onDismiss={() => (exportArchiveError = '')}
								testId="notice-archive-export-error"
							/>
						{/if}

						{#if !hasScreenshot && screenshotCaptureError}
							<div
								class="lc-banner-warning mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
								data-testid="notice-detail-screenshot-capture-error"
							>
								<FontAwesomeIcon
									icon={faTriangleExclamation}
									class="lc-text-warning mt-0.5 h-3.5 w-3.5 shrink-0"
								/>
								<span class="lc-text-secondary">
									{screenshotCaptureError}
								</span>
							</div>
						{:else if !hasScreenshot}
							<div
								class="mb-3 flex items-start gap-2 rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-muted)] px-3 py-2 text-xs"
								data-testid="notice-detail-screenshot-pending"
							>
								<FontAwesomeIcon icon={faImage} class="lc-text-muted mt-0.5 h-3.5 w-3.5 shrink-0" />
								<span class="lc-text-secondary"> 스크린샷이 아직 캡처되지 않았습니다 </span>
							</div>
						{/if}

						<dl class="grid gap-3 text-sm sm:grid-cols-2">
							<div class="lc-stat-tile rounded-lg border px-3 py-2">
								<dt class="lc-text-muted text-xs font-semibold">아카이브 시각</dt>
								<dd class="lc-text-primary mt-1 font-medium">
									<FontAwesomeIcon icon={faClock} class="lc-text-muted mr-1 h-3.5 w-3.5" />
									{formatDateTime(detail.archiveMetadata.archivedAt)}
								</dd>
							</div>
							<div class="lc-stat-tile rounded-lg border px-3 py-2">
								<dt class="lc-text-muted text-xs font-semibold">무결성 검증</dt>
								<dd class="lc-text-primary mt-1 font-medium">
									{integrityStatusLabel}
									<p class="lc-text-secondary mt-1 text-xs">
										검증 시각: {formatDateTime(detail.archiveMetadata.integrity.checkedAt)}
									</p>
									{#if detail.archiveMetadata.integrity.skipReason}
										<p class="lc-text-secondary mt-1 text-xs">
											검증을 건너뛴 이유: {detail.archiveMetadata.integrity.skipReason}
										</p>
									{/if}
								</dd>
							</div>
							<div class="lc-stat-tile rounded-lg border px-3 py-2 sm:col-span-2">
								<dt class="lc-text-muted text-xs font-semibold">SHA256 지문</dt>
								<dd class="lc-text-primary mt-1 font-mono text-xs break-all">
									<FontAwesomeIcon icon={faFingerprint} class="lc-text-muted h-3.5 w-3.5" />
									{detail.archiveMetadata.sourceHtmlSha256 || 'N/A'}
									<p class="lc-text-secondary mt-1 text-xs">
										원문 HTML 크기: {detail.archiveMetadata.sourceHtmlSize.toLocaleString('ko-KR')} bytes
									</p>
								</dd>
							</div>
							<div class="lc-stat-tile rounded-lg border px-3 py-2">
								<dt class="lc-text-muted text-xs font-semibold">HTTP 상태 코드</dt>
								<dd class="lc-text-primary mt-1 font-medium">
									{detail.archiveMetadata.http.statusCode ?? 'N/A'}
								</dd>
							</div>
							<div class="lc-stat-tile rounded-lg border px-3 py-2">
								<dt class="lc-text-muted text-xs font-semibold">HTTP 수집 시각</dt>
								<dd class="lc-text-primary mt-1 font-medium">
									{formatDateTime(detail.archiveMetadata.http.fetchedAt)}
								</dd>
							</div>
						</dl>
					</div>
				</div>
			{/if}
		</details>

		<p class="lc-text-muted mt-4 text-sm leading-relaxed" data-testid="notice-legal-guidance">
			법률안은 현행 법령과 다르며 수집된 정보는 최신 원문과 다를 수 있습니다. 기한과 진행 상태는
			국회 페이지에서 확인해 주세요.
			<a
				href="/legal#legal-rights"
				class="lc-link inline-flex min-h-11 items-center"
				data-testid="notice-reuse-guidance">자료 재이용 안내</a
			>
			<a
				href="/legal#legal-corrections"
				class="lc-link inline-flex min-h-11 items-center"
				data-testid="notice-rights-inquiry">정정·권리침해 문의</a
			>
		</p>
	</main>
</div>

<!-- Keep fixed preview content outside deferred archive details and the reading column. -->
<NoticeScreenshotModal
	isOpen={isScreenshotModalOpen && hasScreenshot && !!screenshotTrigger}
	src={screenshotUrl}
	noticeNum={detail.notice.num}
	format={detail.screenshotMeta?.format ?? 'jpeg'}
	returnFocus={screenshotTrigger}
	onClose={closeScreenshotModal}
/>

<style>
	.lc-reader-tools-toggle {
		display: none;
	}
	@media (max-width: 767px) {
		:global(html[data-app-display='standalone']) .lc-reader-tools-toggle {
			display: inline-flex;
		}
	}
	.lc-opinion-section + .lc-reading-content {
		margin-top: 0;
	}
</style>
