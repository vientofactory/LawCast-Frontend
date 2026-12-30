import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
	createViewTracker,
	changeExcerpts,
	comparisonExcerpts,
	officialSource,
	outputSchema,
	inputSchema,
	textChunk,
	ToolError,
	validateInput,
	type ToolName
} from '../src/lib/webmcp/contracts.ts';
import {
	createToolScope,
	registerTools,
	type RegisteredTool,
	type ToolManager,
	type ChromeTool
} from '../src/lib/webmcp/runtime.client.ts';

const signal = () => new AbortController().signal;
const ok = () => ({ status: 'ok' as const, data: 'public' });

const valid: Record<ToolName, object> = {
	lawcast_get_page_context: {},
	lawcast_read_search_results: { expectedViewId: 'view', count: 20, offset: 0 },
	lawcast_search_notices: {
		expectedViewId: 'view',
		query: '보호',
		mode: 'keyword',
		startDate: '2024-02-29'
	},
	lawcast_go_to_results_page: { expectedViewId: 'view', direction: 'next' },
	lawcast_open_notice: {
		expectedViewId: 'view',
		noticeNumber: Number.MAX_SAFE_INTEGER,
		revision: 1
	},
	lawcast_read_notice: { expectedViewId: 'view', section: 'original', count: 4000 },
	lawcast_return_to_results: { expectedViewId: 'view' },
	lawcast_open_history: { expectedViewId: 'view' },
	lawcast_load_older_history: { expectedViewId: 'view' },
	lawcast_compare_revisions: { expectedViewId: 'view', fromRevision: 1, toRevision: 2 }
};

for (const [key, input] of Object.entries(valid)) {
	const name = key as ToolName;
	test(`validates the exact published input contract for ${name}`, () => {
		assert.equal(validateInput(name, input), input);
		assert.equal(inputSchema(name).additionalProperties, false);
		assert.ok(Object.keys(outputSchema(name).properties.data.properties).length > 0);
		for (const invalid of [
			null,
			[],
			4,
			'text',
			{ ...input, arbitraryUrl: 'https://example.com' }
		]) {
			assert.throws(() => validateInput(name, invalid), ToolError);
		}
		for (const required of inputSchema(name).required) {
			const incomplete = { ...input } as Record<string, unknown>;
			delete incomplete[required];
			assert.throws(() => validateInput(name, incomplete), ToolError);
		}
	});
}

test('rejects unsafe integers, coercion, unknown enums, excessive bounds and impossible dates', () => {
	for (const noticeNumber of [0, -1, 1.2, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '2']) {
		assert.throws(
			() => validateInput('lawcast_open_notice', { expectedViewId: 'view', noticeNumber }),
			ToolError
		);
	}
	for (const patch of [{ offset: -1 }, { count: 0 }, { count: 21 }, { count: '3' }]) {
		assert.throws(
			() => validateInput('lawcast_read_search_results', { expectedViewId: 'view', ...patch }),
			ToolError
		);
	}
	for (const patch of [
		{ mode: 'automatic' },
		{ query: 'x'.repeat(121) },
		{ startDate: '2023-02-29' },
		{ startDate: '2024-04-31' },
		{ startDate: '2024-01-02', endDate: '2024-01-01' }
	]) {
		assert.throws(
			() =>
				validateInput('lawcast_search_notices', { expectedViewId: 'view', query: '', ...patch }),
			ToolError
		);
	}
	assert.throws(
		() =>
			validateInput('lawcast_go_to_results_page', { expectedViewId: 'view', direction: 'last' }),
		ToolError
	);
	assert.throws(
		() => validateInput('lawcast_read_notice', { expectedViewId: 'view', section: 'html' }),
		ToolError
	);
	assert.throws(
		() => validateInput('lawcast_open_history', Object.create({ expectedViewId: 'view' })),
		ToolError
	);
});

