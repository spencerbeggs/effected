// Atomic replacement of one file: write a temp file beside the target, sync it,
// then rename it into place, so a reader or a crash sees the old content or the
// new content and never a truncated file. A target the caller may not write is
// refused first, as a plain write would. A symlinked target is followed by
// default or replaced on request; a link realPath cannot follow is written
// through directly when following. A confined write (confineTo) refuses a link
// at the target or at any directory between the root and the target, and checks
// again immediately before the rename; checkConfined runs that check alone and
// answers it as data, and makeParents creates missing parents under the same
// rule (write itself never creates one). FileSystem and Path arrive through R; this
// package owns no filesystem backend.

import { Effect, FileSystem, Path, PlatformError, Random, Result } from "effect";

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
	 * restores an existing mode (itself a path call), and once more immediately
	 * before the rename: every directory below the root is still not a link, the
	 * directory's `realPath` still equals the planned real path (so it is still
	 * inside the root's real path), and the target has not become a link. Any
	 * refusal fails a `PlatformError` whose reason is a `SystemError` tagged
	 * `PermissionDenied`, with `module: "AtomicFile"` and `method: "write"`, so
	 * an adopter's existing `mapError` keeps working and a confinement refusal
	 * is told apart from the filesystem's own by its `module`. To test the rule
	 * without writing, use {@link AtomicFile.checkConfined}, which runs the same
	 * check and reports a refusal as data with the same `description`.
	 *
	 * What it closes: a link at the target or at any parent below the root that
	 * exists when the write starts, or is swapped in before the last check ahead
	 * of the temp's `open`; and a rename through a link swapped in while the temp
	 * is written. What it does not close: core `FileSystem` names files by path,
	 * with no directory handle (`openat`/`renameat`), so each path call resolves
	 * its parents afresh. A parent swapped for a link in the instant between the
	 * check and the temp's `open` makes the open create the temp, with the full
	 * content, at the link's destination, outside the root; the next check then
	 * refuses. A swap in the instant between the last check and the `rename`
	 * still lands the rename through the new link. Each window is a few system
	 * calls wide, instead of the whole write.
	 *
	 * After a refusal the temp is removed by the same path it was created by.
	 * When a parent was swapped before the `open`, that path still reaches the
	 * temp at the link's destination, so the content does not stay outside the
	 * root. When a parent was moved after the `open`, the path now leads through
	 * the link instead, the removal finds nothing there (the name is random and
	 * was created exclusively), and a `.effected-*.tmp` file remains in the
	 * directory that was moved, still inside the root. A hard link at the target
	 * is not a symbolic link and is replaced as usual. The root itself is not
	 * re-resolved: a link swapped in above the root is caught only because the
	 * directory's `realPath` stops matching.
	 */
	readonly confineTo?: string;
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
 * The answer of {@link AtomicFile.checkConfined}: the write would land at
 * `path`, or it would be refused.
 *
 * @public
 */
