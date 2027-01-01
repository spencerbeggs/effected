// The sync facade is plain synchronous code, so plain `it()` is correct
// wherever no Effect runs. The parity matrix is the exception: it runs the
// Effect service and the facade over the SAME scripted world and asserts they
// agree, which is the facade's whole promise.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option, Result } from "effect";
import * as LocalExec from "../src/LocalExec.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscovery from "../src/ToolDiscovery.js";
import * as ToolDiscoverySync from "../src/ToolDiscoverySync.js";
import { ScriptedSpawner } from "../src/testing.js";

const pnpmContext = LocalExec.makeExecContext("pnpm", { directory: "/repo" });

/** One location's behaviour: absent (spawn fails), or a run with an exit and stdout. */
type Outcome = "absent" | { readonly exit: number; readonly stdout: string };

/** A world in which the global tool and the `pnpm` launcher answer independently. */
interface World {
	readonly global: Outcome;
	readonly launcher: Outcome;
}

const toScript =
	(world: World) =>
	(command: string): ScriptedSpawner.ScriptResult => {
		const outcome = command === "pnpm" ? world.launcher : world.global;
		return outcome === "absent" ? ScriptedSpawner.notFound(command) : { stdout: outcome.stdout, exit: outcome.exit };
	};

interface SpawnCall {
	readonly command: string;
	readonly args: ReadonlyArray<string>;
	readonly cwd: string | undefined;
}

/** A recording sync spawn over a world. */
const syncSpawn = (world: World) => {
	const calls: Array<SpawnCall> = [];
	const spawn = (command: string, args: ReadonlyArray<string>, options: { readonly cwd?: string | undefined }) => {
		calls.push({ command, args, cwd: options.cwd });
		const outcome = command === "pnpm" ? world.launcher : world.global;
		return outcome === "absent"
			? ({
					error: new Error(`spawn ${command} ENOENT`),
					status: null,
					stdout: "",
				} satisfies ToolDiscoverySync.SyncSpawnResult)
			: ({ status: outcome.exit, stdout: outcome.stdout } satisfies ToolDiscoverySync.SyncSpawnResult);
	};
	return { spawn, calls };
};

/** Either a resolution's observable fields or the failure's tag — what parity compares. */
const observe = (result: Result.Result<ToolDiscovery.ResolvedTool, { readonly _tag: string }>) =>
	Result.isSuccess(result)
		? {
				source: result.success.source,
				version: result.success.version,
				globalVersion: result.success.globalVersion,
				localVersion: result.success.localVersion,
				mismatch: result.success.mismatch,
				argv: result.success.argv("x"),
			}
		: { failure: result.failure._tag };

describe("ToolDiscoverySync.make — parity with ToolDiscovery", () => {
	const outcomes: ReadonlyArray<readonly [string, Outcome]> = [
		["absent", "absent"],
		["1.0.0", { exit: 0, stdout: "1.0.0" }],
		["2.0.0", { exit: 0, stdout: "v2.0.0\n" }],
		["exit 1", { exit: 1, stdout: "" }],
	];
	const tools: ReadonlyArray<Tool.Tool> = [
		Tool.make("biome"),
		Tool.make("biome", { prefer: "global" }),
		Tool.make("biome", { source: "local" }),
		Tool.make("biome", { source: "global" }),
		Tool.make("biome", { source: "both" }),
		Tool.make("biome", { onMismatch: "fail" }),
		Tool.make("biome", { prefer: "global", onMismatch: "preferLocal" }),
		Tool.make("biome", { version: Tool.VersionNone.make({}), prefer: "global" }),
		Tool.make("biome", { version: Tool.VersionNone.make({ flag: "--help" }), source: "local" }),
	];

	for (const [globalLabel, global] of outcomes) {
		for (const [launcherLabel, launcher] of outcomes) {
			const world: World = { global, launcher };
			it.effect(`global ${globalLabel}, local ${launcherLabel}: every policy answers alike`, () =>
				Effect.gen(function* () {
					const sync = ToolDiscoverySync.make({ spawn: syncSpawn(world).spawn, context: pnpmContext });
					const layer = ToolDiscovery.layer.pipe(
						Layer.provide(
							Layer.mergeAll(ScriptedSpawner.make(toScript(world)).layer, LocalExec.layerFromContext(pnpmContext)),
						),
					);
					for (const tool of tools) {
						const viaEffect = yield* Effect.result(
							Effect.gen(function* () {
								const discovery = yield* ToolDiscovery.ToolDiscovery;
								return yield* discovery.resolve(tool);
							}),
						).pipe(Effect.provide(layer));
						assert.deepStrictEqual(
							observe(sync.resolveResult(tool)),
							observe(viaEffect),
							`${tool.source}/${tool.onMismatch}/${tool.prefer}`,
						);
					}
				}),
			);
		}
	}
});

