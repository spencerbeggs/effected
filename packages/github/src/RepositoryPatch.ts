/**
 * The settings `GitHubRepository.updateSettings` sends, and the two functions that build them from a draft.
 *
 * @packageDocumentation
 */

import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { graphqlOnlySettings } from "./internal/graphqlOnlySettings.js";
import { REPOSITORY_REST_SETTING_KEYS } from "./internal/repositoryRestSettingKeys.js";
import { reservedSettingKey } from "./internal/requestOptions.js";
import type * as Rest from "./Rest.js";

/**
 * The fields `PATCH /repos/{owner}/{repo}` accepts, minus the coordinate and
 * the per-request transport options.
 *
 * @remarks
 * A patch is the request **body** and nothing else. `GitHubRepository`
 * sends it as octokit's `data` option, so no key in it is ever read as a
 * request option (`baseUrl`, `url`, `headers`, `request`, `mediaType`) or as
 * the route's `owner` / `repo`. The transport knobs of `Rest.RequestExtras`
 * are therefore left out of the type: carried in a patch they would be body
 * fields, not the options they are named after.
 *
 * @public
 */
export type RepositoryPatch = Omit<
	Rest.Params<"PATCH /repos/{owner}/{repo}">,
	"owner" | "repo" | keyof Rest.RequestExtras
>;

/**
 * A patch under construction, where an absent field may be spelled as an
 * explicit `undefined`.
 *
 * @remarks
 * The shape you actually have when you are applying only what a user
 * configured. Octokit's generated params spell an optional field as
 * `has_issues?: boolean`, **not** `has_issues?: boolean | undefined`, so under
 * `exactOptionalPropertyTypes` a `Partial<T>` built from your own settings
 * schema does not assign to `RepositoryPatch.RepositoryPatch` at all. This type
 * does, and {@link RepositoryPatch.makeUnsafe} turns it into one.
 *
 * @public
 */
export type Draft = {
	readonly [K in keyof RepositoryPatch]?: RepositoryPatch[K] | undefined;
};

/**
 * Repository settings the generated patch type does not know yet, for the
 * `extra` of {@link RepositoryPatch.Options}.
 *
 * @remarks
 * An open map minus every key the patch type declares: a known key written
 * here is a compile error, so it has to go in the draft, where its value is
 * checked against octokit's type. Only what octokit has not caught up with
 * travels unchecked. The guard holds for a literal; a value already typed
 * `Record<string, unknown>` assigns anyway (an index signature does not meet an
 * optional property), which is why {@link RepositoryPatch.makeResult} and
 * {@link RepositoryPatch.makeUnsafe} check again at runtime.
 *
 * @public
 */
export type Extra = { readonly [key: string]: unknown } & {
	readonly [K in keyof RepositoryPatch]?: never;
} & {
	readonly [K in ReservedKey]?: never;
};

/**
 * Names refused in a draft or an extra.
 *
 * @remarks
 * The client takes a route's path parameters, body fields and transport
 * options in one flat object, and its route expansion (a port of
 * `@octokit/endpoint`) reads these names as the request itself: `baseUrl` and `url` pick the host the authenticated request goes to,
 * `headers` its headers, `request` the per-request options, `data` the whole
 * body, `method` the verb, and `owner` / `repo` the path of
 * `PATCH /repos/{owner}/{repo}`. `__proto__` would set the patch's prototype
 * instead of a field. None of them is a repository setting.
 *
 * @public
 */
export type ReservedKey =
	"method" | "baseUrl" | "url" | "headers" | "request" | "mediaType" | "data" | "owner" | "repo" | "__proto__";

/**
 * Options for {@link RepositoryPatch.makeResult} and
 * {@link RepositoryPatch.makeUnsafe}.
 *
 * @public
 */
export interface Options {
	/**
	 * Settings GitHub accepts that octokit's generated types do not declare
	 * yet, sent verbatim.
	 *
	 * @remarks
	 * **GitHub may ignore them silently.** The REST `PATCH` answers 200 for a
	 * field it does not recognise, so a misspelled extra reads as applied while
	 * nothing changed: read the setting back when it matters. An `undefined`
	 * value is dropped, as in the draft. Refused, with a
	 * {@link RepositoryPatch.RepositoryPatchError} naming it: a key the PATCH
	 * body already declares; a GraphQL-only setting (`has_sponsorships`,
	 * `has_pull_requests`, `has_discussions`, which this patch cannot set; use
	 * `GitHubRepository.applySettings`); and a
	 * {@link RepositoryPatch.ReservedKey}, which is a request option (`baseUrl`,
	 * `url`, `headers`, `request`, `data`, and so on), the route's own `owner` /
	 * `repo`, or `__proto__`.
	 */
	readonly extra?: Extra | undefined;
}

/**
 * A key of a draft or an extra that no repository patch may carry.
 *
 * @remarks
 * {@link RepositoryPatch.makeResult} answers it and
 * {@link RepositoryPatch.makeUnsafe} throws it. Nothing was sent.
 *
 * @public
 */
export class RepositoryPatchError extends Schema.TaggedError<RepositoryPatchError>()("RepositoryPatchError", {
	/** The key that was refused. */
	key: Schema.String,
	/**
	 * Why, as a value to branch on.
	 *
	 * @remarks
	 * - `"reserved"`: a {@link RepositoryPatch.ReservedKey}, in the draft or the
	 *   extra.
	 * - `"graphqlOnly"`: an extra that is set through GraphQL, by
	 *   `GitHubRepository.applySettings`.
	 * - `"declared"`: an extra the patch type declares, which belongs in the
	 *   draft.
	 */
	kind: Schema.Literals(["reserved", "graphqlOnly", "declared"]),
	/** Why, and what to do instead, for a person to read. Never a routing surface. */
	reason: Schema.String,
}) {
	override get message(): string {
		return `RepositoryPatch: "${this.key}" ${this.reason}`;
	}
}

