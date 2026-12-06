<script lang="ts">
	import { executeRecaptcha } from '#lib/recaptcha.ts';
	import {
		applyVerificationStatus,
		createVerificationState
	} from '#lib/utils/verification-status.ts';
	import LoadFailureState from '#lib/components/LoadFailureState.svelte';
	import Alert from '#lib/components/Alert.svelte';
	import { tick, untrack, onDestroy } from 'svelte';
	import {
		RealtimeRead,
		activateRealtimeRead,
		freshFetch
	} from '#lib/utils/realtime-read.svelte.ts';
	import { goto } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faComments, faRotateRight } from '@fortawesome/free-solid-svg-icons';
	import { apiClient, getRateLimitRetryAfter, isRateLimitError } from '#lib/api/client.ts';
	import { toUserFacingErrorMessage } from '#lib/utils/error-message.util.ts';
	import type { DiscussionThreadListResponse, CreateThreadPayload } from '#lib/types/api.ts';
	import ThreadListView from './ThreadListView.svelte';
	import type { Component, ComponentProps } from 'svelte';
	import type NewThreadModal from './NewThreadModal.svelte';

	const LOADING_LABEL = '불러오는 중…';

	let {
		noticeNum,
		onTotalChange
	}: {
		noticeNum: number;
		onTotalChange?: (total: number | null) => void;
	} = $props();
	const read = new RealtimeRead<DiscussionThreadListResponse>(
		(signal) => apiClient.getNoticeDiscussions(noticeNum, {}, freshFetch(signal)),
		'토론 목록을 불러오지 못했습니다.'
	);
	activateRealtimeRead(read, 30000, false);
	let threads = $derived(read.data?.items ?? []);
	let totalThreads = $derived(read.data?.total ?? 0);
	let isLoadingThreads = $derived(read.loading);
	$effect(() => {
		const owner = noticeNum;
		untrack(() => {
			read.reset();
			onTotalChange?.(null);
			if (owner > 0) void read.refresh();
		});
		return () => read.dispose();
	});
	$effect(() => {
		onTotalChange?.(read.data?.total ?? null);
	});

	let isNewThreadModalOpen = $state(false);
	let isSubmittingNewThread = $state(false);
	let verificationState = $state(createVerificationState());
	let newThreadErrorMessage = $state('');
	let NewThreadModalComponent: Component<ComponentProps<typeof NewThreadModal>> | null =
		$state(null);

	let errorMessage = $derived(read.error?.message ?? '');
	let listFailure = $derived(read.error);
	let successMessage = $state('');
	let rateLimitRemaining = $state(0);
	let rateLimitTimer: ReturnType<typeof setInterval> | null = $state(null);
	onDestroy(() => {
		if (rateLimitTimer) clearInterval(rateLimitTimer);
	});

	function showSuccess(msg: string) {
		successMessage = msg;
	}

	function discussionErrorMessage(error: unknown, fallback: string): string {
		if (!isRateLimitError(error)) {
			if (rateLimitTimer) clearInterval(rateLimitTimer);
			rateLimitRemaining = 0;
			// Raw error text is logged by callers; the banner gets Korean guidance only.
			return toUserFacingErrorMessage(error, fallback);
		}

		const retryAfter = getRateLimitRetryAfter(error);
		startRateLimitCooldown(retryAfter);
		return `요청이 너무 많습니다. ${retryAfter}초 후 다시 시도해 주세요.`;
	}

	function startRateLimitCooldown(seconds: number): void {
		rateLimitRemaining = seconds;
		if (rateLimitTimer) clearInterval(rateLimitTimer);
		rateLimitTimer = setInterval(() => {
			rateLimitRemaining = Math.max(0, rateLimitRemaining - 1);
			if (rateLimitRemaining === 0 && rateLimitTimer) {
				clearInterval(rateLimitTimer);
				rateLimitTimer = null;
			}
		}, 1000);
	}

	const loadThreads = () => read.refresh();
	let hasLoaded = $derived(read.data !== undefined);

	// Mount the modal with isOpen=false first so the intro transition still fires on first open.
	async function openNewThreadModal() {
		newThreadErrorMessage = '';
		if (!NewThreadModalComponent) {
			const mod = await import('./NewThreadModal.svelte');
			NewThreadModalComponent = mod.default;
			await tick();
		}
		isNewThreadModalOpen = true;
	}

	function handleSelectThread(threadId: number) {
		goto(`/notices/${noticeNum}/discussions/${threadId}`);
	}

	async function handleCreateThread(payload: Omit<CreateThreadPayload, 'proof'>) {
		if (isSubmittingNewThread) return;
		isSubmittingNewThread = true;
		verificationState = createVerificationState('보안 검증을 준비하고 있어요...');
		newThreadErrorMessage = '';
		try {
			const proof = await executeRecaptcha('discussion-thread', (status) => {
				verificationState = applyVerificationStatus(verificationState, status);
			});
			verificationState = createVerificationState();
			const res = await apiClient.createNoticeDiscussion(noticeNum, { ...payload, proof });
			isNewThreadModalOpen = false;
			if (typeof sessionStorage !== 'undefined') {
				sessionStorage.setItem(`lawcast-new-discussion:${res.thread.id}`, '1');
			}
			showSuccess('새 토론 주제가 개설되었습니다.');
			await goto(`/notices/${noticeNum}/discussions/${res.thread.id}`);
		} catch (err: unknown) {
			console.error('Failed to create thread:', err);
			newThreadErrorMessage = discussionErrorMessage(err, '토론 개설 중 오류가 발생했습니다.');
		} finally {
			isSubmittingNewThread = false;
			verificationState = createVerificationState();
		}
	}
