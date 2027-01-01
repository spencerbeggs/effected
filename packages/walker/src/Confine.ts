/**
 * Confinement of an untrusted path to a base directory.
 *
 * @remarks
 * An archive manifest, a tarball entry or a release asset's name says where a file goes, and the caller must not write
 * or read outside its own directory because of it. {@link relativeResult}, with its `Effect` twin {@link relative}, is
 * lexical and reads no filesystem. A link already inside the base can still carry such a path out of it, so
 * {@link real}, with its twin {@link realSync}, resolves links and refuses a path whose real location lies outside.
 * {@link relativeWithin} answers where under a base an absolute path really sits.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { resolveSegments } from "./internal/segments.js";
import { trimTrailing } from "./internal/trimTrailing.js";
import { runUpward, runUpwardSync } from "./internal/upwardDrivers.js";
import type { ConfineRefusal } from "./internal/upwardMachine.js";
import { confineRealMachine } from "./internal/upwardMachine.js";
import type * as SyncPort from "./SyncPort.js";

/**
 * Why {@link relativeResult} or `real` refused a candidate path.
 *
 * @remarks
 * The lexical forms (`relativeResult`, `relative`) produce
 * `nulByte`, `absolute`, `traversal`, `empty` and `reservedName`. The
 * physical forms (`real`, `realSync`) produce `nulByte`,
 * `absolute`, `empty` and `reservedName` too — never `traversal`, since a
 * `..` that leaves the base resolves to a real path outside it — plus
 * `outside`, `unresolvable` and `baseUnresolvable`.
 *
 * - `nulByte` — the candidate holds a NUL character, which no filesystem
 *   path can carry and which some APIs truncate at.
 * - `absolute` — the candidate is rooted: a leading `/` or `\` (which covers
 *   UNC `\\server\share` and `//server/share`), or a win32 drive prefix such
 *   as `C:\x`, `C:/x` or the drive-relative `C:x`, before or after
 *   normalisation (`./C:/x` and `og/../C:x` are absolute too).
 * - `traversal` — after normalisation a `..` segment climbs above the base.
 * - `empty` — the candidate names the base itself: `""`, `.`, `./`, or a
 *   path such as `og/..` that normalises to nothing. Never produced under
 *   {@link Options.allowBase}, which accepts the base instead.
 * - `reservedName` — a normalised segment win32 reads as something other
 *   than a plain entry: one holding a `:` (a drive designator, or an NTFS
 *   alternate data stream such as `x::$DATA`), one made only of dots and
 *   spaces (`...`, `.. `, which win32 trims to nothing or to `..`), or a
 *   reserved device name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`,
 *   `LPT1`–`LPT9`), in any case and with or without an extension
 *   (`nul.txt`).
 * - `outside` — `real` only: the candidate's real path, links
 *   resolved, lies outside the base's real path.
 * - `unresolvable` — `real` only: resolving the candidate failed for
 *   a reason other than absence (a permission error, a link loop, a file used
 *   as a directory, a dangling link), so containment cannot be verified. The
 *   failure rides in the error's `cause`.
 * - `baseUnresolvable` — `real` only: resolving the trusted base
 *   failed the same way, so nothing can be confined to it. This is the
 *   caller's own directory going wrong, not the candidate misbehaving; it is
 *   reported only for a candidate that passed the checks needing no IO, and
 *   the failure rides in the error's `cause`.
 *
 * @public
 */
export const PathEscapeReason = Schema.Literals([
	"nulByte",
	"absolute",
	"traversal",
	"empty",
	"reservedName",
	"outside",
	"unresolvable",
	"baseUnresolvable",
]);

/**
 * The decoded type of {@link (PathEscapeReason:variable)}.
 *
 * @public
 */
export type PathEscapeReason = typeof PathEscapeReason.Type;

/**
 * An untrusted relative path would leave, or does not name anything under,
 * the base directory it was confined to.
 *
 * @remarks
 * This is caller input, not a wiring defect: recover from it with
 * `Effect.catchTag("PathEscapeError", ...)`, typically by rejecting the
 * archive or manifest that named the path. The candidate is carried
 * verbatim, and the message renders it JSON-quoted so a control character
 * in it cannot forge a log line.
 *
 * @public
 */
