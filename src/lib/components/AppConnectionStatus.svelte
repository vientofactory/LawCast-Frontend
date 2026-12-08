<script lang="ts">
	import { onMount } from 'svelte';
	import { updated } from '$app/state';
	import Alert from './Alert.svelte';
	let online = $state(true);
	let offlineDismissed = $state(false);
	let updateDismissed = $state(false);
	onMount(() => {
		const sync = () => {
			online = navigator.onLine;
			offlineDismissed = false;
		};
		sync();
		window.addEventListener('online', sync);
		window.addEventListener('offline', sync);
		return () => {
			window.removeEventListener('online', sync);
			window.removeEventListener('offline', sync);
		};
	});
	function refreshWhenReady() {
		if (
			window.confirm('새로고침하면 작성 중인 내용이 사라질 수 있습니다. 작성한 내용을 확인했나요?')
		)
			location.reload();
	}
</script>

{#if !online && !offlineDismissed}
	<Alert
		type="warning"
		autoHide={false}
		testId="app-offline-status"
		message="인터넷 연결이 끊겼습니다. 기기에 저장한 법안은 계속 읽을 수 있습니다."
		onDismiss={() => (offlineDismissed = true)}
		customAction={{
			label: '저장한 법안 보기',
			handler: () => location.assign('/offline.html#saved')
		}}
	/>
{/if}
{#if online && updated.current && !updateDismissed}
	<Alert
		type="info"
		autoHide={false}
		testId="app-update-status"
		message="새 버전이 준비됐습니다. 작성 중인 내용을 마친 뒤 새로고침해 주세요."
		onDismiss={() => (updateDismissed = true)}
		customAction={{ label: '새로고침', handler: refreshWhenReady }}
	/>
{/if}
