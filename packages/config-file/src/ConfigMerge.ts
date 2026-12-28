import * as Option from "effect/Option";
import { deepMerge } from "./internal/deepMerge.js";
import { contributionOf, originOf } from "./internal/overlay.js";

/**
 * Options for {@link ConfigMerge.contributionOf}.
 *
 * @public
 */
export interface ConfigContributionOptions {
	/**
	 * Where in the raw documents the value at a decoded path came from; the same path by default.
	 *
	 * @remarks
	 * For a schema whose decode moves keys or computes them. Return the raw path of a key the decode moved, or of the
	 * key a computed entry speaks about, and the entry is attributed to the file that key came from. Return `undefined`
	 * for a path that no file wrote: a table there is kept for those of its keys that have a source, and any other value
	 * is left out. It is called once for each key, with the path in the decoded value.
	 */
	readonly sourcePath?: ((path: ReadonlyArray<string>) => ReadonlyArray<string | number> | undefined) | undefined;
}

/**
 * Pure, synchronous merging of config values: the merge
 * `MergeStrategy.layeredMerge` runs, without `ConfigSource` wrappers or an
 * `Effect`.
 *
 * @remarks
 * A module of its own, imported from the root: it reaches no codec and no
 * parsing engine, so importing it costs a consumer nothing else.
 *
 * @example
 * ```ts
 * import { ConfigMerge } from "@effected/config-file";
 *
 * const profile = { server: { host: "localhost", port: 8080 }, tags: ["a"] };
 * const user = { server: { port: 9090 }, tags: ["b"] };
 * console.log(ConfigMerge.deep(profile, user));
 * // => { server: { port: 9090, host: "localhost" }, tags: ["b"] }
 * ```
 *
 * @public
 */
export class ConfigMerge {
	private constructor() {}

	/**
	 * Merges `override` over `base`, `override` winning on every conflict.
	 * Neither input is modified.
	 *
	 * @remarks
	 * The rules, which are `MergeStrategy.layeredMerge`'s too:
	 *
	 * - **Which values merge.** Two plain objects merge field-wise, whichever
	 *   of `Object.prototype` and `null` each has as its prototype, so a
	 *   null-prototype object and an ordinary one merge with each other. At the
	 *   top level only, two instances of one class (a decoded `Schema.Class`
	 *   document) merge too. Any other pair is atomic and `override` wins whole.
	 * - **The result's prototype** is `override`'s, so a class instance stays
	 *   an instance and a null-prototype override yields a null-prototype
	 *   result.
	 * - **Arrays are atomic.** `override`'s array replaces `base`'s whole;
	 *   nothing is concatenated or merged by index. So are `Date`, `Map`,
	 *   `Set`, `RegExp` and nested class instances.
	 * - **Presence decides, not value.** An own key on `override` wins even
	 *   when its value is `undefined`; to inherit `base`'s value, omit the key.
	 * - **Prototype keys are kept, as data.** An own key named `__proto__`,
	 *   `constructor` or `prototype` merges like any other, so a
	 *   `[checkouts.constructor]` table survives a second file exactly as it
	 *   loads from one. Every key is written as an own data property, never
	 *   assigned, so neither input can reach `Object.prototype` or replace the
	 *   result's prototype: an own `__proto__` key stays a plain, inert data
	 *   property (as `JSON.parse` writes one). Test for such a key with
	 *   `Object.hasOwn`, never `in` or a truthiness check, which find the
	 *   inherited member when the key is absent; a consumer that copies the
	 *   result with `Object.assign` or `target[key] = value` re-arms the
	 *   `__proto__` setter on its own target.
	 * - **Only own enumerable string keys** are read. Symbol keys,
	 *   non-enumerable properties and getters on the prototype are not copied.
	 * - **Nothing is cloned.** Merged levels are fresh objects; every value
	 *   taken whole is the same reference as in its input.
	 * - **Shared and cyclic inputs keep their shape.** Each pair of objects
	 *   merges once: a subobject that two keys share on both sides yields one
	 *   merged object both keys share, and a cycle in the inputs becomes the
	 *   same cycle in the result. That also bounds the work to one merge per
	 *   distinct pair, so a cyclic input returns promptly.
	 * - **It is total.** Nested levels merge down to a depth of 1024, far below
	 *   any decoded document; below that, `override`'s value is taken whole,
	 *   so a pathologically deep input returns instead of overflowing the
	 *   stack.
	 */
	static deep<A>(base: A, override: A): A {
		return deepMerge(base, override) as A;
	}

