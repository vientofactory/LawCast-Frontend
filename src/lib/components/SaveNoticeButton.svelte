<script lang="ts">
	import { onMount } from 'svelte';
	import {
		type SavedNotice,
		savedNotice,
		saveNotice,
		deleteSavedNotice
	} from '#lib/utils/saved-notices.ts';
	import { useNotifications } from '#lib/utils/notifications.ts';
	let {
		num,
		title,
		content,
		revision = null
	}: { num: number; title: string; content: string; revision?: number | null } = $props();
	const notifications = useNotifications();
	let available = $state<boolean | null>(null);
	let saved = $state<SavedNotice | null>(null);
	const savedAt = $derived(saved?.savedAt ?? null);
	const differs = $derived(
		saved !== null &&
			(saved.title !== title || saved.content !== content || saved.revision !== revision)
	);
	let pending = $state(false);
	let checking = $state(true);
	let readFailed = $state(false);
	let readAttempt = $state(0);
	onMount(() => {
		available = 'caches' in window && window.isSecureContext;
	});
	$effect(() => {
		const id = num;
		void readAttempt;
		let active = true;
		saved = null;
		checking = true;
		readFailed = false;
		if (available)
			void savedNotice(id)
				.then((record) => {
					if (active) saved = record;
				})
				.catch(() => {
					if (active) readFailed = true;
				})
				.finally(() => {
					if (active) checking = false;
				});
		else if (available === false) checking = false;
		return () => {
			active = false;
		};
	});
	async function toggleSave(refresh = false) {
		if (pending || checking || readFailed) return;
		const id = num;
		const removing = saved !== null && !refresh;
		pending = true;
		try {
			if (removing) {
				await deleteSavedNotice(id);
				if (id === num) saved = null;
			} else {
				const record = await saveNotice({ num: id, title, content, revision });
				if (id === num) saved = record;
			}
			notifications.push({
				type: 'success',
				message: removing
					? '기기에 저장한 법안 원문을 삭제했습니다.'
					: '법안 제목과 원문을 이 기기에 저장했습니다.'
			});
		} catch {
			notifications.push({
				type: 'error',
				message: '원문 저장을 변경하지 못했습니다. 기기 저장 공간과 브라우저 설정을 확인해 주세요.'
			});
		} finally {
			pending = false;
		}
	}
</script>

<aside
	aria-label="오프라인 열람"
	class="mt-6 space-y-3 bg-(--lc-surface-muted) p-4 sm:p-5"
	data-testid="offline-save-controls"
>
	<div class="space-y-1">
		<p class="lc-text-primary text-sm font-semibold">오프라인으로 읽기</p>
		<p class="lc-text-secondary text-sm">
			제목과 원문만 이 기기에 저장합니다. 브라우저 데이터 정리 시 저장본도 삭제됩니다.
		</p>
	</div>
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<button
			type="button"
			class="lc-button-neutral min-h-11 cursor-pointer border px-3 py-2 text-sm"
			data-testid="save-notice"
			onclick={() => toggleSave()}
			disabled={available !== true || !content.trim() || pending || checking || readFailed}
			aria-busy={pending}
		>
			{pending ? '처리 중…' : savedAt ? '저장한 원문 삭제' : '오프라인 저장'}
		</button>
		{#if differs}
			<button
				type="button"
				class="lc-button-neutral min-h-12 cursor-pointer border px-3 py-2 text-sm"
				data-testid="refresh-saved-notice"
				disabled={pending || checking || readFailed}
				onclick={() => toggleSave(true)}>현재 보는 원문으로 갱신</button
			>
		{/if}
		<a
			href="/offline.html#saved"
			class="lc-link inline-flex min-h-11 items-center text-sm"
			data-testid="saved-notices-link">저장한 법안 보기</a
		>
	</div>
	{#if readFailed}
		<p role="alert" class="lc-text-danger text-sm">
			저장 상태를 확인하지 못했습니다. 기존 저장본은 변경하지 않았습니다.
		</p>
		<button
			type="button"
			class="lc-button-neutral min-h-12 border px-3 py-2"
			data-testid="saved-notice-retry"
			onclick={() => readAttempt++}>저장 상태 다시 확인</button
		>
	{/if}
	{#if available === false}<p class="lc-text-muted w-full text-sm">
			이 브라우저에서는 오프라인 저장을 지원하지 않습니다.
		</p>{/if}
	{#if savedAt}<p class="lc-text-muted w-full text-sm" data-testid="notice-saved-at">
			기기 저장: {new Date(savedAt).toLocaleString('ko-KR')} · 저장 이후 변경 사항은 온라인에서 확인해
			주세요.
		</p>{/if}
</aside>
