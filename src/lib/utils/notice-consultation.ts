import {
	classifyConsultation,
	type ConsultationInput,
	type ConsultationKind
} from './consultation-kind.ts';
export { CONSULTATION_KINDS, parseConsultationKind } from './consultation-kind.ts';
export type { ConsultationInput, ConsultationKind } from './consultation-kind.ts';

export const CONSULTATION_LABELS: Record<ConsultationKind, string> = {
	pre_notice: '입법예고 전',
	open: '의견수렴 중',
	ended: '의견수렴 종료',
	scheduled: '의견수렴 예정',
	unknown: '의견수렴 상태 미확인'
};

/** Opinion collection is independent of parliamentary bill disposition. */
export function getNoticeConsultation(notice: ConsultationInput): {
	kind: ConsultationKind;
	label: string;
} {
	const kind = classifyConsultation(notice);
	return { kind, label: CONSULTATION_LABELS[kind] };
}
