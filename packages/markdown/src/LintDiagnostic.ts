/**
 * One finding in markdownlint's terms: the lines, columns and range an `onError` call takes, with its one-line fix and
 * the kit edit behind it.
 *
 * @packageDocumentation
 */

// Declared under `internal/lint/`, whose host builds every finding.

export type { Range } from "./internal/lint/diagnostic.js";
export { FixInfo, LintDiagnostic } from "./internal/lint/diagnostic.js";
