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

import {
	Clock,
	Duration,
	Effect,
	Fiber,
	FileSystem,
	Option,
	Path,
	PlatformError,
	Predicate,
	Random,
	Result,
	Schedule,
	Schema,
	Scope,
} from "effect";
import { causeMessage } from "./internal/causeMessage.js";
import { truePathOf } from "./internal/openFile.js";
import { syncEntry } from "./internal/syncEntry.js";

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
 * Options for {@link AtomicFile.checkConfined}: the confinement half of
 * {@link AtomicFileOptions}.
 *
 * @public
 */
export interface AtomicFileConfineOptions {
	/** The root the write must stay inside, as {@link AtomicFileOptions.confineTo}. */
	readonly confineTo: string;
	/**
	 * `"replace"` accepts a link at the target, which the write would replace,
	 * as {@link AtomicFileOptions.links}. Unset, a link at the target is
	 * refused. `"follow"` is a defect, as it is on a confined write.
	 */
	readonly links?: "replace";
	/**
	 * `true` accepts a target whose directory does not exist yet, judged by the
	 * directories that do. Unset, a missing directory below the root fails
	 * `NotFound`, as it does on the write.
	 *
	 * @remarks
	 * The directories are walked from the root down by the same rule until one
	 * is missing; everything below it is missing too, so no link can be there.
	 * An existing directory that is a link, dangling or not, is refused as
	 * always, and the nearest existing one must resolve to its place under the
	 * root's real path. The answer is then `Confined` with `wouldResolve`. The
	 * root itself must exist.
	 *
	 * It asks about the place, not about the write: `AtomicFile.write` still
	 * fails until {@link AtomicFile.makeParents} has created the directories,
	 * which checks each again as it goes.
	 */
	readonly missingParents?: boolean;
}

/**
 * Options for {@link AtomicFile.makeParents}.
 *
 * @public
 */
export interface AtomicFileParentsOptions {
	/** The root the directories must stay inside, as {@link AtomicFileOptions.confineTo}. */
	readonly confineTo: string;
}

/**
 * Why a confined write is refused, as {@link AtomicFile.checkConfined} reports it.
 *
 * @remarks
 * - `"outside"`: the target is not strictly below the root, or is the root.
 * - `"linked-directory"`: a directory between the root and the target is a
 *   symbolic link, even one that stays inside the root.
 * - `"resolved-elsewhere"`: the target's directory resolves somewhere other
 *   than the path built from the root's real path.
 * - `"linked-target"`: the target is a symbolic link and `links` is not
 *   `"replace"`.
 *
 * @public
 */
export type AtomicFileRefusalReason = "outside" | "linked-directory" | "resolved-elsewhere" | "linked-target";

/**
 * Why a confined read is refused, as {@link AtomicFile.checkReadable} reports
 * it: every {@link AtomicFileRefusalReason}, which the default read rule
 * shares with the write, and one of its own.
 *
 * @remarks
 * - `"resolves-outside"`: under `links: "resolve"`, the target's real path is
 *   not strictly below the root's real path, or is the root's real path; or
 *   the target does not exist and where it would land (see
 *   {@link AtomicFileConfinement}'s `wouldResolve`) is not.
 *
 * Under `links: "resolve"` this is the only reason; without it the four
 * write reasons apply, `"linked-target"` for any link at the target.
 *
 * @public
 */
export type AtomicFileReadRefusalReason = AtomicFileRefusalReason | "resolves-outside";

/**
 * Which confinement rule an operation failed on: what the `refusalReason` of
 * a step error and {@link AtomicFile.refusalReason} answer.
 *
 * @remarks
 * Every {@link AtomicFileReadRefusalReason}, with the meaning it has there,
 * and two that only a running operation meets, so neither
 * {@link AtomicFile.checkConfined} nor {@link AtomicFile.checkReadable}
 * reports them:
 *
 * - `"opened-outside"`: the platform says the file that was opened is outside
 *   the root, whatever the checks by path say. Only Linux with `/proc`
 *   mounted answers that.
 * - `"changed"`: something moved during the operation. The file that was opened
 *   is not the one at its path, by device and inode number, or nothing is at
 *   the path any more; or, under `links: "resolve"`, the target resolved to one
 *   path for the read and to another after it. A confined read answers a file
 *   that another program replaced or removed during it with one more attempt,
 *   so this says it happened twice in a row; a target that resolves elsewhere
 *   is refused at once. The new path may be inside the root, so this is not
 *   proof of an escape, and running the operation again can succeed. It is
 *   also the answer when the two files cannot be compared, because the file
 *   system gives no inode number: the `description` says so, and then every
 *   attempt is refused.
 *
 * @public
 */
export type AtomicFileConfinementReason = AtomicFileReadRefusalReason | "opened-outside" | "changed";

/**
 * Where the link behind a confinement refusal leads, judged against the
 * root's real path: what the `linkLeads` of a step error,
 * {@link AtomicFile.linkLeads} and the `Refused` answer's `linkLeads` say.
 *
 * @remarks
 * `"inside"` when the target's whole real path, every link on the way
 * followed, lies strictly below the root's real path; `"outside"` otherwise,
 * the root itself included. A target that does not resolve is judged where it
 * would land, by the walk behind `wouldResolve`: a missing file under a
 * directory link that stays inside is `"inside"`. A dangling link anywhere on
 * the way is `"outside"`, wherever its text points, and so is a target whose
 * landing cannot be found (a link cycle): nothing proves where a later write
 * through it would land.
 *
 * Which refusals carry it, by {@link AtomicFileConfinementReason}:
 *
 * - `"linked-target"`, `"linked-directory"`, `"resolved-elsewhere"`: always,
 *   by the rule above.
 * - `"resolves-outside"`: `"outside"` when the target as passed lies inside
 *   the root, so only a link can have taken it out; absent for a target that
 *   is outside the root as passed, which no link took there.
 * - `"changed"`: what stands at the path now, from the second look the
 *   operation already made. Absent when the target now resolves to its own path
 *   under the root's real path, so no link is in the way, or when nothing is
 *   there; otherwise where the link now there leads.
 * - `"opened-outside"`: always `"outside"`, the file the platform says was
 *   opened.
 * - `"outside"`: never; no link is involved.
 *
 * @public
 */
export type AtomicFileLinkLeads = "inside" | "outside";

/**
 * The answer of {@link AtomicFile.checkConfined} and
 * {@link AtomicFile.checkReadable}: the write or read would act on `path`, or
 * it would be refused. `checkReadable` under `links: "resolve"` has a third
 * answer for an absent target, {@link AtomicFileAbsent}.
 *
 * @typeParam Reason - The refusal reasons the answering check can report:
 * {@link AtomicFileRefusalReason} for `checkConfined`,
 * {@link AtomicFileReadRefusalReason} for `checkReadable`.
 *
 * @public
 */
export type AtomicFileConfinement<Reason extends string = AtomicFileRefusalReason> =
	| {
			/** The write or read would be allowed. */
			readonly _tag: "Confined";
			/**
			 * The real path the write would replace, or the read would read: the
			 * target below the root's real path, or under `links: "resolve"` the
			 * target's own real path.
			 */
			readonly path: string;
			/**
			 * The root's real path: `confineTo` after `realPath`, as on the `Refused`
			 * answer, so a caller can take `path` relative to it without resolving
			 * the root again.
			 */
			readonly root: string;
			/**
			 * Present when nothing exists at the target yet: where the write would
			 * create it, or the read would find it once it exists. It equals `path`,
			 * which the check built from real directories it verified, so it is the
			 * absence signal rather than a second location.
			 *
			 * @remarks
			 * Absent when an entry exists at the target, a link included: under
			 * `links: "replace"` a link is the entry the write replaces at `path`.
			 * Never present under `links: "resolve"`, whose absent target is the
			 * {@link AtomicFileAbsent} answer instead.
			 */
			readonly wouldResolve?: string;
	  }
	| {
			/** The write or read would be refused. */
			readonly _tag: "Refused";
			/** The rule that refused it. */
			readonly reason: Reason;
			/**
			 * A readable sentence, exactly the `description` of the `PlatformError` the
			 * write or read fails with.
			 */
			readonly description: string;
			/**
			 * The entry that refused it: the target as passed (`"outside"`,
			 * `"linked-target"`, `"resolves-outside"`), or the linked or misplaced
			 * directory.
			 *
			 * @remarks
			 * A refusing directory is reported under the root's real path, not under
			 * the path the caller passed: with a root under a symlinked temp
			 * directory (macOS `/var` is a link to `/private/var`) a caller passing
			 * `/var/...` reads back `/private/var/...`. To take the rest of the
			 * target relative to it, take the target relative to `root`, not to the
			 * caller's own input.
			 */
			readonly path: string;
			/**
			 * The root's real path: `confineTo` after `realPath`, the path every
			 * inside-the-root judgement is made against, so a caller can compare
			 * `target` or `resolved` with it without resolving the root again.
			 */
			readonly root: string;
			/**
			 * Where the refusing entry leads: its `realPath`, when `reason` is
			 * `"linked-directory"`, `"linked-target"`, `"resolved-elsewhere"` or
			 * `"resolves-outside"` and the entry resolves; for a
			 * `"resolves-outside"` absent target, where it would land.
			 *
			 * @remarks
			 * Absent for `"outside"`, and absent when `realPath` fails on the entry
			 * (a dangling link, say): that failure is not reported, since the
			 * refusal stands either way. For `"resolved-elsewhere"` and
			 * `"resolves-outside"` it is the real path the check already found, so it
			 * is always present there.
			 *
			 * Compare it against `root` to word the refusal: a link whose target
			 * stays inside the root ("c/alias.md is a link to a/one.md") reads
			 * differently from one that leaves it.
			 *
			 * For `"linked-directory"` it is the real path of the first linked
			 * directory from the root down, and only of that directory. The entries
			 * below it may be links too, so never append the rest of the target to
			 * it lexically: a link to a directory inside the root can hold a link
			 * that leaves it. Use `resolved` to learn where the file really is.
			 * Like the whole answer it is a snapshot, read once after the verdict;
			 * the link can change before anyone acts on it.
			 */
			readonly target?: string;
			/**
			 * The real path of the whole target, when it resolves: where the file
			 * really is, every link on the way followed, so a caller needs no
			 * `realPath` of its own.
			 *
			 * @remarks
			 * Absent when `realPath` of the target fails (an absent file, or a
			 * dangling link anywhere on the way); that failure is not reported,
			 * since the refusal stands either way; `wouldResolve` then says where
			 * the target would land. A snapshot, read once after the verdict, like
			 * `target`.
			 */
			readonly resolved?: string;
			/**
			 * Where the target would land, when it does not resolve: the real path
			 * of its nearest existing ancestor joined with the missing segments
			 * below it, a dangling link on the way followed by its link text.
			 *
			 * @remarks
			 * Present exactly when `resolved` is absent and that walk succeeds, so a
			 * caller can tell a missing file whose directories really are inside
			 * `root` from one behind a dangling link or under a directory that links
			 * out: compare it with `root`, as it would `resolved`. A dangling link at
			 * the target, or on the way, lands where its text leads, not at the
			 * link's own name. Absent when the walk fails (a link cycle, a file where
			 * a directory is expected); that failure is not reported, since the
			 * refusal stands either way.
			 *
			 * A snapshot like `resolved`, and never a promise: a write still refuses
			 * or follows by its own rule, and a directory created or relinked after
			 * this answer moves where the target lands.
			 */
			readonly wouldResolve?: string;
			/**
			 * The first dangling symbolic link the walk behind `wouldResolve`
			 * followed, at the target or at any directory above it: the link's own
			 * path, never its text.
			 *
			 * @remarks
			 * Present exactly when `wouldResolve` is present and its walk followed a
			 * link `realPath` could not resolve, wherever that link points. A link
			 * that resolves (a directory link to a real directory) is never named.
			 * The path is the link's entry under the real directories above it: its
			 * nearest resolving ancestor's real path joined with its name, so under
			 * the root's real path for a link inside the root. A chain of dangling
			 * links names its first link only.
			 */
			readonly danglingLink?: string;
			/**
			 * Where the link behind the refusal leads, by {@link AtomicFileLinkLeads}'
			 * rule, which says for which `reason` it is present.
			 *
			 * @remarks
			 * The check derives it from `resolved`, `wouldResolve` and `danglingLink`,
			 * so it costs no filesystem call of its own. It equals the `linkLeads` a
			 * running operation's refusal carries for the same path, unless the path
			 * changed between the two.
			 */
			readonly linkLeads?: AtomicFileLinkLeads;
	  };

/**
 * The answer of {@link AtomicFile.checkReadable} under `links: "resolve"`
 * for a target that does not exist and would resolve inside the root.
 *
 * @remarks
 * Every existing ancestor of the target resolves strictly inside the root's
 * real path, and so does any dangling link on the way, followed by its link
 * text. A target that would land outside is the `"resolves-outside"`
 * refusal instead, carrying the same `wouldResolve` and `danglingLink`. `readText` of an absent
 * target still fails `NotFound`: only the check answers `Absent`.
 *
 * Like every answer it is a snapshot: a link swapped in, or the file
 * created, after it changes what the read finds.
 *
 * @public
 */
export interface AtomicFileAbsent {
	/** Nothing exists at the target, and it would resolve inside the root. */
	readonly _tag: "Absent";
	/**
	 * Where the target would resolve once it exists: the real path of its
	 * nearest existing ancestor joined with the missing segments below it, a
	 * dangling link on the way followed by its link text. Always strictly
	 * inside `root`.
	 */
	readonly wouldResolve: string;
	/** The root's real path, as on the `Refused` answer. */
	readonly root: string;
	/**
	 * Present when the walk to `wouldResolve` followed a dangling symbolic
	 * link, at the target or at any directory above it: the first such link's
	 * own path (its nearest resolving ancestor's real path joined with its
	 * name), never its text.
	 *
	 * @remarks
	 * A caller that treats any dangling link as an escape, since nothing
	 * proves where a later write through it would land, reads this field
	 * instead of asking {@link AtomicFile.checkConfined} again. Absent when no
	 * link is in the way, including a missing file under a directory link
	 * that resolves. As on the `Refused` answer, a chain names its first link
	 * only.
	 */
	readonly danglingLink?: string;
}

/**
 * Options for {@link AtomicFile.readText}.
 *
 * @public
 */
export interface AtomicFileReadOptions {
	/**
	 * A root the read must stay inside, by {@link AtomicFileOptions.confineTo}'s
	 * rule unless `links` is `"resolve"`. Under that rule a symbolic link at the
	 * target or below the root is always refused: a read has no link to replace.
	 * Unset, the read is not confined.
	 */
	readonly confineTo?: string;
	/**
	 * How links under `confineTo` are judged. Unset, every link below the root
	 * is refused, as on a confined write.
	 *
	 * @remarks
	 * `"resolve"` judges the read by real paths instead: the root and the target
	 * are each resolved with `realPath`, and the target's real path must lie
	 * strictly below the root's (the root itself is refused). Links are followed,
	 * so a link that stays inside the root reads and one that leads out of it is
	 * refused. Use it for a tool that reads through in-bundle links on purpose.
	 * A target that does not resolve is judged where it would land: inside the
	 * root it fails `NotFound`, outside it (a dangling link out, a missing file
	 * under a directory that links out) it is refused.
	 *
	 * After the read the target is resolved again and must still resolve to the
	 * same real path, and the file there must be the one that was read, so
	 * content read through a link swapped in between the two is refused, never
	 * returned. {@link AtomicFile.readText} says which race that leaves open, on
	 * every platform but Linux.
	 *
	 * Only valid with `confineTo`. Any other value, or `"resolve"` without
	 * `confineTo`, is a defect. The write has no such mode: a confined write
	 * always refuses links.
	 */
	readonly links?: "resolve";
}

/**
 * Options for {@link AtomicFile.checkReadable}: {@link AtomicFileReadOptions}
 * with the root required.
 *
 * @public
 */
export interface AtomicFileReadableOptions {
	/** The root the read must stay inside, as {@link AtomicFileReadOptions.confineTo}. */
	readonly confineTo: string;
	/**
	 * `"resolve"` judges by real paths, as {@link AtomicFileReadOptions.links}.
	 * Unset, every link below the root is refused. Any other value is a defect.
	 */
	readonly links?: "resolve";
}

/**
 * The answer of {@link AtomicFile.readText}: a file's text exactly as on disk.
 *
 * @public
 */
export interface AtomicFileText {
	/**
	 * The file decoded as UTF-8, a leading byte order mark kept as `U+FEFF`, so
	 * `AtomicFile.write(target, text)` writes the same bytes back.
	 */
	readonly text: string;
	/** Whether the file starts with a UTF-8 byte order mark: `text` then starts with `U+FEFF`. */
	readonly bom: boolean;
}

/**
 * Options for the lock {@link AtomicFile.(update:1)} holds while it reads, transforms and writes.
 *
 * @public
 */
export interface AtomicFileLockOptions {
	/**
	 * The lock file. Defaults to the target's path with `.lock` appended, a sibling in the target's own directory.
	 *
	 * @remarks
	 * The lock is an empty file created with the exclusive `wx` flag, so of any number of cooperating writers exactly
	 * one creates it; it is removed when the update ends. Every writer of the same file must name the same lock, so
	 * change it only to match a lock another tool already takes. Under `confineTo` it must lie inside the root, by
	 * {@link AtomicFileOptions.confineTo}'s rule.
	 *
	 * The default is named from the target as passed, not from its real path: two writers that reach one file
	 * through different paths (a symbolic link and its destination) take different locks unless both name this
	 * path. Unlike the write's temp name it contains the target's basename, so a basename within five bytes of the
	 * filesystem's name limit fails the lock's `writeFile` with the filesystem's own error; name a shorter lock for such a file.
	 */
	readonly path?: string;
	/**
	 * The longest the update waits for a lock another writer holds. Defaults to five seconds.
	 *
	 * @remarks
	 * It bounds `retry` by elapsed time (`Schedule.upTo`), so the wait ends even under an unbounded schedule. The
	 * bound is read on the schedule's next step, so the wait can run one retry interval past it.
	 */
	readonly timeout?: Duration.Input;
	/**
	 * When to try again for a held lock. Defaults to every 25 milliseconds (`Schedule.spaced`).
	 *
	 * @remarks
	 * Only a lock that exists (`AlreadyExists`) is retried; any other failure to create it fails at once. The wait
	 * reads `Clock`, so a test drives it with `TestClock`.
	 */
	readonly retry?: Schedule.Schedule<unknown>;
}

