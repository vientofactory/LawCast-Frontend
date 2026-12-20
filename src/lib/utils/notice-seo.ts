import type { NoticeDetailPage } from '../types/api.ts';

/** Describe only available content; proposal metadata is not a substitute for missing source text. */
export function buildNoticeDescription(
	detail: Pick<NoticeDetailPage, 'notice' | 'originalContent' | 'aiSummaryEnabled'>
): string {
	const content = detail.originalContent;
	const summary = detail.aiSummaryEnabled !== false ? detail.notice.aiSummary?.trim() : '';
	const excerpt = (summary || content.proposalReason?.trim() || '').replace(/\s+/g, ' ');
	if (excerpt) return excerpt.length <= 180 ? excerpt : `${excerpt.slice(0, 180)}...`;

	return [
		detail.notice.subject.trim(),
		content.billNumber?.trim() ? `의안번호 ${content.billNumber.trim()}` : null,
		content.proposer?.trim() ? `제안자 ${content.proposer.trim()}` : null,
		content.proposalDate?.trim() ? `제안일 ${content.proposalDate.trim()}` : null,
		'제안이유 및 주요내용 원문은 아직 확보되지 않았습니다.'
	]
		.filter(Boolean)
		.join(' · ');
}
