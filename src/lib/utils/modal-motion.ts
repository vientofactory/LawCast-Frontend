import { cubicIn, cubicOut } from 'svelte/easing';

export const MODAL_ENTER_MS = 200;
export const MODAL_EXIT_MS = 150;
export const SHEET_ENTER_MS = 250;
export const SHEET_EXIT_MS = 200;

// AOSP path-interpolator control points; timings adapt Material's bottom-sheet window resources.
const SHEET_ENTER_CURVE = [0, 0, 0.2, 1] as const;
const SHEET_EXIT_CURVE = [0.4, 0, 1, 1] as const;

function sheetCurve(entering: boolean) {
	return entering ? SHEET_ENTER_CURVE : SHEET_EXIT_CURVE;
}

/** Invert the monotonic Bezier x axis so Svelte matches native CSS timing. */
function sheetProgress(progress: number, entering: boolean) {
	if (progress <= 0) return 0;
	if (progress >= 1) return 1;
	const [x1, , x2] = sheetCurve(entering);
	let low = 0;
	let high = 1;
	for (let iteration = 0; iteration < 20; iteration++) {
		const t = (low + high) / 2;
		const inverse = 1 - t;
		const x = 3 * inverse * inverse * t * x1 + 3 * inverse * t * t * x2 + t * t * t;
		if (x < progress) low = t;
		else high = t;
	}
	const t = (low + high) / 2;
	// Both reference curves have y control points 0 and 1.
	return t * t * (3 - 2 * t);
}

/** Follow the actual navigation placement; bidirectional transitions can reverse in place. */
export function mobileMenuPanel(node: Element) {
	// Svelte resolves deferred configs after insertion, when placement styles are available.
	return ({ direction = 'in' }: { direction?: 'in' | 'out' } = {}) => {
		const entering = direction === 'in';
		const bottomSheet =
			node.parentElement &&
			['flex-end', 'end', 'flow-end'].includes(getComputedStyle(node.parentElement).justifyContent);
		return {
			duration: reducedModalMotion()
				? 0
				: bottomSheet
					? entering
						? SHEET_ENTER_MS
						: SHEET_EXIT_MS
					: 180,
			easing: bottomSheet ? (progress: number) => sheetProgress(progress, entering) : cubicOut,
			css: (t: number) =>
				bottomSheet
					? `transform: translateY(${100 * (1 - t)}%);`
					: `opacity: ${t}; transform: translateY(${-16 * (1 - t)}px);`
		};
	};
}

export function reducedModalMotion() {
	return (
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
}

export function modalPanel(_node: Element, { exiting = false } = {}) {
	return {
		duration: reducedModalMotion() ? 0 : exiting ? MODAL_EXIT_MS : MODAL_ENTER_MS,
		easing: exiting ? cubicIn : cubicOut,
		css: (t: number) =>
			`opacity: ${t}; transform: translateY(${8 * (1 - t)}px) scale(${0.97 + 0.03 * t});`
	};
}

export function modalBackdrop(_node: Element, { exiting = false } = {}) {
	return {
		duration: reducedModalMotion() ? 0 : exiting ? MODAL_EXIT_MS : MODAL_ENTER_MS,
		easing: exiting ? cubicIn : cubicOut,
		css: (t: number) => `opacity: ${t};`
	};
}

/** Keep a native dialog in the top layer until its exit animation has completed. */
export function animateNativeModal(
	node: HTMLDialogElement,
	opening: boolean,
	from?: { opacity: string; transform: string },
	{ bottomSheet = false } = {}
) {
	if (reducedModalMotion()) return null;
	if (bottomSheet) {
		return node.animate(
			[
				{ opacity: '1', transform: from?.transform ?? (opening ? 'translateY(100%)' : 'none') },
				{ opacity: '1', transform: opening ? 'none' : 'translateY(100%)' }
			],
			{
				duration: opening ? SHEET_ENTER_MS : SHEET_EXIT_MS,
				easing: `cubic-bezier(${sheetCurve(opening).join(', ')})`,
				fill: 'both'
			}
		);
	}
	return node.animate(
		[
			from ?? {
				opacity: opening ? '0' : '1',
				transform: opening ? 'translateY(8px) scale(0.97)' : 'none'
			},
			{ opacity: opening ? '1' : '0', transform: opening ? 'none' : 'translateY(6px) scale(0.97)' }
		],
		{
			duration: opening ? MODAL_ENTER_MS : MODAL_EXIT_MS,
			easing: opening
				? 'cubic-bezier(0.215, 0.61, 0.355, 1)'
				: 'cubic-bezier(0.55, 0.055, 0.675, 0.19)',
			fill: 'both'
		}
	);
}