/**
 * A patch from a draft, or the {@link RepositoryPatch.RepositoryPatchError}
 * that names the first key it refuses.
 *
 * @remarks
 * For a draft or an extra built from data, such as a settings file, where a bad
 * key is the user's mistake and not the program's. It builds what
 * {@link RepositoryPatch.makeUnsafe} builds, and refuses the same keys.
 *
 * @example
 * ```ts
 * import { RepositoryPatch } from "@effected/github";
 * import { Result } from "effect";
 *
 * declare const settings: Record<string, unknown>;
 *
 * const patch = RepositoryPatch.makeResult({ has_issues: true }, { extra: settings });
 * if (Result.isFailure(patch)) {
 *   patch.failure.key; // the key that was refused
 * }
 * ```
 *
 * @param draft - The fields to apply, any of which may be `undefined`.
 * @param options - `extra`: settings the generated type does not declare.
 *
 * @public
 */
export const makeResult = (draft: Draft, options?: Options): Result.Result<RepositoryPatch, RepositoryPatchError> => {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(draft)) {
		// The draft's type cannot name a reserved key, but a draft decoded or
		// cast from an open record can. Refused for the same reason as in extra
		// below, before anything reaches a request.
		const reserved = refuseReserved(key);
		if (reserved !== undefined) return Result.fail(reserved);
		if (value !== undefined) out[key] = value;
	}
	for (const [key, value] of Object.entries(options?.extra ?? {})) {
		// First: a reserved name is never a setting of any kind, and that is
		// the message that helps, not "it is declared".
		const reserved = refuseReserved(key);
		if (reserved !== undefined) return Result.fail(reserved);
		// The type refuses a known key in a literal, but not in a value already
		// typed `Record<string, unknown>`. Letting one through would send a known
		// setting with no type check at all, which is the one thing the draft
		// exists for.
		// GraphQL first: two of the three are also in the REST description, and
		// the useful message for them is where they can actually be set.
		if (Object.hasOwn(graphqlOnlySettings, key)) {
			return Result.fail(
				new RepositoryPatchError({
					key,
					kind: "graphqlOnly",
					reason: "can only be set through GraphQL; use GitHubRepository.applySettings, not a REST patch",
				}),
			);
		}
		if (REPOSITORY_REST_SETTING_KEYS.has(key)) {
			return Result.fail(
				new RepositoryPatchError({
					key,
					kind: "declared",
					reason: "is a declared repository setting; pass it in the draft, where its type is checked, not in extra",
				}),
			);
		}
		if (value !== undefined) out[key] = value;
	}
	// The one cast, owned here rather than at every call site: `out` holds a
	// subset of `draft`'s keys with every `undefined` removed, plus extras,
	// which is what `RepositoryPatch` describes (a structural type admits extra
	// properties) and what TypeScript cannot narrow to through `Object.entries`.
	return Result.succeed(out as RepositoryPatch);
};

/**
 * A patch from a draft, dropping every explicitly-`undefined` field, plus any
 * settings octokit's types do not know yet.
 *
 * @remarks
 * The supported spelling for "apply only what was configured" — the natural
 * shape for a sync action, without a cast at the call site.
 *
 * Dropping the key rather than sending `undefined` is what the wire needs:
 * `PATCH` treats an absent field as "leave it alone", while an explicit `null`
 * or `undefined` is a value.
 *
 * `options.extra` is the typed escape hatch for a setting GitHub accepts
 * before octokit's generated types declare it: the draft stays checked, and
 * only the extras ride unchecked, and `GitHubRepository.updateSettings` sends
 * every key the patch carries.
 *
 * A key it refuses throws a {@link RepositoryPatch.RepositoryPatchError}, a
 * wiring bug raised where it was written. Use
 * {@link RepositoryPatch.makeResult} when the keys come from data.
 *
 * A key-by-key loop still defeats TypeScript's correlation between two indexed
 * accesses (`draft[key] = source[key]` over a union `key`), which no helper can
 * fix — build the draft as a literal where you can.
 *
 * @example
 * ```ts
 * import { RepositoryPatch } from "@effected/github";
 *
 * declare const config: { has_issues: boolean | undefined; has_wiki?: boolean; description?: string };
 *
 * // `config.has_issues` is `boolean | undefined`; absent fields drop out.
 * const patch = RepositoryPatch.makeUnsafe(
 *   {
 *     has_issues: config.has_issues,
 *     has_wiki: config.has_wiki,
 *     description: config.description,
 *   },
 *   // A setting GitHub accepts before octokit's types declare it.
 *   { extra: { has_new_feature: true } },
 * );
 * ```
 *
 * @param draft - The fields to apply, any of which may be `undefined`.
 * @param options - `extra`: settings the generated type does not declare.
 * @returns A patch carrying only the fields that were actually set.
 *
 * @public
 */
export const makeUnsafe = (draft: Draft, options?: Options): RepositoryPatch =>
	Result.getOrThrow(makeResult(draft, options));

/** The refusal of a key the client would read as something other than a setting. */
const refuseReserved = (key: string): RepositoryPatchError | undefined => {
	const reason = reservedSettingKey(key);
	return reason === undefined
		? undefined
		: new RepositoryPatchError({ key, kind: "reserved", reason: `${reason}; it is never sent` });
};
