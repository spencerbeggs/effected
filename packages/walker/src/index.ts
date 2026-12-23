/**
 * Path traversal as Effect primitives.
 *
 * Upward: ascend a directory chain toward the filesystem root and return the
 * first candidate satisfying a predicate. Each probe absorbs its own failure,
 * so one unreadable ancestor never hides a valid match above it.
 *
 * Downward: descend from a compiled `@effected/glob` pattern's literal prefix
 * and return the matching file paths. Unlike the upward walk, an unreadable
 * subtree fails typed by default — a swallowed subtree is silently missing
 * membership, not a candidate that did not match.
 *
 * Confinement: `confineRelativeResult` (and its `Effect` twin
 * `confineRelative`) keeps an untrusted relative path, such as an archive
 * entry name, under a base directory, refusing absolute forms and `..`
 * escapes before any filesystem access; `confineReal` (and its sync twin
 * `confineRealSync`) adds the physical check, resolving symlinks so a link
 * inside the base cannot carry a path out of it. `confineByRegion` (and
 * `confineByRegionSync`) asks another question: does any link on the way lead
 * out of the directory tree that stores it? `makeRegionConfiner` (and
 * `makeRegionConfinerSync`) prepares that for many paths.
 *
 * Every upward form that touches the filesystem, and the physical check, has a
 * `*Sync` twin over the same caller-supplied port as `descendSync`.
 *
 * Paths: `PosixPath` is POSIX path arithmetic as plain synchronous functions,
 * reading no working directory, for pure code that cannot put `Path` in `R`.
 *
 * @packageDocumentation
 */

export type { ConfineOptions } from "./Confine.js";
export {
	PathEscapeError,
	PathEscapeReason,
	confineRelative,
	confineRelativeResult,
} from "./Confine.js";
export type { ConfineByRegionOptions, ConfineRegion, RegionConfinerOptions, RegionPath } from "./ConfineByRegion.js";
export {
	RegionEscapeError,
	RegionEscapeReason,
	confineByRegion,
	confineByRegionSync,
	makeRegionConfiner,
	makeRegionConfinerSync,
} from "./ConfineByRegion.js";
export type { RelativeWithinOptions } from "./ConfineReal.js";
export { confineReal, confineRealSync, relativeWithin, relativeWithinSync } from "./ConfineReal.js";
export {
	type DescendEntriesResult,
	type DescendEntry,
	DescendError,
	type DescendOptions,
	type DescendRecordOptions,
	type DescendResult,
	type SkippedLink,
	type UnreadableDirectory,
	descend,
	descendEntries,
} from "./Descend.js";
export {
	type DescendSyncOptions,
	type DescendSyncRecordOptions,
	type WalkerSyncFileSystem,
	type WalkerSyncOps,
	type WalkerSyncPath,
	type WalkerSyncStats,
	descendEntriesSync,
	descendSync,
} from "./DescendSync.js";
export { type CompileAndExpandOptions, GlobExpansionError, compileAndExpand } from "./Expand.js";
export { PosixPath } from "./PosixPath.js";
export {
	type AscendOptions,
	type AscendSyncOptions,
	type AscendToMarkerOptions,
	type AscendToMarkerSyncOptions,
	type AscendWithinSyncOptions,
	type FindUpwardSyncWithOptions,
	type FindUpwardWithOptions,
	type UpwardAcceptCache,
	type UpwardAccepted,
	type UpwardMatches,
	Walker,
} from "./Walker.js";
