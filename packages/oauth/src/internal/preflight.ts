// What a store can say before a sign-in begins. The public service has no such step: `protection` answers for a file that
// is there, and asks the keychain also where a plain file would do.
import type { Effect } from "effect";
import type { TokenStoreError, TokenStoreShape } from "../TokenStore.js";

/** A symbol and not a table by the store, so that a copy such as `{ ...store, read }` keeps it. */
const preflight = Symbol("@effected/oauth/preflight");

type Checked = TokenStoreShape & { readonly [preflight]?: Effect.Effect<void, TokenStoreError> };

/** `store` with `check`, which fails where a write of new tokens is sure to. */
export const withPreflight = (store: TokenStoreShape, check: Effect.Effect<void, TokenStoreError>): Checked => ({
	...store,
	[preflight]: check,
});

/** The check of `store`, or `undefined` where it has none, as a store of the caller's own. */
export const preflightOf = (store: Checked): Effect.Effect<void, TokenStoreError> | undefined => store[preflight];
