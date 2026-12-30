/**
 * The GitHub Actions workflow-command grammar as pure functions, with no IO.
 *
 * `WorkflowCommand` renders a command (`::name key=value::message`) with
 * the runner's escaping rules, and `CommandNeutralizer` makes arbitrary
 * text safe to write to a log by ensuring no line of it can be read by the
 * runner as a command. Writing a rendered line to stdout is the caller's job.
 *
 * @packageDocumentation
 */

/** Make text safe to write to an Actions log, and quote a name so every character of it is visible. */
export * as CommandNeutralizer from "./CommandNeutralizer.js";
/** Render workflow commands with the runner's escaping. */
export * as WorkflowCommand from "./WorkflowCommand.js";