/**
 * Options for {@link AtomicFile.(update:1)}.
 *
 * @public
 */
export interface AtomicFileUpdateOptions {
	/**
	 * A root the read, the write and the lock must stay inside, as {@link AtomicFileOptions.confineTo}. Unset, nothing
	 * is confined.
	 *
	 * @remarks
	 * The read runs as `AtomicFile.readText(target, { confineTo })` and the write as
	 * `AtomicFile.write(target, text, { confineTo })`, so a link at the target or below the root is refused. The lock
	 * path is checked with `AtomicFile.checkConfined` before it is created. The read tries once more when the file is
	 * replaced during it; the write never does. Every refusal is the same
	 * `PermissionDenied` `PlatformError` those entry points carry, here as {@link AtomicFileStepError}'s `cause`.
	 */
	readonly confineTo?: string;
	/**
	 * Whether a target that does not exist may be created. Defaults to `false`.
	 *
	 * @remarks
	 * Unset or `false`, an absent target fails {@link AtomicFileGoneError} before the transform runs, so a file a
	 * user deleted is never recreated from nothing, and the transform receives the text as a `string`. `true` hands
	 * the transform `Option.none()` for an absent target and `Option.some(text)` for an existing one, and writes
	 * whatever it returns.
	 */
	readonly mayCreate?: boolean;
	/**
	 * The written file's permission bits, such as `0o600`, as {@link AtomicFileOptions.mode}. Unset, an existing file
	 * keeps its bits and a new one gets the platform's default.
	 *
	 * @remarks
	 * They are the written file's alone: the file is read whatever its bits are, and the lock file, which is empty, is
	 * created with the platform's default.
	 */
	readonly mode?: number;
	/**
	 * `true` also syncs the target's directory after the rename, as {@link AtomicFileOptions.syncDirectory}: the same
	 * limits, and the same exception for a link that is written through directly.
	 *
	 * @remarks
	 * A failure is an {@link AtomicFileStepError} with `operation: "write"`, `innerOperation: "sync"` and
	 * `replaced: true`: the target already holds the transform's text. The directory is synced while the lock is held.
	 */
	readonly syncDirectory?: boolean;
	/** The lock file and how long to wait for it. */
	readonly lock?: AtomicFileLockOptions;
}

/**
 * Options for the form of {@link AtomicFile.(update:1)} that updates an existing file: `mayCreate` unset or `false`,
 * so the transform receives the text as a `string`.
 *
 * @remarks
 * Name this type for options built apart from the call; the overload it selects is the one whose transform takes a
 * `string`. Every field is {@link AtomicFileUpdateOptions}'.
 *
 * @public
 */
export interface AtomicFileUpdateExistingOptions extends AtomicFileUpdateOptions {
	/** Unset or `false`: an absent target fails {@link AtomicFileGoneError} before the transform runs. */
	readonly mayCreate?: false;
}

/**
 * Options for the form of {@link AtomicFile.(update:2)} that may create the file: `mayCreate: true`, so the transform
 * receives the text as an `Option`.
 *
 * @remarks
 * Name this type for options built apart from the call; the overload it selects is the one whose transform takes an
 * `Option<string>`. Every other field is {@link AtomicFileUpdateOptions}'.
 *
 * @public
 */
export interface AtomicFileUpdateCreateOptions extends AtomicFileUpdateOptions {
	/** `true`: an absent target reaches the transform as `Option.none()` and is created. */
	readonly mayCreate: true;
}

/**
 * Whether `cause` is a confinement refusal: the `PermissionDenied` this package raises itself (`module: "AtomicFile"`)
 * and nothing the filesystem raised. `refuse` is the only place one is built.
 */
const refused = (cause: PlatformError.PlatformError): boolean =>
	cause.reason._tag === "PermissionDenied" && cause.reason.module === "AtomicFile";

const CONFINEMENT_REASONS: Readonly<Record<AtomicFileConfinementReason, true>> = {
	outside: true,
	"linked-directory": true,
	"resolved-elsewhere": true,
	"linked-target": true,
	"resolves-outside": true,
	"opened-outside": true,
	changed: true,
};

/** What a refusal carries as its `cause`, where `refuse` put it; `undefined` for anything else. */
const carriedBy = (error: PlatformError.PlatformError): unknown => (refused(error) ? error.reason.cause : undefined);

/** The rule a refusal carries. */
const reasonOf = (error: PlatformError.PlatformError): Option.Option<AtomicFileConfinementReason> => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "refusal") &&
		typeof carried.refusal === "string" &&
		Object.hasOwn(CONFINEMENT_REASONS, carried.refusal)
		? Option.some(carried.refusal as AtomicFileConfinementReason)
		: Option.none();
};

/** Where the link behind a refusal leads, carried beside the rule. */
const linkLeadsOf = (error: PlatformError.PlatformError): Option.Option<AtomicFileLinkLeads> => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "linkLeads") &&
		(carried.linkLeads === "inside" || carried.linkLeads === "outside")
		? Option.some(carried.linkLeads)
		: Option.none();
};

/** The dangling link a refusal names, as a read error's optional field: `{}` when it names none, or is no refusal. */
const danglingLinkOf = (error: PlatformError.PlatformError): { readonly danglingLink?: string } => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "danglingLink") && typeof carried.danglingLink === "string"
		? { danglingLink: carried.danglingLink }
		: {};
};

/** A step error's message: its summary, then the cause's text when it has any. */
const withCause = (head: string, cause: unknown): string => {
	const detail = causeMessage(cause);
	return detail === undefined ? head : `${head}: ${detail}`;
};

/**
 * {@link AtomicFile.(update:1)} could not take its lock: another writer held it for the whole wait.
 *
 * @remarks
 * Nothing was read, transformed or written. The lock records no holder, so a process that died while holding it
 * leaves a file no writer can tell from a live holder's, and no writer removes another's lock: a lock left this way
 * makes every later update wait out its timeout and fail this until it is removed. There is no stale-lock breaking.
 * `lock` names the file so a caller can report it, or remove it once it knows the holder is gone.
 *
 * @public
 */
export class AtomicFileLockedError extends Schema.TaggedError<AtomicFileLockedError>()("AtomicFileLockedError", {
	/** The file being updated, as passed. */
	path: Schema.String,
	/** The lock file that was held. */
	lock: Schema.String,
}) {
	override get message(): string {
		return `${JSON.stringify(this.path)} is locked: ${JSON.stringify(this.lock)} was held for the whole wait`;
	}
}

/**
 * {@link AtomicFile.(update:1)} found the target's bytes changed between its read and its rename.
 *
 * @remarks
 * A writer that does not take the lock (an editor, another tool) changed the file, or created it when the update
 * read it as absent, while the transform ran. Nothing was written: the other writer's bytes stay, and the update can
 * be run again on them.
 *
 * @public
 */
export class AtomicFileChangedError extends Schema.TaggedError<AtomicFileChangedError>()("AtomicFileChangedError", {
	/** The file being updated, as passed. */
	path: Schema.String,
}) {
	override get message(): string {
		return `${JSON.stringify(this.path)} changed while it was being updated; nothing was written`;
	}
}

/**
 * {@link AtomicFile.(update:1)} found no file to update.
 *
 * @remarks
 * Either the target did not exist when it was read and `mayCreate` was not `true`, or it existed when it was read
 * and was removed before the rename, under any `mayCreate`. Nothing was written, so a removed file is never
 * recreated.
 *
 * @public
 */
export class AtomicFileGoneError extends Schema.TaggedError<AtomicFileGoneError>()("AtomicFileGoneError", {
	/** The file being updated, as passed. */
	path: Schema.String,
}) {
	override get message(): string {
		return `${JSON.stringify(this.path)} does not exist; nothing was written`;
	}
}

/**
 * The step of {@link AtomicFile.(update:1)} a filesystem failure happened in.
 *
 * @remarks
 * `"lock"` is taking the lock: its confinement check, its exclusive create and the `lstat` that tells a held lock
 * from another entry. `"read"` is the read of the target, `AtomicFile.readText`'s calls. `"write"` is the write,
 * `AtomicFile.write`'s calls, and the read of the target just before the rename that compares its bytes. Releasing
 * the lock never fails an update: a failed `remove` of the lock is ignored.
 *
 * @public
 */
export type AtomicFileUpdateStep = "lock" | "read" | "write";

/**
 * A filesystem call inside {@link AtomicFile.(update:1)} failed: `operation` says which step, `cause` is the
 * `PlatformError` it failed with, unchanged.
 *
 * @remarks
 * `update` reads, locks and writes through `FileSystem`, and a bare `PlatformError` from any of them looks the same:
 * a `PermissionDenied` could be the lock's directory, the target or a confinement refusal. This names the step and
 * keeps the original error whole, so a caller can still branch on `cause.reason._tag` (`NotFound`,
 * `PermissionDenied`, ...) and read its `module`, `method` and `description`. A confinement refusal is a `cause`
 * with `module: "AtomicFile"`, as `AtomicFile.write` and `AtomicFile.readText` carry it in their own errors.
 *
 * When the failure came from the read or the write themselves, `innerOperation` names the step inside them, as
 * {@link AtomicFileReadError} and {@link AtomicFileWriteError} name it: `operation: "write"` with
 * `innerOperation: "rename"` is a failed rename, `"read"` with `"decode"` a file that is not UTF-8. It is absent for
 * every `"lock"` failure and for the read of the target just before the rename, which are `update`'s own calls.
 *
 * Nothing was written, unless `replaced` is `true`: a failure in `"lock"` or `"read"` comes before the transform runs,
 * and one in `"write"` removes the temp file before the rename, as `AtomicFile.write` does. With `replaced: true` only
 * the sync of the directory failed, and the target holds the transform's text. The transform's own error is never wrapped,
 * even when it is a `PlatformError` too.
 *
 * @public
 */