export type AtomicFileConfinement =
	| {
			/** The write would be allowed. */
			readonly _tag: "Confined";
			/** The real path the write would replace: the target below the root's real path. */
			readonly path: string;
	  }
	| {
			/** The write would be refused. */
			readonly _tag: "Refused";
			/** The rule that refused it. */
			readonly reason: AtomicFileRefusalReason;
			/**
			 * A readable sentence, exactly the `description` of the `PlatformError` the
			 * write fails with.
			 */
			readonly description: string;
			/**
			 * The entry that refused it: the target as passed (`"outside"`,
			 * `"linked-target"`), or the linked or misplaced directory, which is
			 * spelled under the root's real path rather than the path the caller
			 * passed (under a symlinked temp directory the two differ).
			 */
			readonly path: string;
			/**
			 * Where the refusing entry leads: its `realPath`, when `reason` is
			 * `"linked-directory"`, `"linked-target"` or `"resolved-elsewhere"` and
			 * the entry resolves.
			 *
			 * @remarks
			 * Absent for `"outside"`, and absent when `realPath` fails on the entry
			 * (a dangling link, say): that failure is not reported, since the
			 * refusal stands either way. For `"resolved-elsewhere"` it is the real
			 * path the check already found, so it is always present there.
			 *
			 * Compare it against the root's real path to word the refusal: a link
			 * whose target stays inside the root ("c/alias.md is a link to
			 * a/one.md") reads differently from one that leaves it.
			 *
			 * It is the real path of the refusing entry only, never of the whole
			 * target. The check refuses at the first linked directory from the
			 * root down, and the entries below it may be links too, so appending
			 * the rest of the target to a `"linked-directory"` `target` does not
			 * give where the file really is: resolve the full target for that.
			 * Only for `"linked-target"` is it the file's own destination. Like the whole
			 * answer it is a snapshot, read once after the verdict; the link can
			 * change before anyone acts on it.
			 */
			readonly target?: string;
	  };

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
	 *
	 * After the read the target is resolved again and must still resolve to the
	 * same real path, so content read through a link swapped in between the two
	 * is refused, never returned.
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
	 * Replace `target` with `content` so that a crash leaves the old content or
	 * the new content, whole. Under the default `links: "follow"`, a link
	 * `realPath` cannot follow is the one exception: it is written through
	 * directly.
	 *
	 * @remarks
	 * The content goes to a temp file named `.effected-<random>.tmp` in the
	 * target's directory, is synced, and is renamed over the target. A failure or
	 * an interruption before the rename removes the temp and leaves the target
	 * untouched. A temp name that is already taken fails `AlreadyExists` and leaves
	 * that file alone.
	 *
	 * A symlinked target keeps its link by default: the write lands on the file
	 * the link points to. Pass `{ links: "replace" }` to replace the link itself
	 * instead, live or dangling, without touching what it points to; see
	 * {@link AtomicFileOptions}. An existing file keeps its permission bits, and
	 * one the caller may not write is refused with `PermissionDenied` before any
	 * temp is created. A string is written as UTF-8 and bytes are written
	 * verbatim. Parent directories are not created; an absent parent fails
	 * `NotFound`. A confined writer that needs them creates them first with
	 * {@link AtomicFile.makeParents}.
	 *
	 * Limits:
	 *
	 * - The directory needs write permission. A read-only directory fails loudly;
	 *   there is no non-atomic fallback.
	 * - A hard link is broken: the target's name gets a new inode, and other names
	 *   for the old one keep the old content.
	 * - The directory is not synced, so the rename itself may not survive power
	 *   loss.
	 * - A rename creates a new inode, so ownership, ACLs and extended attributes
	 *   of the old file are not kept.
	 * - A killed process can leave a `.effected-*.tmp` file behind.
	 * - Under `"follow"`, a link `realPath` cannot follow (dangling, or with a
	 *   symlink before `..` in its text under Node) is written through directly,
	 *   without atomicity.
	 * - Windows can refuse the rename while a reader holds the file.
	 *
	 * Pass `{ confineTo: root }` to keep the write inside `root`: a symbolic link
	 * at the target, or at any directory between `root` and the target, is
	 * refused, and the check runs again before the temp is opened and immediately
	 * before the rename. See {@link AtomicFileOptions.confineTo} for what that
	 * does and does not close.
	 *
	 * The `FileSystem` calls, in order, so a test can place a race between two
	 * of them. `check` is the confinement check: `lstat` of each directory below
	 * the root from the top down, `realPath` of the target's directory, then
	 * `lstat` of the target (skipped under `links: "replace"`); a refusal stops
	 * it at the call that refused. `open` yields a file whose `writeAll` and
	 * `sync` run next, and `chmod` runs only when the target exists.
	 *
	 * - Unconfined, `"follow"`: `realPath(target)`, then `stat` of the real
	 *   path, `access` (existing target only), `open` of the temp, `writeAll`,
	 *   `sync`, `chmod`, `rename`. When `realPath` fails `NotFound`, `readLink`
	 *   runs next: a link answers with `writeFile(target)` and nothing else;
	 *   otherwise the write continues at `stat(target)`.
	 * - Unconfined, `"replace"`: `lstat(target)`, `access`, `open`, `writeAll`,
	 *   `sync`, `chmod`, `rename`.
	 * - Confined: `realPath(root)`, `check`, `lstat` of the real target,
	 *   `access`, `check`, `open`, `writeAll`, `sync`, `check`, `chmod`,
	 *   `check`, `rename`.
	 *
	 * Any failure after `open` succeeded ends with `remove` of the temp.
	 *
	 * @param target - The file to replace or create.
	 * @param content - The complete new content.
	 * @param options - How a symbolic link at `target` is treated, and the root a
	 * confined write must stay inside.
	 * @returns An `Effect` that completes once `target` holds `content`, or fails
	 * with the `PlatformError` of the step that failed, or of the confinement
	 * check that refused it.
	 */
	static readonly write: (
		target: string,
		content: string | Uint8Array,
		options?: AtomicFileOptions,
	) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"AtomicFile.write",
	)(function* (target: string, content: string | Uint8Array, options?: AtomicFileOptions) {
		const confineTo = options?.confineTo;
		const given = options?.links;
		yield* validate("AtomicFile.write", confineTo, given);
		// Unset under confineTo, a link at the target is refused rather than followed or replaced.
		const links = given ?? (confineTo === undefined ? "follow" : "refuse");
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;

		let final = target;
		// Under confineTo, the check to repeat before each path call on the temp.
		let verify: Effect.Effect<void, PlatformError.PlatformError> | undefined;
		if (confineTo !== undefined) {
			const plan = yield* planConfined(fs, path, target, confineTo, links === "replace");
			const verdict = yield* plan.check;
			if (verdict !== undefined) return yield* Effect.fail(refuse(target, verdict.description));
			final = plan.final;
			verify = plan.check.pipe(
				Effect.flatMap((again) => (again === undefined ? Effect.void : Effect.fail(refuse(target, again.description)))),
			);
		} else if (links === "follow") {
			// The rename must land on the file behind any symlinks, so the link survives. A link realPath cannot follow is
			// written through, which leaves its resolution to the filesystem: Node's realpath applies link text lexically.
			const real = yield* Effect.result(fs.realPath(target));
			if (Result.isFailure(real)) {
				if (real.failure.reason._tag !== "NotFound") return yield* Effect.fail(real.failure);
				const link = yield* Effect.result(fs.readLink(target));
				if (Result.isSuccess(link)) return yield* fs.writeFile(target, bytes);
			} else {
				final = real.success;
			}
		}

		// The mode comes from the inode the rename replaces: the resolved file under "follow" (stat), the entry at the target
		// itself otherwise (lstat). A link being replaced is not a file whose mode or writability matters, so it
		// contributes neither, and the file it points to is never consulted.
		const mode = yield* (links === "follow" ? fs.stat(final) : fs.lstat(final)).pipe(
			Effect.map((info): number | undefined => (info.type === "SymbolicLink" ? undefined : info.mode & 0o7777)),
			Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(undefined) : Effect.fail(error))),
		);
		// A rename needs only the directory's permission, so without this a read-only file would be replaced where a plain
		// write refuses. Ask the platform, never the mode bits: ACLs and ownership decide too.
		if (mode !== undefined) yield* fs.access(final, { writable: true });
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
					const file = yield* fs.open(temp, mode === undefined ? { flag: "wx" } : { flag: "wx", mode }).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								opened = true;
							}),
						),
						Effect.uninterruptible,
					);
					yield* file.writeAll(bytes);
					yield* file.sync;
				}),
			);
			// open's mode is subject to umask, so it can land narrower than the original.
			if (mode !== undefined) {
				yield* confined;
				yield* fs.chmod(temp, mode);
			}
			yield* confined;
			yield* fs.rename(temp, final);
		}).pipe(Effect.onError(() => (opened ? fs.remove(temp, { force: true }).pipe(Effect.ignore) : Effect.void)));
	});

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
	 * `links: "replace"`), stopping at the call that refused. A
	 * `"linked-directory"` or `"linked-target"` refusal then makes one more
	 * call, `realPath` of the refusing entry, for `target`; no other answer
	 * does, so the write, which repeats the check, makes none of it.
	 *
	 * @param target - The file a confined write would replace or create.
	 * @param options - The root, and whether a link at the target would be
	 * replaced.
	 * @returns An `Effect` of `Confined` with the real path the write would
	 * replace, or `Refused` with the reason, its readable description and the
	 * entry that refused it.
	 */
	static readonly checkConfined: (
		target: string,
		options: AtomicFileConfineOptions,
	) => Effect.Effect<AtomicFileConfinement, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"AtomicFile.checkConfined",
	)(function* (target: string, options: AtomicFileConfineOptions) {
		const confineTo: string | undefined = options?.confineTo;
		const given: string | undefined = options?.links;
		if (confineTo === undefined) {
			return yield* Effect.die(new Error("AtomicFile.checkConfined: confineTo is required"));
		}
		yield* validate("AtomicFile.checkConfined", confineTo, given);
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const plan = yield* planConfined(fs, path, target, confineTo, given === "replace");
		const verdict = yield* plan.check;
		if (verdict === undefined) return { _tag: "Confined", path: plan.final } as const;
		// Where the refusing link leads, read once here and never in the check the write repeats. resolved-elsewhere
		// already carries it; a link realPath cannot follow is still refused, so its failure is no error.
		const leads =
			verdict.reason === "outside" || verdict.target !== undefined
				? undefined
				: yield* Effect.result(fs.realPath(path.resolve(verdict.path)));
		return {
			_tag: "Refused",
			...verdict,
			...(leads !== undefined && Result.isSuccess(leads) ? { target: leads.success } : {}),
		} as const;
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
		"AtomicFile.makeParents",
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
	 * Decoding is strict: bytes that are not valid UTF-8 fail with a
	 * `PlatformError` whose reason is a `SystemError` tagged `InvalidData`, with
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
	 * after it, so content read through a link swapped in between the two is
	 * refused, never returned. A refusal fails a `PlatformError` whose reason
	 * is a `SystemError` tagged `PermissionDenied`, with `module: "AtomicFile"`,
	 * `method: "readText"` and the `description`
	 * {@link AtomicFile.checkConfined} reports for the same path. An absent
	 * root or directory fails `NotFound`, as the write does.
	 *
	 * Pass `links: "resolve"` with `confineTo` to judge by real paths instead,
	 * following links: see {@link AtomicFileReadOptions.links}. A refusal is
	 * the same `PermissionDenied` with `method: "readText"`.
	 *
	 * The `FileSystem` calls, in order; the file is read with `readFile`, never
	 * `open`:
	 *
	 * - Unconfined: `readFile(target)`.
	 * - Confined: `realPath(root)`, the write's check (`lstat` of each directory
	 *   below the root from the top down, `realPath` of the target's directory,
	 *   `lstat` of the target), `readFile` of the real target, the check again.
	 * - Confined, `links: "resolve"`: `realPath(root)`, `realPath(target)`,
	 *   `readFile` of that real path, `realPath(target)` again.
	 *
	 * @param target - The file to read.
	 * @param options - The root a confined read must stay inside.
	 * @returns An `Effect` of the text and whether it starts with a byte order
	 * mark, or the `PlatformError` of the failed read, decode or confinement
	 * check.
	 */
	static readonly readText: (
		target: string,
		options?: AtomicFileReadOptions,
	) => Effect.Effect<AtomicFileText, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"AtomicFile.readText",
	)(function* (target: string, options?: AtomicFileReadOptions) {
		const confineTo: unknown = options?.confineTo;
		const links: unknown = options?.links;
		if (links !== undefined && links !== "resolve") {
			return yield* Effect.die(
				new Error(`AtomicFile.readText: links must be "resolve", received ${JSON.stringify(links)}`),
			);
		}
		if (links === "resolve" && confineTo === undefined) {
			return yield* Effect.die(new Error(`AtomicFile.readText: links "resolve" requires confineTo`));
		}
		yield* validate("AtomicFile.readText", confineTo, undefined);
		const fs = yield* FileSystem.FileSystem;
		const refuseRead = (description: string) => Effect.fail(refuse(target, description, "readText"));
		let bytes: Uint8Array;
		if (typeof confineTo === "string" && links === "resolve") {
			const path = yield* Path.Path;
			const realRoot = yield* fs.realPath(path.resolve(confineTo));
			const absolute = path.resolve(target);
			const real = yield* fs.realPath(absolute);
			if (inside(path, realRoot, real) === undefined) return yield* refuseRead(resolvesOutside(real, confineTo));
			bytes = yield* fs.readFile(real);
			// A link swapped in between the resolve and the read could have redirected it: resolve again before answering.
			const again = yield* fs.realPath(absolute);
			if (again !== real) return yield* refuseRead(resolvedAgain(real, again));
		} else if (typeof confineTo === "string") {
			const path = yield* Path.Path;
			// A read never replaces a link, so a link at the target is refused, as on a confined write with links unset.
			const plan = yield* planConfined(fs, path, target, confineTo, false);
			const enforce = plan.check.pipe(
				Effect.flatMap((verdict) => (verdict === undefined ? Effect.void : refuseRead(verdict.description))),
			);
			yield* enforce;
			bytes = yield* fs.readFile(plan.final);
			// A link swapped in between the check and the read could have redirected it: check again before answering.
			yield* enforce;
		} else {
			bytes = yield* fs.readFile(target);
		}
		const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
		const text = yield* Effect.try({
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
		});
		return { text, bom };
	});
}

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

