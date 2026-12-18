import { Cause } from "effect";

/** One property of `value`, or `undefined` when `value` is not an object or reading the property throws. */
const property = (value: unknown, key: string): unknown => {
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	try {
		return (value as Record<string, unknown>)[key];
	} catch {
		return undefined;
	}
};

/**
 * The `error.type` span attribute of a failed effect: the failure's `_tag`, else its class name, else `_OTHER`, never
 * its message. A plain object's class name, `Object`, names no type, so it is `_OTHER` too. A Fail is preferred over a
 * Die. `undefined` for an interrupt alone, so a cancelled effect records none.
 *
 * @remarks
 * Copied byte for byte into every package that names a failure in a span or a log and may take no `@effected/*`
 * dependency for it (`@effected/cli-kit`, `@effected/lsp` and `@effected/store`), at `src/internal/errorType.ts`. The root
 * `__test__/error-type-copies.test.ts` holds the copies identical: change them all together.
 *
 * @internal
 */
export const errorTypeOf = (cause: Cause.Cause<unknown>): string | undefined => {
	if (Cause.hasInterruptsOnly(cause)) return undefined;
	const error = Cause.squash(cause);
	const tag = property(error, "_tag");
	if (typeof tag === "string" && tag !== "") return tag;
	const name = property(property(error, "constructor"), "name");
	return typeof name === "string" && name !== "" && name !== "Object" ? name : "_OTHER";
};
