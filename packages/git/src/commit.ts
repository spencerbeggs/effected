/**
 * Commit-message plumbing with no IO: parse a raw message the way `git commit` cleans it and git reads its trailers,
 * and run Conventional Commits rules over it, for a hook, a CLI or a Cloudflare Worker validating a pull request's
 * squash commit.
 *
 * @remarks
 * This entry point reaches `effect` and `@effected/source` and no `node:` module, nor the package root, so it loads
 * on workerd. {@link CommitMessage} is the parse, {@link CommitRules} the built-in rules and the runner, and
 * {@link CommitReport} what a run found.
 *
 * @packageDocumentation
 */

export {
	CommitBody,
	CommitFooter,
	CommitHeader,
	CommitLine,
	CommitMessage,
	type CommitMessageParseOptions,
} from "./CommitMessage.js";
export {
	type CommitConventionalOptions,
	CommitFinding,
	CommitReport,
	type CommitReportFormatOptions,
	type CommitReportRole,
	type CommitRule,
	type CommitRuleReport,
	type CommitRuleSetting,
	CommitRules,
	CommitSeverity,
	type CommitSignedOffByOptions,
} from "./CommitRules.js";
