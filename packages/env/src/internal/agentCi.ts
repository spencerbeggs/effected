// Agent detection from a pure env record. The agent table is transcribed, in order, from std-env 4.3.0
// (dist/index.mjs). CI detection lives in ci.ts.
import * as Option from "effect/Option";
import type { Env } from "./types.js";

type AgentRule =
	readonly [name: string, keys: ReadonlyArray<string>] | readonly [name: string, test: (env: Env) => boolean];

const matches = (value: string | undefined, pattern: RegExp): boolean => !!value && pattern.test(value);

// std-env's order decides between two matching rows. `pi` and `devin` match a pattern on a variable every
// shell sets, so they test the value rather than its presence.
//
// `kiro` (TERM_PROGRAM=kiro) is omitted: std-env gates it on a non-TTY stdout, and this detector is Config-only
// and never touches a stream.
const AGENT_RULES: ReadonlyArray<AgentRule> = [
	["claude", ["CLAUDECODE", "CLAUDE_CODE"]],
	["replit", ["REPL_ID"]],
	["gemini", ["GEMINI_CLI"]],
	["codex", ["CODEX_SANDBOX", "CODEX_THREAD_ID"]],
	["opencode", ["OPENCODE"]],
	["pi", (env) => matches(env.PATH, /\.pi[\\/]agent/)],
	["auggie", ["AUGMENT_AGENT"]],
	["goose", ["GOOSE_PROVIDER"]],
	["junie", ["JUNIE_DATA", "JUNIE_SHIM_PATH"]],
	["copilot", ["COPILOT_AGENT", "COPILOT_CLI"]],
	["devin", (env) => matches(env.EDITOR, /devin/)],
	["cursor", ["CURSOR_AGENT"]],
];

// The family names a free-form AI_AGENT value is folded into: every table row, plus `kiro`, which the table
// omits (see above) but which an agent can still announce through AI_AGENT.
const AGENT_FAMILIES: ReadonlyArray<string> = [...AGENT_RULES.map(([name]) => name), "kiro"];

/** The family a lower-cased `AI_AGENT` value belongs to: equal to it, or starting with it then `-` or `_`. */
const familyOf = (value: string): string =>
	AGENT_FAMILIES.find(
		(family) => value === family || value.startsWith(`${family}-`) || value.startsWith(`${family}_`),
	) ?? value;

/**
 * The name of the AI agent running this process, if any, as its family: `claude`, not the
 * `claude-code_2-1-285_agent` Claude Code puts in `AI_AGENT`.
 *
 * @remarks
 * `AI_AGENT` wins over every table row. It is lower-cased, the two `github_copilot_*` names collapse to
 * `copilot`, and a value that is a known family or starts with one followed by `-` or `_` becomes that family.
 * Any other value is returned as it was lower-cased.
 *
 * @internal
 */
export const detectAgent = (env: Env): Option.Option<string> => {
	if (env.AI_AGENT) {
		const name = env.AI_AGENT.toLowerCase();
		return Option.some(
			name === "github_copilot_vscode_agent" || name === "github_copilot_cloud_agent" ? "copilot" : familyOf(name),
		);
	}
	for (const [name, rule] of AGENT_RULES) {
		if (typeof rule === "function" ? rule(env) : rule.some((key) => !!env[key])) return Option.some(name);
	}
	return Option.none();
};

/**
 * Every agent family whose markers are present, without duplicates: {@link detectAgent}'s answer first, then each
 * further table row that matches, in table order.
 *
 * @remarks
 * More than one entry means one agent host started another, and the environment does not record which is inner:
 * each host overwrites its own variables and leaves every other host's in place. The order after the first entry is
 * the table's, not the nesting's.
 *
 * @internal
 */
export const detectAgents = (env: Env): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const first = detectAgent(env);
	if (Option.isSome(first)) found.push(first.value);
	for (const [name, rule] of AGENT_RULES) {
		if (found.includes(name)) continue;
		if (typeof rule === "function" ? rule(env) : rule.some((key) => !!env[key])) found.push(name);
	}
	return found;
};

/**
 * Every environment variable name the agent detector reads.
 *
 * @internal
 */
export const agentKeys: ReadonlyArray<string> = [
	"AI_AGENT",
	...AGENT_RULES.flatMap(([, rule]) => (typeof rule === "function" ? [] : rule)),
	"PATH",
	"EDITOR",
];
