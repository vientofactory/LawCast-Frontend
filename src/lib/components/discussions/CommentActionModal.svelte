<script lang="ts">
	import FormFeedback from '#lib/components/FormFeedback.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faKey,
		faPenToSquare,
		faTrash,
		faLock,
		faLockOpen,
		faSpinner
	} from '@fortawesome/free-solid-svg-icons';
	import {
		DiscussionThreadStatus,
		type DiscussionComment,
		type DiscussionThread
	} from '#lib/types/api.ts';
	import ModalShell from '#lib/components/ModalShell.svelte';

	let {
		isOpen = $bindable(false),
		mode = 'delete-comment',
		targetComment = null,
		targetThread = null,
		isSubmitting = false,
		isRateLimited = false,
		externalErrorMessage = '',
		onSubmitEdit,
		onSubmitDelete,
		onSubmitToggleStatus,
		onClose
	}: {
		isOpen?: boolean;
		mode?: 'edit-comment' | 'delete-comment' | 'toggle-thread-status';
		targetComment?: DiscussionComment | null;
		targetThread?: DiscussionThread | null;
		isSubmitting?: boolean;
		isRateLimited?: boolean;
		externalErrorMessage?: string;
		onSubmitEdit?: (data: { commentId: number; password: string; content: string }) => void;
		onSubmitDelete?: (data: { commentId: number; password: string }) => void;
		onSubmitToggleStatus?: (data: {
			threadId: number;
			password: string;
			status: DiscussionThreadStatus;
		}) => void;
		onClose?: () => void;
	} = $props();

	let password = $state('');
	let editContent = $state('');
	let errorMessage = $state('');
	let invalidField = $state<'password' | 'content' | null>(null);
	let validationRevision = $state(0);

	$effect(() => {
		if (externalErrorMessage) {
			errorMessage = externalErrorMessage;
		}
	});

	$effect(() => {
		if (isOpen && targetComment && mode === 'edit-comment') {
			editContent = targetComment.content;
			password = '';
			errorMessage = externalErrorMessage || '';
		} else if (isOpen) {
			password = '';
			errorMessage = externalErrorMessage || '';
		}
	});

	function handleClose() {
		if (isSubmitting) return;
		password = '';
		editContent = '';
		errorMessage = '';
		isOpen = false;
		onClose?.();
	}

	function handleSubmit() {
		validationRevision++;
		invalidField = null;
		errorMessage = '';
		if (!password || password.length < 4) {
			invalidField = 'password';
			errorMessage = '비밀번호를 입력해 주세요.';
			return;
		}

		if (mode === 'edit-comment' && targetComment) {
			if (!editContent.trim() || editContent.trim().length < 2) {
				invalidField = 'content';
				errorMessage = '수정할 내용을 2자 이상 입력해 주세요.';
				return;
			}
			onSubmitEdit?.({
				commentId: targetComment.id,
				password,
				content: editContent.trim()
			});
		} else if (mode === 'delete-comment' && targetComment) {
			onSubmitDelete?.({
				commentId: targetComment.id,
				password
			});
		} else if (mode === 'toggle-thread-status' && targetThread) {
			const nextStatus =
				targetThread.status === DiscussionThreadStatus.OPEN
					? DiscussionThreadStatus.CLOSED
					: DiscussionThreadStatus.OPEN;
			onSubmitToggleStatus?.({
				threadId: targetThread.id,
				password,
				status: nextStatus
			});
		}
	}
</script>

<ModalShell
	{isOpen}
	labelledBy="discussion-action-title"
	maxWidthClass="max-w-md"
	closeDisabled={isSubmitting}
	onClose={handleClose}
