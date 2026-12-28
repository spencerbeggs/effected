// `AtomicFile.write`'s options, and the error it fails with.

import type * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "./AtomicFileConfinement.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { withCause } from "./internal/atomicFile/withCause.js";

/**
 * Options for {@link AtomicFile.write}.
 *
 * @public
 */
export interface AtomicFileOptions {
	/**
	 * What a symbolic link at `target` itself means. Defaults to `"follow"`.
	 *
	 * @remarks
	 * - `"follow"` writes to the file behind the link and keeps the link, which
	 *   is right for a dotfile-style target a user links in on purpose. A link
	 *   `realPath` cannot follow (a dangling one) is written through directly,
	 *   without atomicity, creating the file wherever the link points.
	 * - `"replace"` treats the link as the entry to replace: the temp file is
	 *   created in the link's own directory and the rename replaces the link
	 *   with a regular file, so the file it pointed to is never read, checked
	 *   or written, and a dangling link creates nothing at its destination. The
	 *   link's destination contributes no permission bits. Use it when a tool
	 *   may run in a checkout nobody has reviewed, where a committed symlink
	 *   could point a write outside the workspace.
	 *
	 * Either way only the last path component is governed: a symlinked parent
	 * directory is traversed as with any path. Pass `confineTo` when the parents
	 * are not trusted either; {@link AtomicFile.checkConfined} answers the same
	 * question ahead of the write.
	 *
	 * Any other value is a defect.
	 */
	readonly links?: "follow" | "replace";
	/**
	 * A directory the write must stay inside. Unset, the write is not confined.
	 *
	 * @remarks
	 * The root is trusted: it is resolved once with `realPath`, so a root that is
	 * itself a link (or sits under one) is fine. The target, resolved against
	 * the working directory, must lie strictly below the root as given or below
	 * its real path, and the root itself is refused. Then every directory from
	 * the root down to the target's directory must be a real directory, not a
	 * symbolic link, and the target must not be a link either: under a confined
	 * write a link at the target is refused unless `links` is `"replace"`, in
	 * which case the link entry is replaced as {@link AtomicFileOptions.links}
	 * describes. Passing `links: "follow"` with `confineTo` is a defect, since
	 * following the link is what confinement refuses.
	 *
	 * The temp file is written in the target's real directory. The same checks
	 * run again immediately before the temp is opened, before the `chmod` that
	 * leaves the final mode (itself a path call), and once more immediately
	 * before the rename: every directory below the root is still not a link, the
	 * directory's `realPath` still equals the planned real path (so it is still
	 * inside the root's real path), and the target has not become a link. Any
	 * refusal fails {@link AtomicFileWriteError} with `operation: "confine"`,
	 * its `cause` a `PlatformError` whose reason is a `SystemError` tagged
	 * `PermissionDenied`, with `module: "AtomicFile"` and `method: "write"`, so
	 * a confinement refusal is told apart from the filesystem's own by its
	 * `module`. To test the rule
	 * without writing, use {@link AtomicFile.checkConfined}, which runs the same
	 * check and reports a refusal as data with the same `description`.
	 *
	 * What it closes: a link at the target or at any parent below the root that
	 * exists when the write starts, or is swapped in before the last check ahead
	 * of the temp's `open`; and a rename through a link swapped in while the temp
	 * is written. What it does not close: core `FileSystem` names files by path,
	 * with no directory handle (`openat`/`renameat`), so each path call resolves
	 * its parents afresh. A parent swapped for a link in the instant between the
	 * check and the temp's `open` makes the open create the temp at the link's
	 * destination, outside the root. Before anything is written to it the open
	 * temp is asked where it is ({@link OpenFile.truePath}), the check runs again,
	 * and the temp must be the entry at its own path, by device and inode number.
	 * What is left depends on the platform:
	 *
	 * - **On Linux, where `/proc` is mounted, nothing.** A temp opened outside the
	 *   root is refused while it is still empty.
	 * - **On macOS and Windows, in a Linux container without `/proc`, and on a
	 *   file system whose files carry no descriptor**, a parent that is a link for
	 *   the `open`, a directory again for the check and the same link again for the
	 *   look at the temp's path passes, and the content goes to the link's
	 *   destination.
	 *
	 * On a file system that gives no inode numbers the temp cannot be compared,
	 * and every confined write is refused with the reason `"changed"`.
	 *
	 * A swap in the instant between the last check and the `rename` still sends
	 * the rename through the new link, on every platform. It moves nothing there
	 * unless an entry with the temp's random name is there too, which is so when
	 * the whole directory was moved out of the root and linked back. Each window
	 * is a few system calls wide, instead of the whole write.
	 *
	 * After a refusal the temp is removed by the same path it was created by.
	 * When a parent was swapped before the `open`, that path still reaches the
	 * temp at the link's destination, so the content does not stay outside the
	 * root. When a parent was moved after the `open`, the path now leads through
	 * the link instead, the removal finds nothing there (the name is random and
	 * was created exclusively), and a `.effected-*.tmp` file remains in the
	 * directory that was moved, still inside the root. A link swapped back before
	 * the removal leaves the temp outside in the same way, still empty when it was
	 * refused before the write. A hard link at the target is not a symbolic link
	 * and is replaced as usual. The root itself is not re-resolved: a link swapped
	 * in above the root is caught only because the directory's `realPath` stops
	 * matching.
	 */
	readonly confineTo?: string;
	/**
	 * The written file's permission bits, such as `0o600`, whether the file is new or exists already. Unset, an
	 * existing file keeps its bits and a new one gets the platform's default.
	 *
	 * @remarks
	 * The bits are given to the temp's `open` and set again with `chmod` before the first byte is written, so the
	 * content is never in a file with looser bits, and a failure to set them there leaves the target untouched. They
	 * are set once more after the write, because writing to a file can clear its setuid and setgid bits. A target the
	 * caller may not write is refused whatever the mode. The bits are POSIX's: Windows keeps only whether the file is
	 * read-only.
	 *
	 * Under `links: "follow"`, a link `realPath` cannot follow is written through directly. The file it leads to is
	 * opened, given the bits and then emptied, so a failure to set them there keeps its content. A failure after that,
	 * the second time the bits are set included, can leave it empty or with new content. A file that exists must be
	 * readable as well as writable. When it existed with looser bits, a process that already had it open can read the
	 * new content; `links: "replace"` never writes into an existing file.
	 *
	 * A value that is not an integer from `0` to `0o7777` is a defect.
	 */
	readonly mode?: number;
	/**
	 * `true` also syncs the target's directory after the rename, so the new content survives a power loss once the
	 * write has succeeded. Unset, the file's content is synced but the rename is not, and a power loss can bring the
	 * old file back.
	 *
	 * @remarks
	 * The directory is opened for reading and synced, so it must be readable as well as writable. This happens after the
	 * rename: a failure is an {@link AtomicFileWriteError} with `operation: "sync"` and `replaced: true`, and the target
	 * already holds the new content. Windows cannot sync a directory opened for reading, so the option fails that way
	 * there.
	 *
	 * Only the directory that holds the file is synced, not the ones above it: a directory created just before the write
	 * can itself be lost. Under `links: "follow"`, a link `realPath` cannot follow is written through directly, and that
	 * write syncs nothing, with or without this option. `links: "replace"` has no such case.
	 */
	readonly syncDirectory?: boolean;
}

