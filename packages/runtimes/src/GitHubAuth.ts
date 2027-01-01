// How requests to GitHub are authenticated.

import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import type { AuthenticationError } from "./internal/httpErrors.js";

/**
 * The shape of a GitHub credential: something that can produce request headers.
 *
 * Making this a service rather than a concrete token is what lets GitHub App
 * authentication live outside this package. App auth needs JWT signing and an
 * installation-token exchange, which means a runtime dependency — forbidden in
 * a boundary-tier package. A consumer who needs it supplies their own
 * `Layer<GitHubAuth>` that mints installation tokens; nothing else changes.
 *
 * @public
 */
export interface Shape {
	/**
	 * Headers to attach to each GitHub request. A layer of your own that cannot
	 * produce them fails with `GitHubReleaseFeed.AuthenticationError`.
	 */
	readonly headers: Effect.Effect<Readonly<Record<string, string>>, AuthenticationError>;
}

const bearer = (token: Redacted.Redacted<string>): Readonly<Record<string, string>> => ({
	authorization: `Bearer ${Redacted.value(token)}`,
});

/**
 * Read the credentials as `Redacted` from the start.
 *
 * `Config.String` would hand back a plain string that only becomes `Redacted` at
 * the `bearer` call — a window in which the secret is an ordinary value that any
 * log, span annotation or error rendering could pick up. `Config.Redacted` closes
 * the window: the token is never a bare string anywhere in this module.
 */
const patConfig = Config.Redacted("GITHUB_PERSONAL_ACCESS_TOKEN").pipe(Config.option);
const tokenConfig = Config.Redacted("GITHUB_TOKEN").pipe(Config.option);

/**
 * How GitHub requests are authenticated.
 *
 * @public
 */
export class GitHubAuth extends Context.Service<GitHubAuth, Shape>()("@effected/runtimes/GitHubAuth") {}

/**
 * Send no credentials. GitHub allows this, at a much lower rate limit.
 *
 * @public
 */
export const layerAnonymous: Layer.Layer<GitHubAuth> = Layer.succeed(GitHubAuth)({
	headers: Effect.succeed({}),
});

/**
 * Authenticate with a personal access token.
 *
 * This returns a fresh layer per call, so bind it to a constant rather than
 * calling it inline twice — layers are memoized by reference.
 *
 * @public
 */
export const layerToken = (token: Redacted.Redacted<string>): Layer.Layer<GitHubAuth> =>
	Layer.succeed(GitHubAuth)({ headers: Effect.succeed(bearer(token)) });

/**
 * Detect a credential from the environment, preferring an explicit PAT.
 *
 * Precedence is `GITHUB_PERSONAL_ACCESS_TOKEN`, then `GITHUB_TOKEN`, then
 * unauthenticated. The variables are read through `Config`, so a test can swap
 * the `ConfigProvider` instead of mutating `process.env`.
 *
 * @public
 */
export const layer: Layer.Layer<GitHubAuth> = Layer.effect(
	GitHubAuth,
	Effect.gen(function* () {
		const pat = yield* patConfig;
		const token = yield* tokenConfig;

		if (Option.isSome(pat)) {
			if (Option.isSome(token)) {
				yield* Effect.logWarning("Both GITHUB_PERSONAL_ACCESS_TOKEN and GITHUB_TOKEN are set; using the former");
			}
			return { headers: Effect.succeed(bearer(pat.value)) };
		}
		if (Option.isSome(token)) {
			return { headers: Effect.succeed(bearer(token.value)) };
		}
		return { headers: Effect.succeed({}) };
	}).pipe(
		// Both reads are optional, so the only way they fail is a broken
		// ConfigProvider — a wiring defect, not something a caller recovers from.
		Effect.orDie,
	),
);
