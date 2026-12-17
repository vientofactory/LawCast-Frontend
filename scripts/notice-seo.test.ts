import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNoticeDescription } from '../src/lib/utils/notice-seo.ts';

type DescriptionInput = Parameters<typeof buildNoticeDescription>[0];
const input: DescriptionInput = {
	notice: {
		num: 2224027,
		subject: '인공지능 기본법 일부개정법률안',
		proposerCategory: '의원',
		committee: '',
		link: 'https://example.com/bill',
		attachments: { pdfFile: '', hwpFile: '' },
		aiSummary: '  검토를 위한 AI 요약  '
	},
	originalContent: {
		contentId: '',
		title: '인공지능 기본법 일부개정법률안',
		proposalReason: '제안이유 원문\n\n줄바꿈을 보존합니다.',
		billNumber: '2224027',
		proposer: '김선민의원 등 11인',
		proposalDate: '2026-12-16',
		committee: null,
		referralDate: null,
		noticePeriod: null,
		proposalSession: null
	}
};

test('prefers the enabled summary without mutating archived content', () => {
	const detail = structuredClone(input);
	assert.equal(buildNoticeDescription(detail), '검토를 위한 AI 요약');
	assert.deepEqual(detail, input);
});

test('uses source text when a summary is absent or whitespace-only', () => {
	for (const aiSummary of [null, undefined, '', ' \n\t ']) {
		const detail = structuredClone(input);
		detail.notice.aiSummary = aiSummary;
		assert.equal(buildNoticeDescription(detail), '제안이유 원문 줄바꿈을 보존합니다.');
		assert.equal(detail.originalContent.proposalReason, input.originalContent.proposalReason);
	}
});

test('does not expose disabled AI summaries in metadata', () => {
	assert.equal(
		buildNoticeDescription({ ...input, aiSummaryEnabled: false }),
		'제안이유 원문 줄바꿈을 보존합니다.'
	);
});

test('describes available facts and missing source text instead of fabricating a summary', () => {
	const detail = structuredClone(input);
	detail.notice.aiSummary = ' \n ';
	detail.originalContent.proposalReason = '\n\t';
	assert.equal(
		buildNoticeDescription(detail),
		'인공지능 기본법 일부개정법률안 · 의안번호 2224027 · 제안자 김선민의원 등 11인 · 제안일 2026-12-16 · 제안이유 및 주요내용 원문은 아직 확보되지 않았습니다.'
	);
});

test('omits unknown facts and disabled summaries from the missing-content fallback', () => {
	const detail = structuredClone(input);
	detail.aiSummaryEnabled = false;
	detail.originalContent.proposalReason = '';
	detail.originalContent.billNumber = null;
	detail.originalContent.proposer = null;
	detail.originalContent.proposalDate = null;
	assert.equal(
		buildNoticeDescription(detail),
		'인공지능 기본법 일부개정법률안 · 제안이유 및 주요내용 원문은 아직 확보되지 않았습니다.'
	);
});

test('preserves the existing excerpt limit without truncating source data', () => {
	const detail = structuredClone(input);
	detail.notice.aiSummary = null;
	detail.originalContent.proposalReason = '가'.repeat(200);
	assert.equal(buildNoticeDescription(detail), `${'가'.repeat(180)}...`);
	assert.equal(detail.originalContent.proposalReason.length, 200);
});