test('chunks Unicode text losslessly with explicit continuation and completion', () => {
	const text = '가😀\n나'.repeat(2400);
	let offset = 0;
	let joined = '';
	while (true) {
		const chunk = textChunk(text, offset);
		assert.ok(Array.from(chunk.text).length <= 4000);
		assert.doesNotMatch(chunk.text, /[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/);
		joined += chunk.text;
		if (chunk.nextOffset === null) {
			assert.equal(chunk.truncated, false);
			break;
		}
		assert.equal(chunk.truncated, true);
		offset = chunk.nextOffset;
	}
	assert.equal(joined, text);
	assert.throws(() => textChunk(text, 100000), ToolError);
	assert.equal(textChunk('').nextOffset, null);
});

test('view tokens rotate for URL changes and same-URL payload refresh, not ordinary reads', () => {
	const track = createViewTracker();
	const firstPayload = {};
	const first = track(firstPayload, '/notices');
	assert.equal(first, track(firstPayload, '/notices'));
	const refreshed = track({}, '/notices');
	assert.notEqual(first, refreshed);
	assert.notEqual(refreshed, track(firstPayload, '/notices?page=2'));
	assert.notEqual(createViewTracker()(firstPayload, '/notices'), first);
});

test('unsupported and SSR registration is a no-op without a browser global', () => {
	assert.equal(typeof window, 'undefined');
	assert.doesNotThrow(() => registerTools([])());
});

test('registration cleanup removes only owned tools and never cancels an invocation signal', async () => {
	const records: { tool: RegisteredTool; signal: AbortSignal }[] = [];
	const manager: ToolManager = {
		async registerTool(tool, options) {
			records.push({ tool, signal: options.signal });
		}
	};
	const invocation = new AbortController();
	const tool = createToolScope()('lawcast_get_page_context', (_input, invocationSignal) => {
		assert.equal(invocationSignal, invocation.signal);
		return ok();
	});
	const cleanup = registerTools([tool], manager);
	const secondCleanup = registerTools([tool], manager);
	cleanup();
	cleanup();
	assert.equal(records[0].signal.aborted, true);
	assert.equal(records[1].signal.aborted, false);
	assert.equal(invocation.signal.aborted, false);
	assert.deepEqual(await tool.execute({}, { signal: invocation.signal }), ok());
	secondCleanup();
});

test('sync or async registration failure aborts the complete owned registration set', async () => {
	for (const asynchronous of [false, true]) {
		const records: AbortSignal[] = [];
		const tool = createToolScope()('lawcast_get_page_context', ok);
		registerTools([tool, tool], {
			registerTool(_tool, options) {
				records.push(options.signal);
				if (records.length === 2) {
					if (asynchronous) return Promise.reject(new Error('incompatible draft'));
					throw new Error('incompatible draft');
				}
				return Promise.resolve();
			}
		});
		await Promise.resolve();
		assert.ok(records.every((item) => item.aborted));
	}
});

test('all page tools share a mutation lock and release it after success or failure', async () => {
	const tool = createToolScope();
	let release!: () => void;
	const pending = new Promise<void>((resolve) => {
		release = resolve;
	});
	const action = tool('lawcast_open_history', async () => {
		await pending;
		return ok();
	});
	const read = tool('lawcast_get_page_context', ok);
	const first = action.execute({ expectedViewId: 'view' }, { signal: signal() });
	assert.deepEqual(await read.execute({}, { signal: signal() }), {
		status: 'error',
		code: 'busy',
		retryable: true,
		nextAction: 'wait_until_idle'
	});
	assert.deepEqual(await action.execute({ expectedViewId: 'view' }, { signal: signal() }), {
		status: 'error',
		code: 'busy',
		retryable: true,
		nextAction: 'wait_until_idle'
	});
	release();
	assert.deepEqual(await first, ok());
	const failure = tool('lawcast_open_history', () => {
		throw new Error('private failure detail');
	});
	assert.deepEqual(await failure.execute({ expectedViewId: 'view' }, { signal: signal() }), {
		status: 'error',
		code: 'operation_failed'
	});
	assert.deepEqual(await read.execute({}, { signal: signal() }), ok());
});

test('aborted invocations do not start actions or cancel shared page-owned work', async () => {
	const tool = createToolScope();
	const shared = new AbortController();
	const invocation = new AbortController();
	invocation.abort();
	let count = 0;
	const action = tool('lawcast_open_history', () => {
		count++;
		return ok();
	});
	assert.deepEqual(
		await action.execute({ expectedViewId: 'view' }, { signal: invocation.signal }),
		{ status: 'error', code: 'canceled' }
	);
	assert.equal(count, 0);
	const caller = new AbortController();
	const waiting = tool('lawcast_open_history', async () => {
		caller.abort();
		assert.equal(shared.signal.aborted, false);
		return ok();
	});
	assert.deepEqual(await waiting.execute({ expectedViewId: 'view' }, { signal: caller.signal }), {
		status: 'error',
		code: 'canceled'
	});
});

test('input validation precedes side effects and oversized UTF-8 output fails explicitly', async () => {
	let count = 0;
	const tool = createToolScope();
	const action = tool('lawcast_open_history', () => {
		count++;
		return ok();
	});
	assert.deepEqual(
		await action.execute({ expectedViewId: 'view', url: '/private' }, { signal: signal() }),
		{ status: 'error', code: 'invalid_input' }
	);
	assert.equal(count, 0);
	const large = tool('lawcast_get_page_context', () => ({
		status: 'ok',
		data: '한'.repeat(11000)
	}));
	assert.deepEqual(await large.execute({}, { signal: signal() }), {
		status: 'error',
		code: 'response_too_large',
		retryable: false,
		nextAction: 'reduce_requested_size'
	});
});

test('server owners and runtime dependencies stay independent from WebMCP registration', () => {
	for (const path of [
		'src/hooks.server.ts',
		'src/routes/notices/+page.server.ts',
		'src/routes/notices/[num]/+page.server.ts',
		'src/routes/api/[...path]/+server.ts',
		'src/lib/server/ssr-cards.ts'
	]) {
		assert.doesNotMatch(
			readFileSync(new URL('../' + path, import.meta.url), 'utf8'),
			/webmcp|toolManager|modelContext/i
		);
	}
	const packageJson = JSON.parse(
		readFileSync(new URL('../package.json', import.meta.url), 'utf8')
	) as { dependencies: Record<string, string> };
	assert.ok(!Object.keys(packageJson.dependencies).some((key) => /webmcp|modelcontext/i.test(key)));
});

/** Model the signal-owned native catalog without the removed name-based removal API. */
function chromeContract(defer?: (call: number) => void | Promise<void>) {
	const catalog = new Map<string, ChromeTool>();
	const signals: AbortSignal[] = [];
	const context = {
		registerTool(tool: ChromeTool, options: { signal: AbortSignal }) {
			assert.equal(this, context);
			assert.equal(typeof tool.description, 'string');
			assert.equal(Object.hasOwn(tool, 'naturalLanguageProperties'), false);
			assert.ok(options.signal instanceof AbortSignal);
			if (options.signal.aborted) throw options.signal.reason;
			if (catalog.has(tool.name)) throw new Error('Duplicate native tool');
			catalog.set(tool.name, tool);
			signals.push(options.signal);
			options.signal.addEventListener(
				'abort',
				() => {
					if (catalog.get(tool.name) === tool) catalog.delete(tool.name);
				},
				{ once: true }
			);
			return defer?.(signals.length);
		}
	};
	return { context, catalog, signals };
}

async function withChrome(run: () => void | Promise<void>, context: object) {
	const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
	try {
		Object.defineProperty(globalThis, 'document', {
			configurable: true,
			value: { modelContext: context }
		});
		await run();
	} finally {
		if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
		else Reflect.deleteProperty(globalThis, 'document');
	}
}

test('registers flat Chrome tools without unregisterTool and removes them by registration signal', async () => {
	const native = chromeContract();
	assert.equal('unregisterTool' in native.context, false);
	await withChrome(async () => {
		const original = createToolScope()('lawcast_get_page_context', ok);
		const cleanup = registerTools([original]);
		assert.equal(native.catalog.size, 1);
		const registered = native.catalog.get(original.name)!;
		assert.equal(registered.description, original.naturalLanguageProperties.description);
		assert.equal(registered.inputSchema, original.naturalLanguageProperties.inputSchema);
		assert.deepEqual(await registered.execute({}), ok());
		cleanup();
		cleanup();
		assert.equal(native.signals[0].aborted, true);
		assert.equal(native.catalog.size, 0);
	}, native.context);
});

test('prefers document registration and retains the draft fallback for discovery-only documents', () => {
	const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
	const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
	const calls: string[] = [];
	try {
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			value: {
				toolManager: {
					async registerTool() {
						calls.push('window');
					}
				}
			}
		});
		for (const documentContext of [
			undefined,
			{
				getTools() {
					return [];
				}
			},
			{
				registerTool() {
					calls.push('document');
				}
			}
		]) {
			Object.defineProperty(globalThis, 'document', {
				configurable: true,
				value: { modelContext: documentContext }
			});
			registerTools([createToolScope()('lawcast_get_page_context', ok)])();
		}
		assert.deepEqual(calls, ['window', 'window', 'document']);
	} finally {
		if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
		else Reflect.deleteProperty(globalThis, 'document');
		if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
		else Reflect.deleteProperty(globalThis, 'window');
	}
});

