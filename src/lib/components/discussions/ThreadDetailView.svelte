<script lang="ts">
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import VerificationStatus from '#lib/components/VerificationStatus.svelte';
	import {
		createVerificationState,
		type VerificationState
	} from '#lib/utils/verification-status.ts';
	import FormFeedback from '#lib/components/FormFeedback.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { onMount } from 'svelte';
	import {
		faArrowLeft,
		faComments,
		faLock,
		faLockOpen,
		faPaperPlane,
		faBell,
		faUser,
		faKey,
		faSpinner
	} from '@fortawesome/free-solid-svg-icons';
	import {
		DiscussionThreadStatus,
		type DiscussionComment,
		type DiscussionThread,
		type CreateCommentPayload
	} from '#lib/types/api.ts';
	import RateLimitOverlay from '#lib/components/RateLimitOverlay.svelte';
	import CommentItem from './CommentItem.svelte';

	let {
		thread,
		comments = [],
		isSubmittingComment = false,
		verificationState = createVerificationState(),
		isRateLimited = false,
		rateLimitRemaining = 0,
		onRetryRateLimit,
		isRetryingRateLimit = false,
		onBack,
		onSubmitComment,
		onEditComment,
		onDeleteComment,
		onToggleStatus,
		onOpenQuotePushConsent,
		showQuotePushControl = false,
		onLoadMoreComments,
		isLoadingMoreComments = false
	}: {
		thread: DiscussionThread;
		comments?: DiscussionComment[];
		isSubmittingComment?: boolean;
		verificationState?: VerificationState;
		isRateLimited?: boolean;
		rateLimitRemaining?: number;
		onRetryRateLimit?: () => void | Promise<void>;
		isRetryingRateLimit?: boolean;
		onBack?: () => void;
		onSubmitComment?: (payload: Omit<CreateCommentPayload, 'proof'>) => void;
		onEditComment?: (comment: DiscussionComment) => void;
		onDeleteComment?: (comment: DiscussionComment) => void;
		onToggleStatus?: (thread: DiscussionThread) => void;
		onOpenQuotePushConsent?: () => void;
		showQuotePushControl?: boolean;
		onLoadMoreComments?: () => void | Promise<void>;
		isLoadingMoreComments?: boolean;
	} = $props();

	let replyNickname = $state('');
	let replyPassword = $state('');
	let replyContent = $state('');
	let replyErrorMessage = $state('');
	let invalidField = $state<'password' | 'content' | null>(null);
	let validationRevision = $state(0);
	let commentsLoadSentinel: HTMLDivElement;

	onMount(() => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && !isLoadingMoreComments) {
					void onLoadMoreComments?.();
				}
			},
			{ rootMargin: '320px 0px' }
		);
		if (commentsLoadSentinel) observer.observe(commentsLoadSentinel);
		return () => observer.disconnect();
	});

	function handleBack() {
		onBack?.();
	}

	function handleQuote(detail: { sequence: number; nickname: string }) {
		const { sequence } = detail;
		const quoteTag = `>>#${sequence}\n`;
		if (!replyContent.includes(quoteTag.trim())) {
			replyContent = `${quoteTag}${replyContent}`;
		}
		// Scroll to reply input
		const textarea = document.getElementById('reply-content-input');
		if (textarea) {
			textarea.focus();
		}
	}

	function handleCommentSubmit() {
		if (isSubmittingComment || isRateLimited) return;
		validationRevision++;
		invalidField = null;
		replyErrorMessage = '';
		if (!replyPassword || replyPassword.length < 4) {
			invalidField = 'password';
			replyErrorMessage = '비밀번호를 4자 이상 입력해 주세요 (수정/삭제 시 필요).';
			return;
		}
		if (!replyContent.trim() || replyContent.trim().length < 2) {
			invalidField = 'content';
			replyErrorMessage = '의견 본문을 2자 이상 입력해 주세요.';
			return;
		}

		onSubmitComment?.({
			authorNickname: replyNickname.trim() || undefined,
			password: replyPassword,
			content: replyContent.trim()
		});
	}

	export function clearReplyForm() {
		replyNickname = '';
		replyPassword = '';
		replyContent = '';
		replyErrorMessage = '';
	}
