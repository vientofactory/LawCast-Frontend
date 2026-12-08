import { hydratedResponsivePage } from './helpers/hydration.ts';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { auditResponsiveLayout, responsiveCases } from 'lawcast-frontend-mcp/responsive-audit';
import { auditRenderedLayout } from 'lawcast-frontend-mcp/layout-audit';

const fixture = (css = '') =>
	`<!doctype html><html><head><script>document.documentElement.dataset.theme=localStorage.getItem('lawcast-theme')||'light';</script><style>body{margin:0}main{padding:16px}button{min-height:44px;max-width:100%;overflow-wrap:anywhere}p{overflow-wrap:anywhere}html[data-theme=dark]{background:#111;color:#eee}${css}</style></head><body><main><h1>법률안 기록</h1><p>작은 화면에서도 내용을 읽고 기능을 사용할 수 있습니다.</p><button class="probe">기록 확인</button></main></body></html>`;

async function loadFixture(page: import('@playwright/test').Page, css = '') {
	await page.route('**/responsive-fixture', (route) =>
		route.fulfill({ contentType: 'text/html', body: fixture(css) })
	);
	await page.goto('/responsive-fixture');
}

test('runs every mandatory responsive case and produces real full-page artifacts', async ({
	page
}, testInfo) => {
	test.setTimeout(180_000);
	await loadFixture(page);
	const before = page.viewportSize();
	const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
	expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
	expect(result.runs).toHaveLength(responsiveCases.length);
	for (const run of result.runs) {
		const bytes = await readFile(run.screenshot);
		expect(createHash('sha256').update(bytes).digest('hex')).toBe(run.screenshotSha256);
		expect(bytes.readUInt32BE(16)).toBe(run.audit.viewport.width);
	}
	expect(page.viewportSize()).toEqual(before);
	expect(await page.evaluate(() => localStorage.getItem('lawcast-theme'))).toBeNull();
	expect(
		JSON.parse(await readFile(testInfo.outputPath('responsive/report.json'), 'utf8')).passed
	).toBe(true);
});

test('rejects a tablet-only defect even when phone and desktop layouts pass', async ({
	page
}, testInfo) => {
	test.setTimeout(180_000);
	await loadFixture(
		page,
		'@media(min-width:700px) and (max-width:900px){.probe{width:1800px;max-width:none}}'
	);
	const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
	expect(result.passed).toBe(false);
	expect(result.runs).toHaveLength(40);
	expect(result.runs.find((run) => run.id === 'light-390x900-text1')?.passed).toBe(true);
	expect(result.runs.find((run) => run.id === 'light-1440x900-text1')?.passed).toBe(true);
	expect(result.runs.find((run) => run.id === 'light-768x900-text1')?.passed).toBe(false);
	expect(result.invalid).toContain('light-768x900-text1');
});

test('rejects clipped controls, unfinished content and multiple main regions', async ({ page }) => {
	await page.setContent(
		'<style>html,body{overflow:hidden}main{overflow:hidden;width:100%}button{margin-left:2000px}</style><main><p>Content</p><button>Hidden action</button></main>'
	);
	let result = await page.evaluate(auditRenderedLayout);
	expect(result.passed).toBe(false);
	expect(result.issues.some((issue) => issue.startsWith('unreachable-control:'))).toBe(true);
	await page.setContent('<main><p aria-busy="true">Loading</p></main>');
	result = await page.evaluate(auditRenderedLayout);
	expect(result.issues).toContain('content-pending');
	expect(result.passed).toBe(false);
	await page.setContent('<main>First</main><main>Second</main>');
	expect((await page.evaluate(auditRenderedLayout)).issues).toContain('multiple-main');
});

test('runs the complete responsive matrix against the current home page', async ({
	page
}, testInfo) => {
	test.setTimeout(240_000);
	await page.goto('/');
	const result = await auditResponsiveLayout(
		hydratedResponsivePage(page),
		testInfo.outputPath('responsive')
	);
	await testInfo.attach('responsive-report', {
		body: JSON.stringify(result, null, 2),
		contentType: 'application/json'
	});
	expect(result.passed, JSON.stringify(result.runs.filter((run) => !run.passed))).toBe(true);
});

