// The `code` of a thrown value (`"MODULE_NOT_FOUND"`, `"ENOENT"`), shared by
// the resolution and filesystem code that branches on one. Platform-free.

/** The `code` property of `error` when it is an object carrying one; `undefined` otherwise. */
export const errorCode = (error: unknown): unknown =>
	typeof error === "object" && error !== null ? (error as { readonly code?: unknown }).code : undefined;

/** An error-code constant (`ERR_DLOPEN_FAILED`): bounded and upper-case, so no path or prose a module sets passes. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/** {@link errorCode} as an error's optional `code` field: present only when it is an error-code constant. */
export const errorCodeField = (error: unknown): { readonly code?: string } => {
	const code = errorCode(error);
	return typeof code === "string" && ERROR_CODE.test(code) ? { code } : {};
};