export class AtomicFileStepError extends Schema.TaggedError<AtomicFileStepError>()("AtomicFileStepError", {
	/** The step that failed. */
	operation: Schema.Literals(["lock", "read", "write"]),
	/**
	 * The step inside the read or the write that failed, an {@link AtomicFileReadStep} or {@link AtomicFileWriteStep};
	 * absent when `update` made the failing call itself.
	 */
	innerOperation: Schema.optionalKey(
		Schema.Literals([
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
			"read",
			"decode",
		]),
	),
	/**
	 * `true` when the target already holds the transform's text and only {@link AtomicFileUpdateOptions.syncDirectory}'s
	 * sync of its directory failed, as {@link AtomicFileWriteError}'s `replaced`. Absent for every other failure.
	 */
	replaced: Schema.optionalKey(Schema.Literal(true)),
	/** The file being updated, as passed. */
	path: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
}) {
	override get message(): string {
		const file = JSON.stringify(this.path);
		const at = this.innerOperation === undefined ? "" : ` at ${this.innerOperation}`;
		return withCause(
			this.replaced === true
				? `${file} was updated, but syncing its directory failed`
				: `atomic file update ${this.operation} failed${at} for ${file}`,
			this.cause,
		);
	}

	/**
	 * Whether this failure is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * A refusal of the lock path is `operation: "lock"`, one of the read `"read"` and one of the write `"write"`, the
	 * last two with `innerOperation: "confine"`. The answer is {@link AtomicFile.isConfinementRefusal} of `cause`.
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

/**
 * {@link AtomicFile.(update:1)} found an entry at the lock path that is not a lock file: a directory, a symbolic
 * link, a FIFO or any other kind of entry.
 *
 * @remarks
 * A lock is a regular file, so a writer waiting for one only waits while a regular file holds the path. Any other
 * entry is not a lock another writer will release, so waiting out the timeout would only report it late as
 * {@link AtomicFileLockedError}; this fails at once instead, the first time the exclusive create finds the path
 * taken. Under `confineTo`, a symbolic link at the lock path fails this rather than the confinement refusal, since
 * the link is the lock path's own entry. Nothing was read, transformed or written, and the entry is left as found.
 *
 * @public
 */
export class AtomicFileLockConflictError extends Schema.TaggedError<AtomicFileLockConflictError>()(
	"AtomicFileLockConflictError",
	{
		/** The file being updated, as passed. */
		path: Schema.String,
		/** The lock path. */
		lock: Schema.String,
		/** What the lock path holds instead of a lock file, as `FileSystem.File.Type` names it. */
		entry: Schema.Literals([
			"Directory",
			"SymbolicLink",
			"BlockDevice",
			"CharacterDevice",
			"FIFO",
			"Socket",
			"Unknown",
		]),
	},
) {
	override get message(): string {
		return `${JSON.stringify(this.lock)}, the lock for ${JSON.stringify(this.path)}, is a ${this.entry} entry, not a lock file`;
	}
}

/**
 * Every failure of {@link AtomicFile.(update:1)} apart from the transform's own: an {@link AtomicFileStepError} for a
 * filesystem failure in the lock, the read or the write (a confinement refusal included), or one of the four update
 * errors.
 *
 * @public
 */
export type AtomicFileUpdateError =
	| AtomicFileStepError
	| AtomicFileLockedError
	| AtomicFileLockConflictError
	| AtomicFileChangedError
	| AtomicFileGoneError;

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

/**
 * The step of {@link AtomicFile.readText} a failure happened in, as {@link AtomicFileReadError} names it.
 *
 * @remarks
 * - `"confine"`: under `confineTo`, the root's `realPath`, the confinement check before and after the read (under
 *   `links: "resolve"`, the target's `realPath` before and after it and the walk that places an unresolved target), a
 *   refusal included. A refusal's `cause` is a `PermissionDenied` with `module: "AtomicFile"`; an absent directory
 *   below the root is a `NotFound` here.
 * - `"read"`: the `readFile` of the target. An absent target is a `NotFound` here, confined or not, and so is an
 *   absent target under `links: "resolve"` that would resolve inside the root.
 * - `"decode"`: the bytes are not valid UTF-8; the `cause` is an `InvalidData` with `module: "AtomicFile"` and
 *   `method: "readText"`.
 *
 * @public
 */
export type AtomicFileReadStep = "confine" | "read" | "decode";

/**
 * {@link AtomicFile.readText} failed: `operation` names the step, `path` the target as passed, and `cause` is the
 * `PlatformError` the step failed with, unchanged.
 *
 * @remarks
 * An absent file is `operation: "read"` with a `NotFound` cause, so "the file is not there" is one test:
 * `error.operation === "read" && error.cause.reason._tag === "NotFound"`. A confinement refusal is `"confine"` with a
 * `PermissionDenied` cause whose `module` is `"AtomicFile"`, and {@link AtomicFile.checkReadable} answers its reason
 * as data. The `cause` keeps every field of the original, so `cause.reason._tag`, `module`, `method` and
 * `description` still narrow and read as before.
 *
 * @public
 */
export class AtomicFileReadError extends Schema.TaggedError<AtomicFileReadError>()("AtomicFileReadError", {
	/** The step that failed. */
	operation: Schema.Literals(["confine", "read", "decode"]),
	/** The file being read, as passed. */
	path: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
	/**
	 * The dangling symbolic link that kept a confined read's path from resolving: the link's own path, never its text.
	 *
	 * @remarks
	 * It tells a file that is not there from a link to nothing. Under `links: "resolve"` a `NotFound` with it set met a
	 * link, at the target or at a directory above it, whose destination does not exist and would be inside the root;
	 * without it no link is in the way and the file is only missing. A refusal carries it too when its path does not
	 * resolve for that reason. It is the first such link on the way, named as {@link AtomicFileAbsent.danglingLink}
	 * names it. Never set by an unconfined read, which does not look.
	 */
	danglingLink: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		return withCause(`atomic file read failed at ${this.operation} for ${JSON.stringify(this.path)}`, this.cause);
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

/**
 * Options for {@link AtomicFile.create}.
 *
 * @public
 */
export interface AtomicFileCreateOptions {
	/**
	 * A root the create must stay inside, by {@link AtomicFileOptions.confineTo}'s rule. Unset, the create is not
	 * confined.
	 *
	 * @remarks
	 * The check runs before the temp is opened, before the `chmod` when `mode` is set, and immediately before the
	 * `link` that publishes the file. A symbolic link at the target is an existing entry, so it fails
	 * {@link AtomicFileExistsError}, as it does unconfined; every other refusal fails {@link AtomicFileCreateError}
	 * with `operation: "confine"` and a `PermissionDenied` cause whose `module` is `"AtomicFile"` and `method` is
	 * `"create"`.
	 */
	readonly confineTo?: string;
	/**
	 * The new file's permission bits, such as `0o600`. Unset, the platform's default for a new file applies.
	 *
	 * @remarks
	 * The bits are given to the temp's `open` and set again with `chmod`, since `open`'s mode is subject to umask. A
	 * value that is not an integer from `0` to `0o7777` is a defect.
	 */
	readonly mode?: number;
	/**
	 * `true` also syncs the target's directory once the file is there, so the new name survives a power loss when the
	 * create has succeeded. Unset, the file's content is synced but its name is not.
	 *
	 * @remarks
	 * It is {@link AtomicFileOptions.syncDirectory} for a create, which has no rename: the directory is synced after the
	 * `link` that publishes the file and the removal of the temp. A failure is an {@link AtomicFileCreateError} with
	 * `operation: "sync"` and `replaced: true`, and the file exists with its whole content, so creating it again fails
	 * {@link AtomicFileExistsError}. Windows cannot sync a directory opened for reading, so the option fails that way
	 * there.
	 */
	readonly syncDirectory?: boolean;
}

/**
 * The step of {@link AtomicFile.create} a failure happened in, as {@link AtomicFileCreateError} names it.
 *
 * @remarks
 * - `"confine"`: under `confineTo`, the root's `realPath` and every run of the confinement check, a refusal included.
 * - `"open"`: the exclusive create of the temp file beside the target. An absent parent directory is a `NotFound`
 *   here, a directory the caller may not write is `PermissionDenied`.
 * - `"write"`, `"sync"`: writing the bytes to the temp, and syncing it. Under
 *   {@link AtomicFileCreateOptions.syncDirectory}, `"sync"` is also the sync of the target's directory after the `link`,
 *   and the error then has `replaced: true`.
 * - `"chmod"`: setting `mode` on the temp.
 * - `"link"`: the hard link that publishes the temp under the target's name, for any failure other than the target
 *   existing. A filesystem without hard links fails here.
 *
 * @public
 */
export type AtomicFileCreateStep = "confine" | "open" | "write" | "sync" | "chmod" | "link";

/**
 * {@link AtomicFile.create} failed for a reason other than the target existing: `operation` names the step, `path`
 * the target as passed, and `cause` is the `PlatformError` the step failed with, unchanged.
 *
 * @remarks
 * Nothing was created at the target, unless `replaced` is `true`: the file is then there with its whole content. An
 * existing target is not this error: it is {@link AtomicFileExistsError}.
 *
 * @public
 */
export class AtomicFileCreateError extends Schema.TaggedError<AtomicFileCreateError>()("AtomicFileCreateError", {
	/** The step that failed. */
	operation: Schema.Literals(["confine", "open", "write", "sync", "chmod", "link"]),
	/**
	 * `true` when the target already holds the new content and only {@link AtomicFileCreateOptions.syncDirectory}'s sync
	 * of its directory failed, so the file may not survive a power loss. Absent for every other failure. The name is the
	 * one {@link AtomicFileWriteError} uses; nothing was there to replace.
	 */
	replaced: Schema.optionalKey(Schema.Literal(true)),
	/** The file being created, as passed. */
	path: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
}) {
	override get message(): string {
		const file = JSON.stringify(this.path);
		return withCause(
			this.replaced === true
				? `${file} was created, but syncing its directory failed`
				: `atomic file create failed at ${this.operation} for ${file}`,
			this.cause,
		);
	}

	/**
	 * Whether this failure is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * `true` only with `operation: "confine"`, and not for every such failure, since that step also covers the calls
	 * the check makes. A link at the target is not a refusal here: it fails {@link AtomicFileExistsError}. The answer
	 * is {@link AtomicFile.isConfinementRefusal} of `cause`.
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

/**
 * {@link AtomicFile.create} found an entry at the target already: a file, a directory, a symbolic link (dangling or
 * not) or any other kind of entry.
 *
 * @remarks
 * Nothing was written and the entry is left as found. Of any number of concurrent creators of one path, every one
 * but the first fails this.
 *
 * @public
 */
export class AtomicFileExistsError extends Schema.TaggedError<AtomicFileExistsError>()("AtomicFileExistsError", {
	/** The file that was to be created, as passed. */
	path: Schema.String,
}) {
	override get message(): string {
		return `${JSON.stringify(this.path)} already exists; nothing was written`;
	}
}

/**
 * Options for {@link AtomicFile.readBytes} and {@link AtomicFile.readPrefix}.
 *
 * @public
 */
export interface AtomicFileReadBytesOptions {
	/**
	 * The most bytes to read. A file longer than this is read up to the cap and answered with `truncated: true`.
	 *
	 * @remarks
	 * A value that is not a non-negative safe integer is a defect. `0` reads nothing and still answers whether the
	 * file has content (`readBytes`' `truncated`, `readPrefix`'s `size`).
	 */
	readonly maxBytes: number;
	/**
	 * A root the read must stay inside, as {@link AtomicFileReadOptions.confineTo}. Unset, the read is not confined
	 * and a symbolic link at the target or above it is followed.
	 */
	readonly confineTo?: string;
	/** `"resolve"` judges a confined read by real paths, as {@link AtomicFileReadOptions.links}. */
	readonly links?: "resolve";
}

/**
 * The answer of {@link AtomicFile.readBytes}: at most `maxBytes` of a regular file, undecoded.
 *
 * @public
 */
export interface AtomicFileBytes {
	/** The file's first bytes, at most `maxBytes` of them, exactly as on disk: nothing is decoded or validated. */
	readonly bytes: Uint8Array;
	/**
	 * Whether the file holds more than `maxBytes`: `bytes` is then a prefix. A caller that must not act on a partial
	 * file treats `true` as unreadable.
	 */
	readonly truncated: boolean;
	/**
	 * The file's size in bytes as its open handle reported it before the read. It can differ from `bytes.length` for
	 * a truncated file, or one that grew or shrank during the read; `truncated` is judged from the bytes read, not
	 * from this.
	 */
	readonly size: number;
}

/**
 * The answer of {@link AtomicFile.readPrefix}: at most `maxBytes` of a regular file, undecoded, and the size the open
 * file reported.
 *
 * @public
 */
export interface AtomicFilePrefix {
	/**
	 * The file's first bytes, exactly as on disk: at most `maxBytes` of them, and never more than `size`. Nothing is
	 * decoded or validated.
	 */
	readonly bytes: Uint8Array;
	/**
	 * The file's whole size in bytes, as its open handle's `stat` reported it before the first byte was read.
	 *
	 * @remarks
	 * The read never asks past it: it asks for the first `Math.min(size, maxBytes)` bytes. It is no snapshot of the
	 * content: each piece holds what the file holds when that piece is read, so a file rewritten during the read can
	 * answer old and new bytes together, and one that shrank answers fewer bytes. A file that grows during the read is
	 * answered at the size it had; the bytes added after are not read and `size` does not count them. A file shorter
	 * than the cap and unchanged during the read reads whole, with `size === bytes.length`.
	 *
	 * A regular file whose size the platform reports as `0` although it has content (a Linux `/proc` file) reads as
	 * empty; read such a file with {@link AtomicFile.readBytes}, which reads to the cap whatever the reported size.
	 */
	readonly size: number;
}

/**
 * The step of {@link AtomicFile.readBytes} or {@link AtomicFile.readPrefix} a failure happened in, as
 * {@link AtomicFileBytesError} names it.
 *
 * @remarks
 * - `"confine"`: under `confineTo`, the same calls and refusals as {@link AtomicFileReadStep}'s `"confine"`.
 * - `"stat"`: the `stat` (or, confined without `links`, `lstat`) that learns what kind of entry the target is, and
 *   the same question asked of the open handle. An absent target is a `NotFound` here.
 * - `"open"`: opening the file for reading.
 * - `"read"`: reading from the open file.
 *
 * @public
 */
export type AtomicFileBytesStep = "confine" | "stat" | "open" | "read";

/**
 * {@link AtomicFile.readBytes} or {@link AtomicFile.readPrefix} failed: `operation` names the step, `path` the target
 * as passed, and `cause` is the `PlatformError` the step failed with, unchanged.
 *
 * @remarks
 * An absent file is `operation: "stat"` with a `NotFound` cause. A confinement refusal is `"confine"` with a
 * `PermissionDenied` cause whose `module` is `"AtomicFile"` and `method` is `"readBytes"` or `"readPrefix"`, by the
 * rule and with the
 * descriptions {@link AtomicFile.checkReadable} answers as data. An entry that is not a regular file is not this
 * error: it is {@link AtomicFileNotRegularError}.
 *
 * @public
 */
export class AtomicFileBytesError extends Schema.TaggedError<AtomicFileBytesError>()("AtomicFileBytesError", {
	/** The step that failed. */
	operation: Schema.Literals(["confine", "stat", "open", "read"]),
	/** The file being read, as passed. */
	path: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
	/**
	 * The dangling symbolic link that kept a confined read's path from resolving: the link's own path, never its text.
	 *
	 * @remarks
	 * It tells a file that is not there from a link to nothing. Under `links: "resolve"` a `NotFound` with it set met a
	 * link, at the target or at a directory above it, whose destination does not exist and would be inside the root;
	 * without it no link is in the way and the file is only missing. A refusal carries it too when its path does not
	 * resolve for that reason. It is the first such link on the way, named as {@link AtomicFileAbsent.danglingLink}
	 * names it. Never set by an unconfined read, which does not look.
	 */
	danglingLink: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		return withCause(`bounded file read failed at ${this.operation} for ${JSON.stringify(this.path)}`, this.cause);
	}

	/**
	 * Whether this failure is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * `true` only with `operation: "confine"`, and not for every such failure, since that step also covers the calls
	 * the check makes. The answer is {@link AtomicFile.isConfinementRefusal} of `cause`.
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

/**
 * {@link AtomicFile.readBytes} or {@link AtomicFile.readPrefix} found something other than a regular file at the target: a directory, a FIFO, a
 * socket, a device or, where links are not followed, a symbolic link.
 *
 * @remarks
 * No byte of the entry was read, and an entry found by the examination before the `open` was not opened, so a FIFO
 * did not block the read. An entry swapped in after that examination is opened and then refused by the open
 * handle's own `stat` before a byte is read; a FIFO swapped in at that instant can block the `open`. `entry` says
 * what was found.
 *
 * @public
 */
export class AtomicFileNotRegularError extends Schema.TaggedError<AtomicFileNotRegularError>()(
	"AtomicFileNotRegularError",
	{
		/** The file being read, as passed. */
		path: Schema.String,
		/** What the target is instead of a regular file, as `FileSystem.File.Type` names it. */
		entry: Schema.Literals([
			"Directory",
			"SymbolicLink",
			"BlockDevice",
			"CharacterDevice",
			"FIFO",
			"Socket",
			"Unknown",
		]),
	},
) {
	override get message(): string {
		return `${JSON.stringify(this.path)} is a ${this.entry} entry, not a regular file; nothing was read`;
	}
}

/**
 * Who a lock belongs to and how to ask whether another holder is still running, for {@link AtomicFile.withLock}.
 *
 * @remarks
 * This package reads no `process`, so the caller that owns the process supplies these facts. The shape is the one
 * `@effected/commands` declares as `ProcessLivenessShape`, so its `nodeProcessLiveness` (from
 * `@effected/commands/node-sync`) or the value of its `ProcessLiveness` service is passed as is; a caller without
 * that package passes `{ pid: process.pid, isAlive }` of its own.
 *
 * @public
 */
export interface AtomicFileLockOwner {
	/** This process's id, recorded in the lock. */
	readonly pid: number;
	/**
	 * This host's name, recorded in the lock. A lock recorded on another host is never probed with `isAlive`: a
	 * process id means nothing across hosts, so only its age decides.
	 */
	readonly host?: string;
	/**
	 * Whether the process `pid` on this host is running. Answer `true` whenever the question cannot be settled (a
	 * process that exists but belongs to another user, say): `false` makes its lock stale at once. A probe that
	 * throws counts as `true`.
	 */
	readonly isAlive: (pid: number) => boolean;
}

/**
 * What a lock file records about its holder, as {@link AtomicFileLockBusyError} reports it.
 *
 * @remarks
 * It is read from any lock file judged by its content, as {@link AtomicFileWithLockOptions.staleAfter} defines it:
 * this package's own record, or another tool's `{ pid, at }` record with no token. A lock file judged by its
 * modification time records no holder.
 *
 * @public
 */
export interface AtomicFileLockHolder {
	/**
	 * The holder's process id, or `0` when it took the lock through this package without an
	 * {@link AtomicFileLockOwner}. Another tool's record always names a positive safe integer.
	 */
	readonly pid: number;
	/** The holder's host name, when it recorded one. */
	readonly host?: string;
	/**
	 * When the lock was taken, or last refreshed under {@link AtomicFileWithLockOptions.refreshEvery}, in epoch
	 * milliseconds by the holder's clock.
	 */
	readonly at: number;
}

/**
 * Options for {@link AtomicFile.withLock}.
 *
 * @public
 */
export interface AtomicFileWithLockOptions {
	/**
	 * A root the lock file must stay inside, by {@link AtomicFileOptions.confineTo}'s rule. Unset, the lock is not
	 * confined.
	 */
	readonly confineTo?: string;
	/**
	 * This process's identity and the probe for another holder's. Unset, the lock records process id `0` and no
	 * holder is ever probed, so a lock goes stale by `staleAfter` and `clockSkew` alone.
	 *
	 * @remarks
	 * The probe is asked about the process id of any lock record (see `staleAfter`), this package's own or another
	 * tool's, when the record names this host or no host and its process id is a positive safe integer. A record that
	 * names another host is never probed, and neither is a lock file that holds no record.
	 */
	readonly owner?: AtomicFileLockOwner;
	/**
	 * How old a lock may be before it is stale and may be taken over. Defaults to 15 minutes.
	 *
	 * @remarks
	 * The age is the time since the lock was taken, or last refreshed under `refreshEvery`, read from `Clock`. A
	 * holder that does not refresh and is still running after this long loses the lock to the next caller and is not
	 * told: set `refreshEvery`, or set this above the longest the work can take, or to `Duration.infinity` to rely on
	 * the `owner` probe alone.
	 *
	 * A lock file is judged by its content when it holds a lock record: a JSON object with a numeric `pid`, a finite
	 * numeric `at` (epoch milliseconds) and, when it has one, a string `host`. The age is then counted from `at`.
	 * This package's own record also carries a `token`. A record without one, as another tool writes it, is judged
	 * the same way when its `pid` is a positive safe integer. Every other lock file (empty, not JSON, longer than a
	 * record, or a record without a `token` whose `pid` is not a positive safe integer) is judged by the file's
	 * modification time instead, and its holder is never probed.
	 */
	readonly staleAfter?: Duration.Input;
	/**
	 * How often to write the current time into the lock while the effect runs, so a holder that runs longer than
	 * `staleAfter` keeps it. Unset, the lock is never refreshed.
	 *
	 * @remarks
	 * Every caller judges the lock by its own `staleAfter`, so set this well below the shortest one in use; a third of
	 * it leaves room for a refresh that comes late or fails. The refresh runs on a fiber of its own, which is stopped
	 * before the lock is released, however the effect ends. It needs the event loop: an effect that computes for
	 * longer than `staleAfter` without yielding, or a process that is suspended that long, is not refreshed in time.
	 *
	 * Each refresh opens the lock for reading and writing and changes it only while it still carries this call's
	 * token, so a lock that was taken over is left to its new holder, and the effect is not told. A refresh that fails
	 * is ignored and the next one is made as usual; a lock `mode` that denies its owner reading or writing makes every
	 * one fail.
	 *
	 * A value that is not longer than zero, or not shorter than `staleAfter`, is a defect.
	 */
	readonly refreshEvery?: Duration.Input;
	/**
	 * How far ahead of now a lock's time may be before it is stale. Defaults to 60 seconds.
	 *
	 * @remarks
	 * A lock dated in the future was written under a clock that has since moved, or was not written by a holder at
	 * all, and would otherwise never age. Within the bound it counts as held.
	 */
	readonly clockSkew?: Duration.Input;
	/**
	 * The longest to wait for a lock another holder has. Unset, there is no wait: a held lock fails
	 * {@link AtomicFileLockBusyError} at once.
	 *
	 * @remarks
	 * It bounds `retry` by elapsed time (`Schedule.upTo`). The bound is read on the schedule's next step, so the wait
	 * can run one retry interval past it. The wait reads `Clock` and is interruptible.
	 */
	readonly timeout?: Duration.Input;
	/** When to try again for a held lock while `timeout` allows. Defaults to every 25 milliseconds. */
	readonly retry?: Schedule.Schedule<unknown>;
	/** The lock file's permission bits, as {@link AtomicFileCreateOptions.mode}. */
	readonly mode?: number;
}

/**
 * {@link AtomicFile.withLock} could not take its lock: another holder has it and it is not stale.
 *
 * @remarks
 * The effect did not run. `holder` is what the lock file records, absent when the file holds no lock record and was
 * judged by its modification time, or when a rival took the lock or was taking a stale one over at the same moment.
 *
 * @public
 */
export class AtomicFileLockBusyError extends Schema.TaggedError<AtomicFileLockBusyError>()("AtomicFileLockBusyError", {
	/** The lock file, as passed. */
	lock: Schema.String,
	/** Who holds it, as the lock file records it. */
	holder: Schema.optionalKey(
		Schema.Struct({
			pid: Schema.Number,
			host: Schema.optionalKey(Schema.String),
			at: Schema.Number,
		}),
	),
}) {
	override get message(): string {
		const who = this.holder === undefined ? "" : ` by process ${this.holder.pid}`;
		return `${JSON.stringify(this.lock)} is held${who}`;
	}
}

/**
 * The step of {@link AtomicFile.withLock} a filesystem failure happened in.
 *
 * @remarks
 * `"confine"` is the confinement check of the lock path, a refusal included. `"create"` is the exclusive create of
 * the lock. `"inspect"` is reading a lock that exists to judge it. `"takeover"` is replacing a stale lock: its guard
 * file, the rename that claims the stale file and the read that verifies it. Releasing the lock never fails: a
 * failed release is ignored.
 *
 * @public
 */
export type AtomicFileLockStep = "confine" | "create" | "inspect" | "takeover";

/**
 * A filesystem call inside {@link AtomicFile.withLock} failed while taking the lock: `operation` says which step,
 * `cause` is the `PlatformError` it failed with, unchanged.
 *
 * @remarks
 * The effect did not run. A confinement refusal is `operation: "confine"` with a `PermissionDenied` cause whose
 * `module` is `"AtomicFile"`.
 *
 * @public
 */
export class AtomicFileLockError extends Schema.TaggedError<AtomicFileLockError>()("AtomicFileLockError", {
	/** The step that failed. */
	operation: Schema.Literals(["confine", "create", "inspect", "takeover"]),
	/** The lock file, as passed. */
	lock: Schema.String,
	/** The `PlatformError` the step failed with, unchanged. */
	cause: Schema.instanceOf(PlatformError.PlatformError),
}) {
	override get message(): string {
		return withCause(`file lock ${this.operation} failed for ${JSON.stringify(this.lock)}`, this.cause);
	}

	/**
	 * Whether this failure is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * `true` only with `operation: "confine"`, and not for every such failure, since that step also covers the calls
	 * the check makes. A link at the lock path is not a refusal here: it fails {@link AtomicFileLockConflictError}.
	 * The answer is {@link AtomicFile.isConfinementRefusal} of `cause`.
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

/**
 * Every failure of {@link AtomicFile.withLock} apart from the effect's own: the lock is held, the lock path holds
 * something that is not a lock file ({@link AtomicFileLockConflictError}, its `path` the lock as passed and its
 * `lock` the entry found), or a filesystem call failed.
 *
 * @public
 */
export type AtomicFileWithLockError = AtomicFileLockBusyError | AtomicFileLockConflictError | AtomicFileLockError;

/**
 * Atomic single-file writes over core `FileSystem` and `Path`.
 *
 * @remarks
 * A static class with a private constructor, so each static keeps its TSDoc in
 * the built declarations.
 *
 * @public
 */
export class AtomicFile {
	private constructor() {}

	/**
	 * Whether a `PlatformError` is a confinement refusal: `confineTo` refused the path, and no filesystem call failed.
	 *
	 * @remarks
	 * Every entry point that takes `confineTo` refuses with the same error: a `PlatformError` whose reason is a
	 * `SystemError` tagged `PermissionDenied` with `module: "AtomicFile"`. This is that test, so a caller does not
	 * match the `operation` or the `module` text by hand. Pass it the error {@link AtomicFile.makeParents} fails with,
	 * or the `cause` of any of this package's step errors, each of which answers the same question as its own
	 * `isConfinementRefusal`: {@link AtomicFileWriteError}, {@link AtomicFileReadError}, {@link AtomicFileCreateError},
	 * {@link AtomicFileBytesError}, {@link AtomicFileLockError} and {@link AtomicFileStepError}.
	 *
	 * `operation: "confine"` on those errors is wider than a refusal: it also names a failed call inside the check,
	 * such as the `realPath` of a root that does not exist. A `PermissionDenied` the filesystem itself raised carries
	 * another `module` and answers `false`. {@link AtomicFile.refusalReason} says which rule refused.
	 *
	 * @param error - The `PlatformError` to test.
	 * @returns `true` for a confinement refusal.
	 */
	static readonly isConfinementRefusal = (error: PlatformError.PlatformError): boolean => refused(error);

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
	 * @returns The {@link AtomicFileConfinementReason}, or `None`.
	 */
	static readonly refusalReason = (error: PlatformError.PlatformError): Option.Option<AtomicFileConfinementReason> =>
		reasonOf(error);

	/**
	 * Where the link behind a confinement refusal leads, inside the root or out of it, or `None` when the error is not
	 * a refusal or no link caused it.
	 *
	 * @remarks
	 * {@link AtomicFileLinkLeads} gives the rule and which refusals carry it. The answer rides on the refusal itself,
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
	 */
	static readonly linkLeads = (error: PlatformError.PlatformError): Option.Option<AtomicFileLinkLeads> =>
		linkLeadsOf(error);

	/**
	 * Replace `target` with `content` so that a crash leaves the old content or
	 * the new content, whole. Under the default `links: "follow"`, a link
	 * `realPath` cannot follow is the one exception: it is written through
	 * directly.
	 *
	 * @remarks
	 * **Parent directories are not created.** An absent parent fails
	 * {@link AtomicFileWriteError} with `operation: "open"` and a `NotFound`
	 * cause (under `confineTo`, `operation: "confine"`, or a `PermissionDenied`
	 * refusal when a link sits above the missing directory). Create them first
	 * with `FileSystem.makeDirectory(dir, { recursive: true })`, or, for a
	 * confined write, with {@link AtomicFile.makeParents}.
	 *
	 * **Every failure is an {@link AtomicFileWriteError}**: its `operation`
	 * names the step that failed (see {@link AtomicFileWriteStep}) and its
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
	 * {@link AtomicFileOptions}. An existing file keeps its permission bits
	 * unless {@link AtomicFileOptions.mode} names others, and one the caller may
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
	 *   {@link AtomicFileOptions.syncDirectory} is set, so without it the rename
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
	 * anything is written to it and immediately before the rename. See {@link AtomicFileOptions.confineTo} for what that
	 * does and does not close.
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
	 * with an {@link AtomicFileWriteError} naming the step that failed, or the
	 * confinement check that refused it, its `PlatformError` as the `cause`.
	 */
	static readonly write: (
		target: string,
		content: string | Uint8Array,
		options?: AtomicFileOptions,
	) => Effect.Effect<void, AtomicFileWriteError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.files.AtomicFile.write",
	)((target: string, content: string | Uint8Array, options?: AtomicFileOptions) =>
		writeWith(target, content, options, undefined),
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
	 * {@link AtomicFileOptions.confineTo} for the rule. Nothing is created or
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
	 */
	static readonly checkConfined: (
		target: string,
		options: AtomicFileConfineOptions,
	) => Effect.Effect<AtomicFileConfinement, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.files.AtomicFile.checkConfined",
	)(function* (target: string, options: AtomicFileConfineOptions) {
		const confineTo: string | undefined = options?.confineTo;
		const given: string | undefined = options?.links;
		if (confineTo === undefined) {
			return yield* Effect.die(new Error("AtomicFile.checkConfined: confineTo is required"));
		}
		yield* validate("AtomicFile.checkConfined", confineTo, given);
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		return yield* answerConfined(fs, path, target, confineTo, given === "replace", options.missingParents === true);
	});

	/**
	 * Answer, without reading, whether `AtomicFile.readText(target, options)`
	 * would pass its confinement check right now, and what it would read.
	 *
	 * @remarks
	 * The read's counterpart of {@link AtomicFile.checkConfined}, by the same
	 * code as the read: a refusal here is a refusal there, with the same
	 * `description`, and the answer is the same
	 * {@link AtomicFileConfinement} shape, its `reason` drawn from
	 * {@link AtomicFileReadRefusalReason}. Unset `links`, the rule is the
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
	 * {@link AtomicFileAbsent}, with `danglingLink` naming the first dangling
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
	 */
	static readonly checkReadable: (
		target: string,
		options: AtomicFileReadableOptions,
	) => Effect.Effect<
		AtomicFileConfinement<AtomicFileReadRefusalReason> | AtomicFileAbsent,
		PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path
	> = Effect.fn("effected.files.AtomicFile.checkReadable")(function* (
		target: string,
		options: AtomicFileReadableOptions,
	) {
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
	});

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
	 * The rule is {@link AtomicFileOptions.confineTo}'s, for the directories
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
	 */
	static readonly makeParents: (
		target: string,
		options: AtomicFileParentsOptions,
	) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.files.AtomicFile.makeParents",
	)(function* (target: string, options: AtomicFileParentsOptions) {
		const confineTo: unknown = options?.confineTo;
		if (typeof confineTo !== "string") {
			return yield* Effect.die(
				new Error(`AtomicFile.makeParents: confineTo must be a string, received ${JSON.stringify(confineTo)}`),
			);
		}
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		yield* makeParentsConfined(fs, path, target, confineTo);
	});

	/**
	 * Read `target` as UTF-8 text exactly as it is on disk, so an edit written
	 * back with {@link AtomicFile.write} keeps a leading byte order mark with no
	 * bookkeeping.
	 *
	 * @remarks
	 * **Every failure is an {@link AtomicFileReadError}**: its `operation`
	 * names the step (see {@link AtomicFileReadStep}) and its `cause` is the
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
	 * confined write uses ({@link AtomicFileOptions.confineTo}): the target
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
	 * following links: see {@link AtomicFileReadOptions.links}. A refusal is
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
	 * @param target - The file to read.
	 * @param options - The root a confined read must stay inside.
	 * @returns An `Effect` of the text and whether it starts with a byte order
	 * mark, or an {@link AtomicFileReadError} naming the failed read, decode
	 * or confinement check, its `PlatformError` as the `cause`.
	 */
	static readonly readText: (
		target: string,
		options?: AtomicFileReadOptions,
	) => Effect.Effect<AtomicFileText, AtomicFileReadError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.files.AtomicFile.readText",
	)(function* (target: string, options?: AtomicFileReadOptions) {
		const confineTo: unknown = options?.confineTo;
		const links: unknown = options?.links;
		yield* validateRead("AtomicFile.readText", confineTo, links);
		const fs = yield* FileSystem.FileSystem;
		const at = <A, R>(operation: AtomicFileReadStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) =>
				AtomicFileReadError.make({ operation, path: target, cause, ...danglingLinkOf(cause) }),
			);
		const refuseRead = (path: Path.Path, realRoot: string, refusal: Refused) =>
			at("confine", refusing(fs, path, realRoot, target, refusal, "readText"));
		// A confined read holds the file open, so the platform can be asked where the bytes really come from.
		// `settled` compares it with the one at its path while it is still open, so its inode cannot be given to another.
		const readOpened = (
			file: string,
			realRoot: string,
			path: Path.Path,
			root: string,
			settled: (
				opened: FileSystem.File.Info,
			) => Effect.Effect<void, AtomicFileReadError | Replaced<AtomicFileReadError>>,
		) =>
			Effect.scoped(
				Effect.gen(function* () {
					const handle = yield* at("read", fs.open(file, { flag: "r" }));
					yield* at(
						"confine",
						checkOpened(fs, path, handle, realRoot, { target, confineTo: root, method: "readText" }),
					);
					const opened = yield* at("confine", handle.stat);
					const read = yield* drain((ask) => at("read", handle.readAlloc(ask)), Number.POSITIVE_INFINITY, 0);
					yield* settled(opened);
					return read.bytes;
				}),
			);
		const attempt = Effect.gen(function* () {
			if (typeof confineTo !== "string") return yield* at("read", fs.readFile(target));
			const path = yield* Path.Path;
			if (links === "resolve") {
				const plan = yield* at("confine", planResolved(fs, path, target, confineTo));
				if (plan.refusal !== undefined) return yield* refuseRead(path, plan.realRoot, plan.refusal);
				// An absent target that would resolve inside the root: the read fails as the resolve did.
				if (plan.real === undefined) {
					return yield* AtomicFileReadError.make({ operation: "read", path: target, ...unresolved(plan) });
				}
				const resolved = { ...plan, real: plan.real };
				return yield* readOpened(plan.real, plan.realRoot, path, confineTo, (opened) =>
					Effect.flatMap(at("confine", movedSince(fs, path, confineTo, resolved, opened)), (moved) =>
						settle(moved, (refusal) => refuseRead(path, plan.realRoot, refusal)),
					),
				);
			}
			// A read never replaces a link, so a link at the target is refused, as on a confined write with links unset.
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
			const enforce = (opened?: FileSystem.File.Info) =>
				Effect.flatMap(at("confine", plan.check), (verdict) =>
					settle(verdict.refusal ?? (opened && replaced(opened, verdict.info)), (refusal) =>
						refuseRead(path, plan.realRoot, refusal),
					),
				);
			yield* enforce();
			// A link swapped in between the check and the read could have redirected it: check again before answering.
			return yield* readOpened(plan.final, plan.realRoot, path, confineTo, enforce);
		});
		const bytes = yield* twiceIfReplaced(attempt);
		const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
		const text = yield* at(
			"decode",
			Effect.try({
				try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
				catch: (cause) =>
					PlatformError.systemError({
						_tag: "InvalidData",
						module: "AtomicFile",
						method: "readText",
						pathOrDescriptor: target,
						description: "the file is not valid UTF-8",
						cause,
					}),
			}),
		);
		return { text, bom };
	});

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
	 */
	static readonly readFileStringOption: (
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
	});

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
	 * **An existing entry fails {@link AtomicFileExistsError}**, whatever it is: a file, a directory, or a symbolic
	 * link, which is never followed, so a dangling link creates nothing where it points. Every other failure is an
	 * {@link AtomicFileCreateError} naming its step (see {@link AtomicFileCreateStep}) with the step's `PlatformError`
	 * as `cause`.
	 *
	 * Parent directories are not created: an absent parent fails `operation: "open"` with a `NotFound` cause. A
	 * string is written as UTF-8 and bytes are written verbatim.
	 *
	 * Limits:
	 *
	 * - The filesystem must support hard links. One that does not fails `operation: "link"`; there is no fallback to
	 *   a non-atomic create.
	 * - The directory is not synced unless {@link AtomicFileCreateOptions.syncDirectory} is set, so without it the new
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
	 * {@link AtomicFileExistsError} when an entry is already there, or an {@link AtomicFileCreateError} naming the
	 * step that failed.
	 */
	static readonly create: (
		target: string,
		content: string | Uint8Array,
		options?: AtomicFileCreateOptions,
	) => Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem.FileSystem | Path.Path> =
		Effect.fn("effected.files.AtomicFile.create")(
			(target: string, content: string | Uint8Array, options?: AtomicFileCreateOptions) =>
				createWith("create", target, content, options),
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
	 * {@link AtomicFileNotRegularError} without being opened, so a FIFO cannot block the read and a device is never
	 * read. The open handle is then asked the same question, so an entry swapped in between the two is refused
	 * before a byte is read. What stays open is that same instant: core `FileSystem` cannot open without blocking,
	 * so a FIFO swapped in exactly between the check and the `open` still blocks it.
	 *
	 * Confinement is {@link AtomicFile.readText}'s, by the same code: `{ confineTo }` refuses a symbolic link at the
	 * target or at any directory below the root and checks again after the read, and `links: "resolve"` judges by
	 * real paths instead, resolving the target again after the read. Either way the file then at the path must be the
	 * one that was read; a file replaced during the read is read once more, with `maxBytes` counted afresh, and refused
	 * when it is replaced again. A refusal fails {@link AtomicFileBytesError}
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
	 * {@link AtomicFileNotRegularError} for anything but a regular file, or an {@link AtomicFileBytesError} naming
	 * the step that failed.
	 */
	static readonly readBytes: (
		target: string,
		options: AtomicFileReadBytesOptions,
	) => Effect.Effect<
		AtomicFileBytes,
		AtomicFileBytesError | AtomicFileNotRegularError,
		FileSystem.FileSystem | Path.Path
	> = Effect.fn("effected.files.AtomicFile.readBytes")(function* (target: string, options: AtomicFileReadBytesOptions) {
		const read = yield* readBounded("readBytes", target, options);
		return { bytes: read.bytes, truncated: read.truncated, size: read.size };
	});

	/**
	 * Read at most `maxBytes` of `target` as bytes, and only if it is a regular file, answering the file's whole size
	 * beside them: the read for a caller that shows or indexes a capped prefix and must still report how large the
	 * file is.
	 *
	 * @remarks
	 * It is {@link AtomicFile.readBytes} in every rule but how far it reads: the same options, the same examination
	 * before and after the `open`, so a directory, FIFO, socket or device fails {@link AtomicFileNotRegularError}
	 * without being opened, the same confinement by the same code, and the same {@link AtomicFileBytesError} steps. A
	 * refusal carries `method: "readPrefix"`, the same `refusalReason` and `linkLeads` as `readBytes` for the same
	 * path, and the description {@link AtomicFile.checkReadable} answers. An absent target fails `operation: "stat"`
	 * with a `NotFound` cause. Invalid options are a defect.
	 *
	 * **It never asks the file for more than `maxBytes`.** The file is opened once, its `size` is taken from the open
	 * handle's `stat`, and it is read into one buffer of `Math.min(size, maxBytes)` bytes in pieces of at most 64 KiB,
	 * so no more than `maxBytes` of it is ever held. Where `readBytes` asks one byte past the cap to answer
	 * `truncated`, this read leaves the caller to compare `bytes.length` with `size`. That compares against the size
	 * the handle reported at open, not the file's current content: `bytes.length < size` means the read stopped short
	 * of that size, at the cap or because the file shrank during the read, so it is true at the end of a file that
	 * shrank; and a file that grew during the read holds more than `size` even when the two are equal.
	 * {@link AtomicFilePrefix.size} says what `size` means for a file that changes during the read: the read never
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
	 * {@link AtomicFileNotRegularError} for anything but a regular file, or an {@link AtomicFileBytesError} naming
	 * the step that failed.
	 */
	static readonly readPrefix: (
		target: string,
		options: AtomicFileReadBytesOptions,
	) => Effect.Effect<
		AtomicFilePrefix,
		AtomicFileBytesError | AtomicFileNotRegularError,
		FileSystem.FileSystem | Path.Path
	> = Effect.fn("effected.files.AtomicFile.readPrefix")(function* (
		target: string,
		options: AtomicFileReadBytesOptions,
	) {
		const read = yield* readBounded("readPrefix", target, options, true);
		return { bytes: read.bytes, size: read.size };
	});

	/**
	 * Run `effect` while holding the lock file `lock`, taking over a lock whose holder is gone and releasing it on
	 * every exit.
	 *
	 * @remarks
	 * The lock is a small file created with {@link AtomicFile.create}, so of any number of callers naming the same
	 * path exactly one creates it, and it is never seen half written. It records the holder's process id and host
	 * (from `owner`), the time it was taken (from `Clock`) and a random token. A lock that exists and is not stale
	 * fails {@link AtomicFileLockBusyError} at once, or after `timeout` when one is set; the effect does not run.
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
	 * the call fails busy. Only then is the stale file removed and this call's lock created, exclusively again. What
	 * remains open is a window of a few calls inside that last step: a third caller that creates the lock after a
	 * live one was renamed away, and before it is linked back, holds it alongside its rightful holder. Core
	 * `FileSystem` has no compare-and-swap to close it.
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
	 * path fails {@link AtomicFileLockConflictError} at once. Under `confineTo` the lock path is checked by a confined
	 * write's rule before anything is created, and each create checks again.
	 *
	 * The `FileSystem` calls when the lock is free, in order: under `confineTo`, `realPath(root)` and the
	 * confinement check; `lstat` of the lock, which finds nothing; {@link AtomicFile.create}'s calls for the lock;
	 * the effect; then `lstat` and `open` of the lock to read its token, and `remove` of it. Each refresh under
	 * `refreshEvery` is `lstat` and `open` of the lock. A lock that is held is judged from `lstat` and `open` of it
	 * alone.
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
	 * @returns An `Effect` of the effect's result, or its error, or an {@link AtomicFileWithLockError} when the lock
	 * could not be taken.
	 */
	static readonly withLock = <A, E, R>(
		lock: string,
		effect: Effect.Effect<A, E, R>,
		options?: AtomicFileWithLockOptions,
	): Effect.Effect<A, E | AtomicFileWithLockError, R | FileSystem.FileSystem | Path.Path> =>
		withLockWith(lock, effect, options).pipe(Effect.withSpan("effected.files.AtomicFile.withLock"));

	/**
	 * Read `target`, hand its text to `transform`, and replace the file with the text it returns, holding a lock so
	 * cooperating writers never lose each other's edits.
	 *
	 * @remarks
	 * A plain read, transform and `AtomicFile.write` loses an edit when two runs overlap: both read the same bytes, and
	 * the second rename replaces the first writer's result. This takes an exclusive-create sibling lock first (see
	 * {@link AtomicFileLockOptions}), so of every writer that calls `update` on the same file one runs at a time, the
	 * next one reading what the last one wrote. A lock still held after the wait fails
	 * {@link AtomicFileLockedError} before anything is read. Only a regular file at the lock path is a held lock: a
	 * directory, a symbolic link (dangling or not, under `confineTo` or not), a FIFO or any other entry fails
	 * {@link AtomicFileLockConflictError} the first time the create finds the path taken, never after the wait.
	 *
	 * The lock records no holder: it is an empty file, with no process id, host or time in it. So a holder that
	 * crashed, or was killed before its finalizer ran, leaves a lock no later update can tell from a live one, and
	 * every later update waits out its timeout and fails {@link AtomicFileLockedError} until someone removes the
	 * file. Nothing breaks a stale lock; a caller that knows the holder is gone removes `AtomicFileLockedError.lock`.
	 *
	 * The text is read as `AtomicFile.readText` reads it, a leading byte order mark kept as `U+FEFF`, and written
	 * through `AtomicFile.write`'s own temp file and rename, with its permission, link and confinement rules. The
	 * transform's result is written even when it equals the text read.
	 *
	 * A writer that does not take the lock can still change the file while the transform runs. Immediately before the
	 * rename, after the temp is written and synced, the bytes on disk are read again and compared with the bytes the
	 * transform was given: different bytes, or a file created where none was read, fail
	 * {@link AtomicFileChangedError}; a file removed since the read fails {@link AtomicFileGoneError}. Either way the
	 * temp is removed and nothing is written. The comparison narrows the window to the few calls between it and the
	 * rename; it cannot close it, since core `FileSystem` has no compare-and-swap.
	 *
	 * The lock is removed by a finalizer when the update ends, by success, by any failure (the transform's own
	 * included) or by interruption, whose wait for the lock is interruptible too. A lock this update did not create
	 * is never removed. The lock is not reentrant: a transform that updates the same file waits on its own lock and
	 * fails {@link AtomicFileLockedError}.
	 *
	 * A filesystem failure fails {@link AtomicFileStepError}, naming the step (`"lock"`, `"read"` or `"write"`), the
	 * step inside the read or the write as `innerOperation` (`"decode"`, `"rename"`, …), and keeping the
	 * `PlatformError` as its `cause`; the transform's own error passes through unwrapped.
	 *
	 * The `FileSystem` calls, in order: under `confineTo`, `AtomicFile.checkConfined` of the lock path; `writeFile`
	 * of the lock with flag `wx`, and after each attempt that fails `AlreadyExists`, `lstat` of the lock, again on
	 * each retry while that finds a regular file or nothing; `AtomicFile.readText`'s calls;
	 * the transform; `AtomicFile.write`'s calls, with `readFile` of the path the rename replaces just before the
	 * write's last check and its `rename` (or before the write-through `writeFile` of a dangling link), and under
	 * `syncDirectory` its `open` and `sync` of the directory; then `remove` of the lock.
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
	 * @param target - The file to update. It must exist: an absent file fails {@link AtomicFileGoneError}.
	 * @param transform - Computes the new text from the current text. It runs while the lock is held.
	 * @param options - The root to stay inside, the written file's permission bits, whether its directory is synced and
	 * the lock to take. `mayCreate` is unset or `false` here.
	 * @returns An `Effect` that completes once `target` holds the transform's text, or fails with the transform's
	 * error or an {@link AtomicFileUpdateError}.
	 */
	static update<E, R>(
		target: string,
		transform: (text: string) => Effect.Effect<string, E, R>,
		options?: AtomicFileUpdateExistingOptions,
	): Effect.Effect<void, E | AtomicFileUpdateError, R | FileSystem.FileSystem | Path.Path>;
	/**
	 * Read `target` if it exists, hand its text to `transform` as an `Option`, and write the text it returns,
	 * creating the file when it was absent, holding the same lock as the form without `mayCreate`.
	 *
	 * @remarks
	 * Everything the form without `mayCreate` does holds here, except an absent target: the transform receives
	 * `Option.none()` and the update creates the file, as `AtomicFile.write` does (its parent must exist). A file
	 * created by another writer while the transform runs fails {@link AtomicFileChangedError}, and a file that existed
	 * when read and was removed fails {@link AtomicFileGoneError}, so a deletion is still never undone.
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
	 * error or an {@link AtomicFileUpdateError}.
	 */
	static update<E, R>(
		target: string,
		transform: (text: Option.Option<string>) => Effect.Effect<string, E, R>,
		options: AtomicFileUpdateCreateOptions,
	): Effect.Effect<void, E | AtomicFileUpdateError, R | FileSystem.FileSystem | Path.Path>;
	static update<E, R>(
		target: string,
		transform: (text: never) => Effect.Effect<string, E, R>,
		options?: AtomicFileUpdateOptions,
	): Effect.Effect<void, E | AtomicFileUpdateError, R | FileSystem.FileSystem | Path.Path> {
		const mayCreate: unknown = options?.mayCreate;
		// The overloads tie the transform's input to mayCreate: an Option under true, the text itself otherwise. Without
		// mayCreate an absent file fails Gone before the transform runs, so getOrElse only ever unwraps a some.
		const call = transform as (text: string | Option.Option<string>) => Effect.Effect<string, E, R>;
		return updateWith(
			target,
			mayCreate === true,
			(text) => (mayCreate === true ? call(text) : call(Option.getOrElse(text, () => ""))),
			options,
		).pipe(Effect.withSpan("effected.files.AtomicFile.update"));
	}
}

/**
 * The body of {@link AtomicFile.write}, with a hook `update` uses: `beforeRename` runs with the path the rename will
 * replace immediately before the last confinement check and the `rename` (or before the write-through `writeFile`),
 * and a failure from it removes the temp as any other failure does and passes through unwrapped. `write` passes none.
 */
const writeWith = <E = never>(
	target: string,
	content: string | Uint8Array,
	options: AtomicFileOptions | undefined,
	beforeRename: ((final: string) => Effect.Effect<void, E>) | undefined,
): Effect.Effect<void, E | AtomicFileWriteError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo = options?.confineTo;
		const given = options?.links;
		const asked = options?.mode;
		yield* validate("AtomicFile.write", confineTo, given);
		yield* validateMode("AtomicFile.write", asked);
		// Unset under confineTo, a link at the target is refused rather than followed or replaced.
		const links = given ?? (confineTo === undefined ? "follow" : "refuse");
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		/** Name the step a filesystem failure came from. */
		const at = <A, R>(operation: AtomicFileWriteStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) => AtomicFileWriteError.make({ operation, path: target, cause }));
		const refuseWrite = (realRoot: string, refusal: Refused) =>
			at("confine", refusing(fs, path, realRoot, target, refusal, "write"));

		const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;

		let final = target;
		// Under confineTo, the check to repeat before each path call on the temp.
		let verify: Effect.Effect<void, AtomicFileWriteError> | undefined;
		// And the check of the temp itself once it is open, before any content goes into it.
		let checked: (handle: FileSystem.File, temp: string) => Effect.Effect<void, AtomicFileWriteError> = () =>
			Effect.void;
		if (confineTo !== undefined) {
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, links === "replace"));
			const { refusal } = yield* at("confine", plan.check);
			if (refusal !== undefined) return yield* refuseWrite(plan.realRoot, refusal);
			final = plan.final;
			const again = at("confine", plan.check).pipe(
				Effect.flatMap(({ refusal }) => (refusal === undefined ? Effect.void : refuseWrite(plan.realRoot, refusal))),
			);
			verify = again;
			const named = { target, confineTo, method: "write" };
			checked = (handle, temp) =>
				at("confine", checkOpened(fs, path, handle, plan.realRoot, named)).pipe(
					Effect.andThen(again),
					Effect.andThen(at("confine", checkTemp(fs, handle, temp, named))),
				);
		} else if (links === "follow") {
			// The rename must land on the file behind any symlinks, so the link survives. A link realPath cannot follow is
			// written through, which leaves its resolution to the filesystem. That is a dangling one, or one whose text a
			// realPath applies lexically.
			const real = yield* Effect.result(fs.realPath(target));
			if (Result.isFailure(real)) {
				if (real.failure.reason._tag !== "NotFound") return yield* at("resolve", Effect.fail(real.failure));
				const link = yield* Effect.result(fs.readLink(target));
				if (Result.isSuccess(link)) {
					if (beforeRename !== undefined) yield* beforeRename(target);
					if (asked === undefined) return yield* at("write-through", fs.writeFile(target, bytes));
					// The file may exist with looser bits, which neither writeFile's mode nor open's changes, so they are set before
					// it is emptied: a chmod that is refused has then lost nothing. "r+" is the one flag that neither truncates nor
					// appends (Windows does not truncate a file opened to append), and it creates nothing, so an absent file is
					// opened a second time. The second chmod is the temp's, below.
					return yield* at(
						"write-through",
						Effect.scoped(
							Effect.gen(function* () {
								const file = yield* fs.open(target, { flag: "r+" }).pipe(
									Effect.catchIf(
										(error) => error.reason._tag === "NotFound",
										() => fs.open(target, { flag: "w", mode: asked }),
									),
								);
								yield* fs.chmod(target, asked);
								yield* file.truncate();
								yield* file.writeAll(bytes);
								yield* fs.chmod(target, asked);
							}),
						),
					);
				}
			} else {
				final = real.success;
			}
		}

		// The existing mode comes from the inode the rename replaces: the resolved file under "follow" (stat), the entry at
		// the target itself otherwise (lstat). A link being replaced is not a file whose mode or writability matters, so it
		// contributes neither, and the file it points to is never consulted.
		const existing = yield* at(
			"stat",
			(links === "follow" ? fs.stat(final) : fs.lstat(final)).pipe(
				Effect.map((info): number | undefined => (info.type === "SymbolicLink" ? undefined : info.mode & 0o7777)),
				Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(undefined) : Effect.fail(error))),
			),
		);
		// A rename needs only the directory's permission, so without this a read-only file would be replaced where a plain
		// write refuses. Ask the platform, never the mode bits: ACLs and ownership decide too.
		if (existing !== undefined) yield* at("access", fs.access(final, { writable: true }));
		const mode = asked ?? existing;
		const suffix = yield* Random.nextIntBetween(0, 0x7fffffff);
		const temp = path.join(path.dirname(final), `.effected-${suffix.toString(36)}.tmp`);

		// The temp is ours to remove only once our open made it: `wx` failing means it is another writer's. Uninterruptible
		// so an interrupt cannot land between the open and arming the cleanup, which would leak the temp. Under confineTo the
		// checks run again before every path call that follows planning: the open, the chmod and the rename. A refusal after
		// the open still removes the temp: its random name was created exclusively, so the path reaches our temp or nothing.
		const confined = verify ?? Effect.void;
		let opened = false;
		yield* Effect.gen(function* () {
			yield* confined;
			yield* Effect.scoped(
				Effect.gen(function* () {
					const file = yield* at(
						"open",
						fs.open(temp, mode === undefined ? { flag: "wx" } : { flag: "wx", mode }),
					).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								opened = true;
							}),
						),
						Effect.uninterruptible,
					);
					yield* checked(file, temp);
					// No byte goes into a file whose bits are not the ones asked for.
					if (asked !== undefined) yield* at("chmod", fs.chmod(temp, asked));
					yield* at("write", file.writeAll(bytes));
					yield* at("sync", file.sync);
				}),
			);
			// open's mode is subject to umask, so it can land narrower than the original. Bits asked for were set before the
			// write too, and are set again here because a write by an unprivileged process clears setuid and setgid.
			if (mode !== undefined) {
				yield* confined;
				yield* at("chmod", fs.chmod(temp, mode));
			}
			if (beforeRename !== undefined) yield* beforeRename(final);
			yield* confined;
			yield* at("rename", fs.rename(temp, final));
		}).pipe(Effect.onError(() => (opened ? fs.remove(temp, { force: true }).pipe(Effect.ignore) : Effect.void)));

		// The rename is an entry in the directory, so only the directory's own sync makes it durable. It has happened by
		// now, so a failure here says the target was replaced.
		if (options?.syncDirectory === true) {
			yield* syncEntry(fs, path.dirname(final)).pipe(
				Effect.mapError((cause) =>
					AtomicFileWriteError.make({ operation: "sync", replaced: true, path: target, cause }),
				),
			);
		}
	});

