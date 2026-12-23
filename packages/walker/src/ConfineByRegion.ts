// Containment by region: `confineReal` asks where a path ends, this module
// asks which links led there. The rules live once, in
// `internal/regionMachine.ts`; this module only maps the outcome.

import type { PlatformError } from "effect";
import { Effect, FileSystem, Path, Result, Schema } from "effect";
import type { WalkerSyncFileSystem, WalkerSyncOps } from "./DescendSync.js";
import type { RegionOutcome } from "./internal/regionMachine.js";
import { confineByRegionMachine, confinePreparedMachine, prepareRegionsMachine } from "./internal/regionMachine.js";
import { runUpward, runUpwardSync } from "./internal/upwardDrivers.js";

/**
 * A directory tree whose links must not lead out of it, such as a repository
 * mounted inside a project.
 *
 * @public
 */
export interface ConfineRegion {
	/** The name an answer or a refusal gives the region. */
	readonly name: string;
	/**
	 * The absolute path of the region's directory. The directory counts, not
	 * the spelling: it is recognised under another case, or when this path goes
	 * through a link on its way. When the last segment is itself a link, every
	 * call is refused as `unresolvable`. Where no directory is there, because
	 * nothing is or a file is, the region holds nothing.
	 */
	readonly real: string;
}

/**
 * Options for {@link confineByRegion} and {@link confineByRegionSync}.
 *
 * @public
 */
export interface ConfineByRegionOptions {
	/**
	 * The regions. They may nest, touch or share a directory; a link belongs to
	 * the innermost one that holds it, the last listed among those that share a
	 * directory. With none, the path is only resolved.
	 */
	readonly regions: ReadonlyArray<ConfineRegion>;
}

/**
 * Where a path leads, once no link on the way left its region.
 *
 * @public
 */
export interface RegionPath {
	/**
	 * The real path, spelled as the walk reached it; for a path that does not
	 * exist, of the part that does, with the rest appended.
	 */
	readonly real: string;
	/** Whether anything lives at `real`. */
	readonly exists: boolean;
	/** The names of the regions that contain `real`, outermost first; those that share a directory, as listed. */
	readonly within: ReadonlyArray<string>;
}

/**
 * Why {@link confineByRegion} refused a path.
 *
 * @remarks
 * - `leaves` — a link stored in a region ends outside that region.
 * - `unresolvable` — a link stored in a region leads to nothing or into a
 *   loop, or the walk met more than 40 links, or a path or a link's text
 *   that names nothing it can check: a NUL character, or on win32 a segment
 *   the platform reserves, a drive-relative or driveless form, or a device
 *   path such as `\\?\C:\x`. Also a region whose own path is a link, which
 *   the tree around it may have put there; `link` is that path.
 *   Also a directory that may be a region under another spelling, on a
 *   platform that gives nothing to tell by.
 * - `unreadable` — a link, a segment or a region's own entry could not be
 *   read, so nothing shows where the path leads. The failure rides in the
 *   error's `cause`.
 *
 * @public
 */
export const RegionEscapeReason = Schema.Literals(["leaves", "unresolvable", "unreadable"]);

/**
 * The decoded type of {@link (RegionEscapeReason:variable)}.
 *
 * @public
 */
export type RegionEscapeReason = typeof RegionEscapeReason.Type;

/** The predicate of each refusal's message. */
const REASON_TEXT: Readonly<Record<RegionEscapeReason, string>> = {
	leaves: "leads out of it",
	unresolvable: "cannot be resolved",
	unreadable: "cannot be read",
};

/**
 * A path goes through a link that leaves the region storing it, or through
 * something that hides whether it does.
 *
 * @remarks
 * `region` tells whose fault it is. With one, the content of that region
 * stopped the walk, or what lies at the region's own path: a refusal to report
 * against the mounted tree. Without
 * one, the caller's own part of the filesystem did. The paths are carried
 * verbatim, and the message renders them JSON-quoted so a control character
 * in a mounted tree's file name cannot forge a log line.
 *
 * @public
 */
