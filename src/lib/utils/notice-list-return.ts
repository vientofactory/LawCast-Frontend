const LEGACY_RETURN_PARAMS = ['page', 'limit', 'search', 'startDate', 'endDate', 'sortOrder'];

/** Accept only the same-origin board, never arbitrary redirect destinations. */
function listHref(value: unknown, current: URL): string | null {
	if (typeof value !== 'string' || !value) return null;
	try {
		const url = new URL(value, current.origin);
		if (
			url.origin !== current.origin ||
			url.pathname !== '/notices' ||
			url.username ||
			url.password
		)
			return null;
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return null;
	}
}

/** Keep old shared detail links usable without adding these parameters to new links. */
export function legacyNoticeListReturn(current: URL): string {
	const params = new URLSearchParams();
	for (const key of LEGACY_RETURN_PARAMS) {
		const value = current.searchParams.get(key);
		if (value) params.set(key, value);
	}
	const query = params.toString();
	return query ? `/notices?${query}` : '/notices';
}

export function resolveNoticeListReturn(
	current: URL,
	context: {
		stored?: unknown;
		from?: URL | null;
		referrer?: string;
		previous?: string;
		restoreHistory?: boolean;
	}
): string {
	const stored = listHref(context.stored, current);
	// Popstate restores the destination entry, not the page the user is leaving.
	if (context.restoreHistory && stored) return stored;
	const source = context.from && listHref(context.from.href, current);
	// Preserve return state across revision links, but not across unrelated detail pages.
	const previous =
		context.from?.origin === current.origin && context.from.pathname === current.pathname
			? listHref(context.previous, current)
			: null;
	// Native new tabs and full-document navigation carry the same-origin source URL.
	const referrer = !context.from ? listHref(context.referrer, current) : null;
	return source || stored || previous || referrer || legacyNoticeListReturn(current);
}
