// `AtomicFile.withLock`'s options, what a lock records, and the errors it fails with.

import type * as Duration from "effect/Duration";
import type * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import type * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "./AtomicFileConfinement.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { withCause } from "./internal/atomicFile/withCause.js";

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
 * file, the rename that claims the stale file, the read that verifies it and the link that puts back a lock claimed by
 * mistake. Releasing the lock never fails: a failed release is ignored.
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
 * Every failure of {@link AtomicFile.withLock} apart from the effect's own: the lock is held, the lock path holds
 * something that is not a lock file ({@link AtomicFileLockConflictError}, its `path` the lock as passed and its
 * `lock` the entry found), or a filesystem call failed.
 *
 * @public
 */
export type AtomicFileWithLockError = AtomicFileLockBusyError | AtomicFileLockConflictError | AtomicFileLockError;