	/**
	 * Which of `documents` supplied the value at `path` in their merge, or
	 * `Option.none()` when the merged document has no value there.
	 *
	 * @remarks
	 * The provenance half of `MergeStrategy.overlay`, for a caller asking which
	 * file declared an entry: pass the raw documents a load read (each
	 * source's `ConfigSource.document`) **highest priority first**, the order
	 * `discover`, `ConfigFile.readAll` and a resolver chain report sources in,
	 * and read the answer as an index into them. That is the reverse of
	 * {@link ConfigMerge.deep}'s `(base, override)` argument order.
	 *
	 * It is the same function that attributes overlay decode failures
	 * (`ConfigValidationError.origins`), and it replays the merge's rules
	 * rather than looking a key up in each document, which gives different
	 * answers in two places:
	 *
	 * - **Shadowing.** A key in a lower file under a value a higher file
	 *   replaced whole (a scalar or array over a table, at any level including
	 *   the root) is not in the merge, so it is `none`, not the lower file.
	 * - **Atomic values.** A path below a scalar, an array or another non-plain
	 *   value belongs to the file whose value the merge took whole, whether or
	 *   not that value has anything at the rest of the path: `["tags", 0]`
	 *   names the file whose `tags` array won.
	 *
	 * Keys are read as own properties only, never with `in` or through the
	 * prototype chain, so a key from untrusted input cannot resolve to an
	 * inherited member such as `constructor`. An own key of that name,
	 * `__proto__` and `prototype` included, is traced like any other, because
	 * the merge keeps it. A symbol in `path` is `none`.
	 *
	 * {@link ConfigMerge.contributionOf} asks it of every key at once, for the
	 * part of the merged value one file supplied.
	 *
	 * @example
	 * ```ts
	 * import { ConfigMerge } from "@effected/config-file";
	 *
	 * const local = { checkouts: { shared: { access: "read" } } };
	 * const committed = { checkouts: { shared: { repo: "a/b", access: "write" }, other: { repo: "c/d" } } };
	 * const documents = [local, committed];
	 *
	 * console.log(ConfigMerge.originOf(documents, ["checkouts", "shared", "access"]));
	 * // => { _id: 'Option', _tag: 'Some', value: 0 }
	 * console.log(ConfigMerge.originOf(documents, ["checkouts", "other"]));
	 * // => { _id: 'Option', _tag: 'Some', value: 1 }
	 * console.log(ConfigMerge.originOf(documents, ["checkouts", "missing"]));
	 * // => { _id: 'Option', _tag: 'None' }
	 * ```
	 */
	static originOf(documents: ReadonlyArray<unknown>, path: ReadonlyArray<string | number>): Option.Option<number> {
		const origin = originOf(documents, path);
		return origin.missing ? Option.none() : Option.some(origin.index);
	}

	/**
	 * The part of `decoded`, the merged and decoded value, that the document at
	 * `index` supplied: what one file contributes to an overlay load.
	 *
	 * @remarks
	 * Pass the `documents` {@link ConfigMerge.originOf} takes, every source's
	 * `ConfigSource.document` highest priority first, and the value the load
	 * returned. Each key is kept when its value came from that document, by the
	 * rules of `originOf`, so a value a higher file shadows is not part of the
	 * lower file's contribution.
	 *
	 * - **Tables** (plain objects) are read key by key. One both files declare
	 *   keeps only this file's keys, and an empty table this file wrote stays.
	 * - **Every other value is atomic**: an array, a date or a nested class
	 *   instance is kept whole, the same reference, when this file's won. The
	 *   root may be a class instance, as it may for {@link ConfigMerge.deep}.
	 * - **A key no document has**, such as a default the decode filled in, is
	 *   left out.
	 * - **The result is fresh plain objects**, not a decoded value of the
	 *   schema's type: required keys another file supplied are missing from it.
	 *   A `decoded` that is not an object of keys gives `{}`.
	 *
	 * A decode may also move keys, or compute them from keys it drops: unknown
	 * keys collected under one field, or a list of the keys it ignored. Those
	 * decoded paths are in no document, so name the raw path each came from with
	 * `sourcePath`.
	 *
	 * @example
	 * ```ts
	 * import { ConfigMerge } from "@effected/config-file";
	 *
	 * const local = { lint: { brokn: "off" }, theme: "dark" };
	 * const committed = { lint: { links: "warn" }, theme: "light" };
	 *
	 * // What a schema that records the `lint` keys it ignores decodes the merge to.
	 * const decoded = { lint: { links: "warn" }, theme: "dark", ignored: { brokn: true } };
	 *
	 * const part = ConfigMerge.contributionOf([local, committed], 0, decoded, {
	 *   sourcePath: (path) => {
	 *     if (path[0] !== "ignored") return path;
	 *     return path.length === 1 ? undefined : ["lint", ...path.slice(1)];
	 *   },
	 * });
	 * console.log(part);
	 * // => { lint: {}, theme: 'dark', ignored: { brokn: true } }
	 * ```
	 *
	 * @param documents - every source's raw document, highest priority first
	 * @param index - which document to report on
	 * @param decoded - the merged value after its decode
	 * @param options - `sourcePath`, for keys the decode moved or computed
	 */
	static contributionOf(
		documents: ReadonlyArray<unknown>,
		index: number,
		decoded: object,
		options?: ConfigContributionOptions,
	): Record<string, unknown> {
		return contributionOf(documents, index, decoded, options?.sourcePath ?? ((path) => path));
	}
}