/**
 * The step of {@link AtomicFile.write} a failure happened in, as {@link AtomicFileWriteError} names it.
 *
 * @remarks
 * - `"confine"`: under `confineTo`, the root's `realPath` and every run of the confinement check (before the write,
 *   before the temp's `open`, before the `chmod`, before the `rename`), a refusal included. A refusal's `cause` is a
 *   `PermissionDenied` with `module: "AtomicFile"`; an absent directory below the root is a `NotFound` here.
 * - `"resolve"`: under the default `links: "follow"`, the `realPath` (and `readLink`) of the target that finds the
 *   file the rename replaces.
 * - `"stat"`: the `stat` (or `lstat`) that reads the existing file's permission bits.
 * - `"access"`: the writability check of an existing target; a file the caller may not write is `PermissionDenied`
 *   here.
 * - `"open"`: the exclusive create of the temp file beside the target. Unconfined, an absent parent directory is a
 *   `NotFound` here, a directory the caller may not write is `PermissionDenied`, and a taken temp name is
 *   `AlreadyExists`.
 * - `"write"`, `"sync"`: writing the bytes to the temp, and syncing it. Under {@link AtomicFileOptions.syncDirectory},
 *   `"sync"` is also the sync of the target's directory after the rename, and the error then has `replaced: true`.
 * - `"chmod"`: setting {@link AtomicFileOptions.mode}, or the existing file's permission bits, on the temp.
 * - `"rename"`: the rename of the temp over the target; a temp or directory removed or moved since the `open` fails
 *   here.
 * - `"write-through"`: under `links: "follow"`, the direct, non-atomic write through a link `realPath` cannot
 *   follow, setting {@link AtomicFileOptions.mode} on the file it leads to included.
 *
 * @public
 */
