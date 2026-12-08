<script lang="ts">
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import AsyncReadSkeleton from '#lib/components/AsyncReadSkeleton.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faComments,
		faLock,
		faPlus,
		faUser,
		faClock,
		faChevronRight
	} from '@fortawesome/free-solid-svg-icons';
	import { DiscussionThreadStatus, type DiscussionThread } from '#lib/types/api.ts';
	import { formatDateTimeKST } from '#lib/utils/helpers.ts';
	import RateLimitOverlay from '#lib/components/RateLimitOverlay.svelte';

	let {
		threads = [],
		total = 0,
		hasLoaded = true,
		failed = false,
		isLoading = false,
		rateLimitRemaining = 0,
		onOpenNewThreadModal,
		onSelectThread
	}: {
		threads?: DiscussionThread[];
		total?: number;
		hasLoaded?: boolean;
		failed?: boolean;
		isLoading?: boolean;
		rateLimitRemaining?: number;
		onOpenNewThreadModal?: () => void;
		onSelectThread?: (threadId: number) => void;
	} = $props();

	let isRateLimitError = $derived(rateLimitRemaining > 0);
</script>

<div class="relative space-y-4" data-testid="discussion-thread-list">
	{#if isRateLimitError}
		<RateLimitOverlay visible={true} retryAfter={rateLimitRemaining} />
	{/if}

	<!-- Top Bar -->
	<div
		class="flex items-center justify-between gap-2 border-b border-[var(--lc-border-soft)] pb-3"
		class:opacity-40={isRateLimitError}
	>
		<div class="flex items-center gap-2">
			<span class="lc-text-primary text-sm font-bold"> 토론 목록 </span>
			<span class="lc-chip-blue rounded-full px-2 py-0.5 text-xs font-semibold">
				{hasLoaded ? `${total}개` : '확인 중'}
			</span>
		</div>
		<button
			type="button"
			onclick={() => onOpenNewThreadModal?.()}
			disabled={isRateLimitError}
			data-testid="discussion-new-thread-button"
			class="lc-button-primary inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
			새 토론 시작
		</button>
	</div>

	<AsyncReadStatus
		pending={isLoading}
		label={hasLoaded ? '토론 목록을 업데이트하는 중…' : '토론 목록을 불러오는 중...'}
		testId="discussion-list-read-status"
	/>
	<div data-loading-region aria-busy={isLoading}>
		<!-- Thread List -->
		{#if isLoading && !hasLoaded}
			<AsyncReadSkeleton />
		{:else if failed && !hasLoaded}
			<p class="lc-text-muted py-8 text-center">토론 목록을 확인하지 못했습니다.</p>
		{:else if threads.length === 0}
			<div data-testid="discussion-empty-state" class="lc-open-empty-state">
				<p class="lc-text-primary text-sm font-semibold">아직 등록된 토론이 없습니다.</p>
				<p class="lc-text-muted mt-1 text-xs">이 법률안에 대한 첫 번째 토론을 시작해 보세요.</p>
				<button
					data-testid="lib-components-discussions-threadlistview-button-77"
					type="button"
					onclick={() => onOpenNewThreadModal?.()}
					disabled={isRateLimitError}
					class="lc-button-primary mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
					첫 번째 토론 시작하기
				</button>
			</div>
		{:else}
			<div class="lc-flat-list lc-discussion-list" class:opacity-40={isRateLimitError}>
				{#each threads as thread (thread.id)}
					<a
						href={`/notices/${thread.noticeNum}/discussions/${thread.id}`}
						data-testid={`discussion-thread-link-${thread.id}`}
						class="lc-flat-list-row lc-list-link flex cursor-pointer flex-col justify-between gap-3 sm:flex-row sm:items-center"
						onclick={(e) => {
							if (onSelectThread) {
								e.preventDefault();
								onSelectThread(thread.id);
							}
						}}
					>
						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-2">
								{#if thread.status === DiscussionThreadStatus.OPEN}
									<span
										class="lc-chip-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
									>
										<span class="lc-dot-success h-1.5 w-1.5 rounded-full"></span>
										진행 중
									</span>
								{:else}
									<span
										class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
									>
										<FontAwesomeIcon icon={faLock} class="h-2.5 w-2.5" />
										닫힘
									</span>
								{/if}
								{#if thread.isLocked}
									<span
										class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
										title="관리자가 잠근 토론"
									>
										<FontAwesomeIcon icon={faLock} class="h-2.5 w-2.5" />
										잠김
									</span>
								{/if}
								<h3 class="lc-list-title">
									{thread.title}
								</h3>
							</div>
							<div class="lc-text-muted flex flex-wrap items-center gap-3 text-xs">
								<span class="inline-flex items-center gap-1">
									<FontAwesomeIcon icon={faUser} class="h-2.5 w-2.5" />
									{thread.authorNickname}
									<span class="font-mono text-[11px]">({thread.authorIpMasked})</span>
								</span>
								<span class="inline-flex items-center gap-1">
									<FontAwesomeIcon icon={faClock} class="h-2.5 w-2.5" />
									{formatDateTimeKST(thread.updatedAt)}
								</span>
							</div>
						</div>

						<div class="flex items-center gap-2 self-end sm:self-center">
							<span
								class="lc-chip-blue inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
								title={`의견 ${thread.commentCount.toLocaleString('ko-KR')}개`}
							>
								<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
								<span>{thread.commentCount.toLocaleString('ko-KR')}</span>
							</span>
							<FontAwesomeIcon
								icon={faChevronRight}
								class="lc-text-dim hidden h-3 w-3 sm:inline-block"
							/>
						</div>
					</a>
				{/each}
			</div>
		{/if}
	</div>
</div>