/** Whether two byte strings are equal. */
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
};

/** A `NotFound` failure as `Option.none()`, every other failure kept. */
const absentAsNone = <A, R>(
	effect: Effect.Effect<A, PlatformError.PlatformError, R>,
): Effect.Effect<Option.Option<A>, PlatformError.PlatformError, R> =>
	effect.pipe(
		Effect.map(Option.some),
		Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(Option.none()) : Effect.fail(error))),
	);

/**
 * The body of {@link AtomicFile.(update:1)}: take the lock, read, transform, write with the changed-underneath check as
 * the write's `beforeRename`, and release the lock when the scope closes. The caller opened the span.
 */
const updateWith = <E, R>(
	target: string,
	mayCreate: boolean,
	transform: (text: Option.Option<string>) => Effect.Effect<string, E, R>,
	options: AtomicFileUpdateOptions | undefined,
): Effect.Effect<void, E | AtomicFileUpdateError, R | FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		const given: unknown = options?.mayCreate;
		if (given !== undefined && typeof given !== "boolean") {
			return yield* Effect.die(
				new Error(`AtomicFile.update: mayCreate must be a boolean, received ${JSON.stringify(given)}`),
			);
		}
		yield* validate("AtomicFile.update", confineTo, undefined);
		const mode = options?.mode;
		yield* validateMode("AtomicFile.update", mode);
		const confine = typeof confineTo === "string" ? { confineTo } : undefined;
		const written: AtomicFileOptions = {
			...confine,
			...(mode === undefined ? {} : { mode }),
			syncDirectory: options?.syncDirectory === true,
		};
		const fs = yield* FileSystem.FileSystem;
		const lock = options?.lock?.path ?? `${target}.lock`;

		/**
		 * Name the step a filesystem failure came from, a `readText` or `write` error unwrapped to its `PlatformError`;
		 * any other error passes through.
		 */
		const inStep = <A, E2, R2>(
			operation: AtomicFileUpdateStep,
			effect: Effect.Effect<A, E2 | PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError, R2>,
		): Effect.Effect<
			A,
			Exclude<E2, PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError> | AtomicFileStepError,
			R2
		> =>
			Effect.mapError(effect, (error) =>
				error instanceof PlatformError.PlatformError
					? AtomicFileStepError.make({ operation, path: target, cause: error })
					: error instanceof AtomicFileReadError || error instanceof AtomicFileWriteError
						? AtomicFileStepError.make({
								operation,
								innerOperation: error.operation,
								...(error instanceof AtomicFileWriteError && error.replaced === true ? { replaced: true } : {}),
								path: target,
								cause: error.cause,
							})
						: (error as Exclude<E2, PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError>),
			);
		const conflict = (entry: typeof AtomicFileLockConflictError.Type.entry) =>
			AtomicFileLockConflictError.make({ path: target, lock, entry });

		if (confine !== undefined) {
			const answer = yield* inStep("lock", AtomicFile.checkConfined(lock, confine));
			if (answer._tag === "Refused") {
				// A link at the lock path is the lock path's own entry, not an escape: the same answer as without confineTo.
				if (answer.reason === "linked-target") return yield* conflict("SymbolicLink");
				return yield* inStep("lock", Effect.fail(refuse(lock, answer, "update")));
			}
		}
		const schedule = (options?.lock?.retry ?? Schedule.spaced("25 millis")).pipe(
			Schedule.upTo({ duration: options?.lock?.timeout ?? "5 seconds" }),
		);
		// A taken lock path is a held lock only while a regular file holds it; any other entry is no lock another
		// writer will release, so it fails at once instead of being retried until the timeout.
		const held = (
			error: PlatformError.PlatformError,
		): Effect.Effect<never, PlatformError.PlatformError | AtomicFileLockConflictError> =>
			Effect.matchEffect(fs.lstat(lock), {
				// Gone between the create and the lstat: released, so the retry may take it.
				onFailure: (failure) => Effect.fail(failure.reason._tag === "NotFound" ? error : failure),
				onSuccess: (info) => Effect.fail(info.type === "File" ? error : conflict(info.type)),
			});
		// acquireRelease arms the removal in the same uninterruptible step as the exclusive create, so a lock we made is
		// always removed and one another writer made never is. The retry sits outside it, so the wait stays interruptible.
		const taken = (error: unknown): error is PlatformError.PlatformError =>
			error instanceof PlatformError.PlatformError && error.reason._tag === "AlreadyExists";
		yield* inStep(
			"lock",
			Effect.acquireRelease(fs.writeFile(lock, new Uint8Array(0), { flag: "wx" }), () =>
				fs.remove(lock).pipe(Effect.ignore),
			).pipe(
				Effect.catchIf(taken, held),
				Effect.retry({ schedule, while: taken }),
				Effect.catchIf(taken, () => Effect.fail(AtomicFileLockedError.make({ path: target, lock }))),
			),
		);

		const read = yield* inStep(
			"read",
			AtomicFile.readText(target, confine).pipe(
				Effect.map(({ text }) => Option.some(text)),
				Effect.catch((error) =>
					error.cause.reason._tag === "NotFound" ? Effect.succeed(Option.none<string>()) : Effect.fail(error),
				),
			),
		);
		if (Option.isNone(read) && !mayCreate) return yield* AtomicFileGoneError.make({ path: target });
		const next = yield* transform(read);
		// readText decodes fatally, so encoding its text gives back exactly the bytes it read.
		const expected = Option.map(read, (text) => new TextEncoder().encode(text));
		yield* inStep(
			"write",
			writeWith(target, next, written, (final) =>
				inStep("write", absentAsNone(fs.readFile(final))).pipe(
					Effect.flatMap((now): Effect.Effect<void, AtomicFileChangedError | AtomicFileGoneError> => {
						if (Option.isNone(now)) {
							return Option.isSome(expected) ? Effect.fail(AtomicFileGoneError.make({ path: target })) : Effect.void;
						}
						return Option.isSome(expected) && sameBytes(expected.value, now.value)
							? Effect.void
							: Effect.fail(AtomicFileChangedError.make({ path: target }));
					}),
				),
			),
		);
	}).pipe(Effect.scoped);

