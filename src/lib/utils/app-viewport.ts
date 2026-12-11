/** Pinch zoom is not a keyboard; retain the layout viewport while the user zooms. */
export function viewportGeometry(
	layoutHeight: number,
	viewport?: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'> | null
) {
	const visible = viewport && viewport.scale === 1 ? viewport : null;
	return {
		height: visible?.height ?? layoutHeight,
		offsetTop: visible?.offsetTop ?? 0,
		keyboardInset: visible ? Math.max(0, layoutHeight - visible.height - visible.offsetTop) : 0
	};
}

/** Own installed-app and visual-viewport metadata once for the entire app shell. */
export function attachAppViewport() {
	const root = document.documentElement;
	const display = matchMedia('(display-mode: standalone)');
	const view = window.visualViewport;
	let active = true;
	const update = () => {
		if (!active) return;
		const geometry = viewportGeometry(window.innerHeight, view);
		root.dataset.appDisplay =
			display.matches || (navigator as Navigator & { standalone?: boolean }).standalone
				? 'standalone'
				: 'browser';
		const control = document.activeElement;
		const editing =
			control instanceof HTMLTextAreaElement ||
			(control instanceof HTMLInputElement &&
				![
					'checkbox',
					'radio',
					'button',
					'submit',
					'reset',
					'range',
					'color',
					'file',
					'hidden'
				].includes(control.type)) ||
			(control instanceof HTMLElement && control.isContentEditable);
		root.dataset.keyboardVisible = String(
			geometry.keyboardInset > 100 || (!view && editing && matchMedia('(pointer: coarse)').matches)
		);
		for (const [name, value] of Object.entries({
			'--lc-viewport-height': `${geometry.height}px`,
			'--lc-viewport-top': `${geometry.offsetTop}px`,
			'--lc-keyboard-inset': `${geometry.keyboardInset}px`
		}))
			if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
	};
	update();
	const focusChanged = () => queueMicrotask(update);
	document.addEventListener('focusin', focusChanged);
	document.addEventListener('focusout', focusChanged);
	display.addEventListener('change', update);
	window.addEventListener('resize', update);
	view?.addEventListener('resize', update);
	view?.addEventListener('scroll', update);
	return () => {
		active = false;
		document.removeEventListener('focusin', focusChanged);
		document.removeEventListener('focusout', focusChanged);
		display.removeEventListener('change', update);
		window.removeEventListener('resize', update);
		view?.removeEventListener('resize', update);
		view?.removeEventListener('scroll', update);
		delete root.dataset.appDisplay;
		delete root.dataset.keyboardVisible;
		root.style.removeProperty('--lc-viewport-height');
		root.style.removeProperty('--lc-viewport-top');
		root.style.removeProperty('--lc-keyboard-inset');
	};
}
