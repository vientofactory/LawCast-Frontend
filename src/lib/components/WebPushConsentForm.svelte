<script lang="ts">
	import { isIosPlatform } from '#lib/utils/platform.ts';
	import IosInstallHelp from './IosInstallHelp.svelte';
	let needsHomeScreen = $state(false);
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import Alert from '#lib/components/Alert.svelte';
	import DevDebugPanel from '#lib/components/DevDebugPanel.svelte';
	import DisclosureIndicator from '#lib/components/DisclosureIndicator.svelte';
	import { onMount, tick } from 'svelte';
	import type { Component, ComponentProps } from 'svelte';
	import { disclosureSlide, disclosureFade } from '#lib/utils/disclosure-motion.ts';
	import { dev } from '$app/env';
	import { apiClient } from '#lib/api/client.ts';
	import { executeRecaptcha, type VerificationProgress } from '#lib/recaptcha.ts';
	import {
		applyVerificationStatus,
		createVerificationState
	} from '#lib/utils/verification-status.ts';
	import VerificationStatus from './VerificationStatus.svelte';
	import type FullUnsubscribeConfirmModal from './FullUnsubscribeConfirmModal.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBell,
		faBellSlash,
		faSpinner,
		faTriangleExclamation,
		faCloud,
		faShieldHalved
	} from '@fortawesome/free-solid-svg-icons';

	let {
		onSuccess = () => {},
		onError = () => {},
		onClearMessage = () => {},
		threadId,
		showFullUnsubscribeControl = true,
		compact = false,
		showInlineFeedback = true
	}: {
		onSuccess?: (message: string) => void;
		onError?: (message: string) => void;
		onClearMessage?: () => void;
		threadId?: number;
		showFullUnsubscribeControl?: boolean;
		compact?: boolean;
		showInlineFeedback?: boolean;
	} = $props();

	let isSupported = $state(false);
	let isPermissionDenied = $state(false);
	let isPushEnabledByServer = $state(false);
	let vapidPublicKey: string | null = $state(null);
	let isSubscribed = $state(false);
	let isNoticeNotificationsEnabled = $state(false);
	let isDiscussionBound = $state(false);
	let isLoading = $state(true);
	let stateCheckFailed = $state(false);
	let refreshInFlight = false;
	let isSubmitting = $state(false);
	let swScope: string | null = $state(null);
	let swActiveState: string | null = $state(null);
	let subscriptionEndpointPreview: string | null = $state(null);
	let lastDebugUpdatedAt: string | null = $state(null);
	let isVerifying = $state(false);
	let isFullUnsubscribeOpen = $state(false);
	let isFullUnsubscribeConfirmOpen = $state(false);
	let feedback: { type: 'success' | 'error'; message: string } | null = $state(null);
	let FullUnsubscribeConfirmModalComponent: Component<
		ComponentProps<typeof FullUnsubscribeConfirmModal>
	> | null = $state(null);
	let pendingReplacement: { endpoint: string; p256dh: string; auth: string } | null = $state(null);
	let verificationState = $state(createVerificationState());

	const replacementStorageKey = 'lawcast-pending-push-replacement';

	function clearPendingReplacement() {
		pendingReplacement = null;
		try {
			localStorage.removeItem(replacementStorageKey);
		} catch {
			// Storage may be unavailable for an ordinary, non-replacement subscription.
		}
	}

	function readPendingReplacement() {
		try {
			const value: unknown = JSON.parse(localStorage.getItem(replacementStorageKey) ?? 'null');
			if (
				value &&
				typeof value === 'object' &&
				'endpoint' in value &&
				typeof value.endpoint === 'string' &&
				'p256dh' in value &&
				typeof value.p256dh === 'string' &&
				'auth' in value &&
				typeof value.auth === 'string'
			) {
				return { endpoint: value.endpoint, p256dh: value.p256dh, auth: value.auth };
			}
		} catch {
			// Corrupt or unavailable persistent storage must not enable an invalid transfer.
		}
		return null;
	}

	function updateVerificationStatus(status: VerificationProgress) {
		verificationState = applyVerificationStatus(verificationState, status);
	}

	function clearFeedback() {
		feedback = null;
		onClearMessage();
	}

	function showFeedback(type: 'success' | 'error', message: string) {
		feedback = { type, message };
		if (type === 'success') onSuccess(message);
		else onError(message);
	}

	function urlBase64ToUint8Array(base64String: string): Uint8Array {
		const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
		const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
		const rawData = window.atob(base64);
		const outputArray = new Uint8Array(rawData.length);

		for (let i = 0; i < rawData.length; ++i) {
			outputArray[i] = rawData.charCodeAt(i);
		}

		return outputArray;
	}

	function extractSubscriptionPayload(subscription: PushSubscription): {
		endpoint: string;
		p256dh: string;
		auth: string;
	} {
		const json = subscription.toJSON();
		const keys = json.keys ?? {};

		if (!json.endpoint || !keys.p256dh || !keys.auth) {
			throw new Error('브라우저 푸시 구독 키를 읽지 못했습니다.');
		}

		return {
			endpoint: json.endpoint,
			p256dh: keys.p256dh,
			auth: keys.auth
		};
	}

	async function detectCurrentSubscription(): Promise<PushSubscription | null> {
		const registration = await navigator.serviceWorker.register('/sw.js');
		return registration.pushManager.getSubscription();
	}

	function toEndpointPreview(endpoint: string): string {
		if (!endpoint) return '(empty)';
		if (endpoint.length <= 64) return endpoint;
		return `${endpoint.slice(0, 48)}...${endpoint.slice(-12)}`;
	}

	async function refreshDebugState(subscription: PushSubscription | null): Promise<void> {
		if (!dev || !isSupported) {
			return;
		}

		try {
			const registration = await navigator.serviceWorker.getRegistration('/sw.js');
			swScope = registration?.scope ?? null;
			swActiveState = registration?.active?.state ?? registration?.installing?.state ?? null;
			subscriptionEndpointPreview = subscription ? toEndpointPreview(subscription.endpoint) : null;
			lastDebugUpdatedAt = new Date().toISOString();
		} catch {
			swScope = null;
			swActiveState = null;
			subscriptionEndpointPreview = null;
			lastDebugUpdatedAt = new Date().toISOString();
		}
	}

	async function refreshState() {
		if (refreshInFlight) return;
		if (stateCheckFailed) clearFeedback();
		refreshInFlight = true;
		stateCheckFailed = false;
		isLoading = true;
		try {
			const config = await apiClient.getWebPushPublicConfig();
			isPushEnabledByServer = config.enabled;
			vapidPublicKey = config.publicKey;

			if (!isSupported || needsHomeScreen) {
				isSubscribed = false;
				return;
			}

			const subscription = await detectCurrentSubscription();
			isSubscribed = !!subscription;
			isNoticeNotificationsEnabled = false;
			isDiscussionBound = false;
			if (subscription) {
				const noticeStatus = await apiClient.getWebPushNoticeStatus(subscription.endpoint);
				isNoticeNotificationsEnabled = noticeStatus.enabled;
			}
			if (threadId !== undefined && subscription) {
				const status = await apiClient.getDiscussionWebPushStatus(threadId, subscription.endpoint);
				isDiscussionBound = status.isBound;
			}
			await refreshDebugState(subscription);
		} catch (error) {
			stateCheckFailed = true;
			showFeedback(
				'error',
				error instanceof Error ? error.message : '웹 푸시 상태 확인에 실패했습니다.'
			);
		} finally {
			isLoading = false;
			refreshInFlight = false;
		}
	}

	async function enableWebPush() {
		if (isSubmitting || isVerifying || !isSupported) return;

		clearFeedback();
		isSubmitting = true;
		let subscriptionCreatedInThisAttempt = false;
		let activeSubscription: PushSubscription | null = null;

		try {
			if (!isPushEnabledByServer || !vapidPublicKey) {
				throw new Error('서버 웹 푸시가 비활성화되어 있습니다. 관리자에게 문의해 주세요.');
			}

			const permission = await Notification.requestPermission();
			isPermissionDenied = permission === 'denied';
			if (permission !== 'granted') {
				throw new Error('브라우저 알림 권한이 허용되지 않았습니다.');
			}

			pendingReplacement ??= readPendingReplacement();
			const registration = await navigator.serviceWorker.register('/sw.js');
			let subscription = await registration.pushManager.getSubscription();
			activeSubscription = subscription;

			if (subscription) {
				const status = await apiClient.getWebPushNoticeStatus(subscription.endpoint);
				if (status.requiresResubscription) {
					const previous = extractSubscriptionPayload(subscription);
					// Persist before unsubscribing so closing the tab does not lose the binding identity.
					localStorage.setItem(replacementStorageKey, JSON.stringify(previous));
					if (!(await subscription.unsubscribe())) {
						throw new Error('만료된 브라우저 구독을 해지하지 못했습니다. 다시 시도해 주세요.');
					}
					// Retain the old identity across retries so discussion bindings can be recovered.
					pendingReplacement = previous;
					subscription = null;
					activeSubscription = null;
				}
			}

			if (!subscription) {
				subscription = await registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource
				});
				subscriptionCreatedInThisAttempt = true;
				activeSubscription = subscription;
			}

			const payload = extractSubscriptionPayload(subscription);
			isVerifying = true;
			verificationState = createVerificationState('보안 검증을 준비하고 있어요...');

			const proof = await executeRecaptcha('webpush-subscription', updateVerificationStatus);
			isVerifying = false;
			verificationState = createVerificationState();

			await apiClient.registerWebPushSubscription({
				...payload,
				proof,
				...(pendingReplacement ? { previousSubscription: pendingReplacement } : {}),
				...(threadId === undefined ? {} : { threadId })
			});

			clearPendingReplacement();
			isSubscribed = true;
			if (threadId === undefined) {
				isNoticeNotificationsEnabled = true;
			}
			isDiscussionBound = threadId !== undefined;
			await refreshDebugState(subscription);
			showFeedback('success', '웹 푸시 알림이 활성화되었습니다.');
		} catch (error) {
			if (subscriptionCreatedInThisAttempt && activeSubscription && !pendingReplacement) {
				try {
					await activeSubscription.unsubscribe();
				} catch {
					// Ignore rollback failure and proceed with error handling.
				}
			}

			const currentSubscription = await detectCurrentSubscription().catch(() => null);
			isSubscribed = !!currentSubscription;
			isNoticeNotificationsEnabled = false;
			isDiscussionBound = false;
			await refreshDebugState(currentSubscription);

			isVerifying = false;
			verificationState = createVerificationState();
			showFeedback(
				'error',
				error instanceof Error ? error.message : '웹 푸시 활성화에 실패했습니다.'
			);
		} finally {
			isSubmitting = false;
			if (!isVerifying) {
				verificationState = createVerificationState();
			}
		}
	}

	async function disableWebPush() {
		if (isSubmitting || !isSupported || !isNoticeNotificationsEnabled) return;

		clearFeedback();
		isSubmitting = true;

		try {
			const subscription = await detectCurrentSubscription();

			if (!subscription) throw new Error('브라우저 웹 푸시 구독을 찾지 못했습니다.');

			await apiClient.updateWebPushNoticePreference(subscription.endpoint, false);
			isNoticeNotificationsEnabled = false;
			showFeedback('success', '입법예고 알림이 해지되었습니다.');
		} catch (error) {
			showFeedback(
				'error',
				error instanceof Error ? error.message : '웹 푸시 해지에 실패했습니다.'
			);
		} finally {
			isSubmitting = false;
		}
	}

	async function disableDiscussionWebPush() {
		if (isSubmitting || !isSupported || threadId === undefined || !isDiscussionBound) {
			return;
		}

		clearFeedback();
		isSubmitting = true;

		try {
			const subscription = await detectCurrentSubscription();
			if (!subscription) throw new Error('브라우저 웹 푸시 구독을 찾지 못했습니다.');

			await apiClient.unregisterDiscussionWebPushBinding(threadId, subscription.endpoint);
			isDiscussionBound = false;
			showFeedback('success', '이 스레드 인용 알림이 해지되었습니다.');
		} catch (error) {
			showFeedback(
				'error',
				error instanceof Error ? error.message : '스레드 인용 알림 해지에 실패했습니다.'
			);
		} finally {
			isSubmitting = false;
		}
	}

	async function unsubscribeBrowserPush() {
		if (isSubmitting || !isSupported || !isSubscribed) return;

		clearFeedback();
		isSubmitting = true;

		try {
			const subscription = await detectCurrentSubscription();
			if (!subscription) throw new Error('브라우저 웹 푸시 구독을 찾지 못했습니다.');

			await subscription.unsubscribe();
			await apiClient.unregisterWebPushSubscription(subscription.endpoint);
			clearPendingReplacement();
			isSubscribed = false;
			isNoticeNotificationsEnabled = false;
			isDiscussionBound = false;
			await refreshDebugState(null);
			showFeedback('success', '모든 웹 푸시 구독이 해지되었습니다.');
		} catch (error) {
			showFeedback(
				'error',
				error instanceof Error ? error.message : '웹 푸시 구독 해지에 실패했습니다.'
			);
		} finally {
			isSubmitting = false;
		}
	}

	// Mount the modal with isOpen=false first so the intro transition still fires on first open.
	async function openFullUnsubscribeConfirm(): Promise<void> {
		if (!FullUnsubscribeConfirmModalComponent) {
			const mod = await import('#lib/components/FullUnsubscribeConfirmModal.svelte');
			FullUnsubscribeConfirmModalComponent = mod.default;
			await tick();
		}
		isFullUnsubscribeConfirmOpen = true;
	}

	async function confirmFullUnsubscribe(): Promise<void> {
		isFullUnsubscribeConfirmOpen = false;
		await unsubscribeBrowserPush();
	}

	onMount(async () => {
		needsHomeScreen =
			isIosPlatform(navigator) &&
			!window.matchMedia('(display-mode: standalone)').matches &&
			!(navigator as Navigator & { standalone?: boolean }).standalone;
		isSupported =
			typeof window !== 'undefined' &&
			'serviceWorker' in navigator &&
			'PushManager' in window &&
			'Notification' in window;
		isPermissionDenied = isSupported && Notification.permission === 'denied';

		await refreshState();
	});
