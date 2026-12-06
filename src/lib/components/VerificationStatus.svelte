<script lang="ts">
	let {
		message = '',
		messageSpacingClass = ''
	}: { message?: string; messageSpacingClass?: string } = $props();
</script>

<p class={`lc-text-muted text-center text-xs ${messageSpacingClass}`.trim()}>
	{message || '보안 검증 중입니다. 잠시만 기다려 주세요.'}
</p>
