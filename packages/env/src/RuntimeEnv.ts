import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as CiName from "./CiName.js";
import { detectAgent, detectAgents } from "./internal/agentCi.js";
import { AGENT_SESSION_RULES, detectAgentSession, sessionOf } from "./internal/agentSession.js";
import { ciCoordinateKeys, ciNames, detectCiState, providerOf } from "./internal/ci.js";
import { isProvider, normalizeEnv, readEnv } from "./internal/envRecord.js";
import { runtimeKeys } from "./internal/keys.js";
import { detectOsc8 } from "./internal/osc8/detect.js";
import { SESSION_RULES, detectSession, detectTermProgram, noTermProgram } from "./internal/session.js";
import type { Env } from "./internal/types.js";

/**
 * An `Option` field that encodes `None` as `null` and decodes when its key is absent, so a persisted snapshot keeps
 * decoding after a field is added.
 */
const optionField = <S extends Schema.Constraint>(schema: S) =>
	Schema.OptionFromNullOr(schema).pipe(Schema.withDecodingDefaultTypeKey(Effect.succeed(Option.none())));

/**
 * A field added after 0.1.0: an {@link optionField} that also defaults to `None` in `make`, so a caller written
 * against an older field set keeps constructing.
 */
const addedOptionField = <S extends Schema.Constraint>(schema: S) =>
	optionField(schema).pipe(Schema.withConstructorDefault(Effect.succeed(Option.none())));

const TerminalSessionSchema = Schema.Struct({
	source: Schema.Literals(SESSION_RULES.map(([source]) => source)),
	variable: Schema.String,
	id: Schema.String,
	multiplexer: optionField(Schema.Struct({ name: Schema.Literals(["tmux", "screen"]), value: Schema.String })),
});

const AgentSessionSchema = Schema.Struct({
	source: Schema.Literals(AGENT_SESSION_RULES.map(([source]) => source)),
	variable: Schema.String,
	id: Schema.String,
});

const AgentHostSchema = Schema.Struct({
	name: Schema.String,
	session: optionField(Schema.Struct({ variable: Schema.String, id: Schema.String })),
});

const CiRunSchema = Schema.Struct({
	runId: optionField(Schema.String),
	attempt: optionField(Schema.String),
	jobId: optionField(Schema.String),
	sha: optionField(Schema.String),
	refName: optionField(Schema.String),
	runner: optionField(Schema.Struct({ os: Schema.String, arch: optionField(Schema.String) })),
});

const TermProgramSchema = Schema.Struct({ name: optionField(Schema.String), version: optionField(Schema.String) });

/**
 * Where a {@link RuntimeEnv.TerminalSession} came from, in priority order: `tmux` (`TMUX_PANE`), `screen` (`STY`),
 * `windows-terminal` (`WT_SESSION`), `wezterm` (`WEZTERM_PANE`), `kitty` (`KITTY_WINDOW_ID`), `term-session`
 * (`TERM_SESSION_ID`, set by iTerm2 and Terminal.app).
 *
 * @public
 */
export type SessionSource = "tmux" | "screen" | "windows-terminal" | "wezterm" | "kitty" | "term-session";

/**
 * The terminal or multiplexer session the process runs in: the identity that survives a re-attach or a new shell in
 * the same pane.
 *
 * @public
 */
export interface TerminalSession {
	/** Which source matched first: see {@link RuntimeEnv.SessionSource}. */
	readonly source: SessionSource;
	/** The name of the environment variable that matched, verbatim, e.g. `TMUX_PANE`. */
	readonly variable: string;
	/** That variable's raw value, e.g. `%3`. */
	readonly id: string;
	/**
	 * The multiplexer the process runs inside, with its variable's raw value: `TMUX` (socket path, server pid and
	 * session index, unparsed) before `STY`. Present whenever either is set, whichever source won.
	 */
	readonly multiplexer: Option.Option<{ readonly name: "tmux" | "screen"; readonly value: string }>;
}

/**
 * Which agent host an {@link RuntimeEnv.AgentSession} came from: `claude` (`CLAUDE_CODE_SESSION_ID`, Claude Code) or `copilot`
 * (`COPILOT_AGENT_SESSION_ID`, GitHub Copilot CLI). Each is the agent family a snapshot's `agent` reports for that host.
 *
 * @public
 */
