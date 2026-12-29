// Atomic replacement of one file: write a temp file beside the target, sync it,
// then rename it into place, so a reader or a crash sees the old content or the
// new content and never a truncated file. A target the caller may not write is
// refused first, as a plain write would. A symlinked target is followed by
// default or replaced on request; a link realPath cannot follow is written
// through directly when following. A confined write (confineTo) refuses a link
// at the target or at any directory between the root and the target, and checks
// again immediately before the rename; checkConfined runs that check alone and
// answers it as data, and makeParents creates missing parents under the same
// rule (write itself never creates one). checkReadable answers a confined read's
// check the same way. FileSystem and Path arrive through R; this package owns no
// filesystem backend.
// Each function carries its contract; the bodies are in internal/atomicFile/, and the
// options, answers and errors in its parts/, re-exported here by name.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import { checkConfined as checkConfinedBody } from "./internal/atomicFile/checkConfined.js";
import { answerConfined, makeParentsConfined, planResolved, reportRefusal } from "./internal/atomicFile/confinement.js";
import { createWith } from "./internal/atomicFile/create.js";
import { withLockWith } from "./internal/atomicFile/lock.js";
import type {
	Absent,
	CheckConfinedOptions,
	CheckReadableOptions,
	Confinement,
	ConfinementReason,
	LinkLeads,
	MakeParentsOptions,
	ReadRefusalReason,
} from "./internal/atomicFile/parts/confinement.js";
import type {
	AtomicFileCreateError,
	AtomicFileExistsError,
	CreateOptions,
} from "./internal/atomicFile/parts/create.js";
import type { WithLockError, WithLockOptions } from "./internal/atomicFile/parts/lock.js";
import type {
	AtomicFileBytesError,
	AtomicFileNotRegularError,
	AtomicFileReadError,
	Bytes,
	Prefix,
	ReadBytesOptions,
	ReadTextOptions,
	Text,
} from "./internal/atomicFile/parts/read.js";
import type {
	UpdateCreateOptions,
	UpdateError,
	UpdateExistingOptions,
	UpdateOptions,
} from "./internal/atomicFile/parts/update.js";
import type { AtomicFileWriteError, WriteOptions } from "./internal/atomicFile/parts/write.js";
import { readBounded } from "./internal/atomicFile/readBounded.js";
import { readText as readTextBody } from "./internal/atomicFile/readText.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { updateWith } from "./internal/atomicFile/update.js";
import { validateRead } from "./internal/atomicFile/validate.js";
import { writeWith } from "./internal/atomicFile/write.js";

export type {
	Absent,
	CheckConfinedOptions,
	CheckReadableOptions,
	Confinement,
	ConfinementReason,
	LinkLeads,
	MakeParentsOptions,
	ReadRefusalReason,
	RefusalReason,
} from "./internal/atomicFile/parts/confinement.js";
export type { CreateOptions, CreateStep } from "./internal/atomicFile/parts/create.js";
export { AtomicFileCreateError, AtomicFileExistsError } from "./internal/atomicFile/parts/create.js";
export type {
	LockHolder,
	LockOwner,
	LockStep,
	WithLockError,
	WithLockOptions,
} from "./internal/atomicFile/parts/lock.js";
export {
	AtomicFileLockBusyError,
	AtomicFileLockConflictError,
	AtomicFileLockError,
} from "./internal/atomicFile/parts/lock.js";
export type {
	Bytes,
	BytesStep,
	Prefix,
	ReadBytesOptions,
	ReadStep,
	ReadTextOptions,
	Text,
} from "./internal/atomicFile/parts/read.js";
export {
	AtomicFileBytesError,
	AtomicFileNotRegularError,
	AtomicFileReadError,
} from "./internal/atomicFile/parts/read.js";
export type {
	LockOptions,
	UpdateCreateOptions,
	UpdateError,
	UpdateExistingOptions,
	UpdateOptions,
	UpdateStep,
} from "./internal/atomicFile/parts/update.js";
export {
	AtomicFileChangedError,
	AtomicFileGoneError,
	AtomicFileLockedError,
	AtomicFileStepError,
} from "./internal/atomicFile/parts/update.js";
export type { WriteOptions, WriteStep } from "./internal/atomicFile/parts/write.js";
export { AtomicFileWriteError } from "./internal/atomicFile/parts/write.js";

/**
 * Whether a `PlatformError` is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
 *
 * @remarks
 * Every entry point that takes `confineTo` refuses with the same error: a `PlatformError` whose reason is a
 * `SystemError` tagged `PermissionDenied` with `module: "AtomicFile"`. This is that test, so a caller does not
 * match the `operation` or the `module` text by hand. Pass it the error {@link AtomicFile.makeParents} fails with,
 * or the `cause` of any of this package's step errors, each of which answers the same question as its own
 * `isConfinementRefusal`: {@link AtomicFile.AtomicFileWriteError}, {@link AtomicFile.AtomicFileReadError},
 * {@link AtomicFile.AtomicFileCreateError}, {@link AtomicFile.AtomicFileBytesError},
 * {@link AtomicFile.AtomicFileLockError} and {@link AtomicFile.AtomicFileStepError}.
 *
 * `operation: "confine"` on those errors is wider than a refusal: it also names a failed call inside the check,
 * such as the `realPath` of a root that does not exist. A `PermissionDenied` the filesystem itself raised carries
 * another `module` and answers `false`. {@link AtomicFile.refusalReason} says which rule refused.
 *
 * @param error - The `PlatformError` to test.
 * @returns `true` for a confinement refusal.
 *
 * @public
 */
export const isConfinementRefusal = (error: PlatformError.PlatformError): boolean => refused(error);

/**
 * Which confinement rule a `PlatformError` was refused by, or `None` when it is not a confinement refusal.
 *
 * @remarks
 * The reason is the one the failed operation itself met, so it needs no second look at the filesystem, which may
 * have changed since. Pass it the same errors as {@link AtomicFile.isConfinementRefusal}; each step error answers it
 * for its own `cause` as `refusalReason`. {@link AtomicFile.checkConfined} and {@link AtomicFile.checkReadable} say
 * more about a refusal, such as where a link leads.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect, Option } from "effect";
 *
 * // The read tries once more by itself when the file is replaced. Go on trying when something still moved, a link
 * // on the way included, and fail on every other refusal.
 * const program = AtomicFile.readText("/srv/docs/a.md", { confineTo: "/srv/docs", links: "resolve" }).pipe(
 *   Effect.retry({ times: 2, while: (error) => Option.contains(error.refusalReason, "changed") }),
 * );
 * ```
 *
 * @param error - The `PlatformError` to read.
 * @returns The {@link AtomicFile.ConfinementReason}, or `None`.
 *
 * @public
 */
export const refusalReason = (error: PlatformError.PlatformError): Option.Option<ConfinementReason> => reasonOf(error);

