<div
	class="lc-timeline space-y-1 motion-safe:animate-pulse"
	data-loading-skeleton
	aria-hidden="true"
	data-testid="revision-history-skeleton"
>
	{#each [0, 1, 2] as index (index)}
		<div class="lc-history-record space-y-3" data-testid="revision-history-skeleton-row">
			<div class="flex flex-wrap items-center gap-2">
				<div class="h-5 w-24 rounded bg-(--lc-border-soft)"></div>
				<div class="h-4 w-16 rounded bg-(--lc-border-soft)"></div>
			</div>
			<div class="h-4 w-40 max-w-full rounded bg-(--lc-border-soft)"></div>
			<div class="h-4 w-3/4 rounded bg-(--lc-border-soft)"></div>
			<div class="flex flex-wrap gap-2">
				<div class="h-11 w-24 rounded bg-(--lc-surface-muted)"></div>
				<div class="h-11 w-32 max-w-full rounded bg-(--lc-surface-muted)"></div>
			</div>
		</div>
	{/each}
</div>
