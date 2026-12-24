import { CONSULTATION_KINDS, type ConsultationKind } from '../utils/consultation-kind.ts';
import { BOARD_SEARCH_MODES, SEMANTIC_MAX_QUERY_LENGTH } from '../utils/semantic-search.ts';
import type { BoardSearchMode } from '../types/api.ts';

/** Application contracts for the WebMCP editor draft pinned in the adoption plan. */
type ViewInput = { expectedViewId: string };
type SliceInput = { offset?: number; count?: number };
export type ToolInputs = {
	lawcast_get_page_context: Record<string, never>;
	lawcast_read_search_results: ViewInput & SliceInput;
	lawcast_search_notices: ViewInput & {
		query: string;
		mode?: BoardSearchMode;
		proposer?: string;
		startDate?: string;
		endDate?: string;
		consultationStatus?: ConsultationKind;
	};
	lawcast_go_to_results_page: ViewInput & { direction: 'next' | 'previous' };
	lawcast_open_notice: ViewInput & { noticeNumber: number; revision?: number };
	lawcast_read_notice: ViewInput & SliceInput & { section: 'facts' | 'original' | 'summary' };
	lawcast_open_history: ViewInput;
	lawcast_load_older_history: ViewInput;
	lawcast_compare_revisions: ViewInput & { fromRevision: number; toRevision: number };
};
export type ToolName = keyof ToolInputs;
export type ToolResult = {
	status: 'ok' | 'error';
	viewId?: string;
	url?: string;
	data?: unknown;
	code?: string;
};
type Field = {
	type: 'string' | 'integer';
	maxLength?: number;
	minimum?: number;
	maximum?: number;
	enum?: readonly string[];
};
const view = { expectedViewId: { type: 'string', maxLength: 160 } } as const;
const offset = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const;
const count = (maximum: number): Field => ({ type: 'integer', minimum: 1, maximum });
const positive = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const date = { type: 'string', maxLength: 10 } as const;
const contracts: Record<
	ToolName,
	{ description: string; properties: Record<string, Field>; required: string[]; readOnly: boolean }
> = {
	lawcast_get_page_context: {
		description:
			'Read the current public LawCast page, viewId, readiness and available actions. No network read.',
		properties: {},
		required: [],
		readOnly: true
	},
	lawcast_read_search_results: {
		description:
			'Read up to 20 currently visible notice cards, applied filters and search coverage. Hidden weak results are excluded. No network read.',
		properties: { ...view, offset, count: count(20) },
		required: ['expectedViewId'],
		readOnly: true
	},
	lawcast_search_notices: {
		description:
			'Search through the existing board form action, resetting page to one and preserving digest scope. Unspecified filters keep their applied values. Refuses dirty drafts or open dialogs.',
		properties: {
			...view,
			query: { type: 'string', maxLength: SEMANTIC_MAX_QUERY_LENGTH },
			mode: { type: 'string', enum: BOARD_SEARCH_MODES },
			proposer: { type: 'string', maxLength: 200 },
			startDate: date,
			endDate: date,
			consultationStatus: {
				type: 'string',
				enum: CONSULTATION_KINDS
			}
		},
		required: ['expectedViewId', 'query'],
		readOnly: false
	},
	lawcast_go_to_results_page: {
		description:
			'Navigate to the next or previous enabled board page using current filters. Does not drain pages.',
		properties: { ...view, direction: { type: 'string', enum: ['next', 'previous'] } },
		required: ['expectedViewId', 'direction'],
		readOnly: false
	},
	lawcast_open_notice: {
		description:
			'Open a public notice and optional revision through normal same-origin navigation. A subsequent context read verifies the destination.',
		properties: { ...view, noticeNumber: positive, revision: positive },
		required: ['expectedViewId', 'noticeNumber'],
		readOnly: false
	},
	lawcast_read_notice: {
		description:
			'Read displayed notice facts, archived original text or stored AI summary. Text uses Unicode code-point offsets and at most 4000 characters. Does not fetch or generate content.',
		properties: {
			...view,
			section: { type: 'string', enum: ['facts', 'original', 'summary'] },
			offset,
			count: count(4000)
		},
		required: ['expectedViewId', 'section'],
		readOnly: true
	},
	lawcast_open_history: {
		description:
			'Open the existing history disclosure. Load its first page only if not already ready or in flight.',
		properties: view,
		required: ['expectedViewId'],
		readOnly: false
	},
	lawcast_load_older_history: {
		description:
			'Load one older history page using the existing cursor and 20-record limit. Open history first.',
		properties: view,
		required: ['expectedViewId'],
		readOnly: false
	},
	lawcast_compare_revisions: {
		description:
			'Select two distinct already-loaded revisions in the existing comparison UI. Returns changed-field metadata; original text is read separately.',
		properties: { ...view, fromRevision: positive, toRevision: positive },
		required: ['expectedViewId', 'fromRevision', 'toRevision'],
		readOnly: false
	}
};

