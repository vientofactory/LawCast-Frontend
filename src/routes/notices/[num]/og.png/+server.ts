import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isDiffchainUiMockEnabled } from '#lib/server/diffchain-ui-mock.ts';
import { fetchBillOgImage, parseOgNoticeNumber } from '#lib/server/og-image.ts';

/** Keep the public image URL while moving CPU-heavy rasterization off the free edge runtime. */
export const GET: RequestHandler = async ({ params, fetch }) => {
	const num = parseOgNoticeNumber(params.num);
	if (num === null) throw error(400, '유효하지 않은 법률안 번호입니다.');
	// UI-only mock suites use a real static PNG; native-renderer regressions live with the backend.
	const path = isDiffchainUiMockEnabled()
		? '/og/lawcast-blueprint.png'
		: `/api/notices/${num}/og.png`;
	return fetchBillOgImage(path, fetch);
};