>
	{#snippet icon()}
		<div
			class={`inline-flex shrink-0 ${
				mode === 'delete-comment'
					? 'lc-text-danger'
					: mode === 'edit-comment'
						? 'lc-text-accent'
						: 'lc-text-warning'
			}`}
		>
			<FontAwesomeIcon
				icon={mode === 'delete-comment'
					? faTrash
					: mode === 'edit-comment'
						? faPenToSquare
						: targetThread?.status === DiscussionThreadStatus.OPEN
							? faLock
							: faLockOpen}
				class="h-4 w-4"
			/>
		</div>
	{/snippet}
	{#snippet title()}
		<span>
			{#if mode === 'edit-comment'}
				의견 수정 (#{targetComment?.sequence})
			{:else if mode === 'delete-comment'}
				의견 삭제 (#{targetComment?.sequence})
			{:else}
				토론 상태 변경 ({targetThread?.status === DiscussionThreadStatus.OPEN
					? '토론 닫기'
					: '토론 다시 열기'})
			{/if}
		</span>
	{/snippet}
	{#snippet subtitle()}
		<span>작성할 때 등록한 비밀번호를 입력해 주세요.</span>
	{/snippet}

	{#if errorMessage}
		<FormFeedback
			message={errorMessage}
			id="comment-action-validation-error"
			revision={validationRevision}
			testId="discussion-action-error"
		/>
	{/if}

	<form
		data-testid="lib-components-discussions-commentactionmodal-form-176"
		oninput={(event) => {
			const fields = { password: 'action-password-input', content: 'edit-comment-content' };
			if (invalidField && (event.target as HTMLElement).id !== fields[invalidField]) return;
			errorMessage = '';
			invalidField = null;
		}}
		onsubmit={(e) => {
			e.preventDefault();
			handleSubmit();
		}}
		class="space-y-4"
	>
		{#if mode === 'edit-comment'}
			<div>
				<label for="edit-comment-content" class="lc-text-primary mb-1 block text-xs font-semibold">
					수정할 내용 <span class="lc-text-danger">*</span>
				</label>
				<textarea
					data-testid="lib-components-discussions-commentactionmodal-textarea-194"
					id="edit-comment-content"
					aria-invalid={Boolean(errorMessage) && invalidField === 'content'}
					aria-describedby={errorMessage && invalidField === 'content'
						? 'comment-action-validation-error'
						: undefined}
					bind:value={editContent}
					disabled={isSubmitting}
					rows="4"
					maxlength="5000"
					class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] p-3 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
				></textarea>
				<div class="lc-text-dim mt-1 text-right text-xs">
					{editContent.length}/5000
				</div>
			</div>
		{:else if mode === 'delete-comment'}
			<div
				class="rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-inset)] p-3 text-xs leading-relaxed text-[var(--lc-text-secondary)]"
			>
				<p class="lc-text-danger font-semibold">안내</p>
				<p class="mt-1">
					토론 맥락을 유지하기 위해 의견을 삭제하면 본문 대신 삭제 안내가 표시되고 의견의 자리는
					남습니다(소프트 삭제).
				</p>
			</div>
		{:else if mode === 'toggle-thread-status'}
			<div
				class="rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-inset)] p-3 text-xs leading-relaxed text-[var(--lc-text-secondary)]"
			>
				<p class="font-semibold text-[var(--lc-text-primary)]">안내</p>
				<p class="mt-1">
					{targetThread?.status === DiscussionThreadStatus.OPEN
						? '토론을 닫으면 추가 의견 작성이 제한됩니다. 토론 개설 시 입력한 비밀번호가 필요합니다.'
						: '닫힌 토론을 다시 열면 참여자가 추가 의견을 작성할 수 있습니다.'}
				</p>
			</div>
		{/if}

		<div>
			<label for="action-password-input" class="lc-text-primary mb-1 block text-xs font-semibold">
				<FontAwesomeIcon icon={faKey} class="mr-1 h-3 w-3" />
				비밀번호 <span class="lc-text-danger">*</span>
			</label>
			<input
				data-testid="lib-components-discussions-commentactionmodal-input-238"
				id="action-password-input"
				aria-invalid={Boolean(errorMessage) && invalidField === 'password'}
				aria-describedby={errorMessage && invalidField === 'password'
					? 'comment-action-validation-error'
					: undefined}
				type="password"
				bind:value={password}
				disabled={isSubmitting || isRateLimited}
				maxlength="64"
				placeholder="비밀번호 입력"
				class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
			/>
		</div>

		<div class="flex justify-end gap-2 pt-2">
			<button
				data-testid="lib-components-discussions-commentactionmodal-button-254"
				type="button"
				onclick={handleClose}
				disabled={isSubmitting}
				class="lc-button-neutral cursor-pointer rounded-lg border border-[var(--lc-border-soft)] px-4 py-2 text-xs font-semibold"
			>
				취소
			</button>
			<button
				data-testid="lib-components-discussions-commentactionmodal-button-262"
				type="submit"
				disabled={isSubmitting || isRateLimited}
				class={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
					mode === 'delete-comment'
						? 'lc-button-danger  transition-colors  disabled:opacity-50'
						: 'lc-button-primary disabled:opacity-50'
				}`}
			>
				{#if isSubmitting}
					<FontAwesomeIcon icon={faSpinner} class="h-3 w-3 animate-spin" />
					<span>처리 중...</span>
				{:else if mode === 'edit-comment'}
					<FontAwesomeIcon icon={faPenToSquare} class="h-3 w-3" />
					<span>수정 완료</span>
				{:else if mode === 'delete-comment'}
					<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
					<span>삭제 확인</span>
				{:else}
					<span>확인</span>
				{/if}
			</button>
		</div>
	</form>
</ModalShell>