/**
 * Where the link behind a confinement refusal leads, inside the root or out of it, or `None` when the error is not
 * a refusal or no link caused it.
 *
 * @remarks
 * {@link AtomicFile.LinkLeads} gives the rule and which refusals carry it. The answer rides on the refusal itself,
 * beside {@link AtomicFile.refusalReason}'s, so a caller wording a refusal ("a link to a file inside the root" or
 * "a link out of it") makes no second look at the filesystem. Pass it the same errors as
 * {@link AtomicFile.isConfinementRefusal}; each step error answers it for its own `cause` as `linkLeads`.
 *
 * Learning it costs a refusal one `realPath` of the target, made after the verdict and never on the way to a
 * success, for `"linked-target"`, `"linked-directory"` and `"resolved-elsewhere"`; when that `realPath` fails, the
 * walk {@link AtomicFile.checkReadable} documents for `wouldResolve` places the target. Every other refusal carries
 * what the operation already resolved. Like every answer about a path it is a snapshot.
 *
 * It says which side of the root the link leads to, not where. For the real path itself, read `resolved` on the
 * `Refused` answer of {@link AtomicFile.checkReadable} or {@link AtomicFile.checkConfined}, or `wouldResolve`
 * there when the target does not resolve.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect, Option } from "effect";
 *
 * // Tell a link the user can resolve inside the bundle from one that escapes it.
 * const program = AtomicFile.readText("/srv/docs/a.md", { confineTo: "/srv/docs" }).pipe(
 *   Effect.catchTag("AtomicFileReadError", (error) =>
 *     Option.contains(error.linkLeads, "inside") ? Effect.succeed({ skipped: "symlinked" }) : Effect.fail(error),
 *   ),
 * );
 * ```
 *
 * @param error - The `PlatformError` to read.
 * @returns `"inside"` or `"outside"`, or `None`.
 *
 * @public
 */
export const linkLeads = (error: PlatformError.PlatformError): Option.Option<LinkLeads> => linkLeadsOf(error);

/**
 * Replace `target` with `content` so that a crash leaves the old content or
 * the new content, whole. Under the default `links: "follow"`, a link
 * `realPath` cannot follow is the one exception: it is written through
 * directly.
 *
 * @remarks
 * **Parent directories are not created.** An absent parent fails
 * {@link AtomicFile.AtomicFileWriteError} with `operation: "open"` and a `NotFound`
 * cause (under `confineTo`, `operation: "confine"`, or a `PermissionDenied`
 * refusal when a link sits above the missing directory). Create them first
 * with `FileSystem.makeDirectory(dir, { recursive: true })`, or, for a
 * confined write, with {@link AtomicFile.makeParents}.
 *
 * **Every failure is an {@link AtomicFile.AtomicFileWriteError}**: its `operation`
 * names the step that failed (see {@link AtomicFile.WriteStep}) and its
 * `cause` is the step's `PlatformError`, unchanged, so branch on
 * `operation` and `cause.reason._tag` (`NotFound`, `PermissionDenied`,
 * `AlreadyExists`, …).
 *
 * The content goes to a temp file named `.effected-<random>.tmp` in the
 * target's directory, is synced, and is renamed over the target. A failure or
 * an interruption before the rename removes the temp and leaves the target
 * untouched. A temp name that is already taken fails `AlreadyExists` and leaves
 * that file alone.
 *
 * A symlinked target keeps its link by default: the write lands on the file
 * the link points to. Pass `{ links: "replace" }` to replace the link itself
 * instead, live or dangling, without touching what it points to; see
 * {@link AtomicFile.WriteOptions}. An existing file keeps its permission bits
 * unless {@link AtomicFile.WriteOptions.mode} names others, and one the caller may
 * not write is refused with `PermissionDenied` before any temp is created. A
 * string is written as UTF-8 and bytes are written verbatim. Parent directories
 * are not created; an absent parent fails `NotFound`. A confined writer that
 * needs them creates them first with {@link AtomicFile.makeParents}.
 *
 * Limits:
 *
 * - The directory needs write permission. A read-only directory fails loudly;
 *   there is no non-atomic fallback.
 * - A hard link is broken: the target's name gets a new inode, and other names
 *   for the old one keep the old content.
 * - The directory is not synced unless
 *   {@link AtomicFile.WriteOptions.syncDirectory} is set, so without it the rename
 *   itself may not survive power loss.
 * - A rename creates a new inode, so ownership, ACLs and extended attributes
 *   of the old file are not kept.
 * - A killed process can leave a `.effected-*.tmp` file behind.
 * - Under `"follow"`, a link `realPath` cannot follow (dangling, or with a
 *   symlink before `..` in its text where `realPath` applies that text
 *   lexically) is written through directly, without atomicity.
 * - Windows can refuse the rename while a reader holds the file.
 *
 * Pass `{ confineTo: root }` to keep the write inside `root`: a symbolic link
 * at the target, or at any directory between `root` and the target, is
 * refused, and the check runs again before the temp is opened, before
 * anything is written to it and immediately before the rename. See {@link AtomicFile.WriteOptions.confineTo} for what
 * that does and does not close.
 *
 * The `FileSystem` calls, in order, so a test can place a race between two
 * of them. `check` is the confinement check: `lstat` of each directory below
 * the root from the top down, `realPath` of the target's directory, then
 * `lstat` of the target (skipped under `links: "replace"`); a refusal stops
 * it at the call that refused. `open` yields a file whose `writeAll` and
 * `sync` run next, and `chmod` runs only when the target exists or `mode` is
 * set. With `mode` set, one more `chmod` runs immediately before `writeAll`.
 *
 * - Unconfined, `"follow"`: `realPath(target)`, then `stat` of the real
 *   path, `access` (existing target only), `open` of the temp, `writeAll`,
 *   `sync`, `chmod`, `rename`. When `realPath` fails `NotFound`, `readLink`
 *   runs next: a link answers with `writeFile(target)` and nothing else, or
 *   with `mode` set `open(target)`, a second `open(target)` when the first
 *   fails `NotFound`, `chmod`, `truncate` of the opened file, `writeAll`,
 *   `chmod`; otherwise the write continues at `stat(target)`.
 * - Unconfined, `"replace"`: `lstat(target)`, `access`, `open`, `writeAll`,
 *   `sync`, `chmod`, `rename`.
 * - Confined: `realPath(root)`, `check`, `lstat` of the real target,
 *   `access`, `check`, `open`, `readLink` of `/proc/self/fd/<descriptor>`
 *   (its failure ignored), `check`, `lstat` of the temp, `writeAll`, `sync`,
 *   `check`, `chmod`, `check`, `rename`.
 *
 * With `syncDirectory` set, `open` of the target's directory and `sync` of
 * it follow the `rename`; a write through a link makes neither call.
 *
 * Any failure after `open` succeeded and before the `rename` did ends with
 * `remove` of the temp.
 *
 * @param target - The file to replace or create.
 * @param content - The complete new content.
 * @param options - How a symbolic link at `target` is treated, the root a
 * confined write must stay inside, the file's permission bits, and whether
 * the directory is synced.
 * @returns An `Effect` that completes once `target` holds `content`, or fails
 * with an {@link AtomicFile.AtomicFileWriteError} naming the step that failed, or the
 * confinement check that refused it, its `PlatformError` as the `cause`.
 *
 * @public
 */
export const write: (
	target: string,
	content: string | Uint8Array,
	options?: WriteOptions,
) => Effect.Effect<void, AtomicFileWriteError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.files.AtomicFile.write",
)(
	(target: string, content: string | Uint8Array, options?: WriteOptions) =>
		writeWith(target, content, options, undefined),
	SpanSeal.seal,
);

