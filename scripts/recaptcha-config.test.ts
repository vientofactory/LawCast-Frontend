import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('documents reCAPTCHA setup without embedding a real site key in the README', () => {
	const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
	assert.match(readme, /^PUBLIC_RECAPTCHA_SITE_KEY=your-recaptcha-v3-site-key$/m);
	assert.doesNotMatch(readme, /6L[A-Za-z0-9_-]{38}/);
	assert.match(readme, /RECAPTCHA_SECRET_KEY/);
});

test('defines the public site-key example once using only a placeholder', () => {
	const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
	assert.deepEqual(example.match(/^PUBLIC_RECAPTCHA_SITE_KEY=.*$/gm), [
		'PUBLIC_RECAPTCHA_SITE_KEY=your-recaptcha-v3-site-key'
	]);
});
