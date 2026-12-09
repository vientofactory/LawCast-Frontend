import { defineConfig } from '@playwright/test';
import shared from './playwright.config.ts';

// Preserve all template cases while giving their full-page audits a separate CI budget.
export default defineConfig({
	...shared,
	testMatch: ['mcp-cleanup.spec.ts', 'revision-responsive.spec.ts'],
	testIgnore: []
});
