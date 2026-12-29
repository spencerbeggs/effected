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
 * webhook, use {@link RepoRef.parse}, which fails with a typed
 * {@link InvalidRepoRefError} instead (or {@link RepoRef.parseResult}
 * outside an `Effect`).
 *
 * `slug` is a getter derived from `owner` and `repo`, never a field, so
 * `RepoRef.make({ owner, repo })` is complete and {@link RepoRef.of} is the
 * same call positionally. What does not compile is a plain object literal
 * typed as `RepoRef`: the class type carries the getter, so a literal would
 * need a `slug` too, and it would skip validation besides. Build one with
 * `make` or `of`.
 *
 * @public
 */
export class RepoRef extends Schema.Class<RepoRef>("RepoRef")({
	/** The user or organization. */
	owner: Schema.NonEmptyString,
	/** The repository name, without the owner. */
	repo: Schema.NonEmptyString,
}) {
	/**
	 * Parse `"owner/repo"`, synchronously.
	 *
	 * @remarks
	 * The sync `Result` primitive; {@link RepoRef.parse} is the `Effect` form over
	 * it. `make` is reserved by the class factory for the validated field
	 * constructor, which is why string parsing is named rather than overloaded.
	 */
	static parseResult(slug: string): Result.Result<RepoRef, InvalidRepoRefError> {
		const parts = slug.split("/");
		const [owner, repo] = parts;
		if (parts.length !== 2 || owner === undefined || repo === undefined || owner === "" || repo === "") {
			return Result.fail(new InvalidRepoRefError({ input: slug }));
		}
		return Result.succeed(RepoRef.make({ owner, repo }));
	}

	/**
	 * Parse `"owner/repo"`, failing with a typed {@link InvalidRepoRefError}.
	 *
	 * @remarks
	 * The typed path for building a `Repo` from stored data, such as a stored
	 * `full_name`: a malformed value fails here, where `make` would die.
	 */
	static readonly parse = Effect.fn("effected.github.RepoRef.parse")(
		(slug: string) => Effect.fromResult(RepoRef.parseResult(slug)),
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
	 * import { Repo, RepoRef } from "@effected/github";
	 *
	 * const layer = Repo.layer(RepoRef.of("effect-ts", "effect"));
	 * ```
	 */
	static of(owner: string, repo: string): RepoRef {
		return RepoRef.make({ owner, repo });
	}

	/** `"owner/repo"`, derived from `owner` and `repo`. */
	get slug(): string {
		return `${this.owner}/${this.repo}`;
	}
}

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
 * import { Repo, RepoRef } from "@effected/github";
 * import { Effect } from "effect";
 *
 * declare const syncOne: Effect.Effect<void, never, Repo>;
 * declare const targets: ReadonlyArray<RepoRef>;
 *
 * const syncAll = Effect.forEach(targets, (target) => syncOne.pipe(Repo.provide(target)), {
 *   concurrency: 4,
 * });
 * ```
 *
 * @public
 */
export class Repo extends Context.Service<Repo, RepoRef>()("@effected/github/Repo") {
	/** The repository, as a value you already have. */
	static readonly layer = (ref: RepoRef): Layer.Layer<Repo> => Layer.succeed(Repo, ref);

	/** The repository, from an `"owner/repo"` slug. */
	static readonly layerFromSlug = (slug: string): Layer.Layer<Repo, InvalidRepoRefError> =>
		Layer.effect(Repo, RepoRef.parse(slug));

	/**
	 * The repository from configuration, `GITHUB_REPOSITORY` by default.
	 *
	 * @remarks
	 * The one env-driven variant, read through the ambient `ConfigProvider` rather
	 * than `process.env` — so a test provides a provider instead of mutating the
	 * environment, and a consumer outside Actions can source it however it likes.
	 */
	static readonly layerFromConfig = (
		options: { readonly name?: string | undefined } = {},
	): Layer.Layer<Repo, Config.ConfigError | InvalidRepoRefError> =>
		Layer.effect(
			Repo,
			Effect.flatMap(Config.String(options.name ?? "GITHUB_REPOSITORY"), (slug) => RepoRef.parse(slug)),
		);

	/** Run `effect` against a different repository. */
	static readonly provide =
		(ref: RepoRef) =>
		<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Repo>> =>
			Effect.provideService(effect, Repo, ref);
}
