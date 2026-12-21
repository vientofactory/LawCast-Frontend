import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const png = readFileSync(
	process.env.OG_FIXTURE_IMAGE ?? new URL('../../static/og/lawcast-blueprint.png', import.meta.url)
);
let mode = '';
let requests = 0;
let delay = 20;
const server = createServer((req, res) => {
	const url = new URL(req.url ?? '/', 'http://127.0.0.1:4333');
	if (url.pathname === '/control') {
		mode = url.searchParams.get('mode') ?? '';
		delay = Number(url.searchParams.get('delay') ?? 20);
		requests = 0;
		res.end('{}');
		return;
	}
	if (url.pathname === '/stats') {
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify({ requests }));
		return;
	}
	requests++;
	if (mode === 'reset') {
		req.destroy();
		return;
	}
	const status = Number(mode);
	if (status >= 400 && status < 600) {
		res.writeHead(status, { 'cache-control': 'no-store', 'retry-after': '1' });
		res.end('fixture error');
		return;
	}
	if (mode === 'redirect') {
		res.writeHead(302, { location: 'https://invalid.invalid/never-follow' });
		res.end();
		return;
	}
	setTimeout(() => {
		res.writeHead(200, {
			// Match the real Nest CORS middleware, including requests without Origin.
			vary: mode === 'vary-cookie' ? 'Origin, Cookie' : 'Origin',
			'access-control-allow-credentials': 'true',
			...(req.headers.origin ? { 'access-control-allow-origin': req.headers.origin } : {}),
			'content-type': mode === 'html' ? 'text/html' : 'image/png',
			'cache-control': mode === 'private' ? 'private, no-store' : 'public, max-age=300'
		});
		res.end(png);
	}, delay);
});
server.listen(4333, '127.0.0.1');
for (const signal of ['SIGTERM', 'SIGINT'] as const)
	process.once(signal, () => {
		server.closeAllConnections();
		server.close();
	});