/**
 * Answer, without writing, whether `AtomicFile.write(target, content, options)`
 * would pass its confinement check right now, and where it would land.
 *
 * @remarks
 * This is the check a confined write runs before it opens its temp file, by
 * the same code: a refusal here is a refusal there, with the same
 * `description`, so a tool can plan, preview or report refusals as data and
 * rely on the write to enforce the same rule. See
 * {@link AtomicFile.WriteOptions.confineTo} for the rule. Nothing is created or
 * changed; the target need not exist, but its directory must.
 *
 * The answer is a snapshot: the write checks again before each step, so a
 * link swapped in after this check is still refused by the write. It does
 * not ask whether the caller may write the target; the write checks that
 * separately.
 *
 * A filesystem failure is not a refusal and stays in the error channel: an
 * absent root or an absent directory below it fails `NotFound`, as the write
 * does. Invalid options are a defect, as on the write.
 *
 * The `FileSystem` calls, in order: `realPath(root)`, then the write's check
 * (`lstat` of each directory below the root from the top down, `realPath`
 * of the target's directory, `lstat` of the target unless
 * `links: "replace"`), stopping at the call that refused. A refusal then
 * makes its reporting calls: for `"linked-directory"`, `realPath` of the
 * refusing directory for `target`; then, for every reason but
 * `"linked-target"`, `realPath` of the target for `resolved` (a
 * `"linked-target"` refusal makes that one call and uses it for both).
 * When that `realPath` fails, the walk for `wouldResolve` follows:
 * `realPath` of each ancestor upward until one resolves, `lstat` of the
 * first missing entry below it, and when that entry is a link, `readLink`
 * of it and `realPath` of where it leads, walking again from there while
 * that fails `NotFound`. A `Confined` answer makes none, except one `lstat`
 * of the target under `links: "replace"` (whose check does not look at
 * the target) to learn whether it is absent; the write, which repeats the
 * check, makes none.
 *
 * @param target - The file a confined write would replace or create.
 * @param options - The root, and whether a link at the target would be
 * replaced.
 * An absent target is answered where it would land, as `wouldResolve`: on
 * `Confined` it equals `path`, and on `Refused` it is the real path of the
 * nearest existing ancestor joined with the missing segments, a dangling
 * link on the way followed by its text. So a caller tells a target it may
 * create from one behind a dangling link or under a directory that links
 * out of the root without resolving anything itself.
 *
 * @returns An `Effect` of `Confined` with the real path the write would
 * replace and the root's real path (and `wouldResolve` when nothing is
 * there yet), or `Refused` with
 * the reason, its readable description, the entry that refused it, the
 * root's real path, and where the entry and the whole target lead or would
 * land.
 *
 * @public
 */
export const checkConfined: (
	target: string,
	options: CheckConfinedOptions,
) => Effect.Effect<Confinement, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = checkConfinedBody;

/**
 * Answer, without reading, whether `AtomicFile.readText(target, options)`
 * would pass its confinement check right now, and what it would read.
 *
 * @remarks
 * The read's counterpart of {@link AtomicFile.checkConfined}, by the same
 * code as the read: a refusal here is a refusal there, with the same
 * `description`, and the answer is the same
 * {@link AtomicFile.Confinement} shape, its `reason` drawn from
 * {@link AtomicFile.ReadRefusalReason}. Unset `links`, the rule is the
 * write's with a link at the target refused, and the answer is
 * `checkConfined(target, { confineTo })`'s. Under `links: "resolve"` a
 * target whose real path is not strictly inside the root's real path is
 * refused as `"resolves-outside"`, with `target` and `resolved` both that
 * real path, and `Confined.path` is the real path the read would read.
 *
 * One refusal is beyond it: under `links: "resolve"` the read resolves the
 * target again after reading and refuses when the answer changed, which
 * only happens when a link moves during the read itself. That race exists
 * only inside `readText`, so no check ahead of it can answer it; its
 * refusal is a `PermissionDenied` from `readText` whose `description` this
 * check never returns. Likewise the default read checks again after
 * reading; a refusal there is one of the reasons here, met by a link
 * swapped in after this answer.
 *
 * Under `links: "resolve"` a target that does not resolve is placed
 * instead of failing: the nearest existing ancestor's real path joined
 * with the missing segments, a dangling link at the target or on the way
 * followed by its link text (the resolver behind every `wouldResolve`).
 * Landing strictly inside the root's real path, it answers
 * {@link AtomicFile.Absent}, with `danglingLink` naming the first dangling
 * link the walk followed, if any; landing outside (a dangling link out, or a
 * missing file under a directory that links out), it is the
 * `"resolves-outside"` refusal, with `target` and `wouldResolve` both the
 * landing and no `resolved`, and the read refuses it with the same
 * `description`. `readText` of an `Absent` target fails `NotFound`. Unset
 * `links`, an absent target is `checkConfined`'s answer, `wouldResolve`
 * included.
 *
 * Nothing is read or changed. A filesystem failure is not a refusal and
 * stays in the error channel: an absent root or directory below it fails
 * `NotFound` unset `links`, as the read does, and under `"resolve"` a
 * failure other than `NotFound` (a link cycle, a file where a directory is
 * expected) fails as the read does. Invalid options are a defect, as on
 * the read, and so is a missing `confineTo`.
 *
 * The `FileSystem` calls, in order: unset `links`, exactly
 * `checkConfined`'s with a link at the target refused. Under
 * `links: "resolve"`, `realPath(root)` and `realPath(target)`, and nothing
 * after them when the target resolves: a refusal already holds both real
 * paths. When `realPath(target)` fails `NotFound`, the walk follows:
 * `realPath` of each ancestor upward until one resolves, `lstat` of the
 * first missing entry below it, and when that entry is a link, `readLink`
 * of it and `realPath` of where it leads, walking again from there while
 * that fails `NotFound`.
 *
 * @param target - The file a confined read would read.
 * @param options - The root, and whether links are judged by real paths.
 * @returns An `Effect` of `Confined` with the real path the read would
 * read and the root's real path, `Absent` with where a missing target would resolve inside the root
 * (under `links: "resolve"` only), or `Refused` with the reason, its
 * readable description, the entry that refused it, the root's real path,
 * and where the entry and the whole target lead or would land.
 *
 * @public
 */
export const checkReadable: (
	target: string,
	options: CheckReadableOptions,
) => Effect.Effect<
	Confinement<ReadRefusalReason> | Absent,
	PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> = Effect.fn("effected.files.AtomicFile.checkReadable")(function* (target: string, options: CheckReadableOptions) {
	const confineTo: string | undefined = options?.confineTo;
	const links: string | undefined = options?.links;
	if (confineTo === undefined) {
		return yield* Effect.die(new Error("AtomicFile.checkReadable: confineTo is required"));
	}
	yield* validateRead("AtomicFile.checkReadable", confineTo, links);
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	if (links === undefined) return yield* answerConfined(fs, path, target, confineTo, false);
	const plan = yield* planResolved(fs, path, target, confineTo);
	if (plan.refusal !== undefined) return yield* reportRefusal(fs, path, target, plan.realRoot, plan.refusal);
	if (plan.real === undefined) {
		const { path: wouldResolve, danglingLink } = plan.landed;
		return {
			_tag: "Absent",
			wouldResolve,
			root: plan.realRoot,
			...(danglingLink === undefined ? {} : { danglingLink }),
		} as const;
	}
	return { _tag: "Confined", path: plan.real, root: plan.realRoot } as const;
}, SpanSeal.seal);

