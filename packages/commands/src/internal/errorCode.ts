// The `code` of a thrown value (`"MODULE_NOT_FOUND"`, `"ENOENT"`), shared by
// the resolution and filesystem code that branches on one. Platform-free.

/**
 * The `key` property of `value` when it is an object; `undefined` otherwise. Total: anything can be thrown, so a
 * getter that throws, or a revoked proxy, reads as `undefined`.
 */
export const readField = (value: unknown, key: string): unknown => {
	if (typeof value !== "object" || value === null) return undefined;
	try {
		return (value as Readonly<Record<string, unknown>>)[key];
	} catch {
		return undefined;
	}
};

/** The `code` property of `error`, read as {@link readField} reads one. */
export const errorCode = (error: unknown): unknown => readField(error, "code");

/** An error-code constant (`ERR_DLOPEN_FAILED`): bounded and upper-case, so no path or prose a module sets passes. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/** {@link errorCode} as an error's optional `code` field: present only when it is an error-code constant. */
export const errorCodeField = (error: unknown): { readonly code?: string } => {
	const code = errorCode(error);
	return typeof code === "string" && ERROR_CODE.test(code) ? { code } : {};
};
