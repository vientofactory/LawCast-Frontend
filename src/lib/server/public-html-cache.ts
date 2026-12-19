const PUBLIC_HTML_ROUTES = new Set([
	'/',
	'/proposals',
	'/crawling-transparency',
	'/announcements',
	'/announcements/[id]',
	'/webhook',
	'/license',
	'/legal',
	'/notices/[num]'
]);

const CLOUDFLARE_CACHE_CONTROL = 'cloudflare-cdn-cache-control';
const CLEARANCE_ONLY = /^cf_clearance=[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]+$/;

export function applyPublicHtmlCachePolicy(
	request: Request,
	routeId: string | null,
	isDataRequest: boolean,
	response: Response
): Response {
	if (isDataRequest) return response;

	const isPublicRoute = routeId !== null && PUBLIC_HTML_ROUTES.has(routeId);
	const isHtml = /^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '');
	if (!isHtml && !isPublicRoute) return response;

	const headers = new Headers(response.headers);
	const cookie = request.headers.get('cookie');
	const vary = headers.get('vary');
	// Existing response policy always wins. Never strip a cookie or relax an explicit opt-out.
	const eligible =
		isPublicRoute &&
		isHtml &&
		response.status === 200 &&
		(request.method === 'GET' || request.method === 'HEAD') &&
		!request.headers.has('authorization') &&
		(cookie === null || CLEARANCE_ONLY.test(cookie)) &&
		(!vary || vary.trim().toLowerCase() === 'accept-encoding') &&
		!headers.has('set-cookie') &&
		!headers.has('cache-control') &&
		!headers.has('cdn-cache-control') &&
		!headers.has(CLOUDFLARE_CACHE_CONTROL) &&
		!headers.has('surrogate-control');

	if (isPublicRoute && !headers.has('cache-control')) {
		headers.set('cache-control', 'private, no-store');
	}
	headers.set(CLOUDFLARE_CACHE_CONTROL, eligible ? 'public, s-maxage=300' : 'no-store');

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}
