<script lang="ts">
	import VerificationStatus from '#lib/components/VerificationStatus.svelte';
	import {
		createVerificationState,
		type VerificationState
	} from '#lib/utils/verification-status.ts';
	import FormFeedback from '#lib/components/FormFeedback.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faComments,
		faLock,
		faPaperPlane,
		faUser,
		faSpinner
	} from '@fortawesome/free-solid-svg-icons';
	import type { CreateThreadPayload } from '#lib/types/api.ts';
	import ModalShell from '#lib/components/ModalShell.svelte';

	let {
		isOpen = false,
		isSubmitting = false,
		verificationState = createVerificationState(),
		isRateLimited = false,
		externalErrorMessage = '',
		onSubmit,
		onClose
	}: {
		isOpen?: boolean;
		isSubmitting?: boolean;
		verificationState?: VerificationState;
		isRateLimited?: boolean;
		externalErrorMessage?: string;
		onSubmit?: (payload: Omit<CreateThreadPayload, 'proof'>) => void;
		onClose?: () => void;
	} = $props();

	// NOTE: must not be named `title` — the `{#snippet title()}` passed to ModalShell below
	// would shadow it in the children scope, making `bind:value` write to the snippet
	// function instead of this state (validation then always saw an empty string).
	let threadTitle = $state('');
	let authorNickname = $state('');
	let password = $state('');
	let content = $state('');
	let errorMessage = $state('');
	let invalidField = $state<'password' | 'content' | 'title' | null>(null);
	let validationRevision = $state(0);

	$effect(() => {
		if (externalErrorMessage) {
			errorMessage = externalErrorMessage;
		}
	});

	$effect(() => {
		if (isOpen) {
			if (!externalErrorMessage) {
				errorMessage = '';
			}
		}
	});

	function handleClose() {
		if (isSubmitting) return;
		threadTitle = '';
		authorNickname = '';
		password = '';
		content = '';
		errorMessage = '';
		onClose?.();
	}

	function handleSubmit() {
		if (isSubmitting || isRateLimited) return;
		validationRevision++;
		invalidField = null;
		errorMessage = '';
		if (!threadTitle.trim() || threadTitle.trim().length < 2) {
			invalidField = 'title';
			errorMessage = '토론 주제를 2자 이상 입력해 주세요.';
			return;
		}
		if (!password || password.length < 4) {
			invalidField = 'password';
			errorMessage = '비밀번호를 4자 이상 입력해 주세요 (수정/삭제 시 필요).';
			return;
		}
		if (!content.trim() || content.trim().length < 2) {
			invalidField = 'content';
			errorMessage = '첫 발언 내용을 2자 이상 입력해 주세요.';
			return;
		}

		onSubmit?.({
			title: threadTitle.trim(),
			authorNickname: authorNickname.trim() || undefined,
			password,
			content: content.trim()
		});
	}
</script>

<ModalShell
	{isOpen}
	labelledBy="new-thread-title"
	testId="discussion-new-thread-modal"
	closeDisabled={isSubmitting}
	onClose={handleClose}
