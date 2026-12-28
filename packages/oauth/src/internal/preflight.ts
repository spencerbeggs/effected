// What a store can say before a sign-in begins. The public service has no such step: `protection` answers for a file that
// is there, and asks the keychain also where a plain file would do.
import * as Effect from "effect/Effect";
import type { TokenStoreError, TokenStoreShape } from "../TokenStore.js";

/**
 * A symbol and not a table by the store, so that a copy such as `{ ...store, read }` keeps it. A registered one, so that
 * two installed copies of this package read each other's: an effect that needs nothing and fails with `TokenStoreError`
 * is a contract between their versions, and another shape takes another number.
 */
const preflight = Symbol.for("@effected/oauth/preflight/1");

type Checked = TokenStoreShape & { readonly [preflight]?: unknown };

/** `store` with `check`, which fails where a write of new tokens is sure to. */
export const withPreflight = (store: TokenStoreShape, check: Effect.Effect<void, TokenStoreError>): Checked => ({
	...store,
	[preflight]: check,
});

/** The check of `store`, or `undefined` where it has none, as a store of the caller's own, or has what is no effect. */
export const preflightOf = (store: Checked): Effect.Effect<void, TokenStoreError> | undefined => {
	const check = store[preflight];
	return Effect.isEffect(check) ? (check as Effect.Effect<void, TokenStoreError>) : undefined;
};
