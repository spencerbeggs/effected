// `AtomicFile.create`'s options, and the errors it fails with.

import type * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "./AtomicFileConfinement.js";
import { linkLeadsOf, reasonOf, refused } from "./internal/atomicFile/refusal.js";
import { withCause } from "./internal/atomicFile/withCause.js";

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