export type AtomicFileWriteStep =
	"confine" | "resolve" | "stat" | "access" | "open" | "write" | "sync" | "chmod" | "rename" | "write-through";

/**
 * {@link AtomicFile.write} failed: `operation` names the step, `path` the target as passed, and `cause` is the
 * `PlatformError` the step failed with, unchanged.
 *
 * @remarks
 * A bare `PlatformError` told a missing parent directory, a permission refusal and a lost rename race apart only by
 * its reason text. The step does that: unconfined, a missing parent is `operation: "open"` with a `NotFound` cause
 * (under `confineTo`, `"confine"` with `NotFound`), a target the caller may not write is `"access"` with
 * `PermissionDenied`, a confinement refusal is `"confine"` with a `PermissionDenied` cause whose `module` is
 * `"AtomicFile"`, and a temp removed or a directory moved before the rename is `"rename"`. The `cause` keeps every
 * field of the original, so `cause.reason._tag`, `module`, `method`, `pathOrDescriptor` (the path the failed call
 * named, the temp's for `"open"` through `"rename"`) and `description` still narrow and read as before.
 *
 * The target was not changed, with two exceptions: `"write-through"` writes in place and can leave it partly written,
 * and an error with `replaced: true` came after the rename, so the target holds the new content.
 *
 * @public
 */
export class AtomicFileWriteError extends Schema.TaggedError<AtomicFileWriteError>()("AtomicFileWriteError", {
	/** The step that failed. */
	operation: Schema.Literals([
		"confine",
		"resolve",
		"stat",
		"access",
		"open",
		"write",
		"sync",
		"chmod",
		"rename",
		"write-through",
	]),
	/**
	 * `true` when the target already holds the new content and only {@link AtomicFileOptions.syncDirectory}'s sync of
	 * its directory failed, so the write may not survive a power loss. Absent for every other failure.
	 */
	replaced: Schema.optionalKey(Schema.Literal(true)),
	/** The file being written, as passed. */
	path: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
}) {
	override get message(): string {
		const file = JSON.stringify(this.path);
		return withCause(
			this.replaced === true
				? `${file} was replaced, but syncing its directory failed`
				: `atomic file write failed at ${this.operation} for ${file}`,
			this.cause,
		);
	}

	/**
	 * Whether this failure is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * `true` only with `operation: "confine"`, and not for every such failure: that step also covers the calls the
	 * check makes, so a root that does not exist is `"confine"` with a `NotFound` cause and answers `false`. The
	 * answer is {@link AtomicFile.isConfinementRefusal} of `cause`.
	 */
	get isConfinementRefusal(): boolean {
		return refused(this.cause);
	}

	/**
	 * Which confinement rule refused, or `None` when this failure is not a refusal.
	 *
	 * @remarks
	 * The answer is {@link AtomicFile.refusalReason} of `cause`.
	 */
	get refusalReason(): Option.Option<AtomicFileConfinementReason> {
		return reasonOf(this.cause);
	}

	/**
	 * Where the link behind the refusal leads, or `None` when this failure is not a refusal or no link caused it.
	 *
	 * @remarks
	 * The answer is {@link AtomicFile.linkLeads} of `cause`; {@link AtomicFileLinkLeads} says which refusals carry it.
	 */
	get linkLeads(): Option.Option<AtomicFileLinkLeads> {
		return linkLeadsOf(this.cause);
	}
}
