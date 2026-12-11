export function isIosPlatform(
	platform: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>
): boolean {
	return (
		/iPad|iPhone|iPod/.test(platform.userAgent) ||
		(platform.platform === 'MacIntel' && platform.maxTouchPoints > 1)
	);
}
