<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faSpinner, faWifi } from '@fortawesome/free-solid-svg-icons';

	let {
		pending,
		label = '데이터를 불러오는 중…',
		testId = 'async-read-status',
		visuallyHidden = false
	}: {
		pending: boolean;
		label?: string;
		testId?: string;
		visuallyHidden?: boolean;
	} = $props();
	let online = $state(true);
	let delayed = $state(false);
	let networkState = $derived(!online ? 'offline' : delayed ? 'slow' : 'pending');
	let message = $derived(
		!online
			? '인터넷 연결이 끊겼습니다. 연결 상태를 확인해 주세요.'
			: delayed
				? `${label} 응답이 지연되고 있습니다. 잠시만 기다려 주세요.`
				: label
	);

	// Observe the real request lifetime; never estimate progress or issue extra reads.
	$effect(() => {
		delayed = false;
		if (!pending) return;
		const sync = () => (online = navigator.onLine);
		sync();
		const timer = setTimeout(() => (delayed = true), 5000);
		window.addEventListener('online', sync);
		window.addEventListener('offline', sync);
		return () => {
			clearTimeout(timer);
			window.removeEventListener('online', sync);
			window.removeEventListener('offline', sync);
		};
	});
</script>

{#if pending}
	<span
		class="lc-text-muted inline-flex max-w-full items-center gap-2 text-sm"
		class:sr-only={visuallyHidden}
		role="status"
		aria-live="polite"
		aria-atomic="true"
		data-testid={testId}
		data-network-state={networkState}
	>
		<span aria-hidden="true" class="inline-flex shrink-0">
			{#if online}
				<FontAwesomeIcon icon={faSpinner} class="h-3.5 w-3.5 motion-safe:animate-spin" />
			{:else}
				<FontAwesomeIcon icon={faWifi} class="h-3.5 w-3.5" />
			{/if}
		</span>
		<span>{message}</span>
	</span>
{/if}
