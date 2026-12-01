import { isRateLimitError, getRateLimitRetryAfter } from '#lib/api/client.ts';
import { toUserFacingErrorMessage } from '#lib/utils/error-message.util.ts';

export type { LoadErrorPayload } from '#lib/utils/request-failure.ts';
import type { LoadErrorPayload } from '#lib/utils/request-failure.ts';
import { getFailureKind, getFailureStatus } from '#lib/utils/request-failure.ts';

/**
 * Convert an unknown load error into a user-facing payload.
 * Rate-limit (429) responses get a friendly Korean message plus the
 * server-provided (or default) `retryAfter` seconds so pages can render a
 * countdown instead of a bare failure message.
 */
export function toLoadErrorPayload(error: unknown, fallbackMessage: string): LoadErrorPayload {
	if (isRateLimitError(error)) {
		const retryAfter = getRateLimitRetryAfter(error);
		return {
			status: 429,
			kind: 'rate-limit',
			message:
				retryAfter > 0
					? `요청이 너무 많습니다. ${retryAfter}초 후 다시 시도해 주세요.`
					: '너무 많은 요청입니다. 잠시 후 다시 시도해 주세요.',
			retryAfter
		};
	}

	// Raw infrastructure text (e.g. "Bad Gateway") must not reach the banner.
	return {
		status: getFailureStatus(error),
		kind: getFailureKind(error),
		message: toUserFacingErrorMessage(error, fallbackMessage)
	};
}

/**
 * True when the error is NOT a rate limit, i.e. callers that render a
 * structured empty state can keep their generic fallback for real failures.
 */
export function isRateLimitOnly(error: unknown): boolean {
	return isRateLimitError(error);
}