test('reports native registration rejection once instead of silently presenting an empty catalog', async () => {
	const oldWarn = console.warn;
	const warnings: unknown[][] = [];
	const signals: AbortSignal[] = [];
	const reason = new TypeError('Observed schema mismatch');
	try {
		console.warn = (...args: unknown[]) => {
			warnings.push(args);
		};
		registerTools(
			[
				createToolScope()('lawcast_get_page_context', ok),
				createToolScope()('lawcast_read_notice', ok)
			],
			{
				registerTool(_tool, options) {
					signals.push(options.signal);
					return Promise.reject(reason);
				}
			}
		);
		await Promise.resolve();
		assert.ok(signals.every((item) => item.aborted));
		assert.deepEqual(warnings, [['[LawCast WebMCP] Tool registration failed:', reason]]);
	} finally {
		console.warn = oldWarn;
	}
});

test('supports Chrome callbacks without an options argument while preserving explicit invocation signals', async () => {
	const original = createToolScope()('lawcast_get_page_context', (_input, invocationSignal) => {
		assert.equal(invocationSignal.aborted, false);
		return ok();
	});
	assert.deepEqual(await original.execute({}), ok());
	assert.deepEqual(await original.execute({}, {}), ok());
});

test('native partial rejection removes owned tools but preserves a foreign duplicate', async () => {
	for (const asynchronous of [false, true]) {
		const foreign = createToolScope()('lawcast_read_notice', ok);
		const native = chromeContract();
		native.catalog.set(foreign.name, {
			name: foreign.name,
			...foreign.naturalLanguageProperties,
			execute: foreign.execute
		});
		const oldWarn = console.warn;
		const warnings: unknown[][] = [];
		console.warn = (...args) => {
			warnings.push(args);
		};
		const context = {
			registerTool(tool: ChromeTool, options: { signal: AbortSignal }) {
				if (asynchronous)
					return Promise.resolve().then(() => native.context.registerTool(tool, options));
				return native.context.registerTool(tool, options);
			}
		};
		try {
			await withChrome(async () => {
				const tool = createToolScope();
				registerTools([tool('lawcast_get_page_context', ok), tool('lawcast_read_notice', ok)]);
				await new Promise<void>((done) => setImmediate(done));
				assert.deepEqual([...native.catalog.keys()], [foreign.name]);
				assert.equal(native.signals[0].aborted, true);
				assert.equal(warnings.length, 1);
			}, context);
		} finally {
			console.warn = oldWarn;
		}
	}
});

