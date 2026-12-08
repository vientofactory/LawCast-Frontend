const LEGACY_RETURN_PARAMS = ['page', 'limit', 'search', 'startDate', 'endDate', 'sortOrder'];

/** Accept only the same-origin board, never arbitrary redirect destinations. */
function listHref(value: unknown, current: Pick<URL, 'origin'>): string | null {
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

const POSITION_KEY = 'lawcast-notice-list-positions';

export type NoticeListPosition = {
	href: string;
	x: number;
	y: number;
	anchor?: { id: string; top: number };
};

function validPosition(value: unknown): value is NoticeListPosition {
	if (!value || typeof value !== 'object') return false;
	const item = value as NoticeListPosition;
	return (
		typeof item.href === 'string' &&
		Number.isFinite(item.x) &&
		item.x >= 0 &&
		Number.isFinite(item.y) &&
		item.y >= 0
	);
}

function storedPositions(): NoticeListPosition[] {
	try {
		const value: unknown = JSON.parse(sessionStorage.getItem(POSITION_KEY) ?? '[]');
		return Array.isArray(value) ? value.filter(validPosition).slice(-20) : [];
	} catch {
		return [];
	}
}

/** Capture metadata only; SvelteKit snapshots own each independent history entry. */
export function captureNoticeListPosition(
	url: Pick<URL, 'href' | 'origin'>,
	x: number,
	y: number
): NoticeListPosition | null {
	const href = listHref(url.href, url);
	if (!href || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return null;
	let anchor: NoticeListPosition['anchor'];
	if (typeof document !== 'undefined') {
		const links = [
			...document.querySelectorAll<HTMLElement>('[data-testid^="notice-detail-link-"]')
		];
		const headerBottom =
			document.querySelector('[data-testid="site-header"]')?.getBoundingClientRect().bottom ?? 0;
		const node =
			links.find((link) => link.getBoundingClientRect().bottom > headerBottom) ?? links[0];
		if (node) anchor = { id: node.dataset.testid!, top: node.getBoundingClientRect().top };
	}
	return { href, x, y, ...(anchor ? { anchor } : {}) };
}

/** This bounded tab-local fallback is used only when opening a new detail entry. */
export function rememberNoticeListPosition(
	url: Pick<URL, 'href' | 'origin'>,
	x: number,
	y: number
): void {
	const position = captureNoticeListPosition(url, x, y);
	if (!position) return;
	try {
		const entries = storedPositions().filter((item) => item.href !== position.href);
		entries.push(position);
		sessionStorage.setItem(POSITION_KEY, JSON.stringify(entries.slice(-20)));
	} catch {
		/* Native links remain usable when tab storage is blocked or full. */
	}
}

export function noticeListPosition(
	href: string,
	current: Pick<URL, 'origin'>
): NoticeListPosition | null {
	const destination = listHref(href, current);
	return destination ? (storedPositions().find((item) => item.href === destination) ?? null) : null;
}

let restoreGeneration = 0;

/** Settle header geometry before restoring a particular snapshot, never another entry's URL cache. */
export async function restoreNoticeListPosition(
	position: NoticeListPosition | null,
	preserveAnchor = true
): Promise<void> {
	const generation = ++restoreGeneration;
	if (!validPosition(position) || listHref(position.href, location) !== position.href) return;
	// Establish the destination's density before measuring its final geometry.
	// Scrolling can start the compact-header transition and native scroll anchoring.
	window.scrollTo({ left: position.x, top: position.y, behavior: 'instant' });
	await new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
	);
	await document.fonts.ready;
	const header = document.querySelector('[data-testid="site-header"]');
	await Promise.all(
		(header?.getAnimations({ subtree: true }) ?? [])
			.filter((animation) => animation instanceof CSSTransition)
			.map((animation) => animation.finished.catch(() => {}))
	);
	if (
		generation !== restoreGeneration ||
		location.pathname + location.search + location.hash !== position.href
	)
		return;
	const anchor = preserveAnchor ? position.anchor : undefined;
	const node =
		anchor &&
		typeof anchor.id === 'string' &&
		/^notice-detail-link-\d+$/.test(anchor.id) &&
		Number.isFinite(anchor.top)
			? document.querySelector(`[data-testid="${anchor.id}"]`)
			: null;
	window.scrollTo({
		left: position.x,
		top: node && anchor ? scrollY + node.getBoundingClientRect().top - anchor.top : position.y,
		behavior: 'instant'
	});
}