/**
 * Create the missing directories between `confineTo` and `target`'s
 * directory, refusing any path a confined write would refuse.
 *
 * @remarks
 * `AtomicFile.write` never creates a parent directory; this is the opt-in
 * for a caller that writes inside a root and would otherwise `mkdir -p`,
 * which follows a symlinked parent and creates directories outside the
 * root before the write refuses. Run it before a write with the same
 * `confineTo`.
 *
 * The rule is {@link AtomicFile.WriteOptions.confineTo}'s, for the directories
 * only (the target itself is neither checked nor created). The root is
 * trusted and must exist: it is resolved once with `realPath`, and an
 * absent root fails `NotFound`. A target not strictly below the root is
 * refused. Then each level from the root down is handled in order: an
 * existing one is `lstat`ed and refused if it is a symbolic link, even one
 * that stays inside the root; a missing one is created with a single,
 * non-recursive `makeDirectory`, then `lstat`ed and `realPath`ed again, so
 * a link swapped in at that level or above it is refused before anything
 * deeper is created. A level another writer created first is accepted
 * once it passes the same checks. Last, the target's directory must
 * resolve to the path built from the root's real path.
 *
 * A refusal fails a `PlatformError` whose reason is a `SystemError` tagged
 * `PermissionDenied`, with `module: "AtomicFile"` and
 * `method: "makeParents"`, and the same `description`
 * {@link AtomicFile.checkConfined} reports for the same path. Directories
 * created before a refusal stay; each was checked inside the root.
 *
 * What it does not close is the write's own window: core `FileSystem`
 * creates by path, with no `mkdirat`, so a parent swapped for a link in
 * the instant between the check above it and the `makeDirectory` creates
 * that one empty directory at the link's destination; the check right
 * after refuses before anything deeper is created.
 *
 * The `FileSystem` calls, in order: `realPath(root)`, then for each level
 * from the root down `lstat` of it; when that fails `NotFound`,
 * `makeDirectory` (non-recursive), `lstat` and `realPath` of the same level
 * follow. Last, `realPath` of the target's directory.
 *
 * @param target - The file whose parent directories to create.
 * @param options - The root the directories must stay inside.
 * @returns An `Effect` that completes once every directory up to the
 * target's exists, or fails with the refusal or the failed step's
 * `PlatformError`.
 *
 * @public
 */
export const makeParents: (
	target: string,
	options: MakeParentsOptions,
) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.files.AtomicFile.makeParents",
)(function* (target: string, options: MakeParentsOptions) {
	const confineTo: unknown = options?.confineTo;
	if (typeof confineTo !== "string") {
		return yield* Effect.die(
			new Error(`AtomicFile.makeParents: confineTo must be a string, received ${JSON.stringify(confineTo)}`),
		);
	}
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* makeParentsConfined(fs, path, target, confineTo);
}, SpanSeal.seal);

/**
 * Read `target` as UTF-8 text exactly as it is on disk, so an edit written
 * back with {@link AtomicFile.write} keeps a leading byte order mark with no
 * bookkeeping.
 *
 * @remarks
 * **Every failure is an {@link AtomicFile.AtomicFileReadError}**: its `operation`
 * names the step (see {@link AtomicFile.ReadStep}) and its `cause` is the
 * step's `PlatformError`, unchanged. An absent target is
 * `operation: "read"` with a `NotFound` cause unless a confinement check
 * refuses the path first, which is `operation: "confine"` with
 * `PermissionDenied` (a
 * link on the way to it, or under `links: "resolve"` a dangling link whose
 * destination is outside `confineTo`); bytes that are not UTF-8 are
 * `operation: "decode"` with `InvalidData`.
 *
 * Core `FileSystem.readFileString` decodes with a default `TextDecoder`,
 * which removes a leading UTF-8 byte order mark (`EF BB BF`), so a
 * read, edit and write round trip through it drops the mark. This read keeps
 * it as a leading `U+FEFF` in `text`, as an editor buffer does, and reports
 * it as `bom`, so a caller can branch without sniffing the bytes again. A
 * string starting with `U+FEFF` is written by `AtomicFile.write` as
 * `EF BB BF`, so the round trip is byte-identical. A parser that should not
 * see the mark takes `text.slice(1)` when `bom` is set, or its own option to
 * skip one. A `U+FEFF` anywhere after the first character is content and is
 * kept, as by any UTF-8 decode.
 *
 * Decoding is strict: bytes that are not valid UTF-8 fail with
 * `operation: "decode"` and a `PlatformError` cause whose reason is a
 * `SystemError` tagged `InvalidData`, with
 * `module: "AtomicFile"` and `method: "readText"`, where `readFileString`
 * would substitute `U+FFFD` and a rewrite would then destroy the original
 * bytes. A UTF-16 file starts with `FF FE` or `FE FF`, which is not valid
 * UTF-8, so it fails the same way; UTF-16 is not supported.
 *
 * An absent target fails `NotFound`, as `readFileString` does. Unconfined,
 * a symbolic link at the target or above it is followed.
 *
 * Pass `{ confineTo: root }` to keep the read inside `root`, by the rule a
 * confined write uses ({@link AtomicFile.WriteOptions.confineTo}): the target
 * must lie strictly below the root, no directory below the root may be a
 * symbolic link, and the target's directory must resolve to the path built
 * from the root's real path. A link at the target is always refused, since
 * a read has no link to replace. The check runs before the read and again
 * after it, and that second time the file at the path must be the one that was
 * read, by device and inode number, so content read through a link swapped in
 * between the two is refused, never returned.
 *
 * A file that another program replaces or removes during the read, by an
 * atomic save for example, is read once more, from the first check on, and
 * nothing of the first attempt is returned. One that changes again during the
 * second attempt is refused with the reason `"changed"`; one that is gone by
 * then fails `NotFound`. No other refusal is tried again: not a link on the
 * way, not a target that resolves elsewhere, not a file opened outside the
 * root. On a file system that gives no inode number nothing can be compared,
 * and every confined read is refused at once with that reason and a
 * `description` that says so.
 *
 * A refusal fails `operation: "confine"` with a
 * `PlatformError` cause whose reason is a `SystemError` tagged
 * `PermissionDenied`, with `module: "AtomicFile"`,
 * `method: "readText"` and the `description`
 * {@link AtomicFile.checkConfined} reports for the same path. An absent
 * root or directory fails `NotFound`, as the write does.
 *
 * Every one of those checks looks the path up afresh. So one race passes them
 * all: a directory above the target that is a link when the file is opened, a
 * directory again for the second check, and the same link again when the file
 * at the path is looked up. Whether the read still refuses depends on the
 * platform, with and without `links`:
 *
 * - **On Linux, where `/proc` is mounted, it does.** The open file is asked
 *   where it is ({@link OpenFile.truePath}) before a byte is read, and a file
 *   outside the root's real path is refused. The path compared is the
 *   kernel's spelling, so on a case-insensitive mount a root given in another
 *   case than it has on disk can be refused.
 * - **On macOS and Windows, in a Linux container without `/proc`, and on a
 *   file system whose files carry no descriptor, it does not**, and the
 *   content of the outside file is returned. The second attempt after a
 *   replaced file meets the same race once more. Core `FileSystem` has no
 *   `openat`, so nothing in this package closes it there.
 *
 * Pass `links: "resolve"` with `confineTo` to judge by real paths instead,
 * following links: see {@link AtomicFile.ReadTextOptions.links}. A refusal is
 * the same `PermissionDenied` with `method: "readText"`. A target that does
 * not resolve is placed as {@link AtomicFile.checkReadable} places it: one
 * that would land inside the root fails `NotFound` (the resolve's own
 * failure), the error's `danglingLink` naming the link to nothing on the way,
 * if there is one, and one that would land outside it, behind a dangling link out
 * or under a directory that links out, is refused.
 *
 * The error names the step, not the refusal's reason. To learn the reason
 * as data, ask
 * {@link AtomicFile.checkReadable} first, which runs the same rule with the
 * same descriptions. It cannot report the refusals that come from a race
 * inside the read, which no earlier check can observe: the file at the path
 * not being the one that was opened, under `links: "resolve"` the target
 * resolving differently after the read than before it, and, on Linux, the open
 * file being outside the root.
 *
 * The `FileSystem` calls, in order. `located` is `readLink` of
 * `/proc/self/fd/<descriptor>`, made on every platform for a file that
 * carries a descriptor, and any failure of it is ignored:
 *
 * - Unconfined: `readFile(target)`.
 * - Confined: `realPath(root)`, the write's check (`lstat` of each directory
 *   below the root from the top down, `realPath` of the target's directory,
 *   `lstat` of the target), `open` of the real target, `located`, the read,
 *   the check again.
 * - Confined, `links: "resolve"`: `realPath(root)`, `realPath(target)`,
 *   `open` of that real path, `located`, the read, `realPath(target)` again,
 *   `lstat` of the real path. When the first
 *   `realPath(target)` fails `NotFound`, `checkReadable`'s walk follows it
 *   and nothing is read.
 *
 * A confined read whose file was replaced makes its calls a second time.
 *
 * The `text` keeps a byte order mark, so writing it back is byte-identical.
 * Do not give it to `ByteOrderMark.restore` as it is, which would add a
 * second mark: take it apart with `ByteOrderMark.split` from
 * `@effected/source` first.
 *
 * @param target - The file to read.
 * @param options - The root a confined read must stay inside.
 * @returns An `Effect` of the text and whether it starts with a byte order
 * mark, or an {@link AtomicFile.AtomicFileReadError} naming the failed read, decode
 * or confinement check, its `PlatformError` as the `cause`.
 *
 * @public
 */