</script>

<!-- Stay visible while loading: the VAPID config arrives after mount, and hiding
     until then would leave a blank gap with no title or spinner. -->
<div
	data-testid="web-push-consent"
	class:hidden={!isPushEnabledByServer && !isLoading && !stateCheckFailed}
	class={compact ? 'space-y-4' : 'lc-form-section'}
>
	{#if !compact}
		<h2 class="lc-text-primary mb-6 flex items-center text-xl font-bold tracking-tight">
			<div class="lc-text-secondary mr-3 inline-flex shrink-0">
				<FontAwesomeIcon icon={faCloud} class="h-5 w-5" />
			</div>
			브라우저 웹 푸시 알림
		</h2>
		<ul class="lc-text-secondary mb-6 space-y-2 text-sm">
			<li class="flex items-start">
				<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
				브라우저 알림 권한을 허용하면 새 법률안과 감지된 변경 사항을 즉시 알림으로 받을 수 있습니다.
			</li>
			<li class="flex items-start">
				<span class="lc-loading-fill mt-1.5 mr-2 h-1.5 w-1.5 shrink-0 rounded-full"></span>
				로그인 없이 구독할 수 있습니다. 구독은 현재 브라우저에만 적용됩니다.
			</li>
		</ul>
	{/if}

	{#if showInlineFeedback && feedback}
		<Alert
			type={feedback.type}
			message={feedback.message}
			autoHide={!stateCheckFailed}
			testId={stateCheckFailed ? 'push-state-read-error' : undefined}
			onDismiss={() => (feedback = null)}
		/>
	{/if}

	{#if isLoading}
		<AsyncReadStatus
			pending={isLoading}
			label="설정 상태를 확인하는 중입니다..."
			testId="push-config-read-status"
		/>
		<div data-loading-region aria-busy={isLoading}>
			<div
				data-loading-skeleton
				aria-hidden="true"
				class="space-y-3 py-4 motion-safe:animate-pulse"
			>
				<div class="h-4 w-3/4 rounded bg-(--lc-border-soft)"></div>
				<div class="h-4 w-1/2 rounded bg-(--lc-surface-muted)"></div>
			</div>
		</div>
	{:else if stateCheckFailed}
		<button
			type="button"
			onclick={refreshState}
			data-testid="push-state-read-retry"
			class="lc-button-neutral inline-flex min-h-11 items-center rounded-lg border px-4 py-2 text-sm"
			>설정 상태 다시 확인</button
		>
	{:else if needsHomeScreen}
		<div data-testid="push-ios-install-help" class="space-y-3">
			<p class="lc-text-primary text-sm">
				iPhone·iPad에서는 홈 화면에 추가한 앱에서 웹 푸시를 설정해 주세요.
			</p>
			<IosInstallHelp />
		</div>
	{:else if !isSupported}
		<div
			class="lc-text-danger flex items-center gap-2 rounded-xl border border-(--lc-border-soft) px-3 py-2 text-sm"
		>
			<FontAwesomeIcon icon={faTriangleExclamation} class="h-4 w-4" />
			현재 브라우저는 웹 푸시를 지원하지 않습니다.
		</div>
	{:else}
		{#if isPermissionDenied}
			<div
				class="lc-text-danger mb-4 rounded-xl border border-(--lc-border-soft) px-3 py-2 text-sm"
			>
				브라우저 알림 권한이 차단되어 있습니다. 브라우저 설정에서 이 사이트 알림을 허용한 뒤 다시
				시도해 주세요.
			</div>
		{/if}

		{#if threadId === undefined}
			<section class="rounded-xl border border-(--lc-border-soft) bg-(--lc-surface-inset) p-4">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="lc-text-primary text-sm font-bold">입법예고 알림</h3>
						<p class="lc-text-muted mt-1 text-xs">
							새 법률안과 변경 사항을 이 브라우저로 알려드립니다.
						</p>
					</div>
					<span
						class={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
							isNoticeNotificationsEnabled
								? 'lc-chip-success'
								: 'bg-(--lc-surface-primary) text-(--lc-text-muted)'
						}`}
					>
						{isNoticeNotificationsEnabled ? '켜짐' : '꺼짐'}
					</span>
				</div>
				<div class="mt-4 flex items-center justify-between gap-3">
					<span class="lc-text-muted text-xs">알림 수신</span>
					<button
						type="button"
						data-testid="notice-push-toggle"
						onclick={() => (isNoticeNotificationsEnabled ? disableWebPush() : enableWebPush())}
						disabled={isSubmitting || isVerifying}
						class="lc-theme-switch inline-flex cursor-pointer items-center rounded-full transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
						role="switch"
						aria-checked={isNoticeNotificationsEnabled}
						aria-label={isNoticeNotificationsEnabled ? '입법예고 알림 끄기' : '입법예고 알림 켜기'}
						title={isNoticeNotificationsEnabled ? '입법예고 알림 끄기' : '입법예고 알림 켜기'}
					>
						<span
							class={`lc-theme-switch-track ${isNoticeNotificationsEnabled ? 'is-dark' : ''}`}
							aria-hidden="true"
						>
							<span
								class={`lc-theme-switch-thumb ${isNoticeNotificationsEnabled ? 'is-dark' : ''}`}
							>
								<FontAwesomeIcon icon={faBell} class="h-3 w-3" />
							</span>
						</span>
					</button>
				</div>
			</section>

			{#if showFullUnsubscribeControl && isSubscribed}
				<div class="mt-4 rounded-xl border border-(--lc-border-soft) px-4 py-3">
					<button
						type="button"
						class="lc-disclosure-trigger lc-disclosure-trigger--compact text-sm font-semibold"
						data-testid="push-advanced-toggle"
						aria-expanded={isFullUnsubscribeOpen}
						onclick={() => (isFullUnsubscribeOpen = !isFullUnsubscribeOpen)}
					>
						<span>고급 설정: 브라우저 구독 전체 해지</span>
						<DisclosureIndicator />
					</button>

					{#if isFullUnsubscribeOpen}
						<div in:disclosureSlide out:disclosureSlide={{ closing: true }}>
							<p
								class="lc-text-muted mt-2 text-xs leading-relaxed"
								transition:disclosureFade={{ duration: 140 }}
							>
								입법예고 알림과 모든 토론 인용 알림을 이 브라우저에서 함께 해지합니다.
							</p>
							<button
								type="button"
								data-testid="push-unsubscribe-confirm-open"
								onclick={openFullUnsubscribeConfirm}
								disabled={isSubmitting || !isSubscribed}
								class="lc-text-danger mt-3 inline-flex cursor-pointer items-center rounded-lg border border-(--lc-border-soft) px-3 py-2 text-xs font-semibold hover:bg-(--lc-surface-muted) disabled:cursor-not-allowed disabled:opacity-50"
							>
								<FontAwesomeIcon icon={faBellSlash} class="mr-2 h-3.5 w-3.5" />
								모든 웹 푸시 구독 해지
							</button>
						</div>
					{/if}
				</div>
			{/if}
		{:else}
			<section class="rounded-xl border border-(--lc-border-soft) bg-(--lc-surface-inset) p-4">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="lc-text-primary text-sm font-bold">이 스레드의 인용 알림</h3>
						<p class="lc-text-muted mt-1 text-xs">
							내 의견이 이 스레드에서 인용될 때만 알려드립니다.
						</p>
					</div>
					<span
						class={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
							isDiscussionBound
								? 'lc-chip-success'
								: 'bg-(--lc-surface-primary) text-(--lc-text-muted)'
						}`}
					>
						{isDiscussionBound ? '이 스레드에서 켜짐' : '꺼짐'}
					</span>
				</div>
				<div class="mt-4 flex items-center justify-between gap-3">
					<span class="lc-text-muted text-xs">이 스레드에서 수신</span>
					<button
						type="button"
						data-testid="discussion-push-toggle"
						onclick={() => (isDiscussionBound ? disableDiscussionWebPush() : enableWebPush())}
						disabled={isSubmitting || isVerifying}
						class="lc-theme-switch inline-flex cursor-pointer items-center rounded-full transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
						role="switch"
						aria-checked={isDiscussionBound}
						aria-label={isDiscussionBound ? '이 스레드 인용 알림 끄기' : '이 스레드 인용 알림 켜기'}
						title={isDiscussionBound ? '이 스레드 인용 알림 끄기' : '이 스레드 인용 알림 켜기'}
					>
						<span
							class={`lc-theme-switch-track ${isDiscussionBound ? 'is-dark' : ''}`}
							aria-hidden="true"
						>
							<span class={`lc-theme-switch-thumb ${isDiscussionBound ? 'is-dark' : ''}`}>
								<FontAwesomeIcon icon={faBell} class="h-3 w-3" />
							</span>
						</span>
					</button>
				</div>
			</section>
		{/if}

		{#if isVerifying}
			<VerificationStatus message={verificationState.message} messageSpacingClass="mt-3" />
		{/if}

		{#if dev}
			<DevDebugPanel
				title="Web Push Notification Debug"
				class="mt-4"
				entries={[
					{ label: 'supported', value: String(isSupported) },
					{ label: 'permission', value: isSupported ? Notification.permission : 'n/a' },
					{ label: 'serverEnabled', value: String(isPushEnabledByServer) },
					{ label: 'vapidLoaded', value: String(Boolean(vapidPublicKey)) },
					{ label: 'swScope', value: swScope ?? '(not registered)', wrap: true },
					{ label: 'swState', value: swActiveState ?? '(unknown)' },
					{ label: 'subscription', value: subscriptionEndpointPreview ?? '(none)', wrap: true },
					{ label: 'updatedAt', value: lastDebugUpdatedAt ?? '(n/a)' }
				]}
			/>
		{/if}
	{/if}
</div>

{#if isPushEnabledByServer && FullUnsubscribeConfirmModalComponent}
	<FullUnsubscribeConfirmModalComponent
		isOpen={isFullUnsubscribeConfirmOpen}
		{isSubmitting}
		{isSubscribed}
		onConfirm={confirmFullUnsubscribe}
		onClose={() => (isFullUnsubscribeConfirmOpen = false)}
	/>
{/if}