</script>

<section id="notice-discussions" data-testid="notice-discussions" class="lc-section relative">
	<div class="mb-4 flex items-center justify-between border-b border-[var(--lc-border-soft)] pb-4">
		<div class="flex items-center gap-2.5">
			<div class="lc-text-accent inline-flex shrink-0">
				<FontAwesomeIcon icon={faComments} class="h-5 w-5" />
			</div>
			<div>
				<h2 class="lc-text-primary text-lg font-bold">의견 및 토론</h2>
				<p class="lc-text-muted text-xs">해당 법률안에 대한 의견과 토론을 나누는 공간입니다.</p>
			</div>
		</div>
		<button
			type="button"
			onclick={loadThreads}
			disabled={isLoadingThreads || rateLimitRemaining > 0 || read.retryAfter > 0}
			title="새로고침"
			aria-label={isLoadingThreads ? `토론 목록을 ${LOADING_LABEL}` : '새로고침'}
			aria-busy={isLoadingThreads}
			data-testid="notice-discussions-refresh"
			class="lc-discussion-refresh-button lc-button-neutral inline-grid cursor-pointer items-center rounded-lg border border-[var(--lc-border-soft)] px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
		>
			<span
				aria-hidden="true"
				class="invisible col-start-1 row-start-1 inline-flex items-center gap-1.5"
			>
				<span class="h-3.5 w-3.5"></span>
				<span class="hidden sm:inline">{LOADING_LABEL}</span>
			</span>
			<span class="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5">
				<span class="lc-discussion-refresh-icon" data-testid="notice-discussions-refresh-icon">
					<FontAwesomeIcon icon={faRotateRight} class="h-3.5 w-3.5" />
				</span>
				<span class="hidden sm:inline" data-testid="notice-discussions-refresh-label">
					{isLoadingThreads ? LOADING_LABEL : '새로고침'}
				</span>
			</span>
		</button>
	</div>

	{#if successMessage}
		<Alert type="success" message={successMessage} onDismiss={() => (successMessage = '')} />
	{/if}

	{#if errorMessage && !listFailure}
		<Alert
			type="error"
			message={errorMessage}
			onDismiss={() => (errorMessage = '')}
			testId="discussion-error-banner"
		/>
	{/if}

	<LoadFailureState
		error={listFailure && (listFailure.status !== 429 || read.retryAfter === 0)
			? listFailure
			: null}
		retryAfter={Math.max(rateLimitRemaining, read.retryAfter)}
		onRetry={loadThreads}
		isRetrying={isLoadingThreads}
	/>
	<ThreadListView
		{threads}
		total={totalThreads}
		{hasLoaded}
		failed={Boolean(read.error)}
		isLoading={isLoadingThreads}
		rateLimitRemaining={Math.max(rateLimitRemaining, read.retryAfter)}
		onOpenNewThreadModal={openNewThreadModal}
		onSelectThread={handleSelectThread}
	/>
</section>

<!-- Modals -->
{#if NewThreadModalComponent}
	<NewThreadModalComponent
		isOpen={isNewThreadModalOpen}
		isSubmitting={isSubmittingNewThread}
		{verificationState}
		isRateLimited={rateLimitRemaining > 0}
		externalErrorMessage={newThreadErrorMessage}
		onClose={() => (isNewThreadModalOpen = false)}
		onSubmit={handleCreateThread}
	/>
{/if}

<style>
	.lc-discussion-refresh-icon {
		display: inline-flex;
	}

	@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
		.lc-discussion-refresh-button:hover .lc-discussion-refresh-icon {
			animation: lc-discussion-refresh-turn 500ms ease-out 1;
		}
	}

	@keyframes lc-discussion-refresh-turn {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}
</style>