test('native abort releases a pending old tool before replacement registration and late settlement', async () => {
	let resolve!: () => void;
	const pending = new Promise<void>((done) => {
		resolve = done;
	});
	const native = chromeContract((call) => (call === 1 ? pending : undefined));
	await withChrome(async () => {
		const oldTool = createToolScope()('lawcast_get_page_context', ok);
		const newTool = createToolScope()('lawcast_get_page_context', () => ({
			status: 'ok',
			data: 'new page'
		}));
		const firstCleanup = registerTools([oldTool]);
		firstCleanup();
		const secondCleanup = registerTools([newTool]);
		assert.equal(native.catalog.size, 1);
		assert.deepEqual(await native.catalog.get(newTool.name)!.execute({}), {
			status: 'ok',
			data: 'new page'
		});
		resolve();
		await new Promise<void>((done) => setImmediate(done));
		assert.equal(native.catalog.size, 1);
		firstCleanup();
		assert.equal(native.catalog.size, 1);
		secondCleanup();
		assert.equal(native.catalog.size, 0);
	}, native.context);
});

test('a native registration that resolves after teardown never republishes a tool', async () => {
	let resolve!: () => void;
	const pending = new Promise<void>((done) => {
		resolve = done;
	});
	const native = chromeContract(() => pending);
	await withChrome(async () => {
		registerTools([createToolScope()('lawcast_get_page_context', ok)])();
		assert.equal(native.catalog.size, 0);
		resolve();
		await new Promise<void>((done) => setImmediate(done));
		assert.equal(native.catalog.size, 0);
	}, native.context);
});

