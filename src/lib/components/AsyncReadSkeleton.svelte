<script lang="ts">
	let { kind = 'list' }: { kind?: 'list' | 'comparison' } = $props();
</script>

<div
	class="space-y-5 motion-safe:animate-pulse"
	data-loading-skeleton
	aria-hidden="true"
	data-testid="async-read-skeleton"
>
	{#if kind === 'comparison'}
		<div class="grid gap-6 sm:grid-cols-2">
			{#each [0, 1] as index (index)}
				<div class="min-w-0 space-y-4 bg-(--lc-surface-muted) p-6">
					<div class="h-4 w-28 max-w-full rounded bg-(--lc-border-soft)"></div>
					<div class="h-4 w-full rounded bg-(--lc-border-soft)"></div>
					<div class="h-4 w-3/4 rounded bg-(--lc-border-soft)"></div>
				</div>
			{/each}
		</div>
	{:else}
		{#each [0, 1, 2] as index (index)}
			<div class="space-y-3 py-3">
				<div class="h-5 w-3/4 rounded bg-(--lc-border-soft)"></div>
				<div class="h-4 w-1/2 rounded bg-(--lc-surface-muted)"></div>
				<div class="h-3 w-1/3 rounded bg-(--lc-surface-muted)"></div>
			</div>
		{/each}
	{/if}
</div>