>
	{#snippet icon()}
		<div class="lc-text-accent inline-flex shrink-0">
			<FontAwesomeIcon icon={faComments} class="h-4 w-4" />
		</div>
	{/snippet}
	{#snippet title()}
		<span>새 토론 주제 개설</span>
	{/snippet}
	{#snippet subtitle()}
		<span>법률안에 대한 새로운 토론 주제를 등록합니다.</span>
	{/snippet}

	{#if errorMessage}
		<FormFeedback
			message={errorMessage}
			id="thread-validation-error"
			revision={validationRevision}
			testId="discussion-new-thread-error"
		/>
	{/if}

	<form
		data-testid="lib-components-discussions-newthreadmodal-form-127"
		oninput={(event) => {
			const fields = {
				title: 'thread-title-input',
				password: 'thread-password-input',
				content: 'thread-content-input'
			};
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
		<div>
			<label for="thread-title-input" class="lc-text-primary mb-1 block text-xs font-semibold">
				토론 주제 <span class="lc-text-danger">*</span>
			</label>
			<input
				id="thread-title-input"
				aria-invalid={Boolean(errorMessage) && invalidField === 'title'}
				aria-describedby={errorMessage && invalidField === 'title'
					? 'thread-validation-error'
					: undefined}
				data-testid="discussion-new-thread-title"
				type="text"
				bind:value={threadTitle}
				disabled={isSubmitting || isRateLimited}
				maxlength="150"
				placeholder="예: ○○ 개정안의 실효성에 대한 의견"
				class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
			/>
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label for="thread-author-input" class="lc-text-primary mb-1 block text-xs font-semibold">
					<FontAwesomeIcon icon={faUser} class="mr-1 h-3 w-3" />
					닉네임 (미입력 시 '익명')
				</label>
				<input
					id="thread-author-input"
					data-testid="discussion-new-thread-nickname"
					type="text"
					bind:value={authorNickname}
					disabled={isSubmitting}
					maxlength="30"
					placeholder="익명"
					class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
				/>
			</div>
			<div>
				<label for="thread-password-input" class="lc-text-primary mb-1 block text-xs font-semibold">
					<FontAwesomeIcon icon={faLock} class="mr-1 h-3 w-3" />
					비밀번호 (수정/삭제용) <span class="lc-text-danger">*</span>
				</label>
				<input
					id="thread-password-input"
					aria-invalid={Boolean(errorMessage) && invalidField === 'password'}
					aria-describedby={errorMessage && invalidField === 'password'
						? 'thread-validation-error'
						: undefined}
					data-testid="discussion-new-thread-password"
					type="password"
					bind:value={password}
					disabled={isSubmitting}
					minlength="4"
					maxlength="64"
					placeholder="4자 이상"
					class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] px-3 py-2 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
				/>
			</div>
		</div>

		<div>
			<label for="thread-content-input" class="lc-text-primary mb-1 block text-xs font-semibold">
				첫 번째 의견 내용 <span class="lc-text-danger">*</span>
			</label>
			<textarea
				id="thread-content-input"
				aria-invalid={Boolean(errorMessage) && invalidField === 'content'}
				aria-describedby={errorMessage && invalidField === 'content'
					? 'thread-validation-error'
					: undefined}
				data-testid="discussion-new-thread-content"
				bind:value={content}
				disabled={isSubmitting}
				rows="5"
				maxlength="5000"
				placeholder="토론을 시작하는 이유와 의견을 작성해 주세요."
				class="w-full rounded-lg border border-[var(--lc-border-soft)] bg-[var(--lc-surface-primary)] p-3 text-sm text-[var(--lc-text-primary)] placeholder-[var(--lc-text-dim)] focus:border-[var(--lc-text-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-text-accent)]"
			></textarea>
			<div class="lc-text-dim mt-1 flex justify-between gap-2 text-xs">
				<span>* 작성자 식별을 위해 IP 주소 일부(예: 123.45.***.***)가 표시됩니다.</span>
				<span class="shrink-0 whitespace-nowrap">{content.length}/5000</span>
			</div>
		</div>

		{#if isSubmitting && verificationState.message}
			<div role="status" aria-live="polite" data-testid="discussion-security-status">
				<VerificationStatus {...verificationState} />
			</div>
		{/if}

		<div class="flex justify-end gap-2 pt-2">
			<button
				data-testid="lib-components-discussions-newthreadmodal-button-235"
				type="button"
				onclick={handleClose}
				disabled={isSubmitting}
				class="lc-button-neutral cursor-pointer rounded-lg border border-[var(--lc-border-soft)] px-4 py-2 text-xs font-semibold"
			>
				취소
			</button>
			<button
				type="submit"
				data-testid="discussion-new-thread-submit"
				disabled={isSubmitting || isRateLimited}
				class="lc-button-primary inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
			>
				{#if isSubmitting}
					<FontAwesomeIcon icon={faSpinner} class="h-3 w-3 animate-spin" />
					<span>{verificationState.message ? '보안 검증 중...' : '개설 중...'}</span>
				{:else}
					<FontAwesomeIcon icon={faPaperPlane} class="h-3 w-3" />
					<span>토론 개설하기</span>
				{/if}
			</button>
		</div>
	</form>
</ModalShell>
