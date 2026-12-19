import { RegExp as RegEx } from "effect";

/**
 * The JSON Schema `pattern` that matches every key but `names`. `StructWithAdditional` emits it, because core's
 * generator can say "only the undeclared keys" in no other way, and `StoreDocument` recognizes it to write
 * `additionalProperties` instead. One function, so the two cannot disagree, and sorted, so field order is no part of it.
 */
export const undeclaredKeysPattern = (names: ReadonlyArray<string>): string =>
	`^(?!(?:${names.map(RegEx.escape).sort().join("|")})$)`;