test('pending native scopes both unmount without keeping tools or delaying the replacement', async () => {
	let resolve!: () => void;
	const pending = new Promise<void>((done) => {
		resolve = done;
	});
	const native = chromeContract(() => pending);
	await withChrome(async () => {
		const tool = createToolScope()('lawcast_get_page_context', ok);
		registerTools([tool])();
		registerTools([tool])();
		assert.equal(native.signals.length, 2);
		assert.ok(native.signals.every((signal) => signal.aborted));
		assert.equal(native.catalog.size, 0);
		resolve();
		await new Promise<void>((done) => setImmediate(done));
		assert.equal(native.catalog.size, 0);
	}, native.context);
});

test('native registration abort stays separate from an active invocation and unrelated owned scope', async () => {
	const native = chromeContract();
	await withChrome(async () => {
		let release!: () => void;
		const pending = new Promise<void>((done) => {
			release = done;
		});
		const invocation = new AbortController();
		const tool = createToolScope()('lawcast_get_page_context', async (_input, signal) => {
			assert.equal(signal, invocation.signal);
			await pending;
			assert.equal(signal.aborted, false);
			return ok();
		});
		const cleanup = registerTools([tool]);
		const otherCleanup = registerTools([createToolScope()('lawcast_read_notice', ok)]);
		const registered = native.catalog.get(tool.name)!;
		const active = registered.execute({}, { signal: invocation.signal });
		cleanup();
		assert.equal(native.signals[0].aborted, true);
		assert.equal(native.signals[1].aborted, false);
		assert.equal(invocation.signal.aborted, false);
		assert.deepEqual(await registered.execute({}), { status: 'error', code: 'page_unmounted' });
		release();
		assert.deepEqual(await active, ok());
		otherCleanup();
		assert.equal(native.catalog.size, 0);
	}, native.context);
});