export class ToolError extends Error {
	readonly code: string;
	constructor(code: string) {
		super(code);
		this.code = code;
	}
}

export function inputSchema(name: ToolName) {
	const contract = contracts[name];
	return {
		type: 'object',
		properties: contract.properties,
		required: contract.required,
		additionalProperties: false
	};
}

export function validateInput<K extends ToolName>(name: K, value: unknown): ToolInputs[K] {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new ToolError('invalid_input');
	const record = value as Record<string, unknown>;
	const { properties, required } = contracts[name];
	if (required.some((key) => !Object.hasOwn(record, key))) throw new ToolError('invalid_input');
	for (const key of Object.keys(record)) {
		if (!Object.hasOwn(properties, key)) throw new ToolError('invalid_input');
		const rule = properties[key];
		const item = record[key];
		if (rule.type === 'string') {
			if (
				typeof item !== 'string' ||
				item.length > (rule.maxLength ?? Infinity) ||
				(rule.enum && !rule.enum.includes(item))
			)
				throw new ToolError('invalid_input');
		} else if (
			typeof item !== 'number' ||
			!Number.isSafeInteger(item) ||
			item < rule.minimum! ||
			item > rule.maximum!
		)
			throw new ToolError('invalid_input');
	}
	for (const key of ['startDate', 'endDate']) {
		const item = record[key];
		if (
			typeof item === 'string' &&
			item !== '' &&
			(!/^\d{4}-\d{2}-\d{2}$/.test(item) ||
				!Number.isFinite(Date.parse(`${item}T00:00:00Z`)) ||
				new Date(`${item}T00:00:00Z`).toISOString().slice(0, 10) !== item)
		)
			throw new ToolError('invalid_input');
	}
	if (
		typeof record.startDate === 'string' &&
		typeof record.endDate === 'string' &&
		record.startDate &&
		record.endDate &&
		record.startDate > record.endDate
	)
		throw new ToolError('invalid_input');
	return value as ToolInputs[K];
}

export function textChunk(text: string, offset = 0, count = 4000) {
	// Offsets count code points so a continuation never splits a surrogate pair.
	const characters = Array.from(text);
	if (offset > characters.length) throw new ToolError('invalid_offset');
	const end = Math.min(characters.length, offset + count);
	return {
		text: characters.slice(offset, end).join(''),
		offset,
		truncated: end < characters.length,
		nextOffset: end < characters.length ? end : null
	};
}

export function createViewTracker() {
	let previous: unknown;
	let previousUrl = '';
	let sequence = 0;
	const prefix = crypto.randomUUID();
	return (payload: unknown, url: string) => {
		if (payload !== previous || url !== previousUrl) {
			previous = payload;
			previousUrl = url;
			sequence++;
		}
		return `${prefix}-${sequence}`;
	};
}

export function toolContract(name: ToolName) {
	return contracts[name];
}
