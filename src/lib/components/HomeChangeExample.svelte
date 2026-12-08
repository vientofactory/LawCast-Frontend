<script lang="ts">
	import AsyncReadStatus from '#lib/components/AsyncReadStatus.svelte';
	import AsyncReadSkeleton from '#lib/components/AsyncReadSkeleton.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowRight } from '@fortawesome/free-solid-svg-icons';
	import { apiClient } from '#lib/api/client.ts';
	import {
		RealtimeRead,
		activateRealtimeRead,
		freshFetch
	} from '#lib/utils/realtime-read.svelte.ts';
	import { formatDateTimeKST } from '#lib/utils/helpers.ts';
	import { buildInlineDiffSegments, type DiffSegment } from '#lib/utils/revision-text-diff.ts';
	import { revisionFieldLabel, formatRevisionValue } from '#lib/utils/revision-comparison.ts';
	import LoadFailureState from '#lib/components/LoadFailureState.svelte';

	async function loadExample(signal: AbortSignal) {
		const fetcher = freshFetch(signal);
		const recent = await apiClient.getRecentNoticeChanges(
			{ limit: 1, eventType: 'updated', comparableOnly: true, sortOrder: 'desc' },
			fetcher
		);
		const event = recent.items[0];
		if (!event || event.eventHeight < 2) return null;
		const timeline = await apiClient.getNoticeChanges(
			event.noticeNum,
			{ limit: 1, beforeHeight: event.eventHeight + 1, signal },
			fetcher
		);
		// Match the exact event, never a newer record returned during a concurrent update.
		const record = timeline.items.find(
			(item) =>
				item.id === event.id &&
				item.eventHeight === event.eventHeight &&
				item.noticeNum === event.noticeNum
		);
		const detail = record?.details.find((item) => item.beforeValue !== item.afterValue);
		return detail ? { event, detail } : null;
	}
	const read = new RealtimeRead<Awaited<ReturnType<typeof loadExample>>>(
		loadExample,
		'변경 사례를 불러오지 못했습니다.'
	);
	// Keep this illustration stable for the visit; retain countdown and explicit retry handling.
	activateRealtimeRead(read, Infinity);
	let example = $derived(read.data);
	let excerpts = $derived.by(() => {
		if (!example) return null;
		const { fieldPath, beforeValue, afterValue } = example.detail;
		const before = formatRevisionValue(fieldPath, beforeValue) || '값 없음';
		const after = formatRevisionValue(fieldPath, afterValue) || '값 없음';
		const diff = buildInlineDiffSegments(before, after);
		const prefix =
			diff.segments[0]?.kind === 'context' ? Array.from(diff.segments[0].text).length : 0;
		// Keep the first changed position visible even after a long identical introduction.
		function crop(segments: DiffSegment[]): DiffSegment[] {
			const start = Math.max(0, prefix - 24);
			const change = segments.find((segment) => segment.kind !== 'context');
			const end = prefix + Math.min(Array.from(change?.text ?? '').length, 72) + 24;
			let offset = 0;
			const result: DiffSegment[] = start ? [{ kind: 'context', text: '…' }] : [];
			for (const segment of segments) {
				const chars = Array.from(segment.text);
				const text = chars.slice(Math.max(0, start - offset), Math.max(0, end - offset)).join('');
				if (text) result.push({ kind: segment.kind, text });
				offset += chars.length;
			}
			if (offset > end) result.push({ kind: 'context', text: '…' });
			return result;
		}
		// Preserve original diff kinds: re-diffing independently cropped text invents deletions.
		return { beforeSegments: crop(diff.beforeSegments), afterSegments: crop(diff.afterSegments) };
	});
</script>