export type AgentSessionSource = "claude" | "copilot";

/**
 * The agent session the process runs in: the id of the conversation whose agent started it, as the host exported it.
 *
 * @remarks
 * Read only from the detected agent's own host variable, so `source` always equals the snapshot's `agent`: a host
 * started from another host's shell inherits that host's variable, and pairing the two would misattribute the run.
 * It identifies the conversation, not the agent within it: Claude Code gives a subagent's shell the same environment
 * as the main agent's.
 *
 * @public
 */
export interface AgentSession {
	/** The host that exported the id: see {@link RuntimeEnv.AgentSessionSource}. */
	readonly source: AgentSessionSource;
	/** The name of the environment variable that carried it, verbatim, e.g. `CLAUDE_CODE_SESSION_ID`. */
	readonly variable: string;
	/** That variable's raw value. */
	readonly id: string;
}

/**
 * One agent host whose markers are present in the environment, with the session id its own variable carries.
 *
 * @public
 */
export interface AgentHost {
	/** The agent family, as a snapshot's `agent` names it: `claude`, `copilot`, `codex`. */
	readonly name: string;
	/**
	 * The session id this family's own host exported, with the variable's name, or `None` when the family exports
	 * none (only `claude` and `copilot` do: see {@link RuntimeEnv.AgentSessionSource}).
	 */
	readonly session: Option.Option<{ readonly variable: string; readonly id: string }>;
}

/**
 * The coordinates of the CI run the process is part of, each read raw from the provider's documented variable.
 *
 * @remarks
 * Present exactly when the snapshot's `ci` is. A coordinate the provider does not document, and every coordinate of
 * `generic`, is `None`. Values are strings as the provider wrote them: providers disagree on whether an id is a
 * number, a UUID or a slug. For GitHub Actions they are `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `GITHUB_JOB`,
 * `GITHUB_SHA`, `GITHUB_REF_NAME`, and `RUNNER_OS` with `RUNNER_ARCH`.
 *
 * @public
 */
export interface CiRun {
	/** The run, build or pipeline id. */
	readonly runId: Option.Option<string>;
	/** The attempt (or retry count) of this run, where the provider has one. */
	readonly attempt: Option.Option<string>;
	/** The job (or step, or task) id within the run. */
	readonly jobId: Option.Option<string>;
	/** The commit being built. */
	readonly sha: Option.Option<string>;
	/** The short branch or tag name being built. */
	readonly refName: Option.Option<string>;
	/** The runner's operating system and architecture, as the provider spells them, where it exposes them. */
	readonly runner: Option.Option<{ readonly os: string; readonly arch: Option.Option<string> }>;
}

/**
 * `TERM_PROGRAM` and `TERM_PROGRAM_VERSION`, verbatim and independent of each other: the raw values behind
 * the snapshot's normalized `terminal` name, kept even when the program is not a known terminal (`tmux`, `zed`).
 *
 * @public
 */
export interface TermProgram {
	/** `TERM_PROGRAM`, verbatim. */
	readonly name: Option.Option<string>;
	/** `TERM_PROGRAM_VERSION`, verbatim, whether or not `TERM_PROGRAM` is set. */
	readonly version: Option.Option<string>;
}

/**
 * A snapshot of who is running the program: the agent and its session, the CI and its run, the terminal, and the
 * terminal session.
 *
 * @remarks
 * Each field is an `Option` in memory and `null` when absent on the wire, so the snapshot persists as plain JSON
 * through `Schema.fromJsonString(RuntimeEnv.RuntimeEnv)`. Every field decodes when its key is absent, so a persisted snapshot
 * keeps decoding after a field is added. Built from `Config` only (no stream is consulted), so it is safe inside a
 * stdio MCP server.
 *
 * @public
 */