/** What a path holds when it is not a regular file. */
type NonFile = Exclude<FileSystem.File.Type, "File">;

/** A bounded read's answer: the bytes with what the open handle reported, or the entry that is not a regular file. */
type Capped =
	| {
			readonly _tag: "Bytes";
			readonly bytes: Uint8Array;
			readonly truncated: boolean;
			readonly size: number;
			readonly mtime: Option.Option<Date>;
	  }
	| { readonly _tag: "NotRegular"; readonly entry: NonFile };

/** The least a bounded read asks for at a time, so a file that grows past its reported size is still read in few calls. */
const READ_CHUNK = 64 * 1024;

/**
 * Reads an open file from its cursor with `read` until it ends or `total` passes `limit`: `bytes` is at most `limit`
 * long, and one byte past it is asked for, so `total > limit` says there is more. `size` is what the file reported, and
 * only sizes the asks.
 */
const drain = <E>(
	read: (ask: number) => Effect.Effect<Option.Option<Uint8Array>, E>,
	limit: number,
	size: number,
): Effect.Effect<{ readonly bytes: Uint8Array; readonly total: number }, E> =>
	Effect.gen(function* () {
		const wanted = Math.min(size, limit) + 1;
		const chunks: Array<Uint8Array> = [];
		let total = 0;
		while (total <= limit) {
			const chunk = yield* read(Math.min(limit + 1 - total, Math.max(wanted - total, READ_CHUNK)));
			if (Option.isNone(chunk) || chunk.value.length === 0) break;
			chunks.push(chunk.value);
			total += chunk.value.length;
		}
		const bytes = new Uint8Array(Math.min(total, limit));
		let offset = 0;
		for (const chunk of chunks) {
			const part = chunk.subarray(0, bytes.length - offset);
			bytes.set(part, offset);
			offset += part.length;
		}
		return { bytes, total };
	});

