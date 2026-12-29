import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { ConfigProvider, Effect, FileSystem, Layer, Option, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { InnermostAgentShape } from "../src/InnermostAgent.js";
import { InnermostAgent } from "../src/InnermostAgent.js";
import type { ProcessEntry } from "../src/internal/processTable.js";
import { findAncestor, parseProcStat, parsePsTable, procTable, psTable } from "../src/internal/processTable.js";
import { CurrentRuntimeEnv, RuntimeEnv } from "../src/RuntimeEnv.js";

// The two mixed-nesting environments measured on Claude Code 2.1.336 and Copilot CLI 1.0.120 (agent variables
// only). They are the same set of names: only the process tree tells them apart.
const CLAUDE_ID = "9bfc1012-d07b-43b2-b2a7-03307706e4ff";
const COPILOT_ID = "aa061af5-1bf3-4c70-bf01-20c6529e580c";
const MIXED = {
	AI_AGENT: "claude-code_2-1-336_agent",
	CLAUDECODE: "1",
	CLAUDE_CODE_SESSION_ID: CLAUDE_ID,
	CLAUDE_PID: "64773",
	COPILOT_CLI: "1",
	COPILOT_AGENT_SESSION_ID: COPILOT_ID,
};

const claudeHost = { name: "claude", session: Option.some({ variable: "CLAUDE_CODE_SESSION_ID", id: CLAUDE_ID }) };
const copilotHost = { name: "copilot", session: Option.some({ variable: "COPILOT_AGENT_SESSION_ID", id: COPILOT_ID }) };

/** `/proc/<pid>/stat` text in the proc(5) layout: pid, (comm), state, ppid, then the fields the walk ignores. */
const stat = (pid: number, comm: string, ppid: number) => `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560 0`;

/** A `/proc` volume for a chain listed innermost first: [pid, comm] pairs, the first being this process. */
const procVolume = (chain: ReadonlyArray<readonly [number, string]>) => {
	const seed: Record<string, string> = {};
	chain.forEach(([pid, comm], i) => {
		const text = stat(pid, comm, chain[i + 1]?.[0] ?? 1);
		seed[`/proc/${pid}/stat`] = text;
		if (i === 0) seed["/proc/self/stat"] = text;
	});
	return MemoryFileSystem.layerWith(seed);
};

/** A spawner that answers every command with `stdout` and `exit`, as a child with pid `pid`, counting its calls. */
const scriptedSpawner = (stdout: string, options: { readonly pid?: number; readonly exit?: number } = {}) => {
	const calls: Array<ReadonlyArray<string>> = [];
	const layer = Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make((command) => {
			if (ChildProcess.isStandardCommand(command)) calls.push([command.command, ...command.args.map(String)]);
			const exitCode = Effect.succeed(ChildProcessSpawner.ExitCode(options.exit ?? 0));
			const bytes = new TextEncoder().encode(stdout);
			return Effect.succeed(
				ChildProcessSpawner.makeHandle({
					pid: ChildProcessSpawner.ProcessId(options.pid ?? 9001),
					exitCode,
					exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited" as const, code })),
					isRunning: Effect.succeed(false),
					kill: () => Effect.void,
					stdin: Sink.drain,
					stdout: Stream.make(bytes),
					stderr: Stream.empty,
					all: Stream.make(bytes),
					getInputFd: () => Sink.drain,
					getOutputFd: () => Stream.empty,
					unref: Effect.succeed(Effect.void),
				}),
			);
		}),
	);
	return { calls, layer };
};

/** A spawner that fails the test if anything is spawned. */
const noSpawner = Layer.succeed(
	ChildProcessSpawner.ChildProcessSpawner,
	ChildProcessSpawner.make(() => Effect.die("the process table was read")),
);

/** A filesystem that fails the test on the first read. */
const noFs = MemoryFileSystem.layerFaulty({
	exists: () => Effect.die("the filesystem was read"),
	readFileString: () => Effect.die("the filesystem was read"),
}).pipe(Layer.provide(MemoryFileSystem.layerWith()));

const resolveWith = (
	env: Record<string, string>,
	fs: Layer.Layer<FileSystem.FileSystem>,
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
) =>
	Effect.flatMap(InnermostAgent, (agent: InnermostAgentShape) => agent.resolve).pipe(
		Effect.provide(InnermostAgent.layer.pipe(Layer.provide([CurrentRuntimeEnv.layerFrom(env), fs, spawner]))),
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env)),
	);

