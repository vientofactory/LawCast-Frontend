import type { FullResult, Reporter, Suite } from '@playwright/test/reporter';

/** Requires every discovered case to execute successfully, not merely exit zero. */
export default class RequiredTestsReporter implements Reporter {
	private suite?: Suite;
	onBegin(_config: unknown, suite: Suite) {
		this.suite = suite;
	}
	async onEnd(result: FullResult): Promise<{ status: FullResult['status'] }> {
		const tests = this.suite?.allTests() ?? [];
		const incomplete = tests.filter(
			(test) =>
				test.expectedStatus !== 'passed' ||
				test.results.length !== 1 ||
				test.results[0].status !== 'passed'
		);
		if (!tests.length || incomplete.length) {
			console.error(
				`Required-test gate failed: ${tests.length} discovered, ${incomplete.length} skipped/failed/retried/expected-failure cases.`
			);
			for (const test of incomplete) console.error(test.titlePath().join(' > '));
			return { status: 'failed' };
		}
		return { status: result.status };
	}
}
