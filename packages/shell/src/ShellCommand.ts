/**
 * The command a segment runs: its name, its arguments, and the wrappers such as `sudo` and `env` unwrapped on the way.
 *
 * @packageDocumentation
 */

export type { ShellSplitWord } from "./internal/shellCommand.js";
export { ShellCommand } from "./internal/shellCommand.js";