<div class="lc-home-change-example" data-testid="home-change-example">
	<div class="lc-home-example-heading">
		<div>
			<p class="lc-text-muted text-sm font-semibold">실제 기록으로 살펴보기</p>
			<h3 class="lc-text-primary mt-3 text-lg font-semibold">바뀌기 전과 후를 함께 남깁니다</h3>
		</div>
		<a
			href="/crawling-transparency"
			class="lc-link inline-flex min-h-11 items-center text-sm"
			data-testid="home-transparency-link"
			>수집 현황 확인하기 <FontAwesomeIcon icon={faArrowRight} class="ml-2 h-3 w-3" /></a
		>
	</div>
	<div class="grid gap-4" data-loading-region aria-busy={read.loading}>
		{#if read.error}
			<div class="lc-home-example-feedback">
				<LoadFailureState
					error={read.error}
					retryAfter={read.retryAfter}
					onRetry={read.refresh}
					isRetrying={read.loading}
					testId="home-example-error"
				/>
			</div>
		{/if}
		{#if example && excerpts}
			<p class="lc-text-secondary text-sm leading-7" data-testid="home-example-subject">
				{example.event.subject || `의안번호 ${example.event.noticeNum}`}
			</p>
			<p class="lc-text-muted text-sm">
				{revisionFieldLabel(example.detail.fieldPath)} 변경 ·
				<time datetime={example.event.detectedAt}
					>{formatDateTimeKST(example.event.detectedAt)}</time
				> 감지
			</p>
			<dl class="lc-home-example-values" data-testid="home-example-values">
				<div>
					<dt class="lc-text-muted text-sm font-semibold">
						변경 전 · 기록 #{example.event.eventHeight - 1}
					</dt>
					<dd class="lc-text-primary mt-3 text-sm leading-7" data-testid="home-example-before">
						{#each excerpts.beforeSegments as segment, index (index)}{#if segment.kind === 'removed'}<del
									class="lc-diff-removed">{segment.text}</del
								>{:else}{segment.text}{/if}{/each}
					</dd>
				</div>
				<div>
					<dt class="lc-text-muted text-sm font-semibold">
						변경 후 · 기록 #{example.event.eventHeight}
					</dt>
					<dd class="lc-text-primary mt-3 text-sm leading-7" data-testid="home-example-after">
						{#each excerpts.afterSegments as segment, index (index)}{#if segment.kind === 'added'}<ins
									class="lc-diff-added">{segment.text}</ins
								>{:else}{segment.text}{/if}{/each}
					</dd>
				</div>
			</dl>
			<div class="lc-home-example-footer">
				<p class="lc-text-muted text-sm">
					변경된 구간 일부입니다. 전체 내용은 비교 화면에서 확인하세요.
				</p>
				<a
					class="lc-link inline-flex min-h-11 items-center text-sm font-semibold"
					data-testid="home-example-compare"
					href={`/notices/${example.event.noticeNum}?timeline=true&cmpFrom=${example.event.eventHeight - 1}&cmpTo=${example.event.eventHeight}`}
					>전체 변경 비교하기 <FontAwesomeIcon icon={faArrowRight} class="ml-2 h-3 w-3" /></a
				>
			</div>
		{:else if read.loading}
			<div data-testid="home-example-loading"><AsyncReadSkeleton kind="comparison" /></div>
			<noscript
				><a
					class="lc-link inline-flex min-h-11 items-center text-sm"
					data-testid="home-example-browse"
					href="/notices/changes"
					>변경 기록 살펴보기 <FontAwesomeIcon icon={faArrowRight} class="ml-2 h-3 w-3" /></a
				></noscript
			>
		{:else if !read.error}
			<p class="lc-text-secondary text-sm" data-testid="home-example-empty">
				지금 표시할 비교 사례가 없습니다.
			</p>
			<a
				class="lc-link inline-flex min-h-11 items-center text-sm"
				data-testid="home-example-browse"
				href="/notices/changes"
				>변경 기록 살펴보기 <FontAwesomeIcon icon={faArrowRight} class="ml-2 h-3 w-3" /></a
			>
		{/if}
	</div>
	<AsyncReadStatus
		pending={read.loading}
		label={read.data !== undefined ? '변경 사례를 업데이트하는 중…' : '변경 사례를 불러오는 중...'}
		testId="home-example-read-status"
	/>
</div>

<style>
	.lc-home-example-feedback {
		position: relative;
		min-height: 14rem;
	}
	.lc-home-change-example {
		display: grid;
		gap: 1rem;
		margin-top: 3rem;
		padding-top: 2rem;
		border-top: 1px solid var(--lc-border-soft);
	}
	.lc-home-example-heading,
	.lc-home-example-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem 2rem;
	}
	.lc-home-example-values {
		display: grid;
		gap: 1.5rem;
		margin-block: 0.5rem;
	}
	.lc-home-example-values > div {
		min-width: 0;
		padding: 1.5rem;
		background: var(--lc-surface-muted);
	}
	.lc-home-example-values dd {
		margin-inline: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	@media (min-width: 640px) {
		.lc-home-example-values {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