describe("ToolDiscoverySync.make — probing", () => {
	it("probes the global tool bare and the local one through the launcher, in its directory", () => {
		const { spawn, calls } = syncSpawn({
			global: { exit: 0, stdout: "1.0.0" },
			launcher: { exit: 0, stdout: "1.0.0" },
		});
		ToolDiscoverySync.make({ spawn, context: pnpmContext }).resolveResult(Tool.make("biome"));
		assert.deepStrictEqual(calls, [
			{ command: "biome", args: ["--version"], cwd: undefined },
			{ command: "pnpm", args: ["exec", "biome", "--version"], cwd: "/repo" },
		]);
	});

	it("with no context, only the global copy is probed", () => {
		const { spawn, calls } = syncSpawn({ global: { exit: 0, stdout: "1.0.0" }, launcher: "absent" });
		const resolved = ToolDiscoverySync.make({ spawn }).resolveResult(Tool.make("biome"));
		assert.isTrue(Result.isSuccess(resolved));
		assert.lengthOf(calls, 1);
	});

	it("a context with an empty prefix runs the tool bare, in its directory", () => {
		const { spawn, calls } = syncSpawn({ global: { exit: 0, stdout: "1.0.0" }, launcher: "absent" });
		const context = LocalExec.ExecContext.make({
			label: "direct",
			prefix: [],
			dlxPrefix: [],
			scriptPrefix: [],
			directory: "/repo",
		});
		ToolDiscoverySync.make({ spawn, context }).resolveResult(Tool.make("biome"));
		assert.deepStrictEqual(calls[1], { command: "biome", args: ["--version"], cwd: "/repo" });
	});

	it("a throwing spawn reads as absence, never escapes", () => {
		const discovery = ToolDiscoverySync.make({
			spawn: () => {
				throw new Error("boom");
			},
			context: pnpmContext,
		});
		const resolved = discovery.resolveResult(Tool.make("biome"));
		assert.isTrue(Result.isFailure(resolved) && resolved.failure instanceof ToolDiscovery.ToolNotFoundError);
		assert.isFalse(discovery.isAvailable(Tool.make("biome")));
	});

	it("a signal-ended global run still proves the tool exists", () => {
		const discovery = ToolDiscoverySync.make({ spawn: () => ({ status: null, stdout: "" }) });
		assert.isTrue(discovery.isAvailable(Tool.make("biome")));
	});

	it("a refused name never reaches the spawn", () => {
		const discovery = ToolDiscoverySync.make({
			spawn: () => {
				throw new Error("the guard must refuse before any spawn");
			},
		});
		for (const name of ["", "-rf", "--version"]) {
			const resolved = discovery.resolveResult(Tool.make(name));
			assert.isTrue(Result.isFailure(resolved) && resolved.failure instanceof ToolDiscovery.ToolRefusedError, name);
		}
	});
});

