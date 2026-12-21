/** PNG generation belongs to the native backend; edge requests only stream bounded responses. */
export function parseOgNoticeNumber(raw: string): number | null {
	if (raw.length > 16 || !/^[1-9]\d*$/.test(raw)) return null;
	const num = Number(raw);
	return Number.isSafeInteger(num) ? num : null;
}

export async function fetchBillOgImage(
	path: string,
	fetcher: typeof globalThis.fetch
): Promise<Response> {
	const noStore = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
	try {
		const response = await fetcher(path, {
			redirect: 'manual',
			credentials: 'omit',
			signal: AbortSignal.timeout(10_000)
		});
		if (!response.ok) {
			await response.body?.cancel();
			const status = [400, 404, 429, 503].includes(response.status) ? response.status : 502;
			const headers = new Headers(noStore);
			const retry = response.headers.get('retry-after');
			if (retry && /^\d{1,6}$/.test(retry)) headers.set('retry-after', retry);
			return new Response('이미지를 불러오지 못했습니다.', { status, headers });
		}
		const privateResponse =
			[
				'cache-control',
				'cdn-cache-control',
				'cloudflare-cdn-cache-control',
				'surrogate-control'
			].some((name) =>
				/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(response.headers.get(name) ?? '')
			) || response.headers.has('set-cookie');
		// The public image has no visitor credentials. Nest CORS varies response
		// headers by Origin; those headers are intentionally not exposed below.
		// Encoding and CORS metadata do not change the public PNG representation.
		const unsupportedVary = (response.headers.get('vary') ?? '')
			.split(',')
			.map((name) => name.trim().toLowerCase())
			.some((name) => name !== '' && name !== 'accept-encoding' && name !== 'origin');

		// The existing edge rule forces successful PNG storage, so reject origin opt-outs rather than relaxing them.
		if (
			privateResponse ||
			unsupportedVary ||
			response.status !== 200 ||
			response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'image/png'
		) {
			await response.body?.cancel();
			return new Response('이미지를 불러오지 못했습니다.', { status: 502, headers: noStore });
		}
		const headers = new Headers({
			'content-type': 'image/png',
			'cache-control': 'public, max-age=300',
			'x-content-type-options': 'nosniff'
		});
		return new Response(response.body, { headers });
	} catch {
		return new Response('이미지를 불러오지 못했습니다.', { status: 502, headers: noStore });
	}
}
