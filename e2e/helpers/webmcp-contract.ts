import { expect, type Page } from '@playwright/test';
import type { ChromeTool } from '../../src/lib/webmcp/runtime.client.ts';
import type { ToolName, ToolResult } from '../../src/lib/webmcp/contracts.ts';

type ContractWindow = Window & {
	__webmcpContract: { tools: Map<string, ChromeTool>; registrations: number; removals: number };
};

/** Install an explicit document-owned API double before hydration; never treat this as native browser proof. */
export async function installContractDouble(page: Page, rejectRegistration = false) {
	await page.addInitScript((reject) => {
		const target = window as unknown as ContractWindow;
		const tools = new Map<string, ChromeTool>();
		target.__webmcpContract = { tools, registrations: 0, removals: 0 };
		Object.defineProperty(document, 'modelContext', {
			configurable: true,
			value: {
				registerTool(tool: ChromeTool, options: { signal: AbortSignal }) {
					if (reject) throw new Error('Deliberate incompatible browser contract');
					if (
						typeof tool.description !== 'string' ||
						!tool.description ||
						tool.inputSchema?.type !== 'object' ||
						Object.hasOwn(tool, 'naturalLanguageProperties')
					)
						throw new TypeError('ModelContextTool requires top-level description and inputSchema');
					if (!(options?.signal instanceof AbortSignal))
						throw new TypeError('Registration requires a lifetime signal');
					if (options.signal.aborted) throw options.signal.reason;
					if (tools.has(tool.name)) throw new Error('Duplicate tool registration');
					tools.set(tool.name, tool);
					target.__webmcpContract.registrations++;
					options.signal.addEventListener(
						'abort',
						() => {
							if (tools.get(tool.name) === tool && tools.delete(tool.name))
								target.__webmcpContract.removals++;
						},
						{ once: true }
					);
				}
			}
		});
	}, rejectRegistration);
}

export async function waitForTool(page: Page, name: ToolName) {
	await expect
		.poll(() =>
			page.evaluate(
				(key) => (window as unknown as ContractWindow).__webmcpContract?.tools.has(key),
				name
			)
		)
		.toBe(true);
}

export async function callTool(
	page: Page,
	name: ToolName,
	input: object = {}
): Promise<ToolResult> {
	return page.evaluate(
		async ({ name, input }) => {
			const tool = (window as unknown as ContractWindow).__webmcpContract.tools.get(name);
			if (!tool) throw new Error(`Missing registered tool: ${name}`);
			return tool.execute(input, { signal: new AbortController().signal });
		},
		{ name, input }
	);
}

export async function context(page: Page) {
	await waitForTool(page, 'lawcast_get_page_context');
	const result = await callTool(page, 'lawcast_get_page_context');
	expect(result.status).toBe('ok');
	expect(typeof result.viewId).toBe('string');
	return result;
}

export async function toolNames(page: Page) {
	return page.evaluate(() =>
		[...(window as unknown as ContractWindow).__webmcpContract.tools.keys()].sort()
	);
}