describe("process table parsers", () => {
	it("parseProcStat reads the name between the first ( and the last ), so a name may hold both", () => {
		assert.deepStrictEqual(parseProcStat(stat(300, "copilot", 200)), { pid: 300, ppid: 200, name: "copilot" });
		assert.deepStrictEqual(parseProcStat("42 (a) b (c)) R 7 42 42 0"), { pid: 42, ppid: 7, name: "a) b (c)" });
		// pid 1's parent is 0, which is still a parent pid.
		assert.deepStrictEqual(parseProcStat("1 (launchd) S 0 1 1"), { pid: 1, ppid: 0, name: "launchd" });
		for (const bad of ["", "abc", "12 copilot S 3", "12 (x) S", "x (y) S 3", "0 (idle) S 0"]) {
			assert.isUndefined(parseProcStat(bad), bad);
		}
	});

	it("parsePsTable reads macOS ps rows, full paths with spaces and login shells included", () => {
		// The rows macOS `ps -A -o pid=,ppid=,comm=` printed for the claude-in-copilot probe.
		const table = parsePsTable(
			[
				"71803 71802 bash",
				"71802 69888 /bin/zsh",
				"69888 69262 claude",
				"69262 58432 copilot",
				"62767 62755 -zsh",
				"71018  5633 /Users/spencer/Library/Application Support/iTerm2/iTermServer-3.7.9",
				"not a row",
				"",
			].join("\n"),
		);
		assert.strictEqual(table.size, 6);
		assert.deepStrictEqual(table.get(71802), { pid: 71802, ppid: 69888, name: "zsh" });
		assert.deepStrictEqual(table.get(62767), { pid: 62767, ppid: 62755, name: "zsh" });
		assert.deepStrictEqual(table.get(71018)?.name, "iTermServer-3.7.9");
		assert.deepStrictEqual(table.get(69262), { pid: 69262, ppid: 58432, name: "copilot" });
	});

	it.effect("findAncestor stops at pid 1, an unknown pid and a cycle", () =>
		Effect.gen(function* () {
			const table = new Map<number, ProcessEntry>([
				[5, { pid: 5, ppid: 4, name: "bash" }],
				[4, { pid: 4, ppid: 5, name: "zsh" }],
			]);
			const lookup = (pid: number) => Effect.succeed(Option.fromNullishOr(table.get(pid)));
			const visited: Array<number> = [];
			const never = (entry: ProcessEntry) => {
				visited.push(entry.pid);
				return Option.none();
			};
			assert.deepStrictEqual(yield* findAncestor(5, lookup, never), Option.none());
			assert.deepStrictEqual(visited, [5, 4]);
			assert.deepStrictEqual(yield* findAncestor(9, lookup, never), Option.none());
			assert.deepStrictEqual(yield* findAncestor(1, lookup, never), Option.none());
			assert.deepStrictEqual(visited, [5, 4]);
		}),
	);
});

describe("RuntimeEnv.agents", () => {
	it("both mixed-nesting environments list both hosts, each with its own session", () => {
		const env = RuntimeEnv.fromRecord(MIXED);
		assert.deepStrictEqual(env.agents, [claudeHost, copilotHost]);
		// The single guess: AI_AGENT wins, and only Claude Code sets it.
		assert.deepStrictEqual(env.agent, Option.some("claude"));
	});

	it("one host lists itself, first entry always the agent", () => {
		assert.deepStrictEqual(RuntimeEnv.fromRecord({ COPILOT_CLI: "1", COPILOT_AGENT_SESSION_ID: COPILOT_ID }).agents, [
			copilotHost,
		]);
		assert.deepStrictEqual(RuntimeEnv.fromRecord({ CODEX_THREAD_ID: "t" }).agents, [
			{ name: "codex", session: Option.none() },
		]);
		assert.deepStrictEqual(RuntimeEnv.fromRecord({}).agents, []);
	});
});