describe("ToolDiscoverySync.make — a presence-only probe's flag", () => {
	it("passes the caller-chosen flag to both probes", () => {
		const { spawn, calls } = syncSpawn({ global: { exit: 0, stdout: "" }, launcher: { exit: 0, stdout: "" } });
		ToolDiscoverySync.make({ spawn, context: pnpmContext }).resolveResult(
			Tool.make("legacy", { version: Tool.VersionNone.make({ flag: "--help" }) }),
		);
		assert.deepStrictEqual(
			calls.map((call) => [call.command, ...call.args]),
			[
				["legacy", "--help"],
				["pnpm", "exec", "legacy", "--help"],
			],
		);
	});
});

describe("ToolDiscoverySync.make — caching", () => {
	it("a found tool is probed once, and policy is applied per call", () => {
		const { spawn, calls } = syncSpawn({
			global: { exit: 0, stdout: "1.0.0" },
			launcher: { exit: 0, stdout: "1.0.0" },
		});
		const discovery = ToolDiscoverySync.make({ spawn, context: pnpmContext });
		const first = discovery.resolveResult(Tool.make("biome"));
		const second = discovery.resolveResult(Tool.make("biome", { prefer: "global" }));
		assert.lengthOf(calls, 2, "one global and one local probe, then none");
		assert.strictEqual(Result.isSuccess(first) && first.success.source, "local");
		assert.strictEqual(Result.isSuccess(second) && second.success.source, "global");
	});

	it("absence is NOT memoized — a tool installed mid-process is found", () => {
		const world: { global: Outcome; launcher: Outcome } = { global: "absent", launcher: "absent" };
		const discovery = ToolDiscoverySync.make({
			spawn: (command) => {
				const outcome = command === "pnpm" ? world.launcher : world.global;
				return outcome === "absent"
					? { error: new Error("ENOENT"), status: null, stdout: "" }
					: { status: outcome.exit, stdout: outcome.stdout };
			},
		});
		assert.isFalse(discovery.isAvailable(Tool.make("biome")));
		world.global = { exit: 0, stdout: "1.0.0" };
		assert.isTrue(discovery.isAvailable(Tool.make("biome")));
	});

	it("invalidate forgets one tool, invalidateAll forgets every tool", () => {
		const { spawn, calls } = syncSpawn({ global: { exit: 0, stdout: "1.0.0" }, launcher: "absent" });
		const discovery = ToolDiscoverySync.make({ spawn });
		discovery.resolveResult(Tool.make("biome"));
		discovery.resolveResult(Tool.make("tsc"));
		assert.lengthOf(calls, 2);

		discovery.invalidate(Tool.make("biome"));
		discovery.resolveResult(Tool.make("biome"));
		discovery.resolveResult(Tool.make("tsc"));
		assert.lengthOf(calls, 3, "only biome was re-probed");

		discovery.invalidateAll();
		discovery.resolveResult(Tool.make("biome"));
		discovery.resolveResult(Tool.make("tsc"));
		assert.lengthOf(calls, 5);
	});

	it("separate instances keep separate caches", () => {
		const { spawn, calls } = syncSpawn({ global: { exit: 0, stdout: "1.0.0" }, launcher: "absent" });
		ToolDiscoverySync.make({ spawn }).resolveResult(Tool.make("biome"));
		ToolDiscoverySync.make({ spawn }).resolveResult(Tool.make("biome"));
		assert.lengthOf(calls, 2);
	});
});

describe("ToolDiscoverySync.make — the resolved tool", () => {
	it("returns the shared ResolvedTool, whose argv carries the launcher for a local copy", () => {
		const { spawn } = syncSpawn({ global: "absent", launcher: { exit: 0, stdout: "2.0.0" } });
		const resolved = ToolDiscoverySync.make({ spawn, context: pnpmContext }).resolveResult(Tool.make("biome"));
		if (Result.isFailure(resolved)) return assert.fail("expected a resolution");
		assert.instanceOf(resolved.success, ToolDiscovery.ResolvedTool);
		assert.deepStrictEqual(resolved.success.argv("check", "--write"), ["pnpm", "exec", "biome", "check", "--write"]);
		assert.deepStrictEqual(resolved.success.version, Option.some("2.0.0"));
		assert.strictEqual(resolved.success.context?.directory, "/repo");
	});
});