/**
 * The one body of {@link AtomicFile.readBytes} and {@link AtomicFile.readPrefix}: the options checked, the confinement
 * of `readText` (`planConfined` around the read, or `planResolved` and the re-resolve, and one more attempt for a file
 * replaced during the read), and `readCapped`. `method` names
 * the entry point in a defect and in a refusal; `prefix` is `readCapped`'s, so the two differ only in how far they read.
 */
const readBounded = (
	method: "readBytes" | "readPrefix",
	target: string,
	options: AtomicFileReadBytesOptions,
	prefix = false,
): Effect.Effect<
	Extract<Capped, { readonly _tag: "Bytes" }>,
	AtomicFileBytesError | AtomicFileNotRegularError,
	FileSystem.FileSystem | Path.Path
> =>
	Effect.gen(function* () {
		type Refusable = AtomicFileBytesError | Replaced<AtomicFileBytesError>;
		const confineTo: unknown = options?.confineTo;
		const links: unknown = options?.links;
		const maxBytes: unknown = options?.maxBytes;
		yield* validateRead(`AtomicFile.${method}`, confineTo, links);
		if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes < 0) {
			return yield* Effect.die(
				new Error(
					`AtomicFile.${method}: maxBytes must be a non-negative safe integer, received ${JSON.stringify(maxBytes)}`,
				),
			);
		}
		const fs = yield* FileSystem.FileSystem;
		const at = <A, R>(operation: AtomicFileBytesStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) =>
				AtomicFileBytesError.make({ operation, path: target, cause, ...danglingLinkOf(cause) }),
			);
		const refuseRead = (path: Path.Path, realRoot: string, refusal: Refused) =>
			at("confine", refusing(fs, path, realRoot, target, refusal, method));
		const opened = (path: Path.Path, realRoot: string, root: string) => (handle: FileSystem.File) =>
			at("confine", checkOpened(fs, path, handle, realRoot, { target, confineTo: root, method }));
		const attempt = Effect.gen(function* () {
			if (typeof confineTo !== "string") return yield* readCapped(fs, target, maxBytes, true, at, { prefix });
			const path = yield* Path.Path;
			if (links === "resolve") {
				const plan = yield* at("confine", planResolved(fs, path, target, confineTo));
				if (plan.refusal !== undefined) return yield* refuseRead(path, plan.realRoot, plan.refusal);
				if (plan.real === undefined) {
					return yield* AtomicFileBytesError.make({ operation: "stat", path: target, ...unresolved(plan) });
				}
				const resolved = { ...plan, real: plan.real };
				return yield* readCapped<Refusable>(fs, plan.real, maxBytes, true, at, {
					checked: opened(path, plan.realRoot, confineTo),
					settled: (info) =>
						Effect.flatMap(at("confine", movedSince(fs, path, confineTo, resolved, info)), (moved) =>
							settle(moved, (refusal) => refuseRead(path, plan.realRoot, refusal)),
						),
					prefix,
				});
			}
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
			const enforce = (info?: FileSystem.File.Info) =>
				Effect.flatMap(at("confine", plan.check), (verdict) =>
					settle(verdict.refusal ?? (info && replaced(info, verdict.info)), (refusal) =>
						refuseRead(path, plan.realRoot, refusal),
					),
				);
			yield* enforce();
			// A link swapped in between the check and the read could have redirected it: check again before answering.
			return yield* readCapped<Refusable>(fs, plan.final, maxBytes, false, at, {
				checked: opened(path, plan.realRoot, confineTo),
				settled: enforce,
				prefix,
			});
		});
		const read = yield* twiceIfReplaced(attempt);
		if (read._tag === "NotRegular") {
			return yield* AtomicFileNotRegularError.make({ path: target, entry: read.entry });
		}
		return read;
	});

/**
 * Reads exactly `length` bytes of an open file from its cursor into one buffer of that length, `READ_CHUNK` at a time,
 * stopping early only where the file ends: the bytes held are never more than `length`, and nothing past it is asked
 * for. A file that ended early answers the bytes it gave.
 */
const fill = <E>(read: (into: Uint8Array) => Effect.Effect<number, E>, length: number): Effect.Effect<Uint8Array, E> =>
	Effect.gen(function* () {
		const buffer = new Uint8Array(length);
		let filled = 0;
		while (filled < length) {
			const count = yield* read(buffer.subarray(filled, Math.min(length, filled + READ_CHUNK)));
			if (count === 0) break;
			filled += count;
		}
		return filled === length ? buffer : buffer.slice(0, filled);
	});

/**
 * Reads at most `maxBytes` of `file`, and only if it is a regular file: `readBytes`' read, and the read of a lock
 * file. The entry is examined before it is opened (`stat` when `follow`, else `lstat` and an `open` that refuses a
 * link at the last component), so a FIFO or a device found there is not opened, and the open handle is examined again
 * before a byte is read, which refuses one swapped in after the first examination once it is open. One byte past the cap is asked for, which is how `truncated` is known without trusting the reported
 * size. `at` names the step a filesystem failure came from, `checked` may refuse the open handle before it is read, and
 * `settled` may refuse the answer after it: it runs once on every answer, while the file is still open, with what the
 * handle's own `stat` said, or nothing when no handle was asked, and the open handle with the bytes read when there are
 * any. `flag` opens the file for writing too, for a `settled` that writes to it.
 * Under `prefix` (`readPrefix`'s read) nothing past the cap or the reported size is asked for, and `truncated` says
 * only that fewer bytes came back than the size reported.
 */
const readCapped = <E>(
	fs: FileSystem.FileSystem,
	file: string,
	maxBytes: number,
	follow: boolean,
	at: <A, R>(
		operation: "stat" | "open" | "read",
		effect: Effect.Effect<A, PlatformError.PlatformError, R>,
	) => Effect.Effect<A, E, R>,
	{
		checked = () => Effect.void,
		settled = () => Effect.void,
		prefix = false,
		flag = "r",
	}: {
		readonly checked?: (handle: FileSystem.File) => Effect.Effect<void, E>;
		readonly settled?: (
			opened?: FileSystem.File.Info,
			read?: { readonly handle: FileSystem.File; readonly bytes: Uint8Array },
		) => Effect.Effect<void, E>;
		readonly prefix?: boolean;
		readonly flag?: "r" | "r+";
	} = {},
): Effect.Effect<Capped, E> =>
	Effect.gen(function* () {
		const notRegular = (entry: NonFile, opened?: FileSystem.File.Info) =>
			Effect.as(settled(opened), { _tag: "NotRegular", entry } as const);
		const before = yield* at("stat", follow ? fs.stat(file) : fs.lstat(file));
		if (before.type !== "File") return yield* notRegular(before.type);
		return yield* Effect.scoped(
			Effect.gen(function* () {
				const plain = fs.open(file, { flag });
				// Windows has no such flag, and Effect's Node file system refuses it there before it opens anything: the name is
				// examined again once the file is open instead, which misses only a link put there and taken away in between.
				const [handle, flagged] = yield* at(
					"open",
					follow
						? Effect.map(plain, (opened) => [opened, true] as const)
						: fs.open(file, { flag, noFollow: true }).pipe(
								Effect.map((opened) => [opened, true] as const),
								Effect.catchIf(
									(error) => error.reason._tag === "BadArgument",
									() => Effect.map(plain, (opened) => [opened, false] as const),
								),
							),
				);
				if (!flagged) {
					const now = yield* at("stat", fs.lstat(file));
					if (now.type !== "File") return yield* notRegular(now.type);
				}
				yield* checked(handle);
				const info = yield* at("stat", handle.stat);
				if (info.type !== "File") return yield* notRegular(info.type, info);
				const size = Number(info.size);
				if (prefix) {
					const bytes = yield* fill((into) => at("read", handle.read(into)), Math.min(size, maxBytes));
					yield* settled(info, { handle, bytes });
					return { _tag: "Bytes", bytes, truncated: bytes.length < size, size, mtime: info.mtime } as const;
				}
				const { bytes, total } = yield* drain((ask) => at("read", handle.readAlloc(ask)), maxBytes, size);
				yield* settled(info, { handle, bytes });
				return { _tag: "Bytes", bytes, truncated: total > maxBytes, size, mtime: info.mtime } as const;
			}),
		);
	});

/**
 * The body of {@link AtomicFile.create}, which a lock's creates share: write a synced temp beside the target and
 * publish it with a hard link, which fails when the name is taken. The temp is removed on every exit once our `open`
 * made it. `method` names the entry point in a defect and in a refusal.
 */
const createWith = (
	method: "create" | "withLock",
	target: string,
	content: string | Uint8Array,
	options: AtomicFileCreateOptions | undefined,
): Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		const mode = options?.mode;
		yield* validate(`AtomicFile.${method}`, confineTo, undefined);
		yield* validateMode(`AtomicFile.${method}`, mode);
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const at = <A, R>(operation: AtomicFileCreateStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) => AtomicFileCreateError.make({ operation, path: target, cause }));
		const exists = AtomicFileExistsError.make({ path: target });
		const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;

		let final = target;
		let confined: Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> = Effect.void;
		let checked: (
			handle: FileSystem.File,
			temp: string,
		) => Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> = () => Effect.void;
		if (typeof confineTo === "string") {
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
			final = plan.final;
			// A link at the target is an entry that exists, as it is unconfined, where the hard link refuses it.
			const again = at("confine", plan.check).pipe(
				Effect.flatMap(({ refusal }): Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> => {
					if (refusal === undefined) return Effect.void;
					if (refusal.reason === "linked-target") return Effect.fail(exists);
					return at("confine", refusing(fs, path, plan.realRoot, target, refusal, method));
				}),
			);
			confined = again;
			const named = { target, confineTo, method };
			checked = (handle, temp) =>
				at("confine", checkOpened(fs, path, handle, plan.realRoot, named)).pipe(
					Effect.andThen(again),
					Effect.andThen(at("confine", checkTemp(fs, handle, temp, named))),
				);
		}
		const suffix = yield* Random.nextIntBetween(0, 0x7fffffff);
		const temp = path.join(path.dirname(final), `.effected-${suffix.toString(36)}.tmp`);

		// As in the write: the temp is ours to remove only once our open made it, and the removal waits until it is closed.
		let opened = false;
		yield* Effect.gen(function* () {
			yield* confined;
			yield* Effect.scoped(
				Effect.gen(function* () {
					const file = yield* at(
						"open",
						fs.open(temp, mode === undefined ? { flag: "wx" } : { flag: "wx", mode }),
					).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								opened = true;
							}),
						),
						Effect.uninterruptible,
					);
					yield* checked(file, temp);
					yield* at("write", file.writeAll(bytes));
					yield* at("sync", file.sync);
				}),
			);
			if (mode !== undefined) {
				yield* confined;
				yield* at("chmod", fs.chmod(temp, mode));
			}
			yield* confined;
			// link(2) never replaces and never follows a link at the new name, so this is the exclusive step.
			yield* fs
				.link(temp, final)
				.pipe(
					Effect.catch(
						(error): Effect.Effect<never, AtomicFileCreateError | AtomicFileExistsError> =>
							error.reason._tag === "AlreadyExists" ? Effect.fail(exists) : at("link", Effect.fail(error)),
					),
				);
		}).pipe(
			Effect.ensuring(
				Effect.suspend(() => (opened ? fs.remove(temp, { force: true }).pipe(Effect.ignore) : Effect.void)),
			),
		);

		// As in the write: the file is there by now, so a failure here says so.
		if (options?.syncDirectory === true) {
			yield* syncEntry(fs, path.dirname(final)).pipe(
				Effect.mapError((cause) =>
					AtomicFileCreateError.make({ operation: "sync", replaced: true, path: target, cause }),
				),
			);
		}
	});

/** The most of a lock file that is read: this package's own is far shorter, and a longer one is not a lock it wrote. */
const LOCK_BYTES = 4096;

/**
 * A lock file's record. `token` is present on a record this package wrote and absent on one another tool wrote, which
 * is therefore never any call's own.
 */
interface Held extends AtomicFileLockHolder {
	readonly token?: string;
}

/**
 * A lock file's bytes as the holder they record, or `undefined` when they are not a lock record: JSON with a numeric
 * `pid`, a finite `at` and, when present, a string `host`. A record without a string `token` is another tool's, and
 * counts only when its `pid` names one process (a positive safe integer); this package's own may record `0`.
 */
