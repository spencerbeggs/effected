/**
 * The repository a program acts on: its coordinate, and the service every resource method reads it from.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

/**
 * A repository slug was not `owner/repo`.
 *
 * @public
 */
export class InvalidRepoRefError extends Schema.TaggedError<InvalidRepoRefError>()("InvalidRepoRefError", {
	/** What was handed in. */
	input: Schema.String,
}) {
	override get message(): string {
		return `not an owner/repo slug: ${JSON.stringify(this.input)}`;
	}
}

/**
 * Which repository an operation acts on.
 *
 * @remarks
 * **`RepoRef.make` validates at construction and throws** on an empty `owner`
 * or `repo`, so inside an `Effect` a bad value dies rather than failing. That
 * is right for a coordinate the program itself spells out, and wrong for one
 * built from data: for a slug read from a database row, a config file or a
 * webhook, use {@link Repo.parse}, which fails with a typed
 * {@link Repo.InvalidRepoRefError} instead (or {@link Repo.parseResult}
 * outside an `Effect`).
 *
 * `slug` is a getter derived from `owner` and `repo`, never a field, so
 * `RepoRef.make({ owner, repo })` is complete and {@link Repo.makeRef} is the
 * same call positionally. What does not compile is a plain object literal
 * typed as `RepoRef`: the class type carries the getter, so a literal would
 * need a `slug` too, and it would skip validation besides. Build one with
 * either.
 *
 * @public
 */
export class RepoRef extends Schema.Class<RepoRef>("RepoRef")({
	/** The user or organization. */
	owner: Schema.NonEmptyString,
	/** The repository name, without the owner. */
	repo: Schema.NonEmptyString,
}) {
	/** `"owner/repo"`, derived from `owner` and `repo`. */
	get slug(): string {
		return `${this.owner}/${this.repo}`;
	}
}

/**
 * Parse `"owner/repo"`, synchronously.
 *
 * @remarks
 * The sync `Result` primitive; {@link Repo.parse} is the `Effect` form over
 * it. `RepoRef.make` is the validated field constructor, which takes the two
 * parts and not a slug.
 *
 * @public
 */
export const parseResult = (slug: string): Result.Result<RepoRef, InvalidRepoRefError> => {
	const parts = slug.split("/");
	const [owner, repo] = parts;
	if (parts.length !== 2 || owner === undefined || repo === undefined || owner === "" || repo === "") {
		return Result.fail(new InvalidRepoRefError({ input: slug }));
	}
	return Result.succeed(RepoRef.make({ owner, repo }));
};

/**
 * Parse `"owner/repo"`, failing with a typed {@link Repo.InvalidRepoRefError}.
 *
 * @remarks
 * The typed path for building a `Repo` from stored data, such as a stored
 * `full_name`: a malformed value fails here, where `RepoRef.make` would die.
 *
 * @public
 */
export const parse = Effect.fn("effected.github.RepoRef.parse")(
	(slug: string) => Effect.fromResult(parseResult(slug)),
	SpanSeal.seal,
);

/**
 * Build a coordinate from its two parts.
 *
 * @remarks
 * `RepoRef.make({ owner, repo })`, positionally, and validated the same
 * way: an empty `owner` or `repo` throws. `slug` is derived, so there is
 * nothing else to pass.
 *
 * @example
 * ```ts
 * import { Repo } from "@effected/github";
 *
 * const layer = Repo.layer(Repo.makeRef("effect-ts", "effect"));
 * ```
 *
 * @public
 */
export const makeRef = (owner: string, repo: string): RepoRef => RepoRef.make({ owner, repo });

/**
 * The repository the surrounding program acts on.
 *
 * @remarks
 * Every resource service takes this in its `R` and **no method takes an
 * `{ owner, repo }` argument**, which is what makes a read like
 * `GitHubRepository.defaultBranch` a single expression instead of a preamble.
 *
 * The coordinate is a plain value. The only env-driven way to get one is
 * {@link Repo.layerFromConfig}, which is named for being env-driven, and a
 * program that acts on several repositories uses {@link Repo.provide}.
 *
 * The service shape is entirely one immutable value (a `RepoRef`), with no
 * methods, so `Layer.succeed` is the correct test double.
 *
 * @example
 * ```ts
 * import { Repo } from "@effected/github";
 * import { Effect } from "effect";
 *
 * declare const syncOne: Effect.Effect<void, never, Repo.Repo>;
 * declare const targets: ReadonlyArray<Repo.RepoRef>;
 *
 * const syncAll = Effect.forEach(targets, (target) => syncOne.pipe(Repo.provide(target)), {
 *   concurrency: 4,
 * });
 * ```
 *
 * @public
 */
export class Repo extends Context.Service<Repo, RepoRef>()("@effected/github/Repo") {}

/**
 * The repository, as a value you already have.
 *
 * @public
 */
export const layer = (ref: RepoRef): Layer.Layer<Repo> => Layer.succeed(Repo, ref);

/**
 * The repository, from an `"owner/repo"` slug.
 *
 * @public
 */
export const layerFromSlug = (slug: string): Layer.Layer<Repo, InvalidRepoRefError> => Layer.effect(Repo, parse(slug));

/**
 * The repository from configuration, `GITHUB_REPOSITORY` by default.
 *
 * @remarks
 * The one env-driven variant, read through the ambient `ConfigProvider` rather
 * than `process.env` — so a test provides a provider instead of mutating the
 * environment, and a consumer outside Actions can source it however it likes.
 *
 * @public
 */
export const layerFromConfig = (
	options: { readonly name?: string | undefined } = {},
): Layer.Layer<Repo, Config.ConfigError | InvalidRepoRefError> =>
	Layer.effect(
		Repo,
		Effect.flatMap(Config.String(options.name ?? "GITHUB_REPOSITORY"), (slug) => parse(slug)),
	);

/**
 * Run `effect` against a different repository.
 *
 * @public
 */
export const provide =
	(ref: RepoRef) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Repo>> =>
		Effect.provideService(effect, Repo, ref);
