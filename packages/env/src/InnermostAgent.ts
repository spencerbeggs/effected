import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { ChildProcessSpawner } from "effect/process";
import { AGENT_PROGRAMS } from "./internal/agentSession.js";
import { readEnv } from "./internal/envRecord.js";
import type { ProcessEntry } from "./internal/processTable.js";
import { findAncestor, procTable, psTable } from "./internal/processTable.js";
import { Attr } from "./internal/telemetry.js";
import * as RuntimeEnv from "./RuntimeEnv.js";

/**
 * How {@link InnermostAgent.InnermostAgent} decided: `environment` when the environment alone settles it (one agent host, or a
 * process table it could not read), `process-tree` when it found the host among the process's ancestors.
 *
 * @public
 */
export type Method = "environment" | "process-tree";

/**
 * The agent host nearest the running process, with how it was decided.
 *
 * @public
 */
export interface Result {
	/** The host, one of the runtime snapshot's `agents`, with the session its own variable carries. */
	readonly agent: RuntimeEnv.AgentHost;
	/** How it was decided: see {@link InnermostAgent.Method}. */
	readonly method: Method;
	/** The host's process id when the process tree found it; `None` under `environment`. */
	readonly pid: Option.Option<number>;
}

/**
 * The shape {@link InnermostAgent.InnermostAgent} provides.
 *
 * @public
 */
export interface Shape {
	/**
	 * The agent host nearest the running process, or `None` when no agent is detected. Never fails: a process table
	 * it cannot read falls back to the first of the snapshot's `agents`, as `environment`. Computed once, on first use.
	 */
	readonly resolve: Effect.Effect<Option.Option<Result>>;
}

/**
 * The agent host nearest the running process, decided from the process tree when the environment cannot say.
 *
 * @remarks
 * When one agent host starts another, the environment carries both hosts' variables and no record of which is
 * inner (see `agents` of {@link RuntimeEnv.RuntimeEnv}). This service walks the process's ancestors and returns the first that is one of
 * the detected hosts: Claude Code by `CLAUDE_PID` or a process named `claude`, Copilot CLI by a process named
 * `copilot`. With zero or one host detected it answers from the environment and never reads the process table.
 *
 * On Linux it reads `/proc/self/stat` and each ancestor's `stat` through `FileSystem`, with no subprocess; elsewhere
 * it runs one `ps -A -o pid=,ppid=,comm=` through `ChildProcessSpawner`. Where neither works (Windows), it falls
 * back to the environment's guess. The requirements are this layer's alone: `RuntimeEnv.layer` still needs
 * nothing.
 *
 * @example
 * ```ts
 * import { InnermostAgent, RuntimeEnv } from "@effected/env"
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import { Effect, Layer, Option } from "effect"
 *
 * const program = Effect.gen(function* () {
 * 	const innermost = yield* (yield* InnermostAgent.InnermostAgent).resolve
 * 	return Option.map(innermost, (found) => found.agent.name)
 * }).pipe(
 * 	Effect.provide(InnermostAgent.layer.pipe(Layer.provide([RuntimeEnv.layer, NodeServices.layer]))),
 * )
 * ```
 *
 * @public
 */
export class InnermostAgent extends Context.Service<InnermostAgent, Shape>()("@effected/env/InnermostAgent") {}

/**
 * Resolves from the process tree, once, the first time `resolve` runs. Reads `CLAUDE_PID` through `Config` when
 * the layer is built.
 *
 * @public
 */
export const layer: Layer.Layer<
	InnermostAgent,
	never,
	RuntimeEnv.CurrentRuntimeEnv | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Layer.effect(
	InnermostAgent,
	Effect.gen(function* () {
		const { agents } = yield* RuntimeEnv.CurrentRuntimeEnv;
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const fs = yield* FileSystem.FileSystem;
		const claudePid = Number((yield* readEnv(["CLAUDE_PID"])).CLAUDE_PID);

		const fromEnvironment = (): Option.Option<Result> =>
			Option.map(Option.fromNullishOr(agents[0]), (agent) => ({
				agent,
				method: "environment" as const,
				pid: Option.none(),
			}));

		const match = (entry: ProcessEntry): Option.Option<Result> => {
			const agent = agents.find(
				(host) =>
					(host.name === "claude" && entry.pid === claudePid) ||
					AGENT_PROGRAMS.some(([family, program]) => family === host.name && program === entry.name),
			);
			return agent === undefined
				? Option.none()
				: Option.some({ agent, method: "process-tree", pid: Option.some(entry.pid) });
		};

		const walk = Effect.gen(function* () {
			const proc = yield* procTable(fs).pipe(Effect.orElseSucceed(() => Option.none()));
			const table = Option.isSome(proc)
				? proc
				: yield* psTable(spawner).pipe(Effect.orElseSucceed(() => Option.none()));
			if (Option.isNone(table)) return Option.none();
			return yield* findAncestor(table.value.start, table.value.lookup, match);
		});

		const resolve = yield* Effect.cached(
			Effect.gen(function* () {
				if (agents.length <= 1) return fromEnvironment();
				const found = yield* walk;
				return Option.isSome(found) ? found : fromEnvironment();
			}).pipe(
				SpanSeal.seal,
				Effect.withSpan("effected.env.InnermostAgent.resolve", { attributes: { [Attr.agentCount]: agents.length } }),
			),
		);
		return { resolve };
	}),
);

/**
 * A fixed answer that never reads the environment or the process table.
 *
 * @param result - what `resolve` returns; `None` when omitted
 *
 * @public
 */
export const layerTest = (result: Option.Option<Result> = Option.none()): Layer.Layer<InnermostAgent> =>
	Layer.succeed(InnermostAgent, { resolve: Effect.succeed(result) });
