// This separate cache survives static service-worker updates and contains only explicit user saves.
export const SAVED_NOTICE_CACHE = 'lawcast-saved-notices-v1';

export type SavedNotice = {
	num: number;
	title: string;
	content: string;
	revision: number | null;
	savedAt: string;
};

export function savedNoticeRecord(input: Omit<SavedNotice, 'savedAt'>): SavedNotice {
	if (
		!Number.isSafeInteger(input.num) ||
		input.num <= 0 ||
		typeof input.title !== 'string' ||
		!input.title.trim() ||
		typeof input.content !== 'string' ||
		!input.content.trim() ||
		(input.revision !== null && (!Number.isSafeInteger(input.revision) || input.revision <= 0))
	)
		throw new Error('저장할 법안 원문을 확인해 주세요.');
	const record = {
		num: input.num,
		title: input.title,
		content: input.content,
		revision: input.revision,
		savedAt: new Date().toISOString()
	};
	if (new TextEncoder().encode(JSON.stringify(record)).byteLength > 1024 * 1024)
		throw new Error('원문이 너무 커서 기기에 저장하지 못했습니다.');
	return record;
}

export async function savedNotice(num: number): Promise<SavedNotice | null> {
	if (!(await caches.has(SAVED_NOTICE_CACHE))) return null;
	const response = await (await caches.open(SAVED_NOTICE_CACHE)).match(`/__saved-notices/${num}`);
	if (!response) return null;
	const value: unknown = await response.json();
	if (!value || typeof value !== 'object') throw new Error('저장한 원문을 읽지 못했습니다.');
	const record = value as SavedNotice;
	if (
		record.num !== num ||
		typeof record.savedAt !== 'string' ||
		!Number.isFinite(Date.parse(record.savedAt))
	)
		throw new Error('저장한 원문을 읽지 못했습니다.');
	savedNoticeRecord(record);
	return {
		num: record.num,
		title: record.title,
		content: record.content,
		revision: record.revision,
		savedAt: record.savedAt
	};
}

export async function saveNotice(input: Omit<SavedNotice, 'savedAt'>): Promise<SavedNotice> {
	const record = savedNoticeRecord(input);
	const cache = await caches.open(SAVED_NOTICE_CACHE);
	await cache.put(
		`/__saved-notices/${record.num}`,
		new Response(JSON.stringify(record), { headers: { 'Content-Type': 'application/json' } })
	);
	return record;
}

export async function deleteSavedNotice(num: number): Promise<void> {
	if (!(await caches.has(SAVED_NOTICE_CACHE))) return;
	await (await caches.open(SAVED_NOTICE_CACHE)).delete(`/__saved-notices/${num}`);
}
