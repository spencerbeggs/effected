// Every module's keys and every entry's list, and the strings an error, a log or a stored value may hold: the class
// identifiers, the service keys, the tags and the messages, pinned whole.

import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import * as CommandError from "../src/CommandError.js";
import * as ExecutableLookup from "../src/ExecutableLookup.js";
import * as Index from "../src/index.js";
import * as LocalExec from "../src/LocalExec.js";
import * as ModuleImport from "../src/ModuleImport.js";
import * as ModuleResolver from "../src/node/ModuleResolver.js";
import * as NodePrebuiltBinary from "../src/node/NodePrebuiltBinary.js";
import * as NodeRunOnce from "../src/node/NodeRunOnce.js";
import * as NodeToolDiscoverySync from "../src/node/NodeToolDiscoverySync.js";
import * as Node from "../src/node.js";
import * as NodeBounded from "../src/node-bounded.js";
import * as OutputVeil from "../src/OutputVeil.js";
import * as PrebuiltBinary from "../src/PrebuiltBinary.js";
import * as Redaction from "../src/Redaction.js";
import * as Retry from "../src/Retry.js";
import * as Run from "../src/Run.js";
import * as RunOnce from "../src/RunOnce.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscovery from "../src/ToolDiscovery.js";
import * as ToolDiscoverySync from "../src/ToolDiscoverySync.js";
import * as ScriptedSpawner from "../src/testing/ScriptedSpawner.js";
import * as Testing from "../src/testing.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	CommandError,
	ExecutableLookup,
	LocalExec,
	ModuleImport,
	OutputVeil,
	PrebuiltBinary,
	Redaction,
	Retry,
	Run,
	RunOnce,
	Tool,
	ToolDiscovery,
	ToolDiscoverySync,
};
const nodeModules = { ModuleResolver, NodePrebuiltBinary, NodeRunOnce, NodeToolDiscoverySync };

/** Asserts that `entry` exports the namespaces `expected`, each one the module itself, and nothing else. */
const assertEntry = (entry: object, expected: Record<string, object>): void => {
	assert.deepStrictEqual(keys(entry), keys(expected));
	const listed = new Map<string, object>(Object.entries(entry));
	for (const [name, module] of Object.entries(expected)) assert.strictEqual(listed.get(name), module, name);
};

const messageOf = (run: () => unknown): string => {
	try {
		run();
	} catch (error) {
		assert.instanceOf(error, Error);
		return error.message;
	}
	return "no error";
};

describe("the entries", () => {
	it("the index lists the thirteen modules", () => {
		assertEntry(Index, modules);
	});

	it("./node lists its four modules, and ./testing its one", () => {
		assertEntry(Node, nodeModules);
		assertEntry(Testing, { ScriptedSpawner });
	});

	it("./node-bounded is flat", () => {
		assert.deepStrictEqual(keys(NodeBounded), ["runBounded"]);
	});
});

