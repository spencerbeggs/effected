import * as Cause from "effect/Cause";
import * as Predicate from "effect/Predicate";

/** One property of `value`, or `undefined` when `value` is not an object or reading the property throws. */
const property = (value: unknown, key: string): unknown => {
	if (!Predicate.isObjectKeyword(value)) return undefined;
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
 * @public
 */
export const errorTypeOf = (cause: Cause.Cause<unknown>): string | undefined => {
	if (Cause.hasInterruptsOnly(cause)) return undefined;
	const error = Cause.squash(cause);
	const tag = property(error, "_tag");
	if (typeof tag === "string" && tag !== "") return tag;
	const name = property(property(error, "constructor"), "name");
	return typeof name === "string" && name !== "" && name !== "Object" ? name : "_OTHER";
};
