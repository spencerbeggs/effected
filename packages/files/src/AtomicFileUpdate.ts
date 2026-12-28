// `AtomicFile.update`'s options, and the errors it fails with.

import type * as Duration from "effect/Duration";
import type * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import type * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "./AtomicFileConfinement.js";
import type { AtomicFileLockConflictError } from "./AtomicFileLock.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { withCause } from "./internal/atomicFile/withCause.js";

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
	 * path is checked by the same rule before each attempt to create it and again before it is removed: a directory above
	 * it that became a link during the wait is refused, and a refused removal leaves the lock file where its directory
	 * went. The read tries once more when the file is replaced during it; the write never does. Every refusal is the same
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
