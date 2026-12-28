import * as Effect from "effect/Effect";
import type { ConfigMatch } from "./ConfigResolver.js";
import { deepMerge } from "./internal/deepMerge.js";

/**
 * A single configuration source discovered during a resolver-chain pass.
 *
 * @public
 */
export interface ConfigSource<A> {
	/** The filesystem path the value was read from. */
	readonly path: string;
	/** The name of the resolver that found it. */
	readonly resolver: string;
	/**
	 * How the resolver found it — the anchor directory and the candidate that
	 * matched.
	 *
	 * @remarks
	 * Populated by `ConfigFile.discover` for every source it produces: a
	 * resolver implementing `ConfigResolver.resolveMatch` reports its own
	 * detail, and one that does not yields a bare `{ path }`. Optional on the
	 * type so a hand-built `ConfigSource` — a merge-strategy test, a synthetic
	 * source — stays valid without one.
	 */
	readonly match?: ConfigMatch;
	/**
	 * The decoded, validated configuration value.
	 *
	 * @remarks
	 * Under a strategy that decodes after merging
	 * (`MergeStrategy.overlay`), a file alone may not satisfy
	 * the schema, so every source carries the one merged value instead, and
	 * {@link ConfigSource.document} carries what the file itself held.
	 */
	readonly value: A;
	/**
	 * The file's own parsed document, before any merge or decode. Present
	 * only under a strategy that decodes after merging
	 * (`MergeStrategy.overlay`); absent wherever each file decodes alone,
	 * since `value` is then that file's own.
	 *
	 * @remarks
	 * What the file wrote, as its codec parsed it: unvalidated, typed
	 * `unknown` because a partial file need not satisfy the schema. To ask
	 * which file's value took effect at a path, pass every source's document,
	 * in the order the sources arrive, to `ConfigMerge.originOf`. The value is
	 * the same reference the merge read; treat it as read-only.
	 */
	readonly document?: unknown;
}

/** A source list guaranteed non-empty by the caller. @public */
export type NonEmptySources<A> = readonly [ConfigSource<A>, ...ConfigSource<A>[]];

/**
 * Strategy for combining several {@link ConfigSource} entries into one value.
 *
 * @remarks
 * Sources arrive in priority order, highest first. The list is non-empty by
 * construction — the empty case is the pipeline's concern and raises
 * `ConfigFileNotFoundError` before a strategy is ever consulted — so a strategy
 * cannot fail.
 *
 * @public
 */
export interface MergeStrategy<A> {
	/** The strategy's name, reported on the `Resolved` event. */
	readonly name: string;
	/** Combine the sources, highest priority first, into one value. */
	readonly resolve: (sources: NonEmptySources<A>) => Effect.Effect<A>;
	/**
	 * When the pipeline decodes: `"each"` decodes every source on its own before
	 * `resolve` sees it; `"merged"` deep-merges the sources' raw documents first
	 * and decodes the result once. Absent means `"each"`.
	 *
	 * @remarks
	 * Under `"each"` every file must satisfy the schema alone, so a file that
	 * only narrows one key of a table another file declares fails with a
	 * missing key. `"merged"` is what lets such a file exist:
	 * `MergeStrategy.overlay` sets it. Under `"merged"` every
	 * `ConfigSource.value` handed to `resolve` is the one merged value, so
	 * `resolve` sees the same value at every index.
	 */
	readonly decode?: "each" | "merged";
	/**
	 * Under `decode: "merged"`, which file a write puts a key no file has yet:
	 * `"highest"` the highest-priority file that has its parent table,
	 * `"lowest"` the lowest. Absent means `"highest"`; ignored under `"each"`.
	 *
	 * @remarks
	 * Set through `MergeStrategy.overlay`'s
	 * {@link OverlayOptions.newKeys}, which documents what "has its parent
	 * table" means for a nested key.
	 */
	readonly newKeys?: "highest" | "lowest";
}

/**
 * Options for `MergeStrategy.overlay`.
 *
 * @public
 */
export interface OverlayOptions {
	/**
	 * Which file a write puts a **new** key in, one no file has yet. Default
	 * `"highest"`.
	 *
	 * @remarks
	 * The candidates are the files that have the key's parent table, meaning
	 * the files whose tables at the parent path merge field-wise: at the top
	 * level every file; below it, every file holding a table there, from the
	 * highest priority down until one holds a non-table value at that path,
	 * which shadows it and every file below it. `"highest"` takes the first
	 * candidate, `"lowest"` the last.
	 *
	 * So a brand-new top-level key, or a whole new table, lands in the
	 * highest-priority file under `"highest"` (for the `*.local.*` recipe, the
	 * git-ignored local file) and in the lowest under `"lowest"` (the committed
	 * file). A new key under a table both files declare follows the setting the
	 * same way. A new key under a table only one file declares goes to that
	 * file under either setting, because no other file has the table: a key
	 * added beside a local-only table stays local.
	 *
	 * Where new keys belong is the application's policy, which is why this is
	 * an option. `"lowest"` keeps a local overlay holding only the keys it
	 * already overrides. Existing keys and removals are unaffected: an existing
	 * key is written to the highest-priority file holding it, and a removed key
	 * leaves every file.
	 */
	readonly newKeys?: "highest" | "lowest";
}

