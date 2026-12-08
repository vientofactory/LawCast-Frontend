<script lang="ts">
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import AsyncReadSkeleton from '#lib/components/AsyncReadSkeleton.svelte';
	import {
		DiscussionThreadStatus,
		type DiscussionThreadCard,
		type DiscussionThreadWithNoticeListResponse
	} from '#lib/types/api.ts';
	import { formatDateTimeKST } from '#lib/utils/helpers.ts';
	import {
		faComments,
		faExternalLink,
		faLock,
		faPlus,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';

	import { apiClient } from '#lib/api/client.ts';
	import {
		RealtimeRead,
		activateRealtimeRead,
		freshFetch
	} from '#lib/utils/realtime-read.svelte.ts';
	import LoadFailureState from '#lib/components/LoadFailureState.svelte';
	const read = new RealtimeRead<DiscussionThreadWithNoticeListResponse>(
		(signal) =>
			apiClient.getAllDiscussionThreads(
				{ limit: 5, status: DiscussionThreadStatus.OPEN },
				freshFetch(signal)
			),
		'최근 토론을 불러오지 못했습니다.'
	);
	activateRealtimeRead(read);
	let threads: DiscussionThreadCard[] = $derived(read.data?.items ?? []);
</script>

<div class="lc-section" data-testid="home-recent-discussions">
	<div class="mb-6 flex items-center justify-between">
		<h2 class="lc-text-primary flex items-center text-xl font-bold tracking-tight">
			<div class="lc-text-secondary mr-3 inline-flex shrink-0">
				<FontAwesomeIcon icon={faComments} class="h-5 w-5" />
			</div>
			최근 토론
		</h2>
		<a
			data-testid="lib-components-recentdiscussions-a-44"
			href="/discussions?status=all"
			class="lc-link flex items-center text-sm font-medium"
		>
			전체 토론 보기
			<FontAwesomeIcon icon={faExternalLink} class="ml-1 h-4 w-4" />
		</a>
	</div>

	<div data-loading-region aria-busy={read.loading}>
		<LoadFailureState
			error={read.error}
			retryAfter={read.retryAfter}
			onRetry={read.refresh}
			isRetrying={read.loading}
		/>
		{#if read.loading && !read.data}
			<div data-testid="home-discussions-loading"><AsyncReadSkeleton /></div>
		{:else if read.error && !read.data}
			<p class="lc-text-muted py-8 text-center">최근 토론을 확인하지 못했습니다.</p>
		{:else if threads.length === 0}
			<div class="py-8 text-center">
				<div class="lc-text-dim mb-2">
					<FontAwesomeIcon icon={faComments} class="mx-auto h-8 w-8" />
				</div>
				<p class="lc-text-muted">최근 진행 중인 토론이 없습니다.</p>
			</div>
		{:else}
			<div class="lc-flat-list">
				{#each threads.slice(0, 5) as thread, index (thread.id)}
					<article
						aria-labelledby="recent-discussion-{thread.id}"
						class="lc-flat-list-row"
						class:lc-defer-render-sm={index > 1}
					>
						<div class="mb-3 flex items-start justify-between gap-3">
							<a
								id="recent-discussion-{thread.id}"
								href="/notices/{thread.noticeNum}/discussions/{thread.id}"
								class="lc-list-link lc-list-title"
								data-testid="recent-discussion-link-{thread.id}"
							>
								{thread.title}
							</a>
							<span
								class="lc-chip-blue inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
								title={`의견 ${thread.commentCount.toLocaleString('ko-KR')}개`}
							>
								<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
								<span>{thread.commentCount.toLocaleString('ko-KR')}</span>
							</span>
						</div>
						<div class="lc-text-muted flex items-center justify-between text-xs">
							<span
								>{thread.noticeSubject
									? `의안번호 ${thread.noticeNum} · ${thread.noticeSubject}`
									: `의안번호 ${thread.noticeNum}`}</span
							>
						</div>
						<div class="lc-text-dim mt-1 text-xs">
							<div class="flex flex-wrap items-center gap-1.5">
								<span class="inline-flex items-center gap-1">
									<FontAwesomeIcon icon={faUser} class="h-2.5 w-2.5" />
									{thread.authorNickname}
								</span>
								<span>· {formatDateTimeKST(thread.updatedAt)}</span>
								{#if thread.status === DiscussionThreadStatus.CLOSED}
									<span
										class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
									>
										<FontAwesomeIcon icon={faLock} class="h-2.5 w-2.5" />
										닫힘
									</span>
								{/if}
							</div>
						</div>
					</article>
				{/each}
			</div>

			{#if threads.length > 5}
				<div class="mt-4 text-center">
					<a
						data-testid="lib-components-recentdiscussions-a-124"
						href="/discussions"
						class="lc-link inline-flex items-center text-sm"
					>
						<FontAwesomeIcon icon={faPlus} class="mr-1 h-4 w-4" />
						더 보기
					</a>
				</div>
			{/if}
		{/if}
	</div>
	<AsyncReadStatus
		pending={read.loading}
		label={read.data ? '최근 토론을 업데이트하는 중…' : '최근 토론을 불러오는 중...'}
		testId="home-discussions-read-status"
	/>
</div>