export const readText: (
	target: string,
	options?: ReadTextOptions,
) => Effect.Effect<Text, AtomicFileReadError, FileSystem.FileSystem | Path.Path> = readTextBody;

/**
 * Read a file that may not exist: its text, or `Option.none()` when nothing is there.
 *
 * @remarks
 * The read is core `FileSystem.readFileString`, unchanged: a leading byte order mark is dropped and invalid bytes
 * decode as `U+FFFD`. Read with {@link AtomicFile.readText} instead when the text will be written back.
 *
 * Only a `PlatformError` whose reason is tagged `NotFound` becomes `none`, whatever path component was missing.
 * Every other failure, `PermissionDenied` or reading a directory included, fails unchanged, so an unreadable
 * file is never mistaken for an absent one. A dangling symbolic link reads as absent, as `readFileString` reports
 * it.
 *
 * The one `FileSystem` call is `readFileString(path, encoding)`.
 *
 * The read opens one span, `effected.files.AtomicFile.readFileStringOption`, at `Debug`, with no attributes: it is
 * a file read, which the kit traces, but a single call that a config loader may make on every run. It is recorded at
 * core's default level, `All`; an application that sets `Tracer.MinimumTraceLevel` to `Info` or above leaves it
 * unsampled.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect, Option } from "effect";
 *
 * const local = Effect.map(AtomicFile.readFileStringOption("app.local.toml"), Option.getOrElse(() => ""));
 * ```
 *
 * @param path - The file to read.
 * @param encoding - The `TextDecoder` encoding; `readFileString`'s default, UTF-8, when omitted.
 * @returns An `Effect` of `Option.some(text)`, or `Option.none()` when the file is not found, failing with any
 * other `PlatformError` the read raised.
 *
 * @public
 */
export const readFileStringOption: (
	path: string,
	encoding?: string,
) => Effect.Effect<Option.Option<string>, PlatformError.PlatformError, FileSystem.FileSystem> = Effect.fn(
	"effected.files.AtomicFile.readFileStringOption",
	{ level: "Debug" },
)(function* (path: string, encoding?: string) {
	const fs = yield* FileSystem.FileSystem;
	return yield* fs.readFileString(path, encoding).pipe(
		Effect.map(Option.some),
		Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
	);
}, SpanSeal.seal);

/**
 * Create `target` with `content` only if nothing is there, so that of any number of concurrent creators exactly
 * one succeeds and no reader ever sees the file empty or partly written.
 *
 * @remarks
 * The content goes to a temp file named `.effected-<random>.tmp` in the target's directory, is synced, and is
 * published under the target's name with a hard link, which the filesystem refuses when the name is taken. The
 * temp is then removed, on success and on every failure. So the file appears whole or not at all, where an
 * `O_EXCL` open followed by a write shows other processes an empty file first and leaves one behind after a
 * crash.
 *
 * **An existing entry fails {@link AtomicFile.AtomicFileExistsError}**, whatever it is: a file, a directory, or a
 * symbolic link, which is never followed, so a dangling link creates nothing where it points. Every other failure is an
 * {@link AtomicFile.AtomicFileCreateError} naming its step (see {@link AtomicFile.CreateStep}) with the step's
 * `PlatformError` as `cause`.
 *
 * Parent directories are not created: an absent parent fails `operation: "open"` with a `NotFound` cause. A
 * string is written as UTF-8 and bytes are written verbatim.
 *
 * Limits:
 *
 * - The filesystem must support hard links. One that does not fails `operation: "link"`; there is no fallback to
 *   a non-atomic create.
 * - The directory is not synced unless {@link AtomicFile.CreateOptions.syncDirectory} is set, so without it the new
 *   name may not survive power loss.
 * - A killed process can leave a `.effected-*.tmp` file behind.
 * - An interruption that lands after the `link` leaves the file created.
 *
 * The `FileSystem` calls, in order; `check` is the confinement check {@link AtomicFile.write} documents, and
 * `chmod` runs only when `mode` is set:
 *
 * - Unconfined: `open` of the temp, `writeAll`, `sync`, `chmod`, `link` of the temp to the target, `remove` of
 *   the temp.
 * - Confined: `realPath(root)`, `check`, `open`, `readLink` of `/proc/self/fd/<descriptor>` (its failure ignored),
 *   `check`, `lstat` of the temp, `writeAll`, `sync`, `check`, `chmod`, `check`, `link`, `remove`.
 *
 * With `syncDirectory` set, `open` of the target's directory and `sync` of it come last.
 *
 * @param target - The file to create.
 * @param content - The complete content.
 * @param options - The root a confined create must stay inside, the new file's permission bits, and whether the
 * directory is synced.
 * @returns An `Effect` that completes once `target` exists holding `content`, or fails with
 * {@link AtomicFile.AtomicFileExistsError} when an entry is already there, or an
 * {@link AtomicFile.AtomicFileCreateError} naming the step that failed.
 *
 * @public
 */