const parseHeld = (bytes: Uint8Array): Held | undefined => {
	let value: unknown;
	try {
		value = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const { pid, host, at, token } = value as Record<string, unknown>;
	if (typeof pid !== "number" || typeof at !== "number" || !Number.isFinite(at)) return undefined;
	if (host !== undefined && typeof host !== "string") return undefined;
	const holder: AtomicFileLockHolder = host === undefined ? { pid, at } : { pid, host, at };
	if (typeof token === "string") return { ...holder, token };
	return Number.isSafeInteger(pid) && pid > 0 ? holder : undefined;
};

/** How long a lock may be held, and how far ahead it may be dated, in milliseconds. */
interface StaleLimits {
	readonly staleAfter: number;
	readonly clockSkew: number;
}

/** Whether a lock taken at `at` is stale at `now`: too old, or dated too far ahead. */
const staleAt = (at: number, now: number, limits: StaleLimits): boolean =>
	now - at > limits.staleAfter || at - now > limits.clockSkew;

/**
 * Whether a lock record is stale by its age. Another tool's record (no `token`) may date itself in seconds, which read
 * as milliseconds is decades old, so it is stale only when it is stale read both ways. Only a time near the start of
 * 1970 reads as live in seconds, so this never keeps a stale millisecond record.
 */
const staleRecord = (held: Held, now: number, limits: StaleLimits): boolean =>
	staleAt(held.at, now, limits) && (held.token !== undefined || staleAt(held.at * 1000, now, limits));

/**
 * Whether the holder a lock records is known to be gone: only with an owner to ask, for a process id that names one
 * process, recorded on this host or with no host on either side. A probe that throws settles nothing.
 */
const holderGone = (held: Held, owner: AtomicFileLockOwner | undefined): boolean => {
	if (owner === undefined || !Number.isSafeInteger(held.pid) || held.pid <= 0) return false;
	if (held.host !== undefined && owner.host !== undefined && held.host !== owner.host) return false;
	try {
		return !owner.isAlive(held.pid);
	} catch {
		return false;
	}
};

/** What a lock path holds: nothing, a lock that is held, or one that is stale, with the exact bytes that were judged. */
type LockVerdict =
	| { readonly _tag: "Gone" }
	| { readonly _tag: "Live"; readonly holder: AtomicFileLockHolder | undefined }
	| { readonly _tag: "Stale"; readonly raw: Uint8Array };

/**
 * The body of {@link AtomicFile.withLock}: take the lock (creating it, or taking a stale one over), run the effect,
 * and release the lock when the scope that holds it closes. The caller opened the span.
 */
const withLockWith = <A, E, R>(
	lock: string,
	effect: Effect.Effect<A, E, R>,
	options: AtomicFileWithLockOptions | undefined,
): Effect.Effect<A, E | AtomicFileWithLockError, R | FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		yield* validate("AtomicFile.withLock", confineTo, undefined);
		const owner = options?.owner;
		const limits: StaleLimits = {
			staleAfter: Duration.toMillis(options?.staleAfter ?? "15 minutes"),
			clockSkew: Duration.toMillis(options?.clockSkew ?? "60 seconds"),
		};
		const refreshEvery = options?.refreshEvery === undefined ? undefined : Duration.toMillis(options.refreshEvery);
		// Written so that NaN fails it too.
		if (refreshEvery !== undefined && !(refreshEvery > 0 && refreshEvery < limits.staleAfter)) {
			return yield* Effect.die(
				new Error("AtomicFile.withLock: refreshEvery must be longer than zero and shorter than staleAfter"),
			);
		}
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		const inLock = <B, R2>(operation: AtomicFileLockStep, step: Effect.Effect<B, PlatformError.PlatformError, R2>) =>
			Effect.mapError(step, (cause) => AtomicFileLockError.make({ operation, lock, cause }));
		const busy = (holder?: AtomicFileLockHolder) =>
			AtomicFileLockBusyError.make({ lock, ...(holder === undefined ? {} : { holder }) });

		// Under confineTo every later call names the lock by its real path, which the check verified link-free.
		let file = lock;
		if (typeof confineTo === "string") {
			const plan = yield* inLock("confine", planConfined(fs, path, lock, confineTo, false));
			const { refusal } = yield* inLock("confine", plan.check);
			if (refusal !== undefined) {
				// A link at the lock path is the lock path's own entry, not an escape: the same answer as without confineTo.
				if (refusal.reason === "linked-target") {
					return yield* AtomicFileLockConflictError.make({ path: lock, lock, entry: "SymbolicLink" });
				}
				return yield* inLock("confine", refusing(fs, path, plan.realRoot, lock, refusal, "withLock"));
			}
			file = plan.final;
		}
		const createOptions: AtomicFileCreateOptions = {
			...(typeof confineTo === "string" ? { confineTo } : {}),
			...(options?.mode === undefined ? {} : { mode: options.mode }),
		};

		const draws = yield* Effect.all([
			Random.nextIntBetween(0, 0x7fffffff),
			Random.nextIntBetween(0, 0x7fffffff),
			Random.nextIntBetween(0, 0x7fffffff),
		]);
		const token = draws.map((draw) => draw.toString(36)).join("");

		/** This call's lock record, dated `at`. */
		const record = (at: number): string =>
			JSON.stringify({
				pid: owner?.pid ?? 0,
				...(owner?.host === undefined ? {} : { host: owner.host }),
				at,
				token,
			});
		/** Whether a lock file's bytes are this call's own record. `token` is a string, so one without a token never is. */
		const mine = (bytes: Uint8Array): boolean => parseHeld(bytes)?.token === token;

		/** Create `entry` exclusively holding this call's record; `false` when something is already there. */
		const claim = (entry: string, operation: "create" | "takeover") =>
			Clock.currentTimeMillis.pipe(
				Effect.flatMap((now) => createWith("withLock", entry, record(now), createOptions)),
				Effect.as(true),
				Effect.catchTag("AtomicFileExistsError", () => Effect.succeed(false)),
				Effect.mapError((error) =>
					AtomicFileLockError.make({
						operation: error.operation === "confine" ? "confine" : operation,
						lock,
						cause: error.cause,
					}),
				),
			);

		/** Read `entry` as a lock: `None` when nothing is there, a conflict when it is not a regular file. */
		const readLock = (entry: string, operation: "inspect" | "takeover") =>
			inLock(operation, absentAsNone(readCapped(fs, entry, LOCK_BYTES, false, (_step, step) => step))).pipe(
				Effect.flatMap((read) =>
					Option.isSome(read) && read.value._tag === "NotRegular"
						? Effect.fail(AtomicFileLockConflictError.make({ path: lock, lock: entry, entry: read.value.entry }))
						: Effect.succeed(Option.filter(read, (found) => found._tag === "Bytes")),
				),
			);

		/** Judge what `entry` holds, by its record or, for a file that holds no record, by its modification time. */
		const inspect = (entry: string, operation: "inspect" | "takeover") =>
			Effect.gen(function* () {
				const read = yield* readLock(entry, operation);
				if (Option.isNone(read)) return { _tag: "Gone" } as const satisfies LockVerdict;
				const found = read.value;
				const now = yield* Clock.currentTimeMillis;
				const held = found.truncated ? undefined : parseHeld(found.bytes);
				if (held !== undefined) {
					if (staleRecord(held, now, limits) || holderGone(held, owner)) {
						return { _tag: "Stale", raw: found.bytes } as const satisfies LockVerdict;
					}
					const { token: _theirs, ...holder } = held;
					return { _tag: "Live", holder } as const satisfies LockVerdict;
				}
				const stale = Option.exists(found.mtime, (modified) => staleAt(modified.getTime(), now, limits));
				return stale
					? ({ _tag: "Stale", raw: found.bytes } as const satisfies LockVerdict)
					: ({ _tag: "Live", holder: undefined } as const satisfies LockVerdict);
			});

		/** Remove `entry` if it still carries this call's token; a failure is ignored. */
		const releaseMine = (entry: string) =>
			readLock(entry, "inspect").pipe(
				Effect.flatMap((read) =>
					Option.exists(read, (found) => !found.truncated && mine(found.bytes))
						? fs.remove(entry, { force: true })
						: Effect.void,
				),
				Effect.ignore,
			);

		/**
		 * Take over the stale lock whose bytes are `raw`; `true` when this call now holds the lock. Takers are serialised
		 * by the guard, the rename hands the stale file to one of them, and the read after the rename catches a lock
		 * created in the instant since the last look: that one is linked back, never removed.
		 */
		const takeOver = (raw: Uint8Array) =>
			Effect.gen(function* () {
				const guard = `${file}.takeover`;
				if (!(yield* claim(guard, "takeover"))) {
					const verdict = yield* inspect(guard, "takeover");
					if (verdict._tag === "Live") return yield* busy();
					// A taker that died holding the guard must not block the lock for good.
					if (verdict._tag === "Stale") yield* fs.remove(guard, { force: true }).pipe(Effect.ignore);
					return false;
				}
				return yield* Effect.gen(function* () {
					const again = yield* inspect(file, "takeover");
					if (again._tag !== "Stale" || !sameBytes(again.raw, raw)) return false;
					const claimed = `${file}.${token}.stale`;
					// Gone since the look: its holder released it, or a rival claimed it first.
					const moved = yield* inLock("takeover", absentAsNone(fs.rename(file, claimed)));
					if (Option.isNone(moved)) return false;
					const putBack = fs.link(claimed, file).pipe(Effect.ignore);
					const discard = fs.remove(claimed, { force: true }).pipe(Effect.ignore);
					const seen = yield* readLock(claimed, "takeover").pipe(
						Effect.onError(() => Effect.andThen(putBack, discard)),
					);
					const verified = Option.exists(seen, (found) => !found.truncated && sameBytes(found.bytes, raw));
					if (!verified) yield* putBack;
					yield* discard;
					return verified && (yield* claim(file, "create"));
				}).pipe(Effect.ensuring(releaseMine(guard)));
			});

		// The look comes first, so a held lock costs two calls and no temp file. A create that loses to a rival since
		// the look, and a stale guard cleared in one pass and taken in the next, each need another pass, so a few are
		// allowed; a miss after them is a rival at work.
		const acquire = Effect.gen(function* () {
			for (let attempt = 0; attempt < 3; attempt += 1) {
				const verdict = yield* inspect(file, "inspect");
				if (verdict._tag === "Live") return yield* busy(verdict.holder);
				if (verdict._tag === "Gone" ? yield* claim(file, "create") : yield* takeOver(verdict.raw)) return;
			}
			return yield* busy();
		});

		/**
		 * Date the lock now, if it is still this call's. The token is read and the record written through one handle, so a
		 * lock that is taken over in between is the renamed file this writes to, never the new holder's. The record is
		 * overwritten in one write that never shortens the file, spaces filling the rest, so a reader never finds it empty.
		 * Uninterruptible, so the release waits for a write that has started.
		 */
		const refresh = readCapped(
			fs,
			file,
			LOCK_BYTES,
			false,
			<B, R2>(_step: string, step: Effect.Effect<B, PlatformError.PlatformError, R2>) => step,
			{
				flag: "r+",
				settled: (_info, read) =>
					read === undefined || !mine(read.bytes)
						? Effect.void
						: Effect.gen(function* () {
								const next = new TextEncoder().encode(record(yield* Clock.currentTimeMillis));
								const padded = new Uint8Array(Math.max(next.length, read.bytes.length)).fill(0x20);
								padded.set(next);
								yield* read.handle.seek(0n, "start");
								yield* read.handle.writeAll(padded);
							}),
			},
		).pipe(Effect.ignore, Effect.uninterruptible);

		// acquireRelease arms the release in the same uninterruptible step as the attempt that took the lock. The retry sits
		// outside it, so the wait stays interruptible, and the scope is this call's own, so the effect's is left alone.
		const held = Effect.acquireRelease(acquire, () => releaseMine(file));
		const timeout = options?.timeout;
		const waited =
			timeout === undefined
				? held
				: held.pipe(
						Effect.retry({
							schedule: (options?.retry ?? Schedule.spaced("25 millis")).pipe(Schedule.upTo({ duration: timeout })),
							while: (error) => error._tag === "AtomicFileLockBusyError",
						}),
					);
		// Acquired after the lock, so the scope stops it, and waits for it to end, before it releases the lock.
		const refreshed =
			refreshEvery === undefined
				? waited
				: Effect.andThen(
						waited,
						Effect.acquireRelease(
							Effect.forkDetach(refresh.pipe(Effect.delay(refreshEvery), Effect.forever)),
							Fiber.interrupt,
						),
					);
		return yield* Effect.acquireUseRelease(
			Scope.make(),
			(scope) => Effect.andThen(Scope.provide(refreshed, scope), effect),
			(scope, exit) => Scope.close(scope, exit),
		);
	});

/** The options every entry point rejects as a defect. */
const validate = (method: string, confineTo: unknown, given: unknown): Effect.Effect<void> => {
	if (given !== undefined && given !== "follow" && given !== "replace") {
		return Effect.die(new Error(`${method}: links must be "follow" or "replace", received ${JSON.stringify(given)}`));
	}
	if (confineTo !== undefined && given === "follow") {
		return Effect.die(new Error(`${method}: links "follow" cannot be combined with confineTo`));
	}
	if (confineTo !== undefined && typeof confineTo !== "string") {
		return Effect.die(new Error(`${method}: confineTo must be a string, received ${JSON.stringify(confineTo)}`));
	}
	return Effect.void;
};

/** A `mode` that is not permission bits is a defect. */
const validateMode = (method: string, mode: unknown): Effect.Effect<void> =>
	mode !== undefined && (typeof mode !== "number" || !Number.isInteger(mode) || mode < 0 || mode > 0o7777)
		? Effect.die(new Error(`${method}: mode must be an integer from 0 to 0o7777, received ${JSON.stringify(mode)}`))
		: Effect.void;

/** The read's options: `links` is `"resolve"` or unset, and `"resolve"` needs a root. */
const validateRead = (method: string, confineTo: unknown, links: unknown): Effect.Effect<void> => {
	if (links !== undefined && links !== "resolve") {
		return Effect.die(new Error(`${method}: links must be "resolve", received ${JSON.stringify(links)}`));
	}
	if (links === "resolve" && confineTo === undefined) {
		return Effect.die(new Error(`${method}: links "resolve" requires confineTo`));
	}
	return validate(method, confineTo, undefined);
};

/**
 * A refusal as data: what {@link AtomicFile.checkConfined} and {@link AtomicFile.checkReadable} report, and the write
 * and the read turn into their `PlatformError`.
 */
interface Refusal<Reason extends AtomicFileReadRefusalReason = AtomicFileRefusalReason> {
	readonly reason: Reason;
	readonly description: string;
	readonly path: string;
	/** Where the refusing entry leads, when the check already resolved it (`resolved-elsewhere`, `resolves-outside`). */
	readonly target?: string;
	/** The target's real path, when the check already resolved it (`resolves-outside`). */
	readonly resolved?: string;
	/** Where an absent target would land, when the check already walked it (`resolves-outside` of an absent target). */
	readonly landed?: Landing;
	/** Where the link behind the refusal leads, when the check already knows (`resolves-outside`). */
	readonly linkLeads?: AtomicFileLinkLeads;
	/** The dangling link that kept the target from resolving, when the check already walked it. */
	readonly danglingLink?: string | undefined;
}

/**
 * One run of a confined check: the refusal, if any, whether the check found no entry at the target (`undefined` when it
 * did not look, under `links: "replace"`), and what the entry it found is.
 */
interface Verdict {
	readonly refusal: Refusal | undefined;
	readonly absent: boolean | undefined;
	readonly info?: FileSystem.File.Info;
}

/** What an error says about a refusal: the rule, and the sentence. */
interface Refused {
	readonly reason: AtomicFileConfinementReason;
	readonly description: string;
	readonly linkLeads?: AtomicFileLinkLeads | undefined;
	readonly danglingLink?: string | undefined;
	/** The file was replaced or removed while it was open, and no link is involved: a read may try again. */
	readonly replaced?: true;
}

/** A read's refusal that `twiceIfReplaced` may answer with another attempt. It never leaves this module. */
class Replaced<E> {
	constructor(readonly error: E) {}
}

/** Fails with a refusal, if there is one, marked `Replaced` when a read may try again. */
const settle = <E>(
	refusal: Refused | undefined,
	fail: (refusal: Refused) => Effect.Effect<never, E>,
): Effect.Effect<void, E | Replaced<E>> => {
	if (refusal === undefined) return Effect.void;
	return refusal.replaced ? Effect.mapError(fail(refusal), (error) => new Replaced(error)) : fail(refusal);
};

/**
 * A confined read, run whole once more when its file was replaced during it. Nothing of the first attempt is kept: its
 * handle is closed and its bytes were never answered. A second replacement is the refusal; any other failure is final.
 */
const twiceIfReplaced = <A, E, R>(attempt: Effect.Effect<A, E | Replaced<E>, R>): Effect.Effect<A, E, R> =>
	attempt.pipe(
		Effect.catch((error) => (error instanceof Replaced ? attempt : Effect.fail(error))),
		Effect.mapError((error) => (error instanceof Replaced ? error.error : error)),
	);

/** A confinement refusal: a `PermissionDenied` `PlatformError` from `AtomicFile` itself. */
const refuse = (target: string, refusal: Refused, method = "write"): PlatformError.PlatformError =>
	PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "AtomicFile",
		method,
		pathOrDescriptor: target,
		description: refusal.description,
		cause: {
			refusal: refusal.reason,
			...(refusal.linkLeads === undefined ? {} : { linkLeads: refusal.linkLeads }),
			...(refusal.danglingLink === undefined ? {} : { danglingLink: refusal.danglingLink }),
		},
	});

/** The refusals whose link is judged by where the whole target leads, which the check that raised them never resolved. */
const LINKED: ReadonlySet<AtomicFileConfinementReason> = new Set([
	"linked-target",
	"linked-directory",
	"resolved-elsewhere",
]);

/**
 * {@link AtomicFileLinkLeads}' rule over a target already placed: its real path (`resolved`), else where it would land
 * (`landed`), which a dangling link on the way, or no landing at all, makes `"outside"`.
 */
const leadsOf = (
	path: Path.Path,
	realRoot: string,
	resolved: string | undefined,
	landed: Landing | undefined,
): AtomicFileLinkLeads => {
	const location = resolved ?? (landed?.danglingLink === undefined ? landed?.path : undefined);
	return location !== undefined && inside(path, realRoot, location) !== undefined ? "inside" : "outside";
};

/** `realPath` of `entry`, or `undefined` when it fails: the reporting steps never fail on a lookup they only add. */
const realOrUndefined = (fs: FileSystem.FileSystem, path: Path.Path, entry: string) =>
	Effect.map(Effect.result(fs.realPath(path.resolve(entry))), (result) =>
		Result.isSuccess(result) ? result.success : undefined,
	);

/** `landing` of `target`, or `undefined` when the walk fails. */
const landingOrUndefined = (fs: FileSystem.FileSystem, path: Path.Path, target: string) =>
	Effect.map(Effect.result(landing(fs, path, path.resolve(target))), (result) =>
		Result.isSuccess(result) ? result.success : undefined,
	);

/**
 * The refusal a running operation fails with: `refuse`, after a `LINKED` refusal learns where its link leads. That is
 * one `realPath` of the target, and `landing` only when it fails, made here on the way to the failure and never in the
 * check the operation repeats. Every other refusal already carries what it knows, and costs nothing.
 */
const refusing = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	realRoot: string,
	target: string,
	refusal: Refused,
	method: string,
): Effect.Effect<never, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		if (refusal.linkLeads !== undefined || !LINKED.has(refusal.reason))
			return yield* Effect.fail(refuse(target, refusal, method));
		const resolved = yield* realOrUndefined(fs, path, target);
		const landed = resolved === undefined ? yield* landingOrUndefined(fs, path, target) : undefined;
		return yield* Effect.fail(
			refuse(
				target,
				{ ...refusal, linkLeads: leadsOf(path, realRoot, resolved, landed), danglingLink: landed?.danglingLink },
				method,
			),
		);
	});

/**
 * `target` as it lies below the root, rebuilt under the root's real path: where it resolves when no link is in the
 * way. `undefined` when it is not inside the root as passed (as given or real; the root itself is not inside).
 */
const lexicalUnder = (path: Path.Path, confineTo: string, realRoot: string, absolute: string): string | undefined => {
	const relative = relativeUnder(path, confineTo, realRoot, absolute);
	return relative === undefined ? undefined : path.join(realRoot, relative);
};

/** `absolute` relative to the root as given or as real, the one rule for "inside the root as passed". */
const relativeUnder = (path: Path.Path, confineTo: string, realRoot: string, absolute: string): string | undefined =>
	inside(path, path.resolve(confineTo), absolute) ?? inside(path, realRoot, absolute);

