import {
	inputSchema,
	outputSchema,
	toolFailure,
	toolContract,
	ToolError,
	validateInput,
	type ToolInputs,
	type ToolName,
	type ToolResult
} from './contracts.ts';

export type RegisteredTool = {
	name: ToolName;
	naturalLanguageProperties: {
		description: string;
		inputSchema: ReturnType<typeof inputSchema>;
		outputSchema: ReturnType<typeof outputSchema>;
		annotations: { readOnlyHint: boolean };
	};
	execute: (input: unknown, options?: { signal?: AbortSignal }) => Promise<ToolResult>;
};
export type ChromeTool = Omit<RegisteredTool, 'naturalLanguageProperties'> &
	RegisteredTool['naturalLanguageProperties'];
export type ChromeModelContext = {
	registerTool: (tool: ChromeTool, options: { signal: AbortSignal }) => void | Promise<void>;
};

export type ToolManager = {
	registerTool: (tool: RegisteredTool, options: { signal: AbortSignal }) => Promise<void>;
};

/** One lock per mounted page, not one per tool; UI-owned requests retain their cancellation ownership. */
export function createToolScope() {
	let busy = false;
	return function tool<K extends ToolName>(
		name: K,
		execute: (input: ToolInputs[K], signal: AbortSignal) => ToolResult | Promise<ToolResult>
	): RegisteredTool {
		const contract = toolContract(name);
		return {
			name,
			naturalLanguageProperties: {
				description: contract.description,
				inputSchema: inputSchema(name),
				outputSchema: outputSchema(name),
				annotations: { readOnlyHint: contract.readOnly }
			},
			execute: async (value, options) => {
				const signal = options?.signal ?? new AbortController().signal;
				let locked = false;
				try {
					const input = validateInput(name, value);
					if (signal.aborted) throw new ToolError('canceled');
					if (busy) throw new ToolError('busy');
					if (!contract.readOnly) {
						busy = true;
						locked = true;
					}
					const result = await execute(input, signal);
					if (signal.aborted) throw new ToolError('canceled');
					if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 32768)
						throw new ToolError('response_too_large');
					return result;
				} catch (error) {
					return toolFailure(error instanceof ToolError ? error.code : 'operation_failed');
				} finally {
					if (locked) busy = false;
				}
			}
		};
	};
}

/** Both APIs own registration through its signal; Chrome uses a flat tool dictionary. */
export function registerTools(tools: RegisteredTool[], manager?: ToolManager): () => void {
	const controller = new AbortController();
	const reportFailure = (error: unknown) => {
		if (controller.signal.aborted) return;
		controller.abort();
		console.warn('[LawCast WebMCP] Tool registration failed:', error);
	};
	const scopedTools: RegisteredTool[] = tools.map((tool) => ({
		...tool,
		execute: (input, options) => {
			// Teardown rejects new calls but never cancels a call that already owns its invocation signal.
			if (controller.signal.aborted)
				return Promise.resolve({ status: 'error', code: 'page_unmounted' });
			return tool.execute(input, options);
		}
	}));
	try {
		// Chrome 148's navigator registration can survive abort after garbage collection.
		// Keep HTML navigation rather than leave stale tools across client routes.
		const chrome: unknown =
			typeof document === 'undefined' ? undefined : Reflect.get(document, 'modelContext');
		const draft: unknown =
			manager ?? (typeof window === 'undefined' ? undefined : Reflect.get(window, 'toolManager'));
		const hasRegistration = (value: unknown) =>
			value && typeof Reflect.get(Object(value), 'registerTool') === 'function';
		if (!manager && hasRegistration(chrome)) {
			for (const tool of scopedTools) {
				if (controller.signal.aborted) break;
				void Promise.resolve(
					(chrome as ChromeModelContext).registerTool(
						{ name: tool.name, ...tool.naturalLanguageProperties, execute: tool.execute },
						{ signal: controller.signal }
					)
				).catch(reportFailure);
			}
		} else if (hasRegistration(draft)) {
			for (const tool of scopedTools) {
				if (controller.signal.aborted) break;
				void Promise.resolve(
					(draft as ToolManager).registerTool(tool, { signal: controller.signal })
				).catch(reportFailure);
			}
		}
	} catch (error) {
		reportFailure(error);
	}
	return () => controller.abort();
}

/** Protect modal work and edited fields without reading or returning their contents. */
export function hasPendingInteraction(ownedForm?: HTMLFormElement | null): boolean {
	if (typeof document === 'undefined') return false;
	for (const dialog of document.querySelectorAll<HTMLElement>(
		'[role="dialog"][aria-modal="true"], dialog[open]'
	)) {
		if (dialog.getClientRects().length) return true;
	}
	for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
		'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea'
	)) {
		if (ownedForm?.contains(field)) continue;
		if (
			field.getClientRects().length &&
			(field.value !== field.defaultValue || document.activeElement === field)
		)
			return true;
	}
	return false;
}
