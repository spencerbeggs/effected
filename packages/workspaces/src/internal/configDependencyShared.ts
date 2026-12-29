// What the config-dependency ladder (`configDependencyResolution.ts`) and its
// fetch rung (`configDependencyFetch.ts`) share: the typed `hooks` failure,
// the absent-or-typed `node:fs` read, the manifest-version reading, and the
// message helpers. It imports neither of them, so both can import it without
// a cycle.
//
// Runtime-coupled by design, like the ladder: the store is a real directory
// even when a caller's `FileSystem` is virtual, so this reads through
// `node:fs`.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CatalogAssemblyError } from "@effected/npm";
import { PackageJsonFormat } from "@effected/package-json";
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import type { HookReplayContext } from "../ConfigDependencyHooks.js";

/** The typed `hooks`-source failure every rung of the ladder reports through. */
export const hooksError = (
	path: string,
	cause: unknown,
	reason?: CatalogAssemblyError["reason"],
): CatalogAssemblyError =>
	new CatalogAssemblyError({ source: "hooks", path, cause, ...(reason === undefined ? {} : { reason }) });

/**
 * A `hooks`-source failure the ladder diagnosed in its own words: `detail` is what was declared, found and searched,
 * and the remediation, which the error's `message` shows. `cause` is what the diagnosis was drawn from, when there is
 * one (a fetch's command or IO failure), and the message withholds it as it withholds any `hooks` cause.
 */
export const diagnosedError = (
	path: string,
	detail: string,
	reason?: CatalogAssemblyError["reason"],
	cause?: unknown,
): CatalogAssemblyError =>
	new CatalogAssemblyError({ source: "hooks", path, cause, detail, ...(reason === undefined ? {} : { reason }) });

/** The message of a cause, for splicing into ours; a cause with no message renders as its string form. */
export const messageOf = (cause: unknown): string => CauseMessage.fromUnknown(cause) ?? String(cause);

/** Where the declared spec came from, for messages: `the working tree` or `ref <ref>`. */
export const sideLabel = (side: HookReplayContext): string =>
	side.ref === undefined ? "the working tree" : `ref ${side.ref}`;

/** Whether a `node:fs` rejection means "nothing there" (as opposed to a real IO failure). */
const isAbsent = (cause: unknown): boolean =>
	Predicate.isObject(cause) && (cause.code === "ENOENT" || cause.code === "ENOTDIR");

/**
 * Run a `node:fs/promises` call, mapping an absent target to `Option.none()`
 * and ANY other rejection (`EACCES`, `EIO`, …) to a typed `hooks` error
 * attributed to `path` — never a silent skip.
 */
export const ioOrNone = <A>(
	path: string,
	run: () => Promise<A>,
): Effect.Effect<Option.Option<A>, CatalogAssemblyError> =>
	// The rejection is sorted below: absent becomes none, anything else a CatalogAssemblyError.
	// @effect-diagnostics-next-line unknownInEffectCatch:off
	Effect.tryPromise({ try: run, catch: (cause) => cause }).pipe(
		Effect.map(Option.some),
		Effect.catch((cause) =>
			isAbsent(cause) ? Effect.succeed(Option.none<A>()) : Effect.fail(hooksError(path, cause)),
		),
	);

/**
 * What the `package.json` in a directory says about its version: there is no
 * manifest, there is one carrying no usable version, or it carries `version`.
 * Closed, so no caller has to know a sentinel for "no version".
 */
export type ManifestVersion =
	| { readonly _tag: "absent" }
	| { readonly _tag: "unversioned" }
	| { readonly _tag: "version"; readonly version: string };

const ABSENT: ManifestVersion = { _tag: "absent" };
const UNVERSIONED: ManifestVersion = { _tag: "unversioned" };

/** Whether a manifest carries exactly `declared`. Only a `version` state can. */
export const carries = (manifest: ManifestVersion, declared: string): boolean =>
	manifest._tag === "version" && manifest.version === declared;

/**
 * The version state of the `package.json` in `dir`: `absent` when there is
 * no manifest, `unversioned` when it carries no non-empty string `version`,
 * typed on any other IO failure or on unparseable JSON — a manifest that
 * exists but cannot be read is not evidence of absence.
 */
export const manifestVersion = (name: string, dir: string): Effect.Effect<ManifestVersion, CatalogAssemblyError> =>
	ioOrNone(name, () => readFile(join(dir, "package.json"), "utf8")).pipe(
		Effect.flatMap((text) => {
			if (Option.isNone(text)) return Effect.succeed(ABSENT);
			// Only unparseable text fails. Valid JSON that is not an object (`null`,
			// an array, a scalar) carries no version, so it is UNVERSIONED — not
			// an error.
			const parsed = PackageJsonFormat.parseObjectResult(text.value);
			if (Result.isFailure(parsed)) {
				return parsed.failure.reason === "invalid-json"
					? Effect.fail(hooksError(name, parsed.failure))
					: Effect.succeed(UNVERSIONED);
			}
			const version = parsed.success.version;
			return Effect.succeed<ManifestVersion>(
				typeof version === "string" && version !== "" ? { _tag: "version", version } : UNVERSIONED,
			);
		}),
	);
