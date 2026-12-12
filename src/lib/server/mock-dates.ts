const DAY_MS = 24 * 60 * 60 * 1000;

/** Evaluate rolling fixture dates at request time; explicit references keep history stable. */
export function mockDaysAgo(days: number, now = Date.now()): string {
	return new Date(now - days * DAY_MS).toISOString();
}

/** Keep mock consultation dates aligned with the live KST calendar. */
export function kstDateFromNow(days: number, now = Date.now()): string {
	const shifted = new Date(now + days * DAY_MS + 9 * 60 * 60 * 1000);
	const year = shifted.getUTCFullYear();
	const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
	const day = String(shifted.getUTCDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}
