import { browser } from '$app/env';
import { PUBLIC_RECAPTCHA_SITE_KEY } from '$app/env/public';

interface Recaptcha {
	ready(callback: () => void): void;
	execute(key: string, options: { action: string }): Promise<string>;
}
declare global {
	interface Window {
		grecaptcha?: Recaptcha;
	}
}
let loading: Promise<Recaptcha> | undefined;

function load(): Promise<Recaptcha> {
	if (loading) return loading;
	loading = new Promise((resolve, reject) => {
		const script = document.createElement('script');
		let settled = false;
		const timer = setTimeout(() => fail(), 15000);
		const fail = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			script.remove();
			loading = undefined;
			reject(new Error('보안 검증을 불러오지 못했습니다. 다시 시도해 주세요.'));
		};
		script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(PUBLIC_RECAPTCHA_SITE_KEY)}`;
		script.async = true;
		script.onerror = fail;
		script.onload = () => {
			if (settled) return;
			const api = window.grecaptcha;
			if (!api) return fail();
			try {
				api.ready(() => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					resolve(api);
				});
			} catch {
				fail();
			}
		};
		document.head.append(script);
	});
	return loading;
}

export async function executeRecaptcha(
	context: string,
	onStatus?: (status: { message: string }) => void
): Promise<string> {
	if (!browser || !PUBLIC_RECAPTCHA_SITE_KEY) throw new Error('보안 검증 설정을 확인해 주세요.');
	onStatus?.({ message: 'reCAPTCHA 보안 검증 중입니다...' });
	const api = await load();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const token = await Promise.race([
			Promise.resolve()
				.then(() =>
					api.execute(PUBLIC_RECAPTCHA_SITE_KEY, { action: context.replaceAll('-', '_') })
				)
				.catch(() => {
					throw new Error('보안 검증에 실패했습니다. 잠시 후 다시 시도해 주세요.');
				}),
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error('보안 검증 시간이 초과되었습니다. 다시 시도해 주세요.')),
					15000
				);
			})
		]);
		if (typeof token !== 'string' || !token.trim())
			throw new Error('보안 검증에 실패했습니다. 다시 시도해 주세요.');
		return token;
	} finally {
		clearTimeout(timer);
	}
}
export type VerificationProgress = { message: string };
