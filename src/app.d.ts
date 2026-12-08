import type { NoticeListPosition } from '#lib/utils/notice-list-return.ts';
import type { FailureKind } from '#lib/utils/request-failure.ts';
// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	interface Window {
		// Event objects and gtag command Arguments objects share this queue.
		dataLayer?: unknown[];
	}
	namespace App {
		interface Error {
			message: string;
			kind?: FailureKind;
		}
		interface Locals {
			responseFailureStatus?: number;
		}
		// interface PageData {}
		interface PageState {
			noticeListReturnTo?: string;
			noticeListReturnPosition?: NoticeListPosition;
		}
		// interface Platform {}
	}
}
export {};