test('page teardown rejects new native calls without canceling an already started invocation', async () => {
	let registered!: RegisteredTool;
	let release!: () => void;
	const pending = new Promise<void>((done) => {
		release = done;
	});
	const invocation = new AbortController();
	const cleanup = registerTools(
		[
			createToolScope()('lawcast_get_page_context', async (_input, signal) => {
				assert.equal(signal, invocation.signal);
				await pending;
				assert.equal(signal.aborted, false);
				return ok();
			})
		],
		{
			async registerTool(tool) {
				registered = tool;
			}
		}
	);
	const active = registered.execute({}, { signal: invocation.signal });
	cleanup();
	assert.deepEqual(await registered.execute({}), { status: 'error', code: 'page_unmounted' });
	release();
	assert.deepEqual(await active, ok());
});

test('restricts official citations to trusted Assembly HTTPS origins', () => {
	for (const url of [
		'javascript:void(0)',
		'https://pal.assembly.go.kr.example.com',
		'https://user@pal.assembly.go.kr',
		'http://pal.assembly.go.kr',
		'blob:https://pal.assembly.go.kr/id'
	])
		assert.equal(officialSource(url), null);
	assert.equal(
		officialSource('https://likms.assembly.go.kr/bill'),
		'https://likms.assembly.go.kr/bill'
	);
});
test('centers bounded excerpts on a change after a long common prefix', () => {
	const prefix = '가'.repeat(400);
	const diff = changeExcerpts(prefix + 'A', prefix + 'B' + 'x'.repeat(200));
	assert.equal(diff.before?.offset, 368);
	assert.equal(diff.before?.text, prefix.slice(368) + 'A');
	assert.equal(diff.before?.truncated, true);
	assert.equal(diff.after?.text.length, 96);
	assert.equal(diff.after?.truncated, true);
	assert.equal(changeExcerpts(null, 'x').before, null);
});

test('ignores navigator-only registration that can retain stale tools after garbage collection', async () => {
	const legacy = chromeContract();
	const modern = chromeContract();
	const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	try {
		Object.defineProperty(globalThis, 'navigator', {
			configurable: true,
			value: { modelContext: legacy.context }
		});
		await withChrome(() => {
			const cleanup = registerTools([createToolScope()('lawcast_get_page_context', ok)]);
			assert.equal(legacy.signals.length, 0);
			cleanup();
			assert.equal(legacy.catalog.size, 0);
		}, {});
		await withChrome(() => {
			const cleanup = registerTools([createToolScope()('lawcast_get_page_context', ok)]);
			assert.equal(modern.catalog.size, 1);
			assert.equal(legacy.catalog.size, 0);
			cleanup();
		}, modern.context);
	} finally {
		if (saved) Object.defineProperty(globalThis, 'navigator', saved);
		else Reflect.deleteProperty(globalThis, 'navigator');
	}
});

test('reports omitted fields and partial text independently and aggregates truncation honestly', () => {
	const row = {
		fieldPath: 'proposalReason',
		fieldLabel: 'Reason',
		changeType: 'modified',
		beforeValue: 'A',
		afterValue: 'B'
	};
	const complete = comparisonExcerpts([row]);
	assert.equal(complete.truncated, false);
	assert.equal(complete.fieldsTruncated, false);
	assert.equal(complete.textTruncated, false);
	const partial = comparisonExcerpts([{ ...row, beforeValue: 'A'.repeat(200) }]);
	assert.equal(partial.truncated, true);
	assert.equal(partial.fieldsTruncated, false);
	assert.equal(partial.textTruncated, true);
	assert.equal(partial.fields[0].before?.truncated, true);
	const omitted = comparisonExcerpts(Array.from({ length: 21 }, () => row));
	assert.equal(omitted.totalChangedFields, 21);
	assert.equal(omitted.fields.length, 20);
	assert.equal(omitted.fieldsTruncated, true);
	assert.equal(omitted.textTruncated, false);
	assert.equal(omitted.truncated, true);
	const empty = comparisonExcerpts([]);
	assert.equal(empty.truncated, false);
	assert.equal(empty.fields.length, 0);
});