test('waits for fonts requested when deferred content is materialized', async ({
	page
}, testInfo) => {
	test.setTimeout(180_000);
	let requests = 0;
	await page.route('**/late-font', async (route) => {
		requests++;
		await new Promise((resolve) => setTimeout(resolve, 300));
		await route.fulfill({ status: 404, body: '' });
	});
	await page.route('**/late-font-fixture', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: `<!doctype html><html><head><script>document.documentElement.dataset.theme=localStorage.getItem('lawcast-theme')||'light';</script></head><body><main><div style="content-visibility:auto" id="deferred">Deferred content</div></main><script>
			const node=document.getElementById('deferred');
			const observer=new MutationObserver(()=>{
				observer.disconnect();
				const face=new FontFace('LateFont','url(/late-font)');
				document.fonts.add(face);
				node.style.fontFamily='LateFont';
				void document.fonts.load('16px LateFont').catch(()=>{});
			});
			observer.observe(node,{attributes:true,attributeFilter:['style']});
			</script></body></html>`
		})
	);
	await page.goto('/late-font-fixture');
	const result = await auditResponsiveLayout(page, testInfo.outputPath('responsive'));
	expect(requests).toBeGreaterThanOrEqual(40);
	expect(result.runs).toHaveLength(40);
	expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
});

test('settles real license fonts and the full matrix when the public font CDN stalls', async ({
	page
}, testInfo) => {
	test.setTimeout(90_000);
	// Match Linux CI even when the developer machine has Pretendard installed.
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	await cdp.send('CSS.setLocalFontsEnabled', { enabled: false });
	let release!: () => void;
	const stalled = new Promise<void>((resolve) => {
		release = resolve;
	});
	const externalFonts: string[] = [];
	await page.route('https://cdnjs.cloudflare.com/ajax/libs/pretendard/**', async (route) => {
		externalFonts.push(route.request().url());
		await stalled;
		await route.abort().catch(() => {});
	});
	try {
		await page.goto('/license', { waitUntil: 'domcontentloaded' });
		await expect
			.poll(() => page.evaluate(() => document.fonts.check('400 16px Pretendard', '법률안')))
			.toBe(true);
		const result = await auditResponsiveLayout(
			hydratedResponsivePage(page),
			testInfo.outputPath('license-fonts')
		);
		expect(result.runs).toHaveLength(40);
		expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
		expect(externalFonts).toEqual([]);
	} finally {
		release();
	}
});

test('waits for client hydration on every responsive reload', async ({ page }, testInfo) => {
	test.setTimeout(180_000);
	await page.route('**/responsive-hydration-fixture', (route) =>
		route.fulfill({
			contentType: 'text/html; charset=utf-8',
			body: `<!doctype html><html><head><meta charset="utf-8"><script>
			const root=document.documentElement;
			root.dataset.theme=localStorage.getItem('lawcast-theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
			addEventListener('scroll',()=>{if(scrollY>0&&root.dataset.clientReady!=='true')sessionStorage.setItem('scrolled-before-client','true')});
			</script><style>body{margin:0}main{padding:16px;min-height:1800px}button{min-height:44px;max-width:100%}</style></head><body><main><h1>기록 확인</h1><button role="switch" aria-label="테마로 전환" aria-checked="false">테마</button></main><script>
			const control=document.querySelector('button');
			setTimeout(()=>{
				control.setAttribute('aria-checked',String(root.dataset.theme==='dark'));
				control.addEventListener('click',()=>{
					root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
					localStorage.setItem('lawcast-theme',root.dataset.theme);
					control.setAttribute('aria-checked',String(root.dataset.theme==='dark'));
				});
				root.dataset.clientReady='true';
			},250);
			</script></body></html>`
		})
	);
	await page.goto('/responsive-hydration-fixture');
	expect(
		await page.evaluate(() => document.documentElement.dataset.clientReady ?? null)
	).toBeNull();
	const result = await auditResponsiveLayout(
		hydratedResponsivePage(page),
		testInfo.outputPath('hydration-responsive')
	);
	expect(result.runs).toHaveLength(40);
	expect(result.passed, JSON.stringify(result.invalid)).toBe(true);
	expect(await page.evaluate(() => sessionStorage.getItem('scrolled-before-client'))).toBeNull();
	expect(await page.evaluate(() => localStorage.getItem('lawcast-theme'))).toBeNull();
});
