import * as Context from "effect/Context";

/**
 * Whether the client sends each request once, whatever its `RetryPolicy` says.
 *
 * @remarks
 * For a request that has its own end: a retry would put it off. Not exported,
 * because a caller chooses retries with the client's own `retry` option. A
 * client that first mints a credential retries that mint as its policy says.
 *
 * @internal
 */
export const SingleAttempt = Context.Reference<boolean>("@effected/github/internal/SingleAttempt", {
	defaultValue: () => false,
});
