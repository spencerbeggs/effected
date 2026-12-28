// The options, answers and errors of `AtomicFile`'s reads: `readText`, `readBytes` and `readPrefix`.

import type * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "./AtomicFileConfinement.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { withCause } from "./internal/atomicFile/withCause.js";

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
