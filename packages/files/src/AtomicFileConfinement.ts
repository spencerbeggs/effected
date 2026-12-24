// The vocabulary of `confineTo`, shared by every confined `AtomicFile` call: the options of the checks, the reasons a
// path is refused for, and the answers the checks give.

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