/** A refusal as data: what {@link AtomicFile.checkConfined} reports and the write turns into its `PlatformError`. */
interface Refusal {
	readonly reason: AtomicFileRefusalReason;
	readonly description: string;
	readonly path: string;
	/** Where the refusing entry leads, when the check already resolved it (`resolved-elsewhere`). */
	readonly target?: string;
}

/** A confinement refusal: a `PermissionDenied` `PlatformError` from `AtomicFile` itself. */
const refuse = (target: string, description: string, method = "write"): PlatformError.PlatformError =>
	PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "AtomicFile",
		method,
		pathOrDescriptor: target,
		description,
	});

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
const resolvesOutside = (real: string, confineTo: string): string =>
	`the target resolves to ${real}, outside confineTo (${confineTo})`;
const resolvedAgain = (real: string, again: string): string =>
	`the target resolved to ${real} for the read and to ${again} after it`;

/** `absolute` relative to `base` when strictly inside it (never `base` itself), else `undefined`. */
const inside = (path: Path.Path, base: string, absolute: string): string | undefined => {
	const relative = path.relative(base, absolute);
	return relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
		? undefined
		: relative;
};

/**
 * Where a confined target sits: the root resolved once with `realPath`, the target taken lexically inside the root (as
 * given or real; the root itself is not inside), and every directory from the root down to the target's, rebuilt under
 * the root's real path. `undefined` when the target is not inside.
 */
