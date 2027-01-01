/**
 * One word of a command line: its source span, its parts with their quoting provenance, and the literal the shell would
 * pass when there is one.
 *
 * @packageDocumentation
 */

export type { ShellWordContext } from "./internal/shellWord.js";
export { ShellWord } from "./internal/shellWord.js";