export class RegionEscapeError extends Schema.TaggedError<RegionEscapeError>()("RegionEscapeError", {
	/** The path to resolve, exactly as the caller passed it. */
	target: Schema.String,
	/** The name of the region at fault; absent when the failure lies in no region. */
	region: Schema.optionalKey(Schema.String),
	/**
	 * What stopped the walk: the link, or for an unreadable path the segment, as
	 * a real directory and a name. It is `target` as it was passed when that
	 * itself holds a NUL character or a name win32 reserves, and the region's
	 * own path when that is a link or cannot be read.
	 */
	link: Schema.String,
	/** Why the path was refused. */
	reason: RegionEscapeReason,
	/** The filesystem failure behind the refusal, when there was one. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		const link = `${this.reason === "leaves" ? "the link " : ""}${JSON.stringify(this.link)}`;
		const region = this.region === undefined ? "" : ` of region ${JSON.stringify(this.region)}`;
		return `the path ${JSON.stringify(this.target)} cannot be followed: ${link}${region} ${REASON_TEXT[this.reason]}`;
	}
}

const requireReadLink = (name: string, fileSystem: WalkerSyncFileSystem): void => {
	if (fileSystem.readLink === undefined) throw new Error(`${name}: the file system port must supply readLink`);
};

/** The answer or typed error an outcome describes, the one conversion both forms share. */
const toResult = <C>(target: string, outcome: RegionOutcome<C>): Result.Result<RegionPath, RegionEscapeError> => {
	if (outcome._tag === "Ok") return Result.succeed(outcome.value);
	const { _tag: _, ...refusal } = outcome;
	return Result.fail(new RegionEscapeError({ target, ...refusal }));
};

/**
 * Resolve a path, refusing it when a link on the way leads out of the region
 * that stores the link.
 *
 * @remarks
 * Reach for it when a directory tree holds others you do not trust as much: a
 * project that mounts repositories inside itself, say. The owner's links may
 * lead anywhere; a link that is a mounted repository's content must not lead
 * out of that repository, not even to another place in the project.
 *
 * `confineReal` answers a different question, whether the path ENDS inside
 * one base. It accepts a mounted repository's link to the owner's files,
 * which end inside the project, and refuses the owner's link out of the
 * project. Here only the links on the way count: `target` itself may name any
 * path, in a region or not, and `within` on the answer tells where it ended.
 * To hold the path to a base as well, check the answer with `confineReal`.
 *
 * The path itself is the caller's, `..` included: `region/dot/../own` climbs
 * out of the region when `dot` is a link to it, and no link leaves, so it is
 * accepted. When `target` comes from someone you do not trust, normalize it
 * first, or check `within` on the answer.
 *
 * The walk takes one segment at a time from the filesystem root, as the
 * operating system does, so a `..` after a link climbs out of the link's
 * TARGET. Every link is followed by its text:
 *
 * - **A link stored in a region**, judged by the real path of the directory
 *   holding it, must end inside the innermost region that holds it. Its end
 *   counts, not the way there: a link that steps out and back in is accepted.
 *   A link met on the way answers for itself, so an outer region's link is
 *   refused when it passes through a link that leaves an inner region, and the
 *   inner link is the one named. A region's link that leads to nothing, uses a
 *   file as a directory (`file/`, `file/..`), loops or cannot be read is
 *   refused.
 * - **A link stored in no region** is the caller's own and may lead anywhere.
 *   When it leads to nothing, the answer is the path it names, with
 *   `exists: false`.
 *
 * A path, or tail, that does not exist is appended to its real existing
 * ancestor, and a file used as a directory counts as one that does not exist.
 *
 * Refused, typed as {@link RegionEscapeError}: `leaves`, `unresolvable` and
 * `unreadable`, explained at {@link (RegionEscapeReason:variable)}. The error
 * carries a `region` when that region's content is at fault, a link of its own
 * that led elsewhere included, or its own path is, and none when the failure lies in the caller's
 * own part of the filesystem.
 *
 * A relative `target` or region is a **defect**: it would name a different
 * path in every working directory. On win32 so is a driveless `\repo`, and a
 * region written as a device path. So is a region whose path holds a `..` or a
 * NUL character. The regions are looked up first, so two things refuse every
 * call, wherever `target` lies: a region that is itself a link
 * (`unresolvable`), and one whose own entry cannot be read (`unreadable`), or
 * whose real path cannot be, where the platform reports no usable number.
 *
 * **How a region is recognised.** Every directory the walk stands in is
 * compared with the regions by device and inode, so another case, another
 * Unicode normalization, a macOS firmlink or a bind mount does not hide one.
 * Where the platform reports no usable number, the path decides: a directory
 * whose path differs from a region's in case or normalization alone is
 * refused, and a firmlink or a bind mount is not seen.
 *
 * **What is not recognised**, so that its links are followed like the caller's:
 *
 * - a second view of a region that has a device or numbers of its own, such as
 *   a network share of a local directory, an overlay, a FUSE mount, or macOS's
 *   `/.vol/<device>/<inode>`;
 * - a directory INSIDE a region that is mounted elsewhere as well, and reached
 *   there without passing the region's own directory;
 * - a region bind-mounted into itself and given by the inner path.
 *
 * And a region's link that leaves is accepted when it ends in another
 * directory that agrees with the region in device, inode, name and the
 * parent's device and inode, as a snapshot that reports the device of its
 * origin can. Each of these takes the owner or an administrator to set up;
 * the content of a mounted repository cannot bring one about.
 *
 * Use the returned path, not `target`: it is the location that was checked. As
 * with any check-then-use on a live filesystem, a link swapped in between the
 * check and the use is not covered.
 *
 * @example
 * ```ts
 * import { confineByRegion } from "@effected/walker";
 * import { Effect } from "effect";
 *
 * const regions = [{ name: "docs", real: "/project/mounts/docs" }];
 *
 * const read = confineByRegion("/project/mounts/docs/guide.md", { regions }).pipe(
 *   Effect.map((path) => (path.exists ? path.real : undefined)),
 *   Effect.catchTag("RegionEscapeError", (error) =>
 *     // A mounted tree's link is skipped; the caller's own failure is not.
 *     error.region === undefined ? Effect.fail(error) : Effect.succeed(undefined),
 *   ),
 * );
 * // Requires `FileSystem` and `Path` from the platform layer.
 * ```
 *
 * @param target - The absolute path to resolve.
 * @param options - See {@link ConfineByRegionOptions}.
 * @returns An `Effect` succeeding with a {@link RegionPath}, or failing with
 * {@link RegionEscapeError}.
 *
 * @public
 */
export const confineByRegion: (
	target: string,
	options: ConfineByRegionOptions,
) => Effect.Effect<RegionPath, RegionEscapeError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.walker.Walker.confineByRegion",
)(function* (target: string, options: ConfineByRegionOptions) {
	const path = yield* Path.Path;
	const outcome = yield* runUpward(
		confineByRegionMachine<PlatformError.PlatformError>("Walker.confineByRegion", target, options.regions, path),
	);
	return yield* Effect.fromResult(toResult(target, outcome));
});

/**
 * {@link confineByRegion}, synchronously, over a caller-supplied port.
 *
 * @remarks
 * The same walk from the same code, through the port's `lstat` and `readLink`,
 * with the thrown value as the `cause`. A relative `target` or region throws,
 * and so does a port without the optional `readLink`. A region is recognised
 * within the limits {@link confineByRegion} lists. A port whose `lstat` answers
 * no `dev` and `ino` recognises less: it goes by paths, refuses one that
 * differs from a region's in case or normalization alone, and does not see a
 * firmlink or a bind mount. For a caller with no Effect runtime; inside
 * Effect, use `confineByRegion`.
 *
 * @example
 * ```ts
 * import { confineByRegionSync } from "@effected/walker";
 * import { nodeWalkerSyncOps } from "@effected/walker/node-sync";
 * import { Result } from "effect";
 *
 * const regions = [{ name: "docs", real: "/project/mounts/docs" }];
 * const checked = confineByRegionSync("/project/mounts/docs/guide.md", { regions }, nodeWalkerSyncOps);
 * if (Result.isFailure(checked)) console.error(checked.failure.message);
 * ```
 *
 * @param target - The absolute path to resolve.
 * @param options - See {@link ConfineByRegionOptions}.
 * @param ops - The platform: spread or pass `nodeWalkerSyncOps`.
 * @returns A `Result` succeeding with a {@link RegionPath}, or failing with
 * {@link RegionEscapeError}.
 *
 * @public
 */
export const confineByRegionSync = (
	target: string,
	options: ConfineByRegionOptions,
	ops: WalkerSyncOps,
): Result.Result<RegionPath, RegionEscapeError> => {
	const { fileSystem, path } = ops;
	requireReadLink("Walker.confineByRegionSync", fileSystem);
	return toResult(
		target,
		runUpwardSync(
			confineByRegionMachine<unknown>("Walker.confineByRegionSync", target, options.regions, path),
			fileSystem,
		),
	);
};

/**
 * Options for {@link makeRegionConfiner} and {@link makeRegionConfinerSync}.
 *
 * @public
 */
export interface RegionConfinerOptions extends ConfineByRegionOptions {
	/**
	 * Absolute paths of directories that many of the paths begin with, such as a
	 * project's root. Each is walked once, and a path spelled with one at its
	 * start is walked from there. They save lookups and never change an answer:
	 * one that is refused, or is no directory, is ignored.
	 */
	readonly from?: ReadonlyArray<string>;
}

/**
 * Prepare {@link confineByRegion} for many paths: look the regions up once,
 * walk to each starting directory once, and answer a function that confines a
 * path.
 *
 * @remarks
 * The function gives the answers and the refusals `confineByRegion` gives for
 * the same regions, with fewer lookups. With the project's root in `from`,
 * resolving a directory directly under it asks the filesystem once. It uses
 * the file system it was made with and requires nothing.
 *
 * **It remembers.** The regions, and the directories down to each `from`, are
 * as they were when it was made. What lies below is read on every call. Make a
 * new one after a region is mounted, moved or replaced, or a directory on the
 * way to a `from` is: a region it does not know is one whose links it trusts.
 * It suits one command or one pass over a project, not a long-lived process.
 *
 * Making it never fails. A region that `confineByRegion` refuses every call
 * for, because its path is a link or cannot be read, is refused here on every
 * call too. A relative region or `from` is a **defect**, and a relative path
 * is one when it is confined.
 *
 * @example
 * ```ts
 * import { makeRegionConfiner } from "@effected/walker";
 * import { Effect } from "effect";
 *
 * const regions = [{ name: "docs", real: "/project/mounts/docs" }];
 *
 * const program = Effect.gen(function* () {
 *   const confine = yield* makeRegionConfiner({ regions, from: ["/project"] });
 *   return yield* Effect.forEach(["/project/guide", "/project/mounts/docs/guide.md"], confine);
 * });
 * // Requires `FileSystem` and `Path` from the platform layer.
 * ```
 *
 * @param options - See {@link RegionConfinerOptions}.
 * @returns An `Effect` succeeding with the function that confines a path.
 *
 * @public
 */
export const makeRegionConfiner: (
	options: RegionConfinerOptions,
) => Effect.Effect<
	(target: string) => Effect.Effect<RegionPath, RegionEscapeError>,
	never,
	FileSystem.FileSystem | Path.Path
> = Effect.fn("effected.walker.Walker.makeRegionConfiner")(function* (options: RegionConfinerOptions) {
	const name = "Walker.makeRegionConfiner";
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const prepared = yield* runUpward(
		prepareRegionsMachine<PlatformError.PlatformError>(name, options.regions, options.from ?? [], path),
	);
	return Effect.fn("effected.walker.Walker.confinePrepared")(function* (target: string) {
		const outcome = yield* runUpward(confinePreparedMachine(name, target, prepared, path)).pipe(
			Effect.provideService(FileSystem.FileSystem, fs),
		);
		return yield* Effect.fromResult(toResult(target, outcome));
	});
});

/**
 * {@link makeRegionConfiner}, synchronously, over a caller-supplied port.
 *
 * @remarks
 * What {@link confineByRegionSync} is to `confineByRegion`: the same walk
 * through the port, and it remembers what `makeRegionConfiner` does. A
 * relative region, `from` or path throws, and so does a port without the
 * optional `readLink`.
 *
 * @example
 * ```ts
 * import { makeRegionConfinerSync } from "@effected/walker";
 * import { nodeWalkerSyncOps } from "@effected/walker/node-sync";
 *
 * const regions = [{ name: "docs", real: "/project/mounts/docs" }];
 * const confine = makeRegionConfinerSync({ regions, from: ["/project"] }, nodeWalkerSyncOps);
 * const checked = ["/project/guide", "/project/mounts/docs/guide.md"].map(confine);
 * ```
 *
 * @param options - See {@link RegionConfinerOptions}.
 * @param ops - The platform: spread or pass `nodeWalkerSyncOps`.
 * @returns The function that confines a path, answering a `Result`.
 *
 * @public
 */
export const makeRegionConfinerSync = (
	options: RegionConfinerOptions,
	ops: WalkerSyncOps,
): ((target: string) => Result.Result<RegionPath, RegionEscapeError>) => {
	const name = "Walker.makeRegionConfinerSync";
	const { fileSystem, path } = ops;
	requireReadLink(name, fileSystem);
	const prepared = runUpwardSync(
		prepareRegionsMachine<unknown>(name, options.regions, options.from ?? [], path),
		fileSystem,
	);
	return (target) => toResult(target, runUpwardSync(confinePreparedMachine(name, target, prepared, path), fileSystem));
};