</script>

<div class="relative space-y-4" data-testid="discussion-thread-detail">
	<RateLimitOverlay
		visible={isRateLimited}
		retryAfter={rateLimitRemaining}
		onRetry={onRetryRateLimit}
		isRetrying={isRetryingRateLimit}
	/>
	<!-- Top Navigation and Thread Header -->
	<div
		class="flex flex-wrap items-center justify-between gap-3"
		data-testid="discussion-thread-actions"
	>
		<button
			data-testid="lib-components-discussions-threaddetailview-button-146"
			type="button"
			onclick={handleBack}
			class="lc-button-neutral inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--lc-border-soft)] px-3 py-1.5 text-xs font-semibold"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			목록으로
		</button>
		<div class="flex flex-wrap items-center gap-2">
			{#if showQuotePushControl && thread.status === DiscussionThreadStatus.OPEN}
				<button
					type="button"
					onclick={() => onOpenQuotePushConsent?.()}
					class="lc-button-neutral inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--lc-border-soft)] px-2.5 py-1 text-xs font-medium"
					data-testid="discussion-quote-push-settings"
					title="인용 알림 설정"
				>
					<FontAwesomeIcon icon={faBell} class="h-3 w-3" />
					<span class="hidden sm:inline">인용 알림</span>
				</button>
			{/if}
			{#if thread.isLocked}
				<span
					class="lc-chip-muted inline-flex items-center gap-1 rounded-lg border border-[var(--lc-border-soft)] px-2.5 py-1 text-xs font-semibold"
					data-testid="discussion-thread-locked-indicator"
					title="관리자가 잠근 토론은 발제자가 직접 상태를 변경할 수 없습니다."
				>
					<FontAwesomeIcon icon={faLock} class="h-3 w-3" />
					관리자가 잠금
				</span>
			{:else}
				<button
					data-testid="lib-components-discussions-threaddetailview-button-177"
					type="button"
					onclick={() => onToggleStatus?.(thread)}
					class="lc-button-neutral inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--lc-border-soft)] px-2.5 py-1 text-xs font-medium"
				>
					<FontAwesomeIcon
						icon={thread.status === DiscussionThreadStatus.OPEN ? faLock : faLockOpen}
						class="h-3 w-3"
					/>
					{thread.status === DiscussionThreadStatus.OPEN ? '토론 닫기' : '토론 다시 열기'}
				</button>
			{/if}
		</div>
	</div>

	<!-- Thread Info Box -->
	<div data-testid="discussion-thread-summary" class="lc-thread-heading">
		<p class="lc-text-accent mb-3 text-sm font-semibold">토론 주제</p>
		<div class="flex flex-wrap items-center gap-2">
			{#if thread.status === DiscussionThreadStatus.OPEN}
				<span
					class="lc-chip-success inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
				>
					<span class="lc-dot-success h-1.5 w-1.5 rounded-full"></span>
					토론 진행 중
				</span>
			{:else}
				<span
					class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
				>
					<FontAwesomeIcon icon={faLock} class="h-2.5 w-2.5" />
					토론 닫힘
				</span>
			{/if}
			{#if thread.isLocked}
				<span
					class="lc-chip-muted inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
				>
					<FontAwesomeIcon icon={faLock} class="h-2.5 w-2.5" />
					관리자 잠금
				</span>
			{/if}
			<span
				class="lc-chip-blue inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
			>
				<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
				의견 {thread.commentCount.toLocaleString('ko-KR')}개
			</span>
		</div>
		<h2 class="lc-text-primary mt-3 text-2xl leading-snug font-bold wrap-anywhere sm:text-3xl">
			{thread.title}
		</h2>
		<div class="lc-text-muted mt-3 flex flex-wrap items-center gap-2 text-sm">
			<span
				>작성자: <strong class="text-[var(--lc-text-primary)]">{thread.authorNickname}</strong
				></span
			>
			<span class="font-mono">({thread.authorIpMasked})</span>
		</div>
	</div>

	<!-- Comments List -->
	<div class="lc-flat-list" data-testid="discussion-comment-list">
		{#each comments as comment (comment.id)}
			<CommentItem
				{comment}
				allComments={comments}
				isThreadClosed={thread.status === DiscussionThreadStatus.CLOSED}
				onQuote={handleQuote}
				onEdit={(c) => onEditComment?.(c)}
				onDelete={(c) => onDeleteComment?.(c)}
			/>
		{/each}
	</div>
	<div
		bind:this={commentsLoadSentinel}
		class="mt-0! min-h-8"
		data-testid="discussion-comment-loading-region"
		data-loading-region
		aria-busy={isLoadingMoreComments}
	>
		{#if isLoadingMoreComments}
			<div
				class="lc-flat-list border-[var(--lc-border-soft)]"
				class:border-t={comments.length > 0}
				data-testid="discussion-comment-skeletons"
				data-loading-skeleton
				aria-hidden="true"
			>
				{#each [0, 1, 2] as skeleton (skeleton)}
					<div
						class="lc-flat-list-row"
						aria-hidden="true"
						data-testid="discussion-comment-skeleton"
					>
						<div class="mb-3 space-y-1" data-testid="discussion-skeleton-header">
							<div class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
								<div class="flex min-h-11 min-w-11 items-center justify-center">
									<div
										class="h-3.5 w-6 rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse"
									></div>
								</div>
								<div
									class="h-3.5 w-16 rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse"
								></div>
								<div
									class="h-3.5 w-24 rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse"
								></div>
							</div>
							<div class="flex h-5 items-center" data-testid="discussion-skeleton-time">
								<div
									class="h-3.5 w-40 max-w-full rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse"
								></div>
							</div>
						</div>
						<div data-testid="discussion-skeleton-body">
							{#each ['w-11/12', 'w-4/5'] as width (width)}
								<div class="flex h-[1.625rem] items-center">
									<div
										class={`h-4 rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse ${width}`}
									></div>
								</div>
							{/each}
						</div>
						{#if thread.status === DiscussionThreadStatus.OPEN}
							<div
								class="mt-3 flex flex-wrap items-center gap-1"
								data-testid="discussion-skeleton-actions"
							>
								{#each [0, 1, 2] as action (action)}
									<div class="flex min-h-11 items-center px-2">
										<div
											class="h-3.5 w-10 rounded bg-[var(--lc-surface-muted)] motion-safe:animate-pulse"
										></div>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<AsyncReadStatus
		pending={isLoadingMoreComments}
		label="의견을 불러오는 중"
		testId="discussion-comment-loading-status"
	/>

	<!-- Reply Box -->
	{#if thread.status === DiscussionThreadStatus.OPEN}
		<section
			data-testid="discussion-reply-form"
			class="lc-discussion-composer"
			aria-labelledby="discussion-reply-heading"
		>
			<header class="mb-5">
				<h3 id="discussion-reply-heading" class="lc-text-primary text-xl font-bold">
					새 의견 작성
				</h3>
				<p id="discussion-reply-guidance" class="lc-text-secondary mt-2 text-sm leading-relaxed">
					토론에 의견을 남겨 주세요. 이전 의견의 ‘인용’ 버튼으로 대화를 이어갈 수 있습니다.
				</p>
			</header>

			{#if replyErrorMessage}
				<FormFeedback
					message={replyErrorMessage}
					id="reply-validation-error"
					revision={validationRevision}
					testId="discussion-reply-error"
				/>
			{/if}

			<form
				data-testid="lib-components-discussions-threaddetailview-form-334"
				oninput={(event) => {
					const fields = { password: 'reply-password-input', content: 'reply-content-input' };
					if (invalidField && (event.target as HTMLElement).id !== fields[invalidField]) return;
					replyErrorMessage = '';
					invalidField = null;
				}}
				onsubmit={(e) => {
					e.preventDefault();
					handleCommentSubmit();
				}}
				class="space-y-5"
			>
				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div>
						<label
							for="reply-nickname-input"
							class="lc-text-primary mb-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold"
						>
							<FontAwesomeIcon icon={faUser} class="h-3.5 w-3.5 shrink-0" />
							닉네임 (미입력 시 '익명')
						</label>
						<input
							id="reply-nickname-input"
							data-testid="discussion-reply-nickname"
							type="text"
							bind:value={replyNickname}
							disabled={isSubmittingComment || isRateLimited}
							maxlength="30"
							placeholder="익명"
							class="min-h-11 w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2.5 text-base text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
						/>
					</div>
					<div>
						<label
							for="reply-password-input"
							class="lc-text-primary mb-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold"
						>
							<FontAwesomeIcon icon={faKey} class="h-3.5 w-3.5 shrink-0" />
							비밀번호 (수정/삭제용) <span class="lc-text-danger">*</span>
						</label>
						<input
							id="reply-password-input"
							aria-invalid={Boolean(replyErrorMessage) && invalidField === 'password'}
							aria-describedby={replyErrorMessage && invalidField === 'password'
								? 'reply-validation-error'
								: undefined}
							data-testid="discussion-reply-password"
							type="password"
							bind:value={replyPassword}
							disabled={isSubmittingComment || isRateLimited}
							minlength="4"
							maxlength="64"
							placeholder="4자 이상"
							class="min-h-11 w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2.5 text-base text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
						/>
					</div>
				</div>

				<div>
					<label
						for="reply-content-input"
						class="lc-text-primary mb-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold"
					>
						의견 내용 <span class="lc-text-danger">*</span>
					</label>
					<textarea
						id="reply-content-input"
						aria-invalid={Boolean(replyErrorMessage) && invalidField === 'content'}
						aria-describedby={`discussion-reply-guidance discussion-reply-privacy${replyErrorMessage && invalidField === 'content' ? ' reply-validation-error' : ''}`}
						data-testid="discussion-reply-content"
						bind:value={replyContent}
						disabled={isSubmittingComment || isRateLimited}
						rows="5"
						maxlength="5000"
						placeholder="이 토론에 대한 의견을 작성해 주세요."
						class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] p-3 text-base text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
					></textarea>
					<div
						class="lc-text-muted mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 text-sm leading-relaxed"
					>
						<span id="discussion-reply-privacy"
							>* 작성자 식별을 위해 IP 주소 일부(예: 123.45.***.***)가 표시됩니다.</span
						>
						<span class="ml-auto shrink-0 tabular-nums">{replyContent.length}/5000</span>
					</div>
				</div>

				<div class="flex justify-end">
					<button
						type="submit"
						disabled={isSubmittingComment || isRateLimited}
						data-testid="discussion-reply-submit"
						class="lc-button-primary inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold disabled:opacity-50 sm:w-auto"
					>
						{#if isSubmittingComment}
							<FontAwesomeIcon icon={faSpinner} class="h-3 w-3 animate-spin" />
							<span>{verificationState.message ? '보안 검증 중...' : '등록 중...'}</span>
						{:else if isRateLimited}
							<span>잠시 후 다시 시도</span>
						{:else}
							<FontAwesomeIcon icon={faPaperPlane} class="h-3 w-3" />
							<span>의견 등록하기</span>
						{/if}
					</button>
				</div>
				{#if isSubmittingComment && verificationState.message}
					<div role="status" aria-live="polite" data-testid="discussion-security-status">
						<VerificationStatus {...verificationState} />
					</div>
				{/if}
			</form>
		</section>
	{:else}
		<div
			class="mt-4 rounded-xl border border-(--lc-border-soft) bg-(--lc-surface-muted) p-4 text-center text-xs text-(--lc-text-muted)"
		>
			<div class="flex items-center justify-center gap-1.5">
				<FontAwesomeIcon icon={faLock} class="h-3.5 w-3.5 shrink-0" />
				<span>
					{thread.isLocked
						? '관리자가 이 토론을 잠가 새 의견을 작성할 수 없습니다.'
						: '이 토론은 닫혔으므로 새 의견을 작성할 수 없습니다.'}
				</span>
			</div>
		</div>
	{/if}
</div>

<style>
	.lc-discussion-composer {
		margin-top: 2rem;
		padding: clamp(1rem, 2.5vw, 1.5rem);
		background: var(--lc-surface-muted);
		border-top: 1px solid var(--lc-border-soft);
	}

	.lc-thread-heading {
		padding-block: 0.75rem 1.5rem;
		border-bottom: 1px solid var(--lc-border-soft);
	}
</style>
