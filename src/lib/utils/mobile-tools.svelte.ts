import { getContext, setContext, type Snippet } from 'svelte';

const key = Symbol('mobile-tools');
class MobileTools {
	enabled = $state(false);
	reader = $state<Snippet | null>(null);
	comparison = $state<Snippet | null>(null);
	comparisonExit = $state<(() => void) | null>(null);
}
export function provideMobileTools() {
	return setContext(key, new MobileTools());
}
export function useMobileTools() {
	return getContext<MobileTools | undefined>(key);
}
