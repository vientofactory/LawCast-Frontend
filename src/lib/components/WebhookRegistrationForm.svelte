<script lang="ts">
	import Alert from '#lib/components/Alert.svelte';
	import { apiClient } from '#lib/api/client.ts';
	import { executePowInWorker, type PowStatus } from '#lib/hashguard-worker.ts';
	import { applyPowStatus, createPowDisplayState } from '#lib/utils/pow-status.ts';
	import { validateDiscordWebhookUrl, normalizeWebhookUrl } from '#lib/utils/helpers.ts';
	import WebhookGuide from './WebhookGuide.svelte';
	import PoWChallengeStatus from './PoWChallengeStatus.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faSpinner, faShieldHalved, faPlus } from '@fortawesome/free-solid-svg-icons';
	import { faDiscord } from '@fortawesome/free-brands-svg-icons';
	import type { SystemStats } from '#lib/types/api.ts';

	let {
		isInitialLoading = false,
		stats,
		onSuccess = () => {},
		onError = () => {},
		onClearMessage = () => {},
		onWebhookRegistered = () => {}
	}: {
		isInitialLoading?: boolean;
		stats?: SystemStats;
		onSuccess?: (message: string) => void;
		onError?: (message: string) => void;
		onClearMessage?: () => void;
		onWebhookRegistered?: () => void;
	} = $props();

	let newWebhookUrl = $state('');
	let isSubmitting = $state(false);
	let isSolvingPoW = $state(false);
	let feedback: { type: 'success' | 'error'; message: string } | null = $state(null);
	let powState = $state(createPowDisplayState());

	function clearFeedback() {
		feedback = null;
		onClearMessage();
	}

	function showFeedback(type: 'success' | 'error', message: string) {
		feedback = { type, message };
		if (type === 'success') onSuccess(message);
		else onError(message);
	}

	function updatePowStatus(status: PowStatus) {
		powState = applyPowStatus(powState, status);
	}

	async function addWebhook() {
		// Webhook URL validation
		const validation = validateDiscordWebhookUrl(newWebhookUrl);
		if (!validation.isValid) {
			showFeedback('error', validation.message || '올바르지 않은 웹훅 URL입니다.');
			return;
		}

		// Prevent duplicate submission
		if (isSubmitting || isSolvingPoW) {
			return;
		}

		isSubmitting = true;
		clearFeedback();

		try {
			// Run spam-prevention checks
			isSolvingPoW = true;
			powState = createPowDisplayState('보안 검증을 준비하고 있어요...');

			const proof = await executePowInWorker('webhook-registration', updatePowStatus);
			isSolvingPoW = false;
			powState = createPowDisplayState();

			// Normalize URL
			const normalizedUrl = normalizeWebhookUrl(newWebhookUrl);

			const result = await apiClient.registerWebhook({
				url: normalizedUrl,
				proof: proof
			});

			if (result.success) {
				showFeedback('success', result.message || '웹훅이 등록되었습니다.');
				newWebhookUrl = '';
				onWebhookRegistered(); // Notify the parent so its stats refresh.
			} else {
				showFeedback('error', result.message || '웹훅 등록에 실패했습니다.');
			}
		} catch (err: unknown) {
			isSolvingPoW = false;
			powState = createPowDisplayState();
			if (err instanceof Error) {
				showFeedback('error', err.message);
			} else {
				showFeedback('error', '예상치 못한 오류가 발생했습니다.');
			}
		} finally {
			isSubmitting = false;
			if (!isSolvingPoW) {
				powState = createPowDisplayState();
			}
		}
	}
</script>

<div class="lc-form-section">
	<h2 class="lc-text-primary mb-6 flex items-center text-xl font-bold tracking-tight">
		<div class="lc-text-secondary mr-3 inline-flex shrink-0">
			<FontAwesomeIcon icon={faDiscord} class="h-5 w-5" />
		</div>
		디스코드 웹훅 등록
	</h2>

	{#if feedback}
		<Alert type={feedback.type} message={feedback.message} onDismiss={() => (feedback = null)} />
	{/if}

	<ul class="lc-text-secondary mb-6 space-y-2 text-sm">
		<li class="flex items-start">
			<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
			10분마다 자동으로 새로운 입법예고를 확인합니다
		</li>
		<li class="flex items-start">
			<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
			새로운 입법예고를 발견하면 디스코드 웹훅으로 알림을 전송합니다
		</li>
		<li class="flex items-start">
			<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
			로그인 없이 디스코드 웹훅 URL만 등록하면 됩니다
		</li>
		{#if stats}
			<li class="lc-text-accent flex items-start font-medium">
				<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
				현재 {stats.webhooks.active.toLocaleString('ko-KR')}개의 채널에 알림을 전송하고 있습니다
			</li>
		{/if}
	</ul>

	<form
		data-testid="lib-components-webhookregistrationform-form-141"
		onsubmit={(e) => {
			e.preventDefault();
			addWebhook();
		}}
		class="space-y-4"
	>
		<div>
			<label for="webhook-url" class="lc-text-secondary mb-2 block text-sm font-medium">
				웹훅 URL <span class="lc-text-danger">*</span>
			</label>
			<input
				data-testid="lib-components-webhookregistrationform-input-152"
				id="webhook-url"
				aria-invalid={Boolean(newWebhookUrl && !validateDiscordWebhookUrl(newWebhookUrl).isValid)}
				aria-describedby={newWebhookUrl && !validateDiscordWebhookUrl(newWebhookUrl).isValid
					? 'webhook-url-error'
					: undefined}
				type="url"
				bind:value={newWebhookUrl}
				placeholder="https://discord.com/api/webhooks/..."
				class="lc-input lc-input-focus w-full rounded-xl border-2 px-4 py-3 transition-all duration-200"
				maxlength="500"
				autocomplete="off"
				spellcheck="false"
				required
			/>
			{#if newWebhookUrl && !validateDiscordWebhookUrl(newWebhookUrl).isValid}
				<p id="webhook-url-error" class="lc-text-danger mt-1 text-sm">
					{validateDiscordWebhookUrl(newWebhookUrl).message}
				</p>
			{/if}
		</div>

		<button
			data-testid="lib-components-webhookregistrationform-button-174"
			type="submit"
			disabled={isSubmitting || isInitialLoading || isSolvingPoW}
			class="lc-button-primary flex w-full cursor-pointer items-center justify-center rounded-xl px-6 py-3 font-semibold transition-all duration-200 hover:-translate-y-0.5 disabled:transform-none disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
		>
			{#if isSolvingPoW}
				<FontAwesomeIcon icon={faShieldHalved} class="mr-2 h-4 w-4 animate-pulse" />
				스팸 방지 검증 중...
			{:else if isSubmitting}
				<FontAwesomeIcon icon={faSpinner} class="mr-2 h-4 w-4 animate-spin" />
				등록 중...
			{:else}
				<FontAwesomeIcon icon={faPlus} class="mr-2 h-4 w-4" />
				웹훅 등록
			{/if}
		</button>
		{#if isSolvingPoW}
			<PoWChallengeStatus
				message={powState.message}
				estimatedRemainingMs={powState.estimatedRemainingMs}
				hashRate={powState.hashRate}
				difficultyBits={powState.difficultyBits}
			/>
		{/if}
	</form>

	<WebhookGuide />
</div>
