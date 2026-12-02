import assert from 'node:assert/strict';
import test from 'node:test';
import { variables } from '../src/env.ts';

test('freezes launch-only fixture flags before runtime environment initialization', async () => {
	for (const name of [
		'E2E_NOTIFICATIONS',
		'E2E_FORCE_403',
		'DIFFCHAIN_UI_MOCK',
		'DIFFCHAIN_UI_MOCK_NSM_DEGRADED',
		'E2E_DISTINCT_CLIENT_IPS',
		'E2E_FORCE_429_PATHS'
	] as const) {
		assert.equal(variables[name].static, true, name);
		assert.deepEqual(
			await variables[name].schema['~standard'].validate(undefined),
			{ value: '' },
			name
		);
		assert.deepEqual(await variables[name].schema['~standard'].validate('1'), { value: '1' }, name);
	}
});

test('keeps deployment origins and credentials runtime configurable', () => {
	for (const name of ['API_BASE_URL', 'API_SERVICE_URL', 'API_SERVICE_TOKEN'] as const) {
		assert.ok(!('static' in variables[name]), name);
	}
});
