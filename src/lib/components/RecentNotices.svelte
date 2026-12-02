<script lang="ts">
	import NoticeConsultationStatus from '#lib/components/NoticeConsultationStatus.svelte';
	import type { NoticeCard } from '#lib/types/api.ts';
	import {
		openExternalLink,
		downloadFile,
		isDownloadable,
		formatDate
	} from '#lib/utils/helpers.ts';
	import {
		faBell,
		faExternalLink,
		faFileDownload,
		faFileText,
		faLock,
		faPlus,
		faRobot,
		faRotate,
		faTriangleExclamation
	} from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';

	// Receives card views: only the fields rendered below (plus the AI-summary
	// gate flag) ever reach SSR data.
	let {
		notices = [],
		stats = undefined
	}: { notices?: NoticeCard[]; stats?: { aiSummaryEnabled?: boolean } } = $props();
	let aiSummaryEnabled = $derived(stats?.aiSummaryEnabled !== false);

	function isSourceDeleted(notice: NoticeCard): boolean {
		return notice.lifecycleStatus === 'source_deleted';
	}

	function isRenumbered(notice: NoticeCard): boolean {
		return notice.lifecycleStatus === 'renumbered';
	}
</script>

<div class="lc-section">
	<div class="mb-6 flex items-center justify-between">
		<h2 class="lc-text-primary flex items-center text-xl font-bold tracking-tight">
			<div class="lc-text-secondary mr-3 inline-flex shrink-0">
				<FontAwesomeIcon icon={faBell} class="h-5 w-5" />
			</div>
			최근 입법예고
		</h2>
		{#if notices.length > 0}
			<a
				data-testid="lib-components-recentnotices-a-49"
				href="./notices"
				class="lc-link flex items-center text-sm font-medium"
			>
				전체 입법예고 보기
				<FontAwesomeIcon icon={faExternalLink} class="ml-1 h-4 w-4" />
			</a>
		{/if}
	</div>

	{#if notices.length > 0 && aiSummaryEnabled}
		<a
			data-testid="lib-components-recentnotices-a-57"
			href="./notices"
			class="lc-ai-panel group/ai mb-4 block rounded-md border p-3 transition-all duration-200"
		>
			<div class="flex items-center justify-between gap-3">
				<div class="min-w-0">
					<p class="lc-ai-title inline-flex items-center text-xs font-bold tracking-wide">
						<FontAwesomeIcon icon={faRobot} class="mr-1.5 h-3.5 w-3.5" />
						핵심 내용 AI 요약
					</p>
					<p class="lc-text-secondary mt-1 text-sm font-medium">
						전체 입법예고 페이지에서 각 법률안의 AI 요약을 확인할 수 있습니다!
					</p>
				</div>
				<span
					class="lc-ai-badge lc-ai-badge-hoverable inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold transition-colors"
				>
					보러 가기
					<FontAwesomeIcon icon={faExternalLink} class="ml-1.5 h-3 w-3" />
				</span>
			</div>
		</a>
	{/if}

	{#if notices.length === 0}
		<div class="py-8 text-center">
			<div class="lc-text-dim mb-2">
				<FontAwesomeIcon icon={faBell} class="mx-auto h-8 w-8" />
			</div>
			<p class="lc-text-muted">아직 수집된 입법예고가 없습니다.</p>
		</div>
	{:else}
		<div class="lc-flat-list">
			{#each notices.slice(0, 5) as notice, index (notice.num)}
				<article
					aria-labelledby="recent-notice-{notice.num}"
					class="lc-flat-list-row"
					class:lc-defer-render-sm={index > 1}
				>
					<div class="lc-recent-notice-heading mb-3">
						<a
							id="recent-notice-{notice.num}"
							href="/notices/{notice.num}"
							class="lc-list-link lc-list-title"
							data-testid="recent-notice-link-{notice.num}"
						>
							{notice.subject}
						</a>
						<div class="lc-result-actions">
							<!-- File download buttons -->
							{#if notice.attachments && (isDownloadable(notice.attachments.pdfFile) || isDownloadable(notice.attachments.hwpFile))}
								<div class="flex gap-1">
									{#if isDownloadable(notice.attachments.pdfFile)}
										<button
											data-testid="lib-components-recentnotices-button-110"
											onclick={() => downloadFile(notice.attachments.pdfFile, `${notice.num}.pdf`)}
											aria-label="PDF 다운로드"
											class="lc-result-action-secondary transition-colors"
										>
											<FontAwesomeIcon icon={faFileText} class="h-3.5 w-3.5" /><span>PDF</span>
										</button>
									{/if}
									{#if isDownloadable(notice.attachments.hwpFile)}
										<button
											data-testid="lib-components-recentnotices-button-119"
											onclick={() => downloadFile(notice.attachments.hwpFile, `${notice.num}.hwp`)}
											aria-label="HWP 다운로드"
											class="lc-result-action-secondary transition-colors"
										>
											<FontAwesomeIcon icon={faFileDownload} class="h-3.5 w-3.5" /><span>HWP</span>
										</button>
									{/if}
								</div>
							{/if}
							<!-- View details button -->
							<button
								data-testid="lib-components-recentnotices-button-130"
								onclick={() => openExternalLink(notice.link)}
								aria-label="국회 원문 보기 (새 탭)"
								class="lc-result-action-secondary transition-colors"
							>
								<FontAwesomeIcon icon={faExternalLink} class="h-3.5 w-3.5" /><span>국회 원문</span>
							</button>
						</div>
					</div>
					<div class="lc-text-muted flex items-center justify-between text-xs">
						<span>{notice.committee || '(소관위원회 미정)'}</span>
					</div>
					<div class="lc-text-dim mt-1 text-xs">
						<div class="flex flex-wrap items-center gap-1.5">
							<span>의안번호: {notice.num}</span>
							<NoticeConsultationStatus {notice} testId={`recent-notice-status-${notice.num}`} />
							{#if isSourceDeleted(notice)}
								<span
									class="lc-chip-warning inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
								>
									<FontAwesomeIcon icon={faTriangleExclamation} class="h-2.5 w-2.5" />
									보존
								</span>
							{:else if isRenumbered(notice)}
								<span
									class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
								>
									<FontAwesomeIcon icon={faRotate} class="h-2.5 w-2.5" />
									번호변경
								</span>
							{/if}
						</div>
					</div>
				</article>
			{/each}
		</div>

		{#if notices.length > 5}
			<div class="mt-4 text-center">
				<a
					data-testid="lib-components-recentnotices-a-169"
					href="./notices"
					class="lc-link inline-flex items-center text-sm"
				>
					<FontAwesomeIcon icon={faPlus} class="mr-1 h-4 w-4" />
					더 보기
				</a>
			</div>
		{/if}
	{/if}
</div>
