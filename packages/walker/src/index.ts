/**
 * Path traversal as Effect primitives.
 *
 * Upward: {@link Walker} ascends a directory chain toward the filesystem root and answers the
 * first candidate satisfying a predicate. Each probe absorbs its own failure,
 * so one unreadable ancestor never hides a valid match above it.
 *
 * Downward: {@link Descend.(descend:2)} descends from a compiled `@effected/glob` pattern's literal prefix
 * and answers the matching file paths, and {@link Expand.compileAndExpand} takes the pattern's text. Unlike the upward
 * walk, an unreadable subtree fails typed by default: a swallowed subtree is silently missing
 * membership, not a candidate that did not match.
 *
 * Confinement: {@link Confine.relativeResult}, with its `Effect` twin
 * {@link Confine.relative}, keeps an untrusted relative path, such as an archive
 * entry name, under a base directory, refusing absolute forms and `..`
 * escapes before any filesystem access; {@link Confine.real}, with its sync twin
 * {@link Confine.realSync}, adds the physical check, resolving symlinks so a link
 * inside the base cannot carry a path out of it. {@link ConfineByRegion.confineByRegion}
 * asks another question: does any link on the way lead
 * out of the directory tree that stores it?
 *
 * Every upward form that touches the filesystem, and each physical check, has a
 * `*Sync` twin over the same caller-supplied {@link SyncPort} as {@link DescendSync}.
 *
 * Paths: {@link PosixPath} is POSIX path arithmetic as plain synchronous functions,
 * reading no working directory, for pure code that cannot put `Path` in `R`.
 *
 * @packageDocumentation
 */

/**
 * Confinement of an untrusted path to a base directory: lexical with `relative` and `relativeResult`, links resolved
 * with `real` and `realSync`.
 */
export * as Confine from "./Confine.js";
/** Resolution of a path that refuses a link leading out of the directory tree that stores it. */
export * as ConfineByRegion from "./ConfineByRegion.js";
/** Downward glob descent: the files, or directories, a compiled pattern matches below a directory. */
export * as Descend from "./Descend.js";
/** The downward walk without an Effect runtime, over a file port the caller supplies. */
export * as DescendSync from "./DescendSync.js";
/** From a glob pattern's source text to the matching files, with one typed error. */
export * as Expand from "./Expand.js";
/** POSIX path arithmetic as plain synchronous functions that read no working directory. */
export * as PosixPath from "./PosixPath.js";
/** The file and path operations every `*Sync` form takes from its caller. */
export * as SyncPort from "./SyncPort.js";
/** Upward traversal: the directory chain from a start path to the root, and searches over it. */
export * as Walker from "./Walker.js";