export const create: (
	target: string,
	content: string | Uint8Array,
	options?: CreateOptions,
) => Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.files.AtomicFile.create",
)(
	(target: string, content: string | Uint8Array, options?: CreateOptions) =>
		createWith("create", target, content, options),
	SpanSeal.seal,
);

/**
 * Read at most `maxBytes` of `target` as bytes, and only if it is a regular file: the read for a path that
 * untrusted input names.
 *
 * @remarks
 * Where {@link AtomicFile.readText} reads a whole file and requires valid UTF-8, this read is bounded and
 * lenient: it never holds more than `maxBytes` (plus one byte, to learn whether there is more), and the bytes are
 * answered as they are, for the caller to decode or scan as it sees fit.
 *
 * **Over the cap is an answer, not an error.** A longer file is read up to the cap and answered with
 * `truncated: true`, so a scanner that only needs a prefix uses it and a caller that must see the whole file
 * treats `truncated` as unreadable.
 *
 * **Only a regular file is opened.** The target is examined first, and a directory, FIFO, socket or device fails
 * {@link AtomicFile.AtomicFileNotRegularError} without being opened, so a FIFO cannot block the read and a device is
 * never read. The open handle is then asked the same question, so an entry swapped in between the two is refused
 * before a byte is read. What stays open is that same instant: core `FileSystem` cannot open without blocking,
 * so a FIFO swapped in exactly between the check and the `open` still blocks it.
 *
 * Confinement is {@link AtomicFile.readText}'s, by the same code: `{ confineTo }` refuses a symbolic link at the
 * target or at any directory below the root and checks again after the read, and `links: "resolve"` judges by
 * real paths instead, resolving the target again after the read. Either way the file then at the path must be the
 * one that was read; a file replaced during the read is read once more, with `maxBytes` counted afresh, and refused
 * when it is replaced again. A refusal fails {@link AtomicFile.AtomicFileBytesError}
 * with `operation: "confine"` and a `PermissionDenied` cause whose `module` is `"AtomicFile"` and `method` is
 * `"readBytes"`, with the description {@link AtomicFile.checkReadable} answers for the same path. Confined
 * without `links`, the file is opened without following a link at its last component; on Windows, which cannot open
 * that way, the name is examined again after the open. The open file is asked where
 * it is as well, which only Linux answers: {@link AtomicFile.readText} says what that closes there and what stays
 * open on every other platform.
 *
 * An absent target fails `operation: "stat"` with a `NotFound` cause. Invalid options are a defect.
 *
 * The `FileSystem` calls, in order; an opened file is asked `stat`, then read. `located` is the `readLink`
 * {@link AtomicFile.readText} describes:
 *
 * - Unconfined: `stat(target)`, `open(target)`.
 * - Confined: `realPath(root)`, the confinement check, `lstat` of the real target, `open` of it, `located`, the
 *   check again.
 * - Confined, `links: "resolve"`: `realPath(root)`, `realPath(target)`, `stat` of that real path, `open` of
 *   it, `located`, `realPath(target)` again, `lstat` of the real path.
 *
 * A confined read whose file was replaced makes its calls a second time.
 *
 * The read is the handle's `readAlloc`, asked for up to `maxBytes + 1` bytes in all; {@link AtomicFile.readPrefix}
 * reads through the handle's `read` and never asks past the cap. A test that counts bytes read wraps the method
 * the call under test uses.
 *
 * @param target - The file to read.
 * @param options - The byte cap, and the root a confined read must stay inside.
 * @returns An `Effect` of the bytes read, whether the file holds more, and its size, or fails with
 * {@link AtomicFile.AtomicFileNotRegularError} for anything but a regular file, or an
 * {@link AtomicFile.AtomicFileBytesError} naming the step that failed.
 *
 * @public
 */
export const readBytes: (
	target: string,
	options: ReadBytesOptions,
) => Effect.Effect<Bytes, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem.FileSystem | Path.Path> =
	Effect.fn("effected.files.AtomicFile.readBytes")(function* (target: string, options: ReadBytesOptions) {
		const read = yield* readBounded("readBytes", target, options);
		return { bytes: read.bytes, truncated: read.truncated, size: read.size };
	}, SpanSeal.seal);

/**
 * Read at most `maxBytes` of `target` as bytes, and only if it is a regular file, answering the file's whole size
 * beside them: the read for a caller that shows or indexes a capped prefix and must still report how large the
 * file is.
 *
 * @remarks
 * It is {@link AtomicFile.readBytes} in every rule but how far it reads: the same options, the same examination
 * before and after the `open`, so a directory, FIFO, socket or device fails
 * {@link AtomicFile.AtomicFileNotRegularError} without being opened, the same confinement by the same code, and the
 * same {@link AtomicFile.AtomicFileBytesError} steps. A refusal carries `method: "readPrefix"`, the same
 * `refusalReason` and `linkLeads` as `readBytes` for the same path, and the description
 * {@link AtomicFile.checkReadable} answers. An absent target fails `operation: "stat"` with a `NotFound` cause. Invalid
 * options are a defect.
 *
 * **It never asks the file for more than `maxBytes`.** The file is opened once, its `size` is taken from the open
 * handle's `stat`, and it is read into one buffer of `Math.min(size, maxBytes)` bytes in pieces of at most 64 KiB,
 * so no more than `maxBytes` of it is ever held. Where `readBytes` asks one byte past the cap to answer
 * `truncated`, this read leaves the caller to compare `bytes.length` with `size`. That compares against the size
 * the handle reported at open, not the file's current content: `bytes.length < size` means the read stopped short
 * of that size, at the cap or because the file shrank during the read, so it is true at the end of a file that
 * shrank; and a file that grew during the read holds more than `size` even when the two are equal.
 * {@link AtomicFile.Prefix.size} says what `size` means for a file that changes during the read: the read never
 * goes past it.
 *
 * The `FileSystem` calls are {@link AtomicFile.readBytes}' in each mode; the read is the handle's `read` into
 * the buffer, never `readAlloc`.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect } from "effect";
 *
 * const program = Effect.map(
 *   AtomicFile.readPrefix("/srv/docs/big.md", { confineTo: "/srv/docs", maxBytes: 2_000_000 }),
 *   // `shortOfSize`: fewer bytes than the size reported at open, not proof that more content remains.
 *   ({ bytes, size }) => ({ text: new TextDecoder().decode(bytes), size, shortOfSize: bytes.length < size }),
 * );
 * ```
 *
 * @param target - The file to read.
 * @param options - The byte cap, and the root a confined read must stay inside.
 * @returns An `Effect` of at most `maxBytes` of the file and its size, or fails with
 * {@link AtomicFile.AtomicFileNotRegularError} for anything but a regular file, or an
 * {@link AtomicFile.AtomicFileBytesError} naming the step that failed.
 *
 * @public
 */