describe("the module surfaces", () => {
	it("Run exports functions, its two defaults and the result class, and no error", () => {
		assert.deepStrictEqual(keys(Run), [
			"CommandOutput",
			"KILL_GRACE",
			"MAX_OUTPUT_BYTES",
			"bytes",
			"collect",
			"collectTee",
			"detach",
			"detachSettled",
			"exitCode",
			"extendEnv",
			"json",
			"jsonLine",
			"lines",
			"setKillOptions",
			"stream",
			"succeeds",
			"text",
		]);
		assert.strictEqual(Run.MAX_OUTPUT_BYTES, 16 * 1024 * 1024);
		assert.strictEqual(Run.KILL_GRACE, "5 seconds");
	});

	it("CommandError holds the two command errors and the functions that build the first", () => {
		assert.deepStrictEqual(keys(CommandError), [
			"CommandFailedError",
			"CommandOutputError",
			"nonZero",
			"signaled",
			"spawn",
			"timedOut",
		]);
	});

	it("Redaction, Retry and OutputVeil export functions", () => {
		assert.deepStrictEqual(keys(Redaction), ["REDACTED", "apply", "applyArgs", "scrubArgs", "secretFlags"]);
		assert.strictEqual(Redaction.REDACTED, "***");
		assert.deepStrictEqual(keys(Retry), ["isTransient", "transient", "transientPatterns"]);
		assert.deepStrictEqual(keys(OutputVeil), [
			"catchCauseAlways",
			"commandStandIn",
			"commandStandInCause",
			"unveil",
			"unveiled",
			"veil",
		]);
	});

	it("LocalExec exports the service, its layers and the prefix functions", () => {
		assert.deepStrictEqual(keys(LocalExec), [
			"ExecContext",
			"ExecKind",
			"Launcher",
			"LocalExec",
			"LocalExecError",
			"command",
			"layerFromContext",
			"layerFromLauncher",
			"layerNoop",
			"layerTest",
			"makeExecContext",
			"makeTest",
			"parse",
			"prefixes",
			"scriptPrefix",
		]);
	});

	it("Tool, ToolDiscovery and ToolDiscoverySync", () => {
		assert.deepStrictEqual(keys(Tool), [
			"MismatchPolicy",
			"Preference",
			"Source",
			"Tool",
			"VersionFlag",
			"VersionJson",
			"VersionNone",
			"VersionProbe",
			"make",
		]);
		assert.deepStrictEqual(keys(ToolDiscovery), [
			"ResolvedSource",
			"ResolvedTool",
			"ToolDiscovery",
			"ToolNotFoundError",
			"ToolRefusedError",
			"ToolVersionMismatchError",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assert.deepStrictEqual(keys(ToolDiscoverySync), ["make"]);
	});

	it("RunOnce, PrebuiltBinary, ExecutableLookup and ModuleImport", () => {
		assert.deepStrictEqual(keys(RunOnce), ["ProcessLiveness", "commandSync", "layerLiveness", "run", "runSync"]);
		assert.deepStrictEqual(keys(PrebuiltBinary), [
			"PrebuiltBinaryError",
			"Reason",
			"ResolvedPrebuilt",
			"candidates",
			"resolveSync",
		]);
		assert.deepStrictEqual(keys(ExecutableLookup), [
			"ExecutableLookupError",
			"ExecutableSearch",
			"FoundExecutable",
			"RefusedExecutable",
			"find",
		]);
		assert.deepStrictEqual(keys(ModuleImport), [
			"MAX_MODULES",
			"MAX_VERSIONS",
			"ModuleImportBudgetError",
			"ModuleImportError",
			"versioned",
		]);
		assert.deepStrictEqual([ModuleImport.MAX_VERSIONS, ModuleImport.MAX_MODULES], [64, 256]);
	});

	it("the modules of ./node", () => {
		assert.deepStrictEqual(keys(ModuleResolver), [
			"LoadReason",
			"ModuleLoadError",
			"isStale",
			"load",
			"loadOptional",
			"resolve",
		]);
		assert.deepStrictEqual(keys(NodePrebuiltBinary), ["makeHost"]);
		assert.deepStrictEqual(keys(NodeRunOnce), ["fileSystem", "host", "layerLiveness", "liveness", "runCommandSync"]);
		assert.strictEqual(NodeRunOnce.host.fs, NodeRunOnce.fileSystem);
		assert.strictEqual(NodeRunOnce.host.liveness, NodeRunOnce.liveness);
		assert.deepStrictEqual(keys(NodeToolDiscoverySync), ["spawnSync"]);
	});

	it("ScriptedSpawner", () => {
		assert.deepStrictEqual(keys(ScriptedSpawner), ["ScriptedSpawner", "make", "notFound", "permissionDenied"]);
		const spawner = ScriptedSpawner.make(() => ({}));
		assert.isTrue(spawner instanceof ScriptedSpawner.ScriptedSpawner);
		// @ts-expect-error the constructor is private: `make` builds a spawner
		assert.isDefined(new ScriptedSpawner.ScriptedSpawner(spawner.layer, spawner.spawns));
	});
});

describe("the strings that outlive a build", () => {
	it("every schema class keeps its identifier", () => {
		const classes = {
			CommandFailedError: CommandError.CommandFailedError,
			CommandOutput: Run.CommandOutput,
			CommandOutputError: CommandError.CommandOutputError,
			ExecContext: LocalExec.ExecContext,
			ExecutableLookupError: ExecutableLookup.ExecutableLookupError,
			ExecutableSearch: ExecutableLookup.ExecutableSearch,
			FoundExecutable: ExecutableLookup.FoundExecutable,
			LocalExecError: LocalExec.LocalExecError,
			ModuleImportBudgetError: ModuleImport.ModuleImportBudgetError,
			ModuleImportError: ModuleImport.ModuleImportError,
			ModuleLoadError: ModuleResolver.ModuleLoadError,
			PrebuiltBinaryError: PrebuiltBinary.PrebuiltBinaryError,
			RefusedExecutable: ExecutableLookup.RefusedExecutable,
			ResolvedPrebuilt: PrebuiltBinary.ResolvedPrebuilt,
			ResolvedTool: ToolDiscovery.ResolvedTool,
			Tool: Tool.Tool,
			ToolNotFoundError: ToolDiscovery.ToolNotFoundError,
			ToolRefusedError: ToolDiscovery.ToolRefusedError,
			ToolVersionMismatchError: ToolDiscovery.ToolVersionMismatchError,
			VersionFlag: Tool.VersionFlag,
			VersionJson: Tool.VersionJson,
			VersionNone: Tool.VersionNone,
		};
		for (const [name, type] of Object.entries(classes)) assert.strictEqual(type.identifier, name);
	});

	it("the three services keep their keys", () => {
		assert.deepStrictEqual(
			[LocalExec.LocalExec.key, ToolDiscovery.ToolDiscovery.key, RunOnce.ProcessLiveness.key],
			["@effected/commands/LocalExec", "@effected/commands/ToolDiscovery", "@effected/commands/ProcessLiveness"],
		);
	});

	it("the errors keep their tags and messages", () => {
		const errors = [
			new CommandError.CommandFailedError({ kind: "nonZero", command: "git", args: ["status"], exitCode: 128 }),
			new CommandError.CommandOutputError({ kind: "tooLarge", command: "git" }),
			new LocalExec.LocalExecError({ directory: "/repo", cause: "x" }),
			new ToolDiscovery.ToolNotFoundError({ tool: "biome", searched: ["global", "local"] }),
			new ToolDiscovery.ToolRefusedError({ tool: "-x" }),
			new ToolDiscovery.ToolVersionMismatchError({ tool: "biome", globalVersion: "1", localVersion: "2" }),
			new PrebuiltBinary.PrebuiltBinaryError({ reason: "unsupportedTarget", candidates: ["linux-x64"] }),
		];
		assert.deepStrictEqual(
			errors.map((error) => [error._tag, error.message]),
			[
				["CommandFailedError", 'Command "git status" failed (exit 128)'],
				["CommandOutputError", 'Command "git" produced more output than the configured limit'],
				["LocalExecError", "Could not determine the project-local execution context for /repo"],
				["ToolNotFoundError", "Tool not found: biome (required global and local)"],
				["ToolRefusedError", 'Refused the tool name "-x": a leading "-" would be read as a flag'],
				["ToolVersionMismatchError", "Version mismatch for biome: global 1 vs local 2"],
				["PrebuiltBinaryError", "No prebuilt binary is published for linux-x64"],
			],
		);
	});

	// A message does not follow a renamed or a moved function.
	it("a wiring defect keeps the prefix of its message", () => {
		const run = (options: Partial<RunOnce.Options>) =>
			RunOnce.runSync({ key: "k", dir: "/d", ...options }, NodeRunOnce.host, () => assert.fail("must not run"));
		assert.deepStrictEqual(
			[
				messageOf(() => LocalExec.command("pnpm", "-x")),
				messageOf(() => run({ dir: "" })),
				messageOf(() => run({ staleMs: 0 })),
				messageOf(() => run({ mode: "serialize", trustSequentialMs: 1 })),
			],
			[
				'LocalExec.command: binary must be non-empty and not start with "-", received "-x"',
				"RunOnce: dir must not be empty",
				"RunOnce: staleMs must be an integer >= 1, received 0",
				"RunOnce: trustSequentialMs trusts a done marker, which serialize mode never writes",
			],
		);
	});

	it.effect("an unstubbed ToolDiscovery double names makeTest", () =>
		Effect.gen(function* () {
			const exits: ReadonlyArray<Exit.Exit<unknown, unknown>> = [
				yield* Effect.exit(ToolDiscovery.makeTest().resolve(Tool.make("biome"))),
				yield* Effect.exit(ToolDiscovery.makeTest().invalidateAll),
			];
			assert.deepStrictEqual(
				exits.map((exit) => {
					if (Exit.isSuccess(exit)) return assert.fail("expected a defect");
					const defect = Cause.squash(exit.cause);
					assert.instanceOf(defect, Error);
					return defect.message;
				}),
				[
					"ToolDiscovery.makeTest: resolve() was called but not stubbed — no honest default exists for a test double; pass a `resolve` override.",
					"ToolDiscovery.makeTest: invalidateAll was used but not stubbed — pass an `invalidateAll` override.",
				],
			);
		}),
	);
});
