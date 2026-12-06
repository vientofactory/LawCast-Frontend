export interface VerificationState {
	message: string;
}
export function createVerificationState(message = ''): VerificationState {
	return { message };
}
export function applyVerificationStatus(
	_current: VerificationState,
	status: VerificationState
): VerificationState {
	return { message: status.message };
}