export const readPrefix: (
	target: string,
	options: ReadBytesOptions,
) => Effect.Effect<Prefix, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem.FileSystem | Path.Path> =
	Effect.fn("effected.files.AtomicFile.readPrefix")(function* (target: string, options: ReadBytesOptions) {
		const read = yield* readBounded("readPrefix", target, options, true);
		return { bytes: read.bytes, size: read.size };
	}, SpanSeal.seal);

/**
 * Run `effect` while holding the lock file `lock`, taking over a lock whose holder is gone and releasing it on
 * every exit.
 *
 * @remarks
 * The lock is a small file created with {@link AtomicFile.create}, so of any number of callers naming the same
 * path exactly one creates it, and it is never seen half written. It records the holder's process id and host
 * (from `owner`), the time it was taken (from `Clock`) and a random token. A lock that exists and is not stale
 * fails {@link AtomicFile.AtomicFileLockBusyError} at once, or after `timeout` when one is set; the effect does not
 * run.
 *
 * **A lock is stale**, and is taken over, when any of these holds:
 *
 * - it was taken, or last refreshed, longer ago than `staleAfter` (15 minutes by default);
 * - it is dated further ahead of now than `clockSkew` (60 seconds by default);
 * - `owner` is given, the lock records a process id on this host (or no host), and `owner.isAlive` answers
 *   `false` for it.
 *
 * These rules read the lock's record, whether this package wrote it or another tool wrote a `{ pid, at }` record
 * with no token. Another tool's `at` is taken as milliseconds, or as seconds when only that reading makes the lock
 * live. Its process id is probed on this host when it records no host, so a holder on another host or in another
 * container that shares the directory must record its `host`, or its lock is taken over while it runs. A lock file that holds no such record (empty, or not that JSON) is judged by its modification
 * time under the first two rules, and no process is probed for it. Without `owner` nothing is probed, so a dead
 * holder's lock is held until it ages out.
 *
 * **Takeover lets one taker win.** Takers first create a guard file, `<lock>.takeover`, exclusively, so one at a
 * time proceeds; a guard whose own holder is stale by the same rules is removed. Under the guard the lock is
 * read again and must still hold the very bytes that were judged stale. It is then renamed to a name only this
 * call knows, which the filesystem grants to one caller, and read once more: if those are not the judged bytes
 * (the stale lock was released and a new holder created its own in that instant) the file is linked back and
 * the call fails busy. Only then is the stale file removed and this call's lock created, exclusively again.
 *
 * What remains open is a window of a few calls inside that last step, while a live lock is renamed away and not yet
 * linked back. A third caller that creates the lock in it holds it alongside its rightful holder. The link back can
 * also be refused under `confineTo`, or fail: the call then fails {@link AtomicFile.AtomicFileLockError} (`"confine"`
 * or `"takeover"`), and the lock's name is free, so the next caller can take it while that holder still runs. The
 * holder is not told. In each of these cases its record is kept, as `<lock>.<token>.stale` beside the lock, and
 * nothing removes that file. Core `FileSystem` has no compare-and-swap to close the window.
 *
 * **A holder that may run longer than `staleAfter` refreshes the lock** with `refreshEvery`, which writes the
 * current time into it at that interval while the effect runs. Without it the lock's age is counted from when it
 * was taken.
 *
 * **The lock is released when the effect ends**, by success, by any failure or by interruption: a finalizer
 * removes the lock file if it still carries this call's token, so a lock that was taken over in the meantime
 * (this holder outlived `staleAfter`) is left to its new holder. A failed release is ignored. The wait for a
 * held lock is interruptible; each attempt to take it is not, so an interruption cannot leave a lock or a guard
 * behind. The effect's own `Scope`, if it needs one, is untouched.
 *
 * The lock is not reentrant, and it excludes only callers that take it. It is advisory: nothing stops a process
 * that does not call this from doing the same work. A holder is not told when its lock is taken over. Keep the
 * lock on a host-local filesystem: a process id is only probed on the host that recorded it, and hard links and
 * atomic renames are assumed.
 *
 * Only a regular file is a lock: a directory, a symbolic link (never followed) or any other entry at the lock
 * path fails {@link AtomicFile.AtomicFileLockConflictError} at once. Under `confineTo` the lock path is checked by a
 * confined write's rule before anything is created, again each time a held lock is looked at, and again before each
 * create, refresh, rename, link and remove. A directory above the lock that became a link since is refused: while the
 * lock is being taken that fails {@link AtomicFile.AtomicFileLockError} with `operation: "confine"`, and a refresh or a
 * release does nothing, so the effect's result stands and the lock file stays where its directory went, until it is
 * stale. A directory swapped in the few calls between a check and its operation is not caught.
 *
 * The `FileSystem` calls when the lock is free, in order: under `confineTo`, `realPath(root)` and the
 * confinement check; `lstat` of the lock, which finds nothing; {@link AtomicFile.create}'s calls for the lock;
 * the effect; then `lstat` and `open` of the lock to read its token, under `confineTo` the confinement check, and
 * `remove` of it. Each refresh under `refreshEvery` is, under `confineTo`, the confinement check, then `lstat` and
 * `open` of the lock. A lock that is held is judged from `lstat` and `open` of it
 * alone, after the confinement check under `confineTo`.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { nodeProcessLiveness } from "@effected/commands/node-sync";
 * import { Effect } from "effect";
 *
 * const settle = AtomicFile.withLock("/work/repo/.git/settle.lock", Effect.log("settling"), {
 *   owner: nodeProcessLiveness,
 * });
 * // provide FileSystem and Path at the edge, e.g. NodeServices.layer
 * ```
 *
 * @typeParam A - The effect's result.
 * @typeParam E - The effect's error, passed through unchanged.
 * @typeParam R - The effect's requirements.
 * @param lock - The lock file. Its directory must exist.
 * @param effect - The work to run while the lock is held.
 * @param options - The holder's identity, when a lock is stale, how often to refresh it, how long to wait, and the
 * root to stay inside.
 * @returns An `Effect` of the effect's result, or its error, or an {@link AtomicFile.WithLockError} when the lock
 * could not be taken.
 *
 * @public
 */
export const withLock = <A, E, R>(
	lock: string,
	effect: Effect.Effect<A, E, R>,
	options?: WithLockOptions,
): Effect.Effect<A, E | WithLockError, R | FileSystem.FileSystem | Path.Path> =>
	withLockWith(lock, effect, options).pipe(SpanSeal.seal, Effect.withSpan("effected.files.AtomicFile.withLock"));

