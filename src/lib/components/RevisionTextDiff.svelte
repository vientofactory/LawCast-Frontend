<script lang="ts">
	import { useMobileTools } from '#lib/utils/mobile-tools.svelte.ts';
	const mobileTools = useMobileTools();
	$effect(() => {
		if (!mobileTools || !mobileNavigation || diff.changeCount < 2) return;
		mobileTools.comparison = comparisonTools;
		return () => {
			if (mobileTools.comparison === comparisonTools) mobileTools.comparison = null;
		};
	});
	import DisclosureIndicator from '#lib/components/DisclosureIndicator.svelte';
	import { disclosureMotion, syncDisclosure } from '#lib/utils/disclosure-motion.ts';
	import { tick } from 'svelte';
	import { buildRevisionTextDiff, splitRevisionContext } from '#lib/utils/revision-text-diff.ts';

	let {
		before,
		after,
		fieldPath,
		fieldLabel = fieldPath,
		showContext = false,
		mobileNavigation = false
	}: {
		before: string;
		after: string;
		fieldPath: string;
		fieldLabel?: string;
		showContext?: boolean;
		mobileNavigation?: boolean;
	} = $props();
	let diff = $derived(buildRevisionTextDiff(before, after));
	let selectedChange = $derived(diff.changeCount ? 0 : -1);
	let root: HTMLDivElement;
	let navigationHeight = $state(0);
	let numberedBlocks = $derived.by(() => {
		let changeNumber = 0;
		return diff.blocks.map((block) => ({
			block,
			changeNumber: block.kind === 'change' ? ++changeNumber : 0
		}));
	});

	async function moveChange(direction: number) {
		const invoker = document.activeElement;
		const disclosure = root.closest('details');
		if (disclosure && !disclosure.open) syncDisclosure(disclosure, true);
		selectedChange = Math.max(0, Math.min(diff.changeCount - 1, selectedChange + direction));
		await tick();
		// Expanding context changes hunk geometry until its height transition settles.
		await Promise.allSettled(
			[...root.querySelectorAll<HTMLDetailsElement>('details[data-disclosure-state]')]
				.flatMap((details) => details.getAnimations())
				.map((animation) => animation.finished)
		);
		await tick();
		if (!root.isConnected) return;
		// A newer user focus choice takes precedence over navigation waiting for motion.
		if (document.activeElement !== invoker && document.activeElement !== document.body) return;
		const target = root.querySelectorAll<HTMLElement>('[data-diff-hunk]')[selectedChange];
		if (!target) return;
		target.focus({ preventScroll: true });
		// Native scrollIntoView also moves outer ancestors of a bounded reader.
		// Keep desktop navigation inside its scroll owner; mobile still uses the document.
		for (
			let parent = root.parentElement;
			parent && parent !== document.body;
			parent = parent.parentElement
		) {
			if (!['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) continue;
			const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
			parent.scrollBy({
				top:
					target.getBoundingClientRect().top -
					parent.getBoundingClientRect().top -
					parent.clientTop -
					margin,
				behavior: 'instant'
			});
			return;
		}
		target.scrollIntoView({ block: 'start', behavior: 'instant' });
	}
</script>

{#snippet comparisonTools()}
	<button
		type="button"
		data-testid="reader-diff-prev"
		disabled={selectedChange <= 0}
		onclick={() => moveChange(-1)}>이전 변경</button
	>
	<span class="lc-text-secondary self-center px-2 text-sm" aria-live="polite"
		>{selectedChange + 1}/{diff.changeCount}</span
	>
	<button
		type="button"
		data-testid="reader-diff-next"
		disabled={selectedChange >= diff.changeCount - 1}
		onclick={() => moveChange(1)}>다음 변경</button
	>
{/snippet}

<div
	bind:this={root}
	class="lc-diff-content mt-3 min-w-0 space-y-3"
	style:--lc-diff-navigation-height={`${navigationHeight}px`}
	data-testid={`text-diff-${fieldPath}`}
>
	{#if diff.changeCount > 1}
		<nav
			class="lc-diff-navigation"
			class:lc-diff-mobile-tools={mobileTools?.enabled &&
				mobileTools.comparison === comparisonTools}
			bind:clientHeight={navigationHeight}
			aria-label={`${fieldLabel} 변경 위치 이동`}
			data-testid="diff-navigation"
		>
			<button
				data-testid="lib-components-revisiontextdiff-button-47"
				type="button"
				class="lc-button-neutral min-h-11 min-w-11 px-3 py-2 text-sm"
				disabled={selectedChange === 0}
				aria-label="이전 변경"
				onclick={() => moveChange(-1)}>이전</button
			>
			<span class="lc-text-secondary text-center text-sm whitespace-nowrap" role="status"
				><span class="sr-only">변경&nbsp;</span>{selectedChange + 1} / {diff.changeCount}</span
			>
			<button
				data-testid="lib-components-revisiontextdiff-button-57"
				type="button"
				class="lc-button-neutral min-h-11 min-w-11 px-3 py-2 text-sm"
				disabled={selectedChange === diff.changeCount - 1}
				aria-label="다음 변경"
				onclick={() => moveChange(1)}>다음</button
			>
		</nav>
	{/if}
	{#if diff.coarse}
		<p class="lc-text-secondary text-sm" data-testid="diff-coarse-notice">
			변경량이 커서 일부 구간은 넓은 범위로 강조했습니다. 이전·이후 원문을 함께 확인해 주세요.
		</p>
	{/if}
	{#each numberedBlocks as { block, changeNumber }, index (index)}
		{#if block.kind === 'context'}
			{@const context = splitRevisionContext(
				block.text,
				showContext && index > 0,
				showContext && index < diff.blocks.length - 1
			)}
			<div
				class="lc-text-secondary text-sm leading-7 wrap-anywhere whitespace-pre-wrap"
				data-testid="diff-context"
			>
				{context.start}{#if context.hidden}<details
						use:disclosureMotion
						class="my-2 rounded-lg border border-(--lc-border-soft) p-2"
						data-testid="diff-fold"
					>
						<summary
							data-testid="lib-components-revisiontextdiff-summary-87"
							class="lc-disclosure-trigger lc-disclosure-trigger--compact text-sm"
							><span class="lc-disclosure-label"
								>변경 없는 구간 펼치기 · {Array.from(context.hidden).length.toLocaleString(
									'ko-KR'
								)}자</span
							><DisclosureIndicator /></summary
						>
						<div class="mt-2" data-testid="diff-hidden-context">{context.hidden}</div>
					</details>{/if}{context.end}
			</div>
		{:else}
			<section
				class="lc-diff-hunk focus-visible:outline-2 focus-visible:outline-(--lc-text-accent)"
				aria-label={`${fieldLabel} 변경 ${changeNumber}`}
				tabindex="-1"
				data-diff-hunk
				data-testid="diff-hunk"
			>
				<div class="lc-diff-hunk-heading">
					변경 {changeNumber}
				</div>
				<div class="lc-diff-pair" data-testid="diff-pair">
					{#if block.beforeText}
						<div class="lc-diff-value lc-text-primary">
							<p class="lc-text-secondary mb-1 text-xs font-semibold">− 이전 내용</p>
							<div
								class="text-sm leading-7 wrap-anywhere whitespace-pre-wrap"
								data-testid={`revision-before-${fieldPath}`}
							>
								{#each block.diff.beforeSegments as segment, segmentIndex (segmentIndex)}{#if segment.kind === 'removed'}<del
											class="lc-diff-removed">{segment.text}</del
										>{:else}{segment.text}{/if}{/each}
							</div>
						</div>
					{/if}
					{#if block.afterText}
						<div class="lc-diff-value lc-text-primary">
							<p class="lc-text-secondary mb-1 text-xs font-semibold">+ 이후 내용</p>
							<div
								class="text-sm leading-7 wrap-anywhere whitespace-pre-wrap"
								data-testid={`revision-after-${fieldPath}`}
							>
								{#each block.diff.afterSegments as segment, segmentIndex (segmentIndex)}{#if segment.kind === 'added'}<ins
											class="lc-diff-added">{segment.text}</ins
										>{:else}{segment.text}{/if}{/each}
							</div>
						</div>
					{/if}
				</div>
			</section>
		{/if}
	{/each}
	{#if !before && !after}<p class="lc-text-muted text-sm">내용 없음</p>{/if}
</div>

<style>
	@media (max-width: 767px) {
		:global(html[data-app-display='standalone']) .lc-diff-mobile-tools {
			display: none;
		}
	}
	.lc-diff-content {
		/* The enclosing reader owns the sticky origin across this component boundary. */
		--lc-diff-navigation-top: inherit;
		min-width: 0;
	}
	.lc-diff-navigation {
		position: sticky;
		top: var(--lc-diff-navigation-top, 0px);
		z-index: 10;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: clamp(0.25rem, 1vw, 0.5rem);
		padding-block: 0.25rem;
		background: var(--lc-surface-primary);
		border-bottom: 1px solid var(--lc-border-soft);
	}
	.lc-diff-navigation button {
		min-width: 44px;
		min-height: 44px;
		padding-inline: clamp(0.25rem, 1vw, 0.75rem);
	}
	.lc-diff-content .lc-diff-hunk,
	.lc-diff-content :global(summary) {
		scroll-margin-bottom: 0.75rem;
		scroll-margin-top: calc(
			var(--lc-diff-navigation-top, 0px) + var(--lc-diff-navigation-height) + 0.75rem
		);
	}
	.lc-diff-pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.lc-diff-pair > div + div {
		border-top: 1px solid var(--lc-border-soft);
	}
	@media (min-width: 1024px) {
		.lc-diff-pair:has(> div + div) {
			grid-template-columns: fit-content(50%) minmax(0, 1fr);
		}
		.lc-diff-pair > div + div {
			border-top: 0;
			border-left: 1px solid var(--lc-border-soft);
		}
	}
</style>
