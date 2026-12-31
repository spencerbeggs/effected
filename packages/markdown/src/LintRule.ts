/**
 * A lint rule: markdownlint's metadata and one synchronous check, run by either host.
 *
 * @packageDocumentation
 */

// Declared under `internal/lint/`, where the built-in rules construct theirs.

export type { Check } from "./internal/lint/rule.js";
export { LintRule } from "./internal/lint/rule.js";