/**
 * Read `target`, hand its text to `transform`, and replace the file with the text it returns, holding a lock so
 * cooperating writers never lose each other's edits.
 *
 * @remarks
 * A plain read, transform and `AtomicFile.write` loses an edit when two runs overlap: both read the same bytes, and
 * the second rename replaces the first writer's result. This takes an exclusive-create sibling lock first (see
 * {@link AtomicFile.LockOptions}), so of every writer that calls `update` on the same file one runs at a time, the
 * next one reading what the last one wrote. A lock still held after the wait fails
 * {@link AtomicFile.AtomicFileLockedError} before anything is read. Only a regular file at the lock path is a held
 * lock: a directory, a symbolic link (dangling or not, under `confineTo` or not), a FIFO or any other entry fails
 * {@link AtomicFile.AtomicFileLockConflictError} the first time the create finds the path taken, never after the wait.
 *
 * The lock records no holder: it is an empty file, with no process id, host or time in it. So a holder that
 * crashed, or was killed before its finalizer ran, leaves a lock no later update can tell from a live one, and
 * every later update waits out its timeout and fails {@link AtomicFile.AtomicFileLockedError} until someone removes the
 * file. Nothing breaks a stale lock; a caller that knows the holder is gone removes `AtomicFileLockedError.lock`.
 *
 * The text is read as `AtomicFile.readText` reads it, a leading byte order mark kept as `U+FEFF`, and written
 * through `AtomicFile.write`'s own temp file and rename, with its permission, link and confinement rules. The
 * transform's result is written even when it equals the text read.
 *
 * A writer that does not take the lock can still change the file while the transform runs. Immediately before the
 * rename, after the temp is written and synced, the bytes on disk are read again and compared with the bytes the
 * transform was given: different bytes, or a file created where none was read, fail
 * {@link AtomicFile.AtomicFileChangedError}; a file removed since the read fails
 * {@link AtomicFile.AtomicFileGoneError}. Either way the temp is removed and nothing is written. The comparison narrows
 * the window to the few calls between it and the rename; it cannot close it, since core `FileSystem` has no
 * compare-and-swap.
 *
 * The lock is removed by a finalizer when the update ends, by success, by any failure (the transform's own
 * included) or by interruption, whose wait for the lock is interruptible too. A lock this update did not create
 * is never removed. Under `confineTo` the lock is confined again before it is removed, and a refusal leaves it: when a
 * directory above it became a link meanwhile, this update's lock is where that directory went, and holds up every
 * later update there until someone removes it. A directory swapped in the few calls between that check and the
 * `remove` is not caught. The lock is not reentrant: a transform that updates the same file waits on its own lock and
 * fails {@link AtomicFile.AtomicFileLockedError}.
 *
 * A filesystem failure fails {@link AtomicFile.AtomicFileStepError}, naming the step (`"lock"`, `"read"` or `"write"`),
 * the step inside the read or the write as `innerOperation` (`"decode"`, `"rename"`, …), and keeping the
 * `PlatformError` as its `cause`; the transform's own error passes through unwrapped.
 *
 * The `FileSystem` calls, in order: under `confineTo`, `realPath(root)`; under `confineTo`, the confinement check of
 * the lock path, then `writeFile` of the lock with flag `wx`, and after an attempt that fails `AlreadyExists`,
 * `lstat` of the lock, all again on each retry while that finds a regular file or nothing; `AtomicFile.readText`'s calls;
 * the transform; `AtomicFile.write`'s calls, with `readFile` of the path the rename replaces just before the
 * write's last check and its `rename` (or before the write-through `writeFile` of a dangling link), and under
 * `syncDirectory` its `open` and `sync` of the directory; then, under `confineTo`, the confinement check of the lock
 * path, and `remove` of the lock.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect } from "effect";
 *
 * const addBundle = AtomicFile.update("/home/me/.config/okfit/config.json", (text) =>
 *   Effect.sync(() => {
 *     const config = JSON.parse(text);
 *     config.bundles = [...(config.bundles ?? []), "docs"];
 *     return `${JSON.stringify(config, null, 2)}\n`;
 *   }),
 * );
 * // provide FileSystem and Path at the edge, e.g. NodeServices.layer
 * ```
 *
 * @typeParam E - The transform's error, passed through unchanged.
 * @typeParam R - The transform's requirements.
 * @param target - The file to update. It must exist: an absent file fails {@link AtomicFile.AtomicFileGoneError}.
 * @param transform - Computes the new text from the current text. It runs while the lock is held.
 * @param options - The root to stay inside, the written file's permission bits, whether its directory is synced and
 * the lock to take. `mayCreate` is unset or `false` here.
 * @returns An `Effect` that completes once `target` holds the transform's text, or fails with the transform's
 * error or an {@link AtomicFile.UpdateError}.
 *
 * @public
 */
export function update<E, R>(
	target: string,
	transform: (text: string) => Effect.Effect<string, E, R>,
	options?: UpdateExistingOptions,
): Effect.Effect<void, E | UpdateError, R | FileSystem.FileSystem | Path.Path>;
/**
 * Read `target` if it exists, hand its text to `transform` as an `Option`, and write the text it returns,
 * creating the file when it was absent, holding the same lock as the form without `mayCreate`.
 *
 * @remarks
 * Everything the form without `mayCreate` does holds here, except an absent target: the transform receives
 * `Option.none()` and the update creates the file, as `AtomicFile.write` does (its parent must exist). A file
 * created by another writer while the transform runs fails {@link AtomicFile.AtomicFileChangedError}, and a file that
 * existed when read and was removed fails {@link AtomicFile.AtomicFileGoneError}, so a deletion is still never undone.
 *
 * @example
 * ```ts
 * import { AtomicFile } from "@effected/files";
 * import { Effect, Option } from "effect";
 *
 * const appendLine = AtomicFile.update(
 *   "/work/.gitignore",
 *   (text) => Effect.succeed(`${Option.getOrElse(text, () => "")}dist/\n`),
 *   { mayCreate: true },
 * );
 * // provide FileSystem and Path at the edge, e.g. NodeServices.layer
 * ```
 *
 * @typeParam E - The transform's error, passed through unchanged.
 * @typeParam R - The transform's requirements.
 * @param target - The file to update or create.
 * @param transform - Computes the new text from the current text, or from `Option.none()` when there is no file.
 * @param options - `mayCreate: true`, and the root to stay inside, the written file's permission bits, whether its
 * directory is synced and the lock to take.
 * @returns An `Effect` that completes once `target` holds the transform's text, or fails with the transform's
 * error or an {@link AtomicFile.UpdateError}.
 *
 * @public
 */
export function update<E, R>(
	target: string,
	transform: (text: Option.Option<string>) => Effect.Effect<string, E, R>,
	options: UpdateCreateOptions,
): Effect.Effect<void, E | UpdateError, R | FileSystem.FileSystem | Path.Path>;
export function update<E, R>(
	target: string,
	transform: (text: never) => Effect.Effect<string, E, R>,
	options?: UpdateOptions,
): Effect.Effect<void, E | UpdateError, R | FileSystem.FileSystem | Path.Path> {
	const mayCreate: unknown = options?.mayCreate;
	// The overloads tie the transform's input to mayCreate: an Option under true, the text itself otherwise. Without
	// mayCreate an absent file fails Gone before the transform runs, so getOrElse only ever unwraps a some.
	const call = transform as (text: string | Option.Option<string>) => Effect.Effect<string, E, R>;
	return updateWith(
		target,
		mayCreate === true,
		(text) => (mayCreate === true ? call(text) : call(Option.getOrElse(text, () => ""))),
		options,
	).pipe(SpanSeal.seal, Effect.withSpan("effected.files.AtomicFile.update"));
}