export class RuntimeEnv extends Schema.Class<RuntimeEnv>("@effected/env/RuntimeEnv")({
	/**
	 * The AI agent running the process, as its family (`claude` for Claude Code, whatever `AI_AGENT` says it is
	 * beyond that), or `None`.
	 */
	agent: optionField(Schema.String),
	/**
	 * The CI the process runs in: {@link CiName.CiName}, so a consumer can match it exhaustively, or `None`.
	 *
	 * @remarks
	 * Unlike std-env, a detection variable (`CI` or a provider's own) set to `false`, `0`, `off` or `no` (any case)
	 * reads as unset, so a user can set `CI=false` to get interactive output back.
	 */
	ci: optionField(Schema.Literals(ciNames)),
	/** The identified terminal program and its version when it exposes one, or `None`. */
	terminal: optionField(Schema.Struct({ name: Schema.String, version: optionField(Schema.String) })),
	/** The terminal or multiplexer session: see {@link RuntimeEnv.TerminalSession}. Defaults to `None` in `make`. */
	session: addedOptionField(TerminalSessionSchema),
	/** The coordinates of the CI run: see {@link RuntimeEnv.CiRun}. Defaults to `None` in `make`. */
	ciRun: addedOptionField(CiRunSchema),
	/**
	 * The raw `TERM_PROGRAM` pair: see {@link RuntimeEnv.TermProgram}. Both halves default to `None`, when the key is absent on
	 * decode and in `make`.
	 */
	termProgram: TermProgramSchema.pipe(
		Schema.withDecodingDefaultTypeKey(Effect.succeed(noTermProgram)),
		Schema.withConstructorDefault(Effect.succeed(noTermProgram)),
	),
	/**
	 * The agent session: see {@link RuntimeEnv.AgentSession}. `None` when no agent is detected, or its host exported no session
	 * id. Defaults to `None` in `make`.
	 */
	agentSession: addedOptionField(AgentSessionSchema),
	/**
	 * Every agent host whose markers are present: see {@link RuntimeEnv.AgentHost}. The first entry is `agent`; the rest follow
	 * the detection table's order. Empty when no agent is detected, when the key is absent on decode, and in `make`.
	 *
	 * @remarks
	 * More than one entry means one agent host started another, and the environment does not record which one is
	 * inner: each host overwrites its own variables and leaves every other host's in place, so `agent` is a guess
	 * there (`AI_AGENT` wins, and only Claude Code sets it). `InnermostAgent` settles it from the process tree.
	 */
	agents: Schema.Array(AgentHostSchema).pipe(
		Schema.withDecodingDefaultTypeKey(Effect.succeed([])),
		Schema.withConstructorDefault(Effect.succeed([])),
	),
}) {}

/**
 * The snapshot of an environment record, as a pure function: no `Config`, no `process`, no service.
 *
 * @remarks
 * It is what {@link RuntimeEnv.layer} computes from the variables it reads, so the two agree on the same
 * record. An `undefined` or empty value reads as unset, under every caller. Use it where a service is in the
 * way: a long-lived host that holds its own environment record, or a renderer with no Effect context.
 *
 * @param env - variable name to value
 *
 * @public
 */
export function fromRecord(env: Readonly<Record<string, string | undefined>>): RuntimeEnv {
	const clean = normalizeEnv(env);
	const agent = detectAgent(clean);
	return RuntimeEnv.make({
		agent,
		agentSession: detectAgentSession(clean, agent),
		agents: detectAgents(clean).map((name) => ({ name, session: sessionOf(clean, name) })),
		...detectCiState(clean),
		terminal: detectOsc8(clean, false, false).terminal,
		session: detectSession(clean),
		termProgram: detectTermProgram(clean),
	});
}

/**
 * Reads the keys every detector needs, then only the matched CI provider's run coordinates: about sixty
 * configuration reads instead of every provider's.
 */
const readRuntimeEnv: Effect.Effect<Env> = Effect.gen(function* () {
	const base = yield* readEnv(runtimeKeys);
	const provider = providerOf(base);
	return provider === undefined ? base : { ...base, ...(yield* readEnv(ciCoordinateKeys(provider))) };
});

/**
 * The fields {@link RuntimeEnv.layerTest} can override.
 *
 * @public
 */
