// Agent session identity from a pure env record: the id of the conversation an agent host runs this process in.
import * as Option from "effect/Option";
import type { Env } from "./types.js";

/**
 * The agent hosts known to export a session id into the shells they start, each with the one variable that carries
 * it, keyed by the agent family `detectAgent` reports.
 *
 * Measured, not taken from documentation:
 * - Claude Code 2.1.336 sets `CLAUDE_CODE_SESSION_ID` to the conversation's session id, in the main agent's shell and
 *   a subagent's alike.
 * - GitHub Copilot CLI 1.0.117 and 1.0.120 set `COPILOT_AGENT_SESSION_ID` to the session id `copilot --resume`
 *   takes. Its own `copilot help environment` does not list the variable.
 *
 * Each host overwrites its own variable when started inside itself and leaves every other host's in place, so a
 * family's variable always names the nearest instance of that family.
 *
 * @internal
 */
export const AGENT_SESSION_RULES = [
	["claude", "CLAUDE_CODE_SESSION_ID"],
	["copilot", "COPILOT_AGENT_SESSION_ID"],
] as const;

/**
 * The session id `family`'s own host exported, with the variable's name and raw value, or `None` when the family has
 * no row or its variable is unset.
 *
 * @internal
 */
export const sessionOf = (
	env: Env,
	family: string,
): Option.Option<{ readonly variable: string; readonly id: string }> => {
	const row = AGENT_SESSION_RULES.find(([source]) => source === family);
	if (row === undefined) return Option.none();
	const id = env[row[1]];
	return id === undefined ? Option.none() : Option.some({ variable: row[1], id });
};

/**
 * The session id the detected agent's own host exported, with the variable's name and raw value.
 *
 * @remarks
 * Only the row for `agent` is read. A host started from another host's shell inherits that host's variable (a
 * Copilot CLI run from a Claude Code shell sees `CLAUDE_CODE_SESSION_ID`), so reading any set row would pair one
 * host's session with another's agent. Reading the detected family's row keeps `agent` and `agentSession` about the
 * same host.
 *
 * @internal
 */
export const detectAgentSession = (env: Env, agent: Option.Option<string>) => {
	if (Option.isNone(agent)) return Option.none();
	for (const [source] of AGENT_SESSION_RULES) {
		if (source === agent.value) return Option.map(sessionOf(env, source), (session) => ({ source, ...session }));
	}
	return Option.none();
};

/**
 * Every environment variable name the agent session detector reads.
 *
 * @internal
 */
export const agentSessionKeys: ReadonlyArray<string> = AGENT_SESSION_RULES.map(([, variable]) => variable);

/**
 * The program name each agent family's process runs under, as `ps` and `/proc` report it, for the process-tree walk.
 * Both are the native binaries the hosts install (`~/.local/bin/claude`, `~/.local/bin/copilot`); an npm install runs
 * as `node` and is not recognised by name. `CLAUDE_PID`, which Claude Code exports, matches its process by pid
 * whatever it runs under.
 *
 * @internal
 */
export const AGENT_PROGRAMS: ReadonlyArray<readonly [family: string, program: string]> = [
	["claude", "claude"],
	["copilot", "copilot"],
];