/**
 * Built-in merge strategies: `firstMatch` (the highest-priority source wins
 * whole), `layeredMerge` (every decoded source deep-merged, higher priority
 * winning) and `overlay` (every raw document deep-merged, then decoded once).
 *
 * @remarks
 * Strategies only combine sources; the walk up the directory tree belongs to
 * the `upwardWalk` resolver.
 *
 * @example
 * ```ts
 * import { MergeStrategy } from "@effected/config-file";
 *
 * const strategy = MergeStrategy.layeredMerge<{ port: number }>();
 * ```
 *
 * @public
 */
export const MergeStrategy = {
	/** Take the highest-priority source whole. */
	firstMatch: <A>(): MergeStrategy<A> => ({
		name: "first-match",
		resolve: (sources) => Effect.succeed(sources[0].value),
	}),
	/**
	 * Deep-merge every contributing source, higher priority winning on conflict.
	 *
	 * @remarks
	 * Two values merge only when both are record-like and share a prototype, so a
	 * document decoded through `Schema.Class` merges with another of the same class
	 * and **survives as a real instance** — `instanceof` holds and its getters
	 * still work. Everything else is atomic: a nested `Date`, `Map`, `Set`,
	 * `RegExp`, array, or class instance is taken whole from the highest-priority
	 * source that defines it, never reshaped field-by-field.
	 *
	 * The alternative — spreading each value into a fresh object — would make
	 * `load`'s declared `Effect<A>` a lie, handing back a structurally-equal plain
	 * object whose class methods are gone and whose `Date` fields have decayed to
	 * `{}`.
	 *
	 * Nested *plain* objects (a `Schema.Struct` section) still merge field-wise.
	 *
	 * Each step of the fold is `ConfigMerge.deep(lower, higher)`, so the rules
	 * documented there (arrays, `undefined`, prototype keys, null-prototype
	 * objects) are this strategy's rules too.
	 */
	layeredMerge: <A>(): MergeStrategy<A> => ({
		name: "layered-merge",
		resolve: (sources) => {
			// Fold from lowest priority upward so higher-priority keys overwrite.
			let merged: unknown = sources[sources.length - 1]?.value;
			for (let i = sources.length - 2; i >= 0; i--) {
				merged = deepMerge(merged, sources[i]?.value);
			}
			return Effect.succeed(merged as A);
		},
	}),
	/**
	 * Deep-merge every source's **raw** document, higher priority winning, and
	 * decode the result once, so a higher-priority file may be partial.
	 *
	 * @remarks
	 * The shape for a git-ignored `app.local.toml` beside a committed
	 * `app.toml`: the local file may hold one key of a table the committed file
	 * declares (`[checkouts.shared]` with only `access = "read"`), which
	 * `MergeStrategy.layeredMerge` rejects because it decodes
	 * each file alone. Put the local resolver first;
	 * `ConfigResolver.localOverlay` builds it from the committed file's
	 * resolver.
	 *
	 * The merge is `ConfigMerge.deep` over the parsed documents: plain objects
	 * (tables) merge key by key, arrays and every other value are atomic and
	 * the higher-priority file wins them whole, and a key present in a higher
	 * file wins even when its value is `null`.
	 *
	 * A decode failure names the file the offending value came from:
	 * `ConfigValidationError.path` is the file of its first issue, and
	 * `origins` lists every issue's path with its file, in the order core's
	 * issue formatters list the issues. A path the merged
	 * document lacks entirely (a missing required key) is attributed to the
	 * highest-priority file and marked `missing`.
	 *
	 * Writes under the default `saveTarget` (`"source"` for this strategy)
	 * split the value back by file: each key is written to the file it came
	 * from, a new key to a file that has its parent table (the highest-priority
	 * one, or the lowest under `newKeys: "lowest"`; see
	 * {@link OverlayOptions.newKeys}), a removed key is removed from every
	 * file, and a file whose keys did not change is not rewritten.
	 *
	 * Its `resolve`, which the pipeline hands the one merged value at every
	 * index, returns the first.
	 *
	 * @example
	 * The `*.local.*` recipe, keeping keys a program adds out of the
	 * git-ignored local file: a new key goes to the committed `app.toml`, so
	 * `app.local.toml` only ever holds keys it already overrides.
	 *
	 * ```ts
	 * import { ConfigResolver, MergeStrategy } from "@effected/config-file";
	 *
	 * const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
	 * const resolvers = [ConfigResolver.localOverlay(project), project];
	 * const strategy = MergeStrategy.overlay<{ readonly port: number }>({ newKeys: "lowest" });
	 * ```
	 */
	overlay: <A>(options?: OverlayOptions): MergeStrategy<A> => ({
		name: "overlay",
		decode: "merged",
		newKeys: options?.newKeys ?? "highest",
		resolve: (sources) => Effect.succeed(sources[0].value),
	}),
} as const;