export interface Overrides {
	/** Replaces the detected agent. */
	readonly agent?: Option.Option<string>;
	/** Replaces the detected CI. */
	readonly ci?: Option.Option<CiName.CiName>;
	/** Replaces the detected terminal. */
	readonly terminal?: Option.Option<{ readonly name: string; readonly version: Option.Option<string> }>;
	/** Replaces the detected session. */
	readonly session?: Option.Option<TerminalSession>;
	/** Replaces the detected CI run coordinates. Independent of `ci`: set both for a consistent snapshot. */
	readonly ciRun?: Option.Option<CiRun>;
	/** Replaces the raw `TERM_PROGRAM` pair. */
	readonly termProgram?: TermProgram;
	/** Replaces the detected agent session. Independent of `agent`: set both for a consistent snapshot. */
	readonly agentSession?: Option.Option<AgentSession>;
	/** Replaces the detected agent hosts. Independent of `agent`: set both for a consistent snapshot. */
	readonly agents?: ReadonlyArray<AgentHost>;
}

/**
 * The {@link RuntimeEnv.RuntimeEnv} of the running process, as a service.
 *
 * @remarks
 * The service's whole shape is one immutable value, so it is provided with `Layer.succeed` rather than mocked.
 * `layer` reads the ambient `ConfigProvider` once when it is built; `layerTest` is the only way a test changes the
 * environment.
 *
 * @example
 * ```ts
 * import { RuntimeEnv } from "@effected/env"
 * import { Effect, Option } from "effect"
 *
 * const program = Effect.gen(function* () {
 * 	const env = yield* RuntimeEnv.CurrentRuntimeEnv
 * 	return Option.getOrElse(env.agent, () => "no agent")
 * }).pipe(Effect.provide(RuntimeEnv.layerTest({ agent: Option.some("claude") })))
 * ```
 *
 * @public
 */
export class CurrentRuntimeEnv extends Context.Service<CurrentRuntimeEnv, RuntimeEnv>()(
	"@effected/env/CurrentRuntimeEnv",
) {}

/**
 * Reads the environment through `Config` once, when the layer is built. Requires nothing: the provider is read
 * from the ambient `ConfigProvider`.
 *
 * @remarks
 * Two things make this a frozen read, and a long-lived host (an MCP server, a watch-mode runner) trips on both.
 * Core's default `ConfigProvider.fromEnv()` snapshots `process.env` once per process, so a change after the
 * first read is never seen; and this is one constant layer, memoized by reference, so two consumers that provide
 * different providers in one graph share the first snapshot. Use {@link RuntimeEnv.layerFromEnv}, which is
 * a fresh layer per call and per use, or provide a fresh `ConfigProvider` for every read.
 *
 * @public
 */
export const layer: Layer.Layer<CurrentRuntimeEnv> = Layer.effect(
	CurrentRuntimeEnv,
	Effect.map(readRuntimeEnv, (env) => fromRecord(env)),
);

/**
 * A snapshot of an explicit source: an environment record, or a `ConfigProvider` read instead of the ambient
 * one.
 *
 * @remarks
 * Each call returns a new layer, and the layer is `Layer.fresh`, so it is built again for every use rather
 * than shared through the build's memo: two calls with different sources in one graph see different values,
 * and a provider is read again each time the layer is used. A record is read when the layer is built, never
 * at the call.
 *
 * @param source - a variable-name-to-value record, or a `ConfigProvider`
 *
 * @public
 */
export const layerFromEnv = (
	source: Readonly<Record<string, string | undefined>> | ConfigProvider.ConfigProvider,
): Layer.Layer<CurrentRuntimeEnv> =>
	Layer.fresh(
		Layer.effect(
			CurrentRuntimeEnv,
			isProvider(source)
				? Effect.map(readRuntimeEnv.pipe(Effect.provideService(ConfigProvider.ConfigProvider, source)), (env) =>
						fromRecord(env),
					)
				: Effect.sync(() => fromRecord(source)),
		),
	);

/**
 * A fixed snapshot that never touches `Config`: every field is `None` unless `overrides` sets it.
 *
 * @param overrides - the fields to set
 *
 * @public
 */
export const layerTest = (overrides: Overrides = {}): Layer.Layer<CurrentRuntimeEnv> =>
	Layer.succeed(
		CurrentRuntimeEnv,
		RuntimeEnv.make({ agent: Option.none(), ci: Option.none(), terminal: Option.none(), ...overrides }),
	);
