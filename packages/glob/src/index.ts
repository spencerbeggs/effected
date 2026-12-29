/**
 * Full-fidelity glob matching as Effect schemas: the complete minimatch
 * dialect — extglobs, braces, character classes including POSIX classes, true
 * globstar, negation — compiled to pure string predicates, hardened against
 * hostile input, with `@effected/telemetry` as the one runtime dependency. Beside it, `Wildcard`: `*`
 * and `?` matching with no separator semantics, which is not a glob dialect.
 *
 * @packageDocumentation
 */

/** One compiled pattern: its compiles, its total `matches`, the metadata a directory walker reads, and the escapes. */
export * as GlobPattern from "./GlobPattern.js";
/** Several patterns as one include/exclude set, where a leading `!` excludes. */
export * as GlobSet from "./GlobSet.js";
/** Matching with `*` and `?` alone, with no path separators: not a glob dialect. */
export * as Wildcard from "./Wildcard.js";
