import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = process.env.SSR_PAYLOAD_DIR;
if (!directory) throw new Error('SSR_PAYLOAD_DIR must contain frozen detail/changes responses.');
const payloads = new Map<string, string>();
for (const number of [2219321, 2200016, 2218362]) {
	for (const kind of ['detail', 'changes']) {
		payloads.set(
			`/api/notices/${number}/${kind}`,
			readFileSync(resolve(directory, `${kind}-${number}.json`), 'utf8')
		);
	}
}
let requests: string[] = [];
createServer((request, response) => {
	const url = new URL(request.url ?? '/', 'http://127.0.0.1');
	response.setHeader('content-type', 'application/json');
	if (url.pathname === '/control') {
		requests = [];
		response.end('{}');
		return;
	}
	if (url.pathname === '/requests') {
		response.end(JSON.stringify(requests));
		return;
	}
	requests.push(url.pathname);
	const payload = payloads.get(url.pathname);
	if (payload) response.end(payload);
	else if (url.pathname === '/api/version')
		response.end(JSON.stringify({ success: true, data: { version: 'benchmark' } }));
	else if (url.pathname === '/api/announcements/top')
		response.end(JSON.stringify({ success: true, data: { item: null } }));
	else {
		response.statusCode = 404;
		response.end('{}');
	}
}).listen(4328, '127.0.0.1');