describe("InnermostAgent", () => {
	it.effect("one host answers from the environment and never reads the process table", () =>
		Effect.gen(function* () {
			const found = yield* resolveWith({ COPILOT_CLI: "1", COPILOT_AGENT_SESSION_ID: COPILOT_ID }, noFs, noSpawner);
			assert.deepStrictEqual(
				found,
				Option.some({ agent: copilotHost, method: "environment" as const, pid: Option.none() }),
			);
			assert.deepStrictEqual(yield* resolveWith({}, noFs, noSpawner), Option.none());
		}),
	);

	it.effect("Linux /proc: Copilot inside Claude resolves to Copilot, its nearest ancestor", () =>
		Effect.gen(function* () {
			const fs = procVolume([
				[67529, "node"],
				[67000, "bash"],
				[65431, "copilot"],
				[65430, "zsh"],
				[64773, "claude"],
			]);
			const found = yield* resolveWith(MIXED, fs, noSpawner);
			assert.deepStrictEqual(
				found,
				Option.some({ agent: copilotHost, method: "process-tree" as const, pid: Option.some(65431) }),
			);
		}),
	);

	it.effect("Linux /proc: Claude inside Copilot resolves to Claude, by CLAUDE_PID even when it runs as node", () =>
		Effect.gen(function* () {
			const fs = procVolume([
				[71900, "node"],
				[71803, "bash"],
				[71802, "zsh"],
				[64773, "node"],
				[69262, "copilot"],
			]);
			const found = yield* resolveWith(MIXED, fs, noSpawner);
			assert.deepStrictEqual(
				found,
				Option.some({ agent: claudeHost, method: "process-tree" as const, pid: Option.some(64773) }),
			);
		}),
	);

	it.effect("macOS ps: the spawned ps's own row names this process, and the walk starts at its parent", () =>
		Effect.gen(function* () {
			// This process is 500; ps is its child 9001. The tree is claude-in-copilot from the probe.
			const ps = scriptedSpawner(
				[
					"9001 500 ps",
					"500 71803 /usr/local/bin/node",
					"71803 71802 bash",
					"71802 69888 /bin/zsh",
					"69888 69262 claude",
					"69262 58432 copilot",
					"58432 1 bash",
				].join("\n"),
			);
			const env = { ...MIXED, CLAUDE_PID: "69888" };
			const found = yield* resolveWith(env, MemoryFileSystem.layerWith(), ps.layer);
			assert.deepStrictEqual(
				found,
				Option.some({ agent: claudeHost, method: "process-tree" as const, pid: Option.some(69888) }),
			);
			assert.deepStrictEqual(ps.calls, [["ps", "-A", "-o", "pid=,ppid=,comm="]]);
		}),
	);

	it.effect("a table it cannot read, or with no host among the ancestors, falls back to the environment's guess", () =>
		Effect.gen(function* () {
			const fallback = Option.some({ agent: claudeHost, method: "environment" as const, pid: Option.none() });
			const failed = scriptedSpawner("", { exit: 1 });
			assert.deepStrictEqual(yield* resolveWith(MIXED, MemoryFileSystem.layerWith(), failed.layer), fallback);
			const noOwnRow = scriptedSpawner("500 1 node");
			assert.deepStrictEqual(yield* resolveWith(MIXED, MemoryFileSystem.layerWith(), noOwnRow.layer), fallback);
			const noHost = procVolume([
				[10, "node"],
				[9, "bash"],
			]);
			assert.deepStrictEqual(yield* resolveWith(MIXED, noHost, noSpawner), fallback);
		}),
	);

	it.effect("resolves once per layer: a second resolve reuses the first walk", () =>
		Effect.gen(function* () {
			const ps = scriptedSpawner(["9001 500 ps", "500 400 node", "400 1 copilot"].join("\n"));
			const both = Effect.gen(function* () {
				const agent = yield* InnermostAgent;
				return [yield* agent.resolve, yield* agent.resolve] as const;
			}).pipe(
				Effect.provide(
					InnermostAgent.layer.pipe(
						Layer.provide([CurrentRuntimeEnv.layerFrom(MIXED), MemoryFileSystem.layerWith(), ps.layer]),
					),
				),
			);
			const [first, second] = yield* both;
			assert.deepStrictEqual(first, second);
			assert.deepStrictEqual(
				Option.map(first, (found) => found.agent.name),
				Option.some("copilot"),
			);
			assert.strictEqual(ps.calls.length, 1);
		}),
	);

	it.effect("layerTest answers without any requirement", () =>
		Effect.gen(function* () {
			const fixed = Option.some({ agent: copilotHost, method: "process-tree" as const, pid: Option.some(7) });
			const found = yield* Effect.flatMap(InnermostAgent, (agent: InnermostAgentShape) => agent.resolve).pipe(
				Effect.provide(InnermostAgent.layerTest(fixed)),
			);
			assert.deepStrictEqual(found, fixed);
		}),
	);
});

// Node's own process.ppid is the oracle: each table reader must start the walk at this process's parent.
describe("the real process table", () => {
	it.effect("the reader this platform uses starts at Node's process.ppid", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const proc = yield* procTable(fs);
			const table = Option.isSome(proc) ? proc : yield* psTable(spawner);
			assert.isTrue(Option.isSome(table), "a process table was read: /proc on Linux, ps elsewhere");
			const read = Option.getOrThrow(table);
			assert.strictEqual(read.start, process.ppid);
			// And the lookup answers for that parent, whose own parent is Node's grandparent.
			const parent = Option.getOrThrow(yield* read.lookup(read.start));
			assert.strictEqual(parent.pid, process.ppid);
		}).pipe(Effect.provide(NodeServices.layer)),
	);
});