// The refusals, built in one place so the write, checkConfined and makeParents word each the same way.
const outside = (target: string, confineTo: string): Refusal => ({
	reason: "outside",
	description: `the target is not inside confineTo (${confineTo})`,
	path: target,
});
const linkedDirectory = (entry: string): Refusal => ({
	reason: "linked-directory",
	description: `a directory below confineTo is a symbolic link (${entry})`,
	path: entry,
});
const resolvedElsewhere = (real: string, directory: string): Refusal => ({
	reason: "resolved-elsewhere",
	description: `the target's directory resolves to ${real}, not ${directory} inside confineTo`,
	path: directory,
	target: real,
});
// The links: "resolve" read's refusals: the real target is outside the real root, or moved between the read's resolves.
// A target inside the root as passed can only be taken out by a link, so `placed` decides `linkLeads` there.
const resolvesOutside = (
	target: string,
	real: string,
	confineTo: string,
	placed: boolean,
): Refusal<"resolves-outside"> => ({
	reason: "resolves-outside",
	description: `the target resolves to ${real}, outside confineTo (${confineTo})`,
	path: target,
	target: real,
	resolved: real,
	...(placed ? { linkLeads: "outside" } : {}),
});
const wouldResolveOutside = (
	target: string,
	would: Landing,
	confineTo: string,
	placed: boolean,
): Refusal<"resolves-outside"> => ({
	reason: "resolves-outside",
	description: `the target does not exist and would resolve to ${would.path}, outside confineTo (${confineTo})`,
	path: target,
	target: would.path,
	landed: would,
	danglingLink: would.danglingLink,
	...(placed ? { linkLeads: "outside" } : {}),
});
/**
 * The target resolved to `again` after the read, not to `real`. What stands at the path now is a link unless
 * `again` is the target's own place under the root's real path (or, outside the root as passed, its own path).
 */
const resolvedAgain = (
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string },
	real: string,
	again: string,
): Refused => ({
	reason: "changed",
	description: `the target resolved to ${real} for the read and to ${again} after it`,
	linkLeads: leadsNow(path, confineTo, plan, again),
});

/** `linkLeads` of a target that resolves to `now`: none when that is its own place, so no link is on the way. */
const leadsNow = (
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string },
	now: string,
): AtomicFileLinkLeads | undefined =>
	now === (lexicalUnder(path, confineTo, plan.realRoot, plan.absolute) ?? plan.absolute)
		? undefined
		: inside(path, plan.realRoot, now) === undefined
			? "outside"
			: "inside";

/** The refusal of a file replaced or removed while it was open, which a read answers with one more attempt. */
const REPLACED: Refused = {
	reason: "changed",
	description: "the file that was opened is not the one at the path",
	replaced: true,
};

/**
 * The refusal when the entry at a path (`named`, `undefined` when nothing is there) is not the file that was opened, by
 * device and inode number. An inode number that is absent, or `0`, which a file system without them reports, compares
 * nothing: that is refused too, since "cannot tell" must never pass for "the same file". Only a mismatch is `replaced`,
 * and not when a link stands there now.
 */
const replaced = (opened: FileSystem.File.Info, named: FileSystem.File.Info | undefined): Refused | undefined => {
	if (named !== undefined) {
		const numbered = (info: FileSystem.File.Info) => Option.exists(info.ino, (ino) => ino !== 0n);
		if (!numbered(opened) || !numbered(named)) {
			return {
				reason: "changed",
				description:
					"the file that was opened cannot be compared with the one at the path: the file system gives no inode number",
			};
		}
		if (opened.dev === named.dev && Option.getOrUndefined(opened.ino) === Option.getOrUndefined(named.ino)) {
			return undefined;
		}
	}
	return named?.type === "SymbolicLink" ? { reason: REPLACED.reason, description: REPLACED.description } : REPLACED;
};

/** `lstat` of `entry`, or `undefined` when nothing is there. */
const lstatOrAbsent = (fs: FileSystem.FileSystem, entry: string) =>
	Effect.map(absentAsNone(fs.lstat(entry)), Option.getOrUndefined);

/**
 * What moved under a `links: "resolve"` read, or `undefined`: the target must resolve to the same real path again, and
 * the entry there must be the file that was opened (not asked when no handle was). A target that no longer resolves has
 * nothing at its path, as when it is removed: `replaced`, so the next attempt says what is there. One that resolves to
 * another path is not, whether or not it is inside the root: a link on the way was put there, moved or taken away.
 */
const movedSince = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	confineTo: string,
	plan: { readonly realRoot: string; readonly absolute: string; readonly real: string },
	opened: FileSystem.File.Info | undefined,
): Effect.Effect<Refused | undefined, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const again = Option.getOrUndefined(yield* absentAsNone(fs.realPath(plan.absolute)));
		if (again === undefined) return REPLACED;
		if (again !== plan.real) return resolvedAgain(path, confineTo, plan, plan.real, again);
		if (opened === undefined) return undefined;
		const refusal = replaced(opened, yield* lstatOrAbsent(fs, plan.real));
		return refusal && { ...refusal, linkLeads: leadsNow(path, confineTo, plan, again) };
	});

/** What a read of a target that does not resolve fails with: the resolve's own failure, and the dangling link behind it. */
const unresolved = (plan: { readonly notFound: PlatformError.PlatformError; readonly landed: Landing }) => ({
	cause: plan.notFound,
	...(plan.landed.danglingLink === undefined ? {} : { danglingLink: plan.landed.danglingLink }),
});

/**
 * Refuses an open temp that is not the entry at its own path, before anything is written to it: the directory it was
 * opened through is not the one that was checked.
 */
const checkTemp = (
	fs: FileSystem.FileSystem,
	handle: FileSystem.File,
	temp: string,
	named: { readonly target: string; readonly method: string },
): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const refusal = replaced(yield* handle.stat, yield* lstatOrAbsent(fs, temp));
		if (refusal !== undefined) return yield* Effect.fail(refuse(named.target, refusal, named.method));
	});

/** `absolute` relative to `base` when strictly inside it (never `base` itself), else `undefined`. */
const inside = (path: Path.Path, base: string, absolute: string): string | undefined => {
	const relative = path.relative(base, absolute);
	return relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
		? undefined
		: relative;
};

/**
 * Refuses an open file that the platform says is outside the root: the one check that sees a directory above the file
 * swapped for a link before the `open`, back for every check and again for the comparison with the entry at the path
 * (`replaced`), which nothing else sees. Only Linux answers, so anywhere else it passes. The kernel marks a file
 * replaced since the `open` ` (deleted)` at the end of its path, which is still inside. An answer that is no absolute
 * path is refused: nothing shows it to be inside.
 */
const checkOpened = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	handle: FileSystem.File,
	realRoot: string,
	named: { readonly target: string; readonly confineTo: string; readonly method: string },
): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.flatMap(truePathOf(fs, handle), (answer) =>
		Option.isNone(answer) || (path.isAbsolute(answer.value) && inside(path, realRoot, answer.value) !== undefined)
			? Effect.void
			: Effect.fail(
					refuse(
						named.target,
						{
							reason: "opened-outside",
							description: `the open file is ${answer.value}, outside confineTo (${named.confineTo})`,
							linkLeads: "outside",
						},
						named.method,
					),
				),
	);

/**
 * Where a confined target sits: the root resolved once with `realPath`, the target taken lexically inside the root (as
 * given or real; the root itself is not inside), and every directory from the root down to the target's, rebuilt under
 * the root's real path. `placed` is `undefined` when the target is not inside; `realRoot` is always there.
 */
const locate = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const realRoot = yield* fs.realPath(path.resolve(confineTo));
	const relative = relativeUnder(path, confineTo, realRoot, path.resolve(target));
	if (relative === undefined) return { realRoot, placed: undefined } as const;
	const segments = relative.split(path.sep);
	const placed = {
		directories: segments.slice(0, -1).map((_, index) => path.join(realRoot, ...segments.slice(0, index + 1))),
		directory: path.join(realRoot, ...segments.slice(0, -1)),
		final: path.join(realRoot, relative),
	} as const;
	return { realRoot, placed } as const;
});

/**
 * Plans a confined write: the real final path and the check to repeat before each path call on the temp. Every
 * directory below the root is walked with `lstat` (never followed), and the directory's `realPath` must equal the path
 * built from the root's real path, which also catches a link swapped in above the root. A refusal is data (`Refusal`);
 * a filesystem failure is the error. The write and `checkConfined` both run exactly this, so the rule has one
 * implementation. `missingParents` (`checkConfined`'s alone) ends the walk at the first missing directory, and judges
 * the one above it as the target's own would be: nothing below a missing directory can be a link.
 */
const planConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
	replaceLink: boolean,
	missingParents = false,
) {
	const { realRoot, placed } = yield* locate(fs, path, target, confineTo);
	if (placed === undefined) {
		return {
			realRoot,
			final: path.resolve(target),
			check: Effect.succeed<Verdict>({ refusal: outside(target, confineTo), absent: undefined }),
		} as const;
	}
	const { directories, directory, final } = placed;

	const refused = (refusal: Refusal): Verdict => ({ refusal, absent: undefined });
	const check: Effect.Effect<Verdict, PlatformError.PlatformError> = Effect.gen(function* () {
		let nearest = realRoot;
		for (const entry of directories) {
			const info = yield* missingParents ? lstatOrAbsent(fs, entry) : fs.lstat(entry);
			if (info === undefined) break;
			if (info.type === "SymbolicLink") return refused(linkedDirectory(entry));
			nearest = entry;
		}
		const real = yield* fs.realPath(nearest);
		if (real !== nearest) return refused(resolvedElsewhere(real, nearest));
		if (nearest !== directory) return { refusal: undefined, absent: true };
		if (replaceLink) return { refusal: undefined, absent: undefined };
		const info = yield* lstatOrAbsent(fs, final);
		if (info === undefined) return { refusal: undefined, absent: true };
		if (info.type !== "SymbolicLink") return { refusal: undefined, absent: false, info };
		return refused({ reason: "linked-target", description: "the target is a symbolic link", path: target });
	});
	return { realRoot, final, check } as const;
});

/**
 * Runs a confined write's check once and answers it as data: `checkConfined`'s answer, and `checkReadable`'s without
 * `links`. The reporting calls happen here, after the verdict, never in the check the write repeats.
 */
const answerConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
	replaceLink: boolean,
	missingParents = false,
) {
	const plan = yield* planConfined(fs, path, target, confineTo, replaceLink, missingParents);
	const { refusal, absent } = yield* plan.check;
	if (refusal !== undefined) return yield* reportRefusal(fs, path, target, plan.realRoot, refusal);
	// The check verified every directory down to the target's, so an absent target lands at plan.final: what landing
	// would answer, without walking again. Under links: "replace" the check did not look, so the answer looks once.
	const missing = absent ?? (yield* lstatOrAbsent(fs, plan.final)) === undefined;
	return missing
		? ({ _tag: "Confined", path: plan.final, root: plan.realRoot, wouldResolve: plan.final } as const)
		: ({ _tag: "Confined", path: plan.final, root: plan.realRoot } as const);
});

/**
 * Plans a `links: "resolve"` read: the root's and the target's real paths, and the refusal when the real target is not
 * strictly inside the real root. When the target's `realPath` fails `NotFound`, `landing` says where it would resolve,
 * and that is judged the same way: `real` is then `undefined`, `notFound` the resolve's own failure (what `readText`
 * fails with) and `landed` the landing with the first dangling link it followed. `readText` and `checkReadable` both
 * run exactly this. Any other filesystem failure is the error.
 */
const planResolved = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const realRoot = yield* fs.realPath(path.resolve(confineTo));
	const absolute = path.resolve(target);
	const placed = lexicalUnder(path, confineTo, realRoot, absolute) !== undefined;
	const resolved = yield* Effect.result(fs.realPath(absolute));
	if (Result.isSuccess(resolved)) {
		const real = resolved.success;
		const refusal =
			inside(path, realRoot, real) === undefined ? resolvesOutside(target, real, confineTo, placed) : undefined;
		return { realRoot, absolute, real, refusal } as const;
	}
	if (resolved.failure.reason._tag !== "NotFound") return yield* Effect.fail(resolved.failure);
	const landed = yield* landing(fs, path, absolute);
	const refusal =
		inside(path, realRoot, landed.path) === undefined
			? wouldResolveOutside(target, landed, confineTo, placed)
			: undefined;
	return { realRoot, absolute, real: undefined, notFound: resolved.failure, landed, refusal } as const;
});

/**
 * Where `absolute`, which does not resolve, would land: the one resolver behind every `wouldResolve`. It walks up with
 * `realPath` to the nearest ancestor that resolves, then `lstat`s the first missing entry below it. No entry there means
 * the rest is missing too, and the answer is that real ancestor joined with the remaining segments. A symbolic link
 * there is dangling (else the ancestor walk would have resolved it): its text is read and taken against the real
 * ancestor, the remaining segments are appended, and that path is resolved, walking again when it too does not
 * resolve. Every step is the filesystem's own resolution; a cycle fails with its `ELOOP`, so there is no hop budget.
 * A cycle the filesystem does not see is the walk meeting a dangling link it already followed (`alias ->
 * missing/../alias` with `missing` absent answers `NotFound`, and its text taken lexically is the link again): from
 * there the walk can only repeat, so it fails with the `NotFound` that sent it back. `danglingLink` is the first such
 * link the walk followed, named by its entry (the real ancestor joined with its own name), never by its text; a deeper
 * link in the same chain is not reported.
 */
const landing = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	absolute: string,
): Effect.Effect<Landing, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const followed = new Set<string>();
		let target = absolute;
		let danglingLink: string | undefined;
		let notFound: PlatformError.PlatformError | undefined;
		while (true) {
			const rest: Array<string> = [];
			let ancestor = target;
			let real: string | undefined;
			while (real === undefined) {
				const parent = path.dirname(ancestor);
				rest.unshift(path.basename(ancestor));
				const result = yield* Effect.result(fs.realPath(parent));
				if (Result.isSuccess(result)) real = result.success;
				else if (result.failure.reason._tag !== "NotFound" || parent === path.dirname(parent)) {
					return yield* Effect.fail(result.failure);
				}
				ancestor = parent;
			}
			const [first = "", ...below] = rest;
			const entry = path.join(real, first);
			const info = yield* Effect.result(fs.lstat(entry));
			if (Result.isFailure(info) && info.failure.reason._tag !== "NotFound") return yield* Effect.fail(info.failure);
			if (Result.isFailure(info) || info.success.type !== "SymbolicLink") {
				return { path: path.join(real, ...rest), danglingLink };
			}
			// Only a failed realPath of the previous target leads back here, so `notFound` is set whenever this fires.
			if (notFound !== undefined && followed.has(entry)) return yield* Effect.fail(notFound);
			followed.add(entry);
			danglingLink ??= entry;
			const next = path.join(path.resolve(real, yield* fs.readLink(entry)), ...below);
			const resolved = yield* Effect.result(fs.realPath(next));
			if (Result.isSuccess(resolved)) return { path: resolved.success, danglingLink };
			if (resolved.failure.reason._tag !== "NotFound") return yield* Effect.fail(resolved.failure);
			notFound = resolved.failure;
			target = next;
		}
	});

/** Where `landing` places a target, and the first dangling link it followed to get there. */
interface Landing {
	readonly path: string;
	readonly danglingLink: string | undefined;
}

/**
 * A refusal as the `Refused` answer: the root's real path, where the refusing entry leads (`target`) and where the
 * whole target leads (`resolved`). Each is one `realPath`, made only when the check has not already found it; a failed
 * one (a dangling link, an absent file) omits the field, since the refusal stands either way. When `resolved` is
 * absent, `landing` places the target (`wouldResolve`, `danglingLink`), unless the check already walked it.
 */
const reportRefusal = <Reason extends AtomicFileReadRefusalReason>(
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	root: string,
	refusal: Refusal<Reason>,
): Effect.Effect<AtomicFileConfinement<Reason>> =>
	Effect.gen(function* () {
		const real = (entry: string) => realOrUndefined(fs, path, entry);
		const leads = refusal.reason === "outside" ? undefined : (refusal.target ?? (yield* real(refusal.path)));
		// A linked target's entry is the target itself, so the one realPath answers both. A refusal that already walked
		// an absent target knows it does not resolve.
		const resolved =
			refusal.landed !== undefined
				? undefined
				: refusal.reason === "linked-target"
					? leads
					: (refusal.resolved ?? (yield* real(target)));
		const landed = refusal.landed ?? (resolved === undefined ? yield* landingOrUndefined(fs, path, target) : undefined);
		const wouldResolve = landed?.path;
		const danglingLink = landed?.danglingLink;
		// Derived from what this answer already resolved, so it costs no call of its own.
		const linkLeads =
			refusal.linkLeads ?? (LINKED.has(refusal.reason) ? leadsOf(path, root, resolved, landed) : undefined);
		return {
			_tag: "Refused",
			reason: refusal.reason,
			description: refusal.description,
			path: refusal.path,
			root,
			...(leads === undefined ? {} : { target: leads }),
			...(resolved === undefined ? {} : { resolved }),
			...(wouldResolve === undefined ? {} : { wouldResolve }),
			...(danglingLink === undefined ? {} : { danglingLink }),
			...(linkLeads === undefined ? {} : { linkLeads }),
		} as const;
	});

/**
 * Creates the missing directories between a confined root and the target's directory, one level at a time, refusing
 * with the same descriptions the confinement check uses. Each existing level is `lstat`ed and must not be a link; each
 * missing level is created with a non-recursive `makeDirectory` (an `AlreadyExists` race is accepted), then `lstat`ed
 * and `realPath`ed again, so a link swapped in at that level or above it is refused before anything deeper is created.
 */
const makeParentsConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const { realRoot, placed: located } = yield* locate(fs, path, target, confineTo);
	const fail = (refusal: Refusal) => refusing(fs, path, realRoot, target, refusal, "makeParents");
	if (located === undefined) return yield* fail(outside(target, confineTo));
	for (const entry of located.directories) {
		const before = yield* Effect.result(fs.lstat(entry));
		if (Result.isSuccess(before)) {
			if (before.success.type === "SymbolicLink") return yield* fail(linkedDirectory(entry));
			continue;
		}
		if (before.failure.reason._tag !== "NotFound") return yield* Effect.fail(before.failure);
		yield* fs
			.makeDirectory(entry)
			.pipe(Effect.catch((error) => (error.reason._tag === "AlreadyExists" ? Effect.void : Effect.fail(error))));
		const after = yield* fs.lstat(entry);
		if (after.type === "SymbolicLink") return yield* fail(linkedDirectory(entry));
		const real = yield* fs.realPath(entry);
		if (real !== entry) return yield* fail(resolvedElsewhere(real, entry));
	}
	const real = yield* fs.realPath(located.directory);
	if (real !== located.directory) return yield* fail(resolvedElsewhere(real, located.directory));
});
