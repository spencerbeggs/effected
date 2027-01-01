/**
 * A tolerant shell-syntax lexer and segmenter for guards and agent tooling:
 * which simple commands an untrusted command string would run, with which
 * words, never evaluated and never failing. `ShellSyntax` is the entry point,
 * and `ShellScript`, `ShellSegment` and `ShellCommand` hold what it answers.
 *
 * @packageDocumentation
 */

/** A leading `NAME=value` prefix, and the value bash assigns with known variables. */
export * as ShellAssignment from "./ShellAssignment.js";
/** The options and operands of `declare`, `typeset`, `local`, `export` and `readonly`, as bash reads them. */
export * as ShellAssignmentBuiltin from "./ShellAssignmentBuiltin.js";
/** The command a segment runs, its command string, and the split of an `env -S` string. */
export * as ShellCommand from "./ShellCommand.js";
/** A `#` comment. */
export * as ShellComment from "./ShellComment.js";
/** What a parse could not finish or found malformed, and the codes that say which. */
export * as ShellDiagnostic from "./ShellDiagnostic.js";
/** A function definition and its span. */
export * as ShellFunction from "./ShellFunction.js";
/** A `( … )` subshell and the group it sits in. */
export * as ShellGroup from "./ShellGroup.js";
/** A heredoc's body and delimiter. */
export * as ShellHeredoc from "./ShellHeredoc.js";
/** A redirection, its operators, and how each uses its target. */
export * as ShellRedirection from "./ShellRedirection.js";
/** A parsed script, the walk through its nested scripts, and the walk's limits. */
export * as ShellScript from "./ShellScript.js";
/** One simple command, its role, and the control operators between two. */
export * as ShellSegment from "./ShellSegment.js";
/** Parse a command string: the pure form and the traced one. */
export * as ShellSyntax from "./ShellSyntax.js";
/** A word, its literal, and its literal with known variables. */
export * as ShellWord from "./ShellWord.js";
/** The parts of a word, each with its quoting provenance. */
export * as ShellWordPart from "./ShellWordPart.js";