const locate = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const root = path.resolve(confineTo);
	const realRoot = yield* fs.realPath(root);
	const absolute = path.resolve(target);
	const relative = inside(path, root, absolute) ?? inside(path, realRoot, absolute);
	if (relative === undefined) return undefined;
	const segments = relative.split(path.sep);
	return {
		directories: segments.slice(0, -1).map((_, index) => path.join(realRoot, ...segments.slice(0, index + 1))),
		directory: path.join(realRoot, ...segments.slice(0, -1)),
		final: path.join(realRoot, relative),
	} as const;
});

/**
 * Plans a confined write: the real final path and the check to repeat before each path call on the temp. Every
 * directory below the root is walked with `lstat` (never followed), and the directory's `realPath` must equal the path
 * built from the root's real path, which also catches a link swapped in above the root. A refusal is data (`Refusal`);
 * a filesystem failure is the error. The write and `checkConfined` both run exactly this, so the rule has one
 * implementation.
 */
const planConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
	replaceLink: boolean,
) {
	const located = yield* locate(fs, path, target, confineTo);
	if (located === undefined) {
		return {
			final: path.resolve(target),
			check: Effect.succeed<Refusal | undefined>(outside(target, confineTo)),
		} as const;
	}
	const { directories, directory, final } = located;

	const check: Effect.Effect<Refusal | undefined, PlatformError.PlatformError> = Effect.gen(function* () {
		for (const entry of directories) {
			const info = yield* fs.lstat(entry);
			if (info.type === "SymbolicLink") return linkedDirectory(entry);
		}
		const real = yield* fs.realPath(directory);
		if (real !== directory) return resolvedElsewhere(real, directory);
		if (!replaceLink) {
			const info = yield* Effect.result(fs.lstat(final));
			if (Result.isFailure(info)) {
				if (info.failure.reason._tag !== "NotFound") return yield* Effect.fail(info.failure);
			} else if (info.success.type === "SymbolicLink") {
				return { reason: "linked-target", description: "the target is a symbolic link", path: target } as const;
			}
		}
		return undefined;
	});
	return { final, check } as const;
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
	const fail = (refusal: Refusal) => Effect.fail(refuse(target, refusal.description, "makeParents"));
	const located = yield* locate(fs, path, target, confineTo);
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