export class PathEscapeError extends Schema.TaggedError<PathEscapeError>()("PathEscapeError", {
	/** The candidate path, exactly as the caller passed it. */
	candidate: Schema.String,
	/** Why the candidate was refused. */
	reason: PathEscapeReason,
	/** The resolution failure, present when `reason` is `"unresolvable"` or `"baseUnresolvable"`. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `the path ${JSON.stringify(this.candidate)} ${REASON_TEXT[this.reason]}`;
	}
}

/** The predicate of each refusal's message, after the quoted candidate. */
const REASON_TEXT: Readonly<Record<PathEscapeReason, string>> = {
	nulByte: "contains a NUL character",
	absolute: "is absolute, so it is not confined to the base directory",
	traversal: "climbs above the base directory",
	empty: "names the base directory itself, not an entry under it",
	reservedName: "has a segment win32 reserves or reads as something else",
	outside: "resolves, links followed, to a path outside the base directory",
	unresolvable: "could not be resolved, so its containment cannot be verified",
	baseUnresolvable: "cannot be confined: the base directory could not be resolved",
};

/**
 * Options for the confinement checks, shared by {@link relativeResult},
 * {@link relative}, `real` and `realSync`.
 *
 * @public
 */
export interface Options {
	/**
	 * Accept a candidate that names the base itself — `""`, `.`, `og/..`, or,
	 * for `real`, any path whose real location IS the base's — instead
	 * of refusing it as `empty`. Default `false`: a caller confining a path
	 * usually means an entry under the base, and an archive entry naming its
	 * own root is malformed. Turn it on where the base is a legitimate answer,
	 * such as a read boundary a caller may name the root of.
	 */
	readonly allowBase?: boolean;
}

/** A win32 drive prefix: `C:\x`, `C:/x`, and the drive-relative `C:x`. */
const DRIVE_PREFIX = /^[A-Za-z]:/;

/** A segment of dots and spaces only, which win32 trims to nothing or to `..`. */
const DOTS_AND_SPACES = /^[. ]+$/;

/** A win32 reserved device name, with or without an extension, in any case. */
const DEVICE_NAME =
	/^(?:con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$) *(?:\..*)?$/i;

/** Whether win32 reads a normalised segment as something other than a plain entry. */
const isReservedSegment = (segment: string): boolean =>
	segment.includes(":") || DOTS_AND_SPACES.test(segment) || DEVICE_NAME.test(segment);

/** `path` without trailing `/` or `\`, by a loop: `/[\\/]+$/` backtracks quadratically on a long separator run. */
const stripTrailingSeparators = (path: string): string =>
	trimTrailing(path, (character) => character === "/" || character === "\\");

/**
 * Confine an untrusted relative path to a base directory, synchronously.
 *
 * @remarks
 * The check is lexical and does no IO. Both `/` and `\` are separators,
 * whatever the platform, so a backslash variant of an escape is caught on
 * POSIX as well as on win32. In order, a candidate is refused when it holds
 * a NUL character, when it is absolute (POSIX `/x`, UNC `\\server\share`,
 * a win32 drive form such as `C:\x` or `C:x`), when a `..` segment climbs
 * above the base after normalisation (`og/../x` is fine, `og/../../x` is
 * not), or when it normalises to the base itself (`""`, `.`, `og/..`). The
 * last is a deliberate choice: a caller confining a path means to name an
 * entry under the base, and an archive entry naming its own root is malformed.
 * The normalised path is then checked again: a first segment with a drive
 * prefix is absolute (`./C:/x` would otherwise survive an empty base as
 * `C:/x`), and any segment win32 reserves (a `:`, dots and spaces only, a
 * device name such as `CON` or `nul.txt`) is refused as `reservedName`, on
 * every platform, so an archive that is safe on POSIX is safe on win32.
 *
 * No percent-decoding happens. `%2e%2e%2fx` is one ordinary file name, which
 * is exactly how a filesystem reads it, so it stays confined; a caller whose
 * input is URL-encoded decodes first and confines the decoded text.
 *
 * On success the result is the base joined with the normalised candidate:
 * `.` and empty segments dropped, `..` resolved, segments joined with `/`.
 * The base is kept verbatim apart from trailing separators, so a win32 base
 * yields `C:\out/og/x`, which every Node filesystem API accepts. An empty
 * base yields the normalised relative path alone. The check is lexical, not
 * physical, and symlinks are out of scope: a symlink already inside the
 * base can still point out of it, so a caller extracting into a directory
 * it does not own checks the result with `real` as well.
 *
 * Under {@link Options.allowBase} a candidate that normalises to the
 * base itself succeeds with `base`, verbatim, instead of failing `empty`.
 *
 * {@link relative} is defined in terms of this function and adds
 * only the tracing span.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { Result } from "effect";
 *
 * const ok = Confine.relativeResult("/srv/site", "og\\card.png");
 * // Result.succeed("/srv/site/og/card.png")
 * const bad = Confine.relativeResult("/srv/site", "og/../../etc/passwd");
 * // Result.fail(PathEscapeError { reason: "traversal" })
 * if (Result.isFailure(bad)) console.error(bad.failure.message);
 * ```
 *
 * @param base - The directory the candidate must stay under.
 * @param candidate - The untrusted relative path.
 * @param options - See {@link Options}.
 * @returns A `Result` succeeding with the joined path, or failing with
 * {@link PathEscapeError}.
 *
 * @public
 */
export const relativeResult = (
	base: string,
	candidate: string,
	options?: Options,
): Result.Result<string, PathEscapeError> => {
	if (candidate.includes("\0")) return Result.fail(new PathEscapeError({ candidate, reason: "nulByte" }));
	const unified = candidate.replaceAll("\\", "/");
	if (unified.startsWith("/") || DRIVE_PREFIX.test(unified)) {
		return Result.fail(new PathEscapeError({ candidate, reason: "absolute" }));
	}
	const segments = resolveSegments(unified.split("/"));
	if (segments === undefined) return Result.fail(new PathEscapeError({ candidate, reason: "traversal" }));
	if (segments.length === 0) {
		return options?.allowBase ? Result.succeed(base) : Result.fail(new PathEscapeError({ candidate, reason: "empty" }));
	}
	if (DRIVE_PREFIX.test(segments[0] ?? "")) return Result.fail(new PathEscapeError({ candidate, reason: "absolute" }));
	if (segments.some(isReservedSegment)) return Result.fail(new PathEscapeError({ candidate, reason: "reservedName" }));
	const joined = segments.join("/");
	return Result.succeed(base === "" ? joined : `${stripTrailingSeparators(base)}/${joined}`);
};

/**
 * Confine an untrusted relative path to a base directory.
 *
 * @remarks
 * Defined in terms of {@link relativeResult}, whose remarks carry the
 * full contract; this form adds a tracing span
 * and puts {@link PathEscapeError} on the error channel.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { Effect } from "effect";
 *
 * const target = Confine.relative("/srv/site", "og/card.png").pipe(
 *   Effect.catchTag("PathEscapeError", (error) => Effect.die(error)),
 * );
 * ```
 *
 * @param base - The directory the candidate must stay under.
 * @param candidate - The untrusted relative path.
 * @param options - See {@link Options}.
 * @returns An `Effect` succeeding with the joined path, or failing with
 * {@link PathEscapeError}.
 *
 * @public
 */
export const relative: (base: string, candidate: string, options?: Options) => Effect.Effect<string, PathEscapeError> =
	Effect.fn("effected.walker.Walker.confineRelative")(
		(base: string, candidate: string, options?: Options) => Effect.fromResult(relativeResult(base, candidate, options)),
		SpanSeal.seal,
	);

/** The typed error a refusal describes — the one conversion both forms share. */
const toResult = <C>(
	candidate: string,
	outcome: { readonly _tag: "Ok"; readonly value: string } | ConfineRefusal<C>,
): Result.Result<string, PathEscapeError> => {
	if (outcome._tag === "Ok") return Result.succeed(outcome.value);
	if (outcome._tag !== "Refused") {
		const reason = outcome._tag === "Unresolvable" ? "unresolvable" : "baseUnresolvable";
		return Result.fail(new PathEscapeError({ candidate, reason, cause: outcome.cause }));
	}
	return Result.fail(new PathEscapeError({ candidate, reason: outcome.reason }));
};

/**
 * Confine a path to a base directory PHYSICALLY: resolve links in both, and
 * succeed with the candidate's real path only when it lies strictly inside
 * the base's real path — or, under {@link Options.allowBase}, is it.
 *
 * @remarks
 * Reach for it where `relative` stops: a link inside the base that
 * points out of it (a symlinked `dist`, a planted `node_modules` entry), an
 * absolute path an agent or a tool handed over, a `Descend.descend` match — a
 * matched link is answered even when its target lies outside `cwd`.
 *
 * The candidate may be absolute (checked as it is) or relative (taken
 * against `base`). It is resolved the way the operating system resolves it:
 * segment by segment, so a `..` after a link climbs out of the link's
 * TARGET — `base/link/../x` is outside when `link` points outside — rather
 * than being collapsed lexically first, as `path.resolve` and node's JS
 * `fs.realpath` would. A path, or the tail of one, that does not exist yet
 * is resolved lexically from its real existing ancestor, so a write target
 * can be checked before it is created — but only once absence is proved: a
 * segment whose real path is not found is checked again without following
 * links, because a dangling link is "not found" too, and a write through one
 * creates its target wherever it points. The base is resolved the same way.
 *
 * The base is resolved before the candidate. When the base itself cannot be
 * resolved (a permission error, a loop, a dangling link) the refusal is
 * `baseUnresolvable`, kept apart from the candidate's `unresolvable`: the
 * first is the caller's trusted directory going wrong, the second a
 * candidate that cannot be verified. A base that does not exist yet is not
 * unresolvable; it resolves lexically like any absent path.
 *
 * Refused, typed as {@link PathEscapeError}: a NUL character (`nulByte`);
 * the empty string or any path whose real location IS the base (`empty`,
 * the same ruling `relative` makes — a caller confining a path names
 * an entry under the base — unless `options.allowBase` accepts it, answering
 * the base's real path); on win32 a drive-relative `C:x` or a driveless
 * rooted `\x`, which names the current drive (`absolute`), or a segment
 * win32 reads as something else, such as a device name or `..  `
 * (`reservedName`); a real path outside the base's (`outside`); and a
 * resolution that fails for a reason other than absence, such as a
 * permission error, a link loop, or a dangling link — a link whose target
 * does not exist, refused even when that target would lie inside the base
 * (`unresolvable`, with the failure in `cause`); and the same failure on the
 * base (`baseUnresolvable`, with the failure in `cause`) — containment that
 * cannot be verified is refused, never assumed.
 *
 * A relative `base` — the empty string included — is a **defect**: it would
 * be resolved against the process working directory, the silent wrong-root
 * walk `Walker.ascend` refuses for a relative `stopAt`. Absoluteness is judged by
 * the injected `Path`, so win32 accepts `C:\repo` and `\\server\share`;
 * a win32 `\repo`, rooted on whichever drive the process is on, is a defect
 * too.
 *
 * Use the returned path, not the candidate: it is the location that was
 * checked. Comparison is exact on the real paths, so on a case-insensitive
 * filesystem a base and a candidate spelled in different case may be refused
 * — the check fails closed. As with any check-then-use on a live filesystem,
 * a link swapped in between the check and the use is not covered.
 *
 * Only where the path ends counts, not which links led there. To hold the
 * links of a tree mounted inside the base to that tree, use `ConfineByRegion.confineByRegion`.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { Effect } from "effect";
 *
 * const target = Confine.real("/repo", "packages/app/dist").pipe(
 *   Effect.catchTag("PathEscapeError", (error) => Effect.die(error)),
 * );
 * // Requires `FileSystem` and `Path` from the platform layer.
 *
 * // A read boundary that may name its own root:
 * const root = Confine.real("/repo", ".", { allowBase: true });
 * // succeeds with the real path of `/repo`
 * ```
 *
 * @param base - The absolute directory the candidate must stay under.
 * @param candidate - The path to check: absolute, or relative to `base`.
 * @param options - See {@link Options}.
 * @returns An `Effect` succeeding with the candidate's real path, or failing
 * with {@link PathEscapeError}.
 *
 * @public
 */
export const real: (
	base: string,
	candidate: string,
	options?: Options,
) => Effect.Effect<string, PathEscapeError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.walker.Walker.confineReal",
)(function* (base: string, candidate: string, options?: Options) {
	const path = yield* Path.Path;
	const outcome = yield* runUpward(
		confineRealMachine<PlatformError.PlatformError>(
			"Walker.confineReal",
			base,
			candidate,
			path,
			false,
			options?.allowBase,
		),
	);
	return yield* Effect.fromResult(toResult(candidate, outcome));
}, SpanSeal.seal);

/**
 * {@link real}, synchronously, over a caller-supplied port.
 *
 * @remarks
 * The same resolution from the same code, through the port's `realPath`; a
 * `realPath` throwing `code: "ENOENT"` is absence only when the port's
 * `lstat` throws `ENOENT` too (otherwise a dangling link is there); anything
 * else is `unresolvable` (or `baseUnresolvable`, when it is the base's
 * resolution that throws), with the thrown value as the `cause`. A relative `base`
 * throws. For a caller with no Effect runtime; inside Effect, use
 * `real`.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { NodeSyncPort } from "@effected/walker/node";
 * import { Result } from "effect";
 *
 * const checked = Confine.realSync("/repo", "/repo/packages/app/dist", NodeSyncPort.ops);
 * if (Result.isFailure(checked)) console.error(checked.failure.message);
 * ```
 *
 * @param base - The absolute directory the candidate must stay under.
 * @param candidate - The path to check: absolute, or relative to `base`.
 * @param ops - The platform: spread or pass `NodeSyncPort.ops`.
 * @param options - See {@link Options}.
 * @returns A `Result` succeeding with the candidate's real path, or failing
 * with {@link PathEscapeError}.
 *
 * @public
 */
export const realSync = (
	base: string,
	candidate: string,
	ops: SyncPort.Ops,
	options?: Options,
): Result.Result<string, PathEscapeError> =>
	toResult(
		candidate,
		runUpwardSync(
			confineRealMachine<unknown>("Walker.confineRealSync", base, candidate, ops.path, false, options?.allowBase),
			ops.fileSystem,
		),
	);

/**
 * Options for {@link relativeWithin}.
 *
 * @public
 */
export interface RelativeWithinOptions {
	/**
	 * What a path that does not exist yet means. `"ancestor"` (the default)
	 * resolves the missing tail from the deepest existing ancestor, so a
	 * destination can be placed before it is created; `"refuse"` answers `None`
	 * for any path that does not exist.
	 */
	readonly missing?: "ancestor" | "refuse";
}

const within = (options: RelativeWithinOptions | undefined) => ({ requireExisting: options?.missing === "refuse" });

/**
 * The posix, base-relative path of an absolute path that lies inside a base
 * directory PHYSICALLY, or `None` when it does not.
 *
 * @remarks
 * The question `real` does not answer: where, under `base`, does this
 * absolute path sit? It resolves links the way `real` does, and a path
 * or tail that does not exist yet is resolved lexically from its deepest
 * existing ancestor, so a destination can be placed before it is created.
 * The base itself answers `""`. `None` covers every refusal: a relative or
 * NUL-bearing candidate, a real location outside the base, and a resolution
 * that cannot be verified (a permission error, a loop, a dangling link) —
 * containment that cannot be proved is never assumed. A relative `base` is a
 * **defect**, as it is for `real`.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { Effect } from "effect";
 *
 * const inside = Confine.relativeWithin("/repo", "/repo/docs/new.md");
 * // Requires `FileSystem` and `Path`; succeeds with Option.some("docs/new.md").
 * ```
 *
 * @param base - The absolute directory the path must stay inside.
 * @param absolute - The absolute path to place under `base`.
 * @param options - See {@link RelativeWithinOptions}.
 * @returns An `Effect` succeeding with the base-relative posix path, or `None`.
 *
 * @public
 */
export const relativeWithin: (
	base: string,
	absolute: string,
	options?: RelativeWithinOptions,
) => Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.walker.Walker.relativeWithin",
)(function* (base: string, absolute: string, options?: RelativeWithinOptions) {
	const path = yield* Path.Path;
	const outcome = yield* runUpward(
		confineRealMachine<PlatformError.PlatformError>("Walker.relativeWithin", base, absolute, path, within(options)),
	);
	return outcome._tag === "Ok" ? Option.some(outcome.value) : Option.none();
}, SpanSeal.seal);

/**
 * {@link relativeWithin}, synchronously, over a caller-supplied port.
 *
 * @example
 * ```ts
 * import { Confine } from "@effected/walker";
 * import { NodeSyncPort } from "@effected/walker/node";
 *
 * const inside = Confine.relativeWithinSync("/repo", "/repo/docs/new.md", NodeSyncPort.ops);
 * ```
 *
 * @param base - The absolute directory the path must stay inside.
 * @param absolute - The absolute path to place under `base`.
 * @param ops - The platform: spread or pass `NodeSyncPort.ops`.
 * @param options - See {@link RelativeWithinOptions}.
 * @returns The base-relative posix path, or `None`.
 *
 * @public
 */
export const relativeWithinSync = (
	base: string,
	absolute: string,
	ops: SyncPort.Ops,
	options?: RelativeWithinOptions,
): Option.Option<string> => {
	const outcome = runUpwardSync(
		confineRealMachine<unknown>("Walker.relativeWithinSync", base, absolute, ops.path, within(options)),
		ops.fileSystem,
	);
	return outcome._tag === "Ok" ? Option.some(outcome.value) : Option.none();
};
