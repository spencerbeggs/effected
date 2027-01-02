import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option, Result } from "effect";
import { ChildProcess } from "effect/process";
import * as LocalExec from "../src/LocalExec.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscovery from "../src/ToolDiscovery.js";
import { ScriptedSpawner } from "../src/testing.js";

/** A local context: `pnpm exec <tool>` in /repo. */
const pnpmLocal = LocalExec.layerFromContext(
	LocalExec.ExecContext.make({
		label: "pnpm",
		prefix: ["pnpm", "exec"],
		dlxPrefix: ["pnpm", "dlx"],
		scriptPrefix: ["pnpm", "run"],
		directory: "/repo",
	}),
);

/**
 * Scripts a world where the global tool and the pnpm-local tool answer
 * independently. `undefined` means "absent" (the spawn fails).
 */
const world = (options: { readonly global?: string | undefined; readonly local?: string | undefined }) => {
	return (command: string, _args: ReadonlyArray<string>): ScriptedSpawner.ScriptResult => {
		if (command === "pnpm") {
			return options.local === undefined ? ScriptedSpawner.notFound("pnpm") : { stdout: options.local, exit: 0 };
		}
		return options.global === undefined ? ScriptedSpawner.notFound(command) : { stdout: options.global, exit: 0 };
	};
};

/** Runs `program` against a scripted world plus a LocalExec layer. */
const run = <A, E>(
	program: Effect.Effect<A, E, ToolDiscovery.ToolDiscovery>,
	script: (command: string, args: ReadonlyArray<string>) => ScriptedSpawner.ScriptResult,
	local: Layer.Layer<LocalExec.LocalExec> = pnpmLocal,
) => {
	const spawner = ScriptedSpawner.make(script);
	const layer = ToolDiscovery.layer.pipe(Layer.provide(Layer.mergeAll(spawner.layer, local)));
	return { effect: Effect.provide(program, layer), spawner };
};

const resolve = (tool: Tool.Tool) =>
	Effect.gen(function* () {
		const discovery = yield* ToolDiscovery.ToolDiscovery;
		return yield* discovery.resolve(tool);
	});

describe("ToolDiscovery.resolve — source requirements", () => {
	it.effect("prefers the local tool when both exist", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ global: "1.0.0", local: "2.0.0" })).effect;
			assert.instanceOf(resolved, ToolDiscovery.ResolvedTool);
			assert.strictEqual(resolved.source, "local");
			assert.deepStrictEqual(resolved.version, Option.some("2.0.0"));
			assert.deepStrictEqual(resolved.globalVersion, Option.some("1.0.0"));
			assert.deepStrictEqual(resolved.localVersion, Option.some("2.0.0"));
			assert.isTrue(resolved.mismatch);
		}),
	);

	it.effect("falls back to the global tool when there is no local one", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ global: "1.0.0" })).effect;
			assert.strictEqual(resolved.source, "global");
			assert.isFalse(resolved.mismatch);
		}),
	);

	it.effect("fails with ToolNotFoundError when the tool is nowhere", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(run(resolve(Tool.make("biome")), world({})).effect);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
			if (error instanceof ToolDiscovery.ToolNotFoundError) {
				assert.strictEqual(error.tool, "biome");
				assert.deepStrictEqual([...error.searched], ["global", "local"]);
			}
		}),
	);

	it.effect("source 'local' refuses a tool that exists only globally", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(resolve(Tool.make("biome", { source: "local" })), world({ global: "1.0.0" })).effect,
			);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
			if (error instanceof ToolDiscovery.ToolNotFoundError) {
				assert.deepStrictEqual([...error.searched], ["local"]);
			}
		}),
	);

	it.effect("source 'global' refuses a tool that exists only locally", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(resolve(Tool.make("biome", { source: "global" })), world({ local: "2.0.0" })).effect,
			);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
		}),
	);

	it.effect("source 'both' requires both", () =>
		Effect.gen(function* () {
			const ok = yield* run(resolve(Tool.make("biome", { source: "both" })), world({ global: "1.0.0", local: "1.0.0" }))
				.effect;
			assert.strictEqual(ok.source, "local");
			const error = yield* Effect.flip(
				run(resolve(Tool.make("biome", { source: "both" })), world({ global: "1.0.0" })).effect,
			);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
		}),
	);

	it.effect("with no LocalExec context, only the global tool is consulted", () =>
		Effect.gen(function* () {
			const resolved = yield* run(
				resolve(Tool.make("biome")),
				world({ global: "1.0.0", local: "2.0.0" }),
				LocalExec.layerNoop,
			).effect;
			assert.strictEqual(resolved.source, "global");
			assert.isTrue(Option.isNone(resolved.localVersion));
		}),
	);
});

describe("ToolDiscovery.resolve — mismatch policy", () => {
	const both = world({ global: "1.0.0", local: "2.0.0" });

	it.effect("preferLocal (the default) reports the mismatch and picks local", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), both).effect;
			assert.strictEqual(resolved.source, "local");
			assert.isTrue(resolved.mismatch);
		}),
	);

	it.effect("preferGlobal picks global", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome", { onMismatch: "preferGlobal" })), both).effect;
			assert.strictEqual(resolved.source, "global");
			assert.deepStrictEqual(resolved.version, Option.some("1.0.0"));
		}),
	);

	it.effect("fail refuses a mismatch with both versions on the error", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(run(resolve(Tool.make("biome", { onMismatch: "fail" })), both).effect);
			assert.instanceOf(error, ToolDiscovery.ToolVersionMismatchError);
			if (error instanceof ToolDiscovery.ToolVersionMismatchError) {
				assert.strictEqual(error.globalVersion, "1.0.0");
				assert.strictEqual(error.localVersion, "2.0.0");
			}
		}),
	);

	it.effect("matching versions are not a mismatch, whatever the policy", () =>
		Effect.gen(function* () {
			const resolved = yield* run(
				resolve(Tool.make("biome", { onMismatch: "fail" })),
				world({ global: "1.0.0", local: "1.0.0" }),
			).effect;
			assert.isFalse(resolved.mismatch);
		}),
	);
});

describe("ToolDiscovery.resolve — version extraction", () => {
	it.effect("extracts a version from noisy --version output", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), () => ({
				stdout: "Version: 2.3.1 (build abc)",
				exit: 0,
			})).effect;
			assert.deepStrictEqual(resolved.version, Option.some("2.3.1"));
		}),
	);

	it.effect("extracts a prerelease version", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("node")), () => ({ stdout: "v22.1.0-nightly.3", exit: 0 })).effect;
			assert.deepStrictEqual(resolved.version, Option.some("22.1.0-nightly.3"));
		}),
	);

	it.effect("honours a caller-supplied capture pattern", () =>
		Effect.gen(function* () {
			const tool = Tool.make("weird", { version: Tool.VersionFlag.make({ flag: "-V", pattern: "build-(\\w+)" }) });
			const resolved = yield* run(resolve(tool), () => ({ stdout: "build-deadbeef", exit: 0 })).effect;
			assert.deepStrictEqual(resolved.version, Option.some("deadbeef"));
		}),
	);

	it.effect("extracts from JSON at a dotted path", () =>
		Effect.gen(function* () {
			const tool = Tool.make("deno", { version: Tool.VersionJson.make({ flag: "info --json", path: "deno.version" }) });
			const resolved = yield* run(resolve(tool), () => ({
				stdout: JSON.stringify({ deno: { version: "1.44.0" } }),
				exit: 0,
			})).effect;
			assert.deepStrictEqual(resolved.version, Option.some("1.44.0"));
		}),
	);

	const jsonVersion = (path: string, stdout: string) =>
		Effect.gen(function* () {
			const tool = Tool.make("deno", { version: Tool.VersionJson.make({ flag: "info --json", path }) });
			return yield* run(resolve(tool), () => ({ stdout, exit: 0 })).effect;
		});

	it.effect("JSON stdout with a trailing newline still decodes", () =>
		Effect.gen(function* () {
			const resolved = yield* jsonVersion("deno.version", '{"deno":{"version":"2.1.0"}}\n');
			assert.deepStrictEqual(resolved.version, Option.some("2.1.0"));
		}),
	);

	it.effect("non-JSON stdout yields no version, and the tool is still found", () =>
		Effect.gen(function* () {
			const resolved = yield* jsonVersion("deno.version", "deno 2.1.0 (not json)");
			assert.isTrue(Option.isNone(resolved.version));
			assert.instanceOf(resolved, ToolDiscovery.ResolvedTool);
		}),
	);

	it.effect("a leaf that is not a string yields no version", () =>
		Effect.gen(function* () {
			const resolved = yield* jsonVersion("deno.version", '{"deno":{"version":2}}');
			assert.isTrue(Option.isNone(resolved.version));
		}),
	);

	it.effect("a top-level JSON scalar yields no version", () =>
		Effect.gen(function* () {
			const resolved = yield* jsonVersion("deno.version", '"2.1.0"');
			assert.isTrue(Option.isNone(resolved.version));
		}),
	);

	it.effect("a path steps through an array index", () =>
		Effect.gen(function* () {
			const resolved = yield* jsonVersion("versions.1", '{"versions":["1.0.0","2.0.0"]}');
			assert.deepStrictEqual(resolved.version, Option.some("2.0.0"));
		}),
	);

	it.effect("a path never resolves an inherited member", () =>
		// A polluted Object.prototype is the one way an inherited member of a
		// decoded JSON value can be a string; a plain index read would report
		// it as the tool's version. Released even when an assertion fails.
		Effect.acquireUseRelease(
			Effect.sync(() =>
				Object.defineProperty(Object.prototype, "pollutedVersion", {
					value: "6.6.6",
					configurable: true,
					writable: true,
				}),
			),
			() =>
				Effect.gen(function* () {
					const control = yield* jsonVersion("pollutedVersion", '{"pollutedVersion":"1.0.0"}');
					assert.deepStrictEqual(control.version, Option.some("1.0.0"));
					const resolved = yield* jsonVersion("pollutedVersion", "{}");
					assert.isTrue(Option.isNone(resolved.version));
				}),
			() => Effect.sync(() => delete (Object.prototype as Record<string, unknown>).pollutedVersion),
		),
	);

	it.effect("a tool that reports no parseable version still resolves, with no version", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("tar")), () => ({ stdout: "bsdtar (unknown)", exit: 0 })).effect;
			assert.isTrue(Option.isNone(resolved.version));
			assert.strictEqual(resolved.source, "local");
		}),
	);

	it.effect("VersionNone skips extraction entirely but still proves presence", () =>
		Effect.gen(function* () {
			const tool = Tool.make("tar", { version: Tool.VersionNone.make({}) });
			const resolved = yield* run(resolve(tool), () => ({ stdout: "", exit: 0 })).effect;
			assert.isTrue(Option.isNone(resolved.version));
		}),
	);

	it.effect("a non-zero exit still proves the tool EXISTS", () =>
		// `tool --version` exiting non-zero means the tool ran. Absence is a
		// spawn failure, never an exit code.
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("weird")), () => ({ stderr: "usage", exit: 1 })).effect;
			assert.instanceOf(resolved, ToolDiscovery.ResolvedTool);
		}),
	);
});

describe("ToolDiscovery.resolve — a launcher that runs but finds no tool", () => {
	// `pnpm exec missing --version` STARTS (pnpm exists) and exits 1 with
	// "Command not found". A run alone proves only the launcher, so the local
	// copy must not count as found — otherwise every tool reads as local
	// wherever pnpm is installed, and the default local preference picks a
	// copy that is not there.
	const launcherMiss =
		(global: string | undefined) =>
		(command: string): ScriptedSpawner.ScriptResult =>
			command === "pnpm"
				? { stderr: 'Command "biome" not found', exit: 1 }
				: global === undefined
					? ScriptedSpawner.notFound(command)
					: { stdout: global, exit: 0 };

	it.effect("falls back to the global copy", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), launcherMiss("1.0.0")).effect;
			assert.strictEqual(resolved.source, "global");
			assert.isTrue(Option.isNone(resolved.localVersion));
			assert.isFalse(resolved.mismatch);
		}),
	);

	it.effect("a local requirement is not satisfied", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(resolve(Tool.make("biome", { source: "local" })), launcherMiss("1.0.0")).effect,
			);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
		}),
	);

	it.effect("a global tool's non-zero exit still proves it exists — the rule is per location", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), (command) =>
				command === "pnpm" ? { exit: 1 } : { stdout: "1.0.0", exit: 2 },
			).effect;
			assert.strictEqual(resolved.source, "global");
		}),
	);
});

describe("ToolDiscovery.resolve — a presence-only probe's flag", () => {
	// A launcher answers a missing tool and a tool that rejects its arguments
	// with the same exit code, so a local presence probe must use arguments the
	// tool accepts. This world: `legacy` is installed ONLY locally, rejects
	// `--version` (exit 1) and accepts `--help` (exit 0).
	const legacyWorld = (command: string, args: ReadonlyArray<string>): ScriptedSpawner.ScriptResult =>
		command === "pnpm"
			? args.includes("--help")
				? { stdout: "usage: legacy", exit: 0 }
				: { stderr: "unknown option --version", exit: 1 }
			: ScriptedSpawner.notFound(command);

	it.effect("probes with --version by default", () =>
		Effect.gen(function* () {
			const harness = run(resolve(Tool.make("legacy", { version: Tool.VersionNone.make({}) })), legacyWorld);
			yield* Effect.flip(harness.effect);
			assert.deepStrictEqual(
				harness.spawner.spawns.map((spawn) => [spawn.command, ...spawn.args]),
				[
					["legacy", "--version"],
					["pnpm", "exec", "legacy", "--version"],
				],
			);
		}),
	);

	it.effect("a local tool rejecting --version reads as absent with the default flag", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(resolve(Tool.make("legacy", { version: Tool.VersionNone.make({}), source: "local" })), legacyWorld).effect,
			);
			assert.instanceOf(error, ToolDiscovery.ToolNotFoundError);
		}),
	);

	it.effect("a caller-chosen flag the tool accepts finds it locally", () =>
		Effect.gen(function* () {
			const tool = Tool.make("legacy", { version: Tool.VersionNone.make({ flag: "--help" }), source: "local" });
			const harness = run(resolve(tool), legacyWorld);
			const resolved = yield* harness.effect;
			assert.strictEqual(resolved.source, "local");
			assert.isTrue(Option.isNone(resolved.version), "presence only: no version is read");
			assert.deepStrictEqual(harness.spawner.spawns[1]?.args, ["exec", "legacy", "--help"]);
		}),
	);

	it.effect("probes differing only in flag do not share evidence", () =>
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					const byDefault = yield* Effect.result(
						discovery.resolve(Tool.make("legacy", { version: Tool.VersionNone.make({}), source: "local" })),
					);
					const byHelp = yield* Effect.result(
						discovery.resolve(
							Tool.make("legacy", { version: Tool.VersionNone.make({ flag: "--help" }), source: "local" }),
						),
					);
					return { byDefault, byHelp };
				}),
				legacyWorld,
			);
			const { byDefault, byHelp } = yield* harness.effect;
			assert.isTrue(Result.isFailure(byDefault));
			assert.isTrue(Result.isSuccess(byHelp));
		}),
	);
});

describe("ToolDiscovery.resolve — prefer", () => {
	it.effect("both copies agreeing: local by default", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ global: "1.0.0", local: "1.0.0" })).effect;
			assert.strictEqual(resolved.source, "local");
		}),
	);

	it.effect("both copies agreeing: prefer global picks the global copy", () =>
		Effect.gen(function* () {
			const resolved = yield* run(
				resolve(Tool.make("biome", { prefer: "global" })),
				world({ global: "1.0.0", local: "1.0.0" }),
			).effect;
			assert.strictEqual(resolved.source, "global");
			assert.isFalse(resolved.mismatch);
		}),
	);

	it.effect("versions unknown: prefer still decides", () =>
		Effect.gen(function* () {
			const tool = Tool.make("tar", { version: Tool.VersionNone.make({}), prefer: "global" });
			const resolved = yield* run(resolve(tool), world({ global: "", local: "" })).effect;
			assert.strictEqual(resolved.source, "global");
		}),
	);

	it.effect("Tool.make with prefer global keeps the global copy on a mismatch too", () =>
		Effect.gen(function* () {
			const tool = Tool.make("biome", { prefer: "global" });
			assert.strictEqual(tool.onMismatch, "preferGlobal");
			const resolved = yield* run(resolve(tool), world({ global: "1.0.0", local: "2.0.0" })).effect;
			assert.strictEqual(resolved.source, "global");
			assert.isTrue(resolved.mismatch);
		}),
	);

	it.effect("an explicit onMismatch still decides a mismatch over prefer", () =>
		Effect.gen(function* () {
			const tool = Tool.make("biome", { prefer: "global", onMismatch: "preferLocal" });
			const resolved = yield* run(resolve(tool), world({ global: "1.0.0", local: "2.0.0" })).effect;
			assert.strictEqual(resolved.source, "local");
		}),
	);

	it.effect("prefer never overrides an explicit source", () =>
		Effect.gen(function* () {
			const tool = Tool.make("biome", { prefer: "global", source: "local" });
			const resolved = yield* run(resolve(tool), world({ global: "1.0.0", local: "1.0.0" })).effect;
			assert.strictEqual(resolved.source, "local");
		}),
	);

	it.effect("a Tool built without prefer reads as local", () =>
		Effect.gen(function* () {
			const tool = Tool.Tool.make({
				name: "biome",
				version: Tool.VersionFlag.make({ flag: "--version" }),
				source: "any",
				onMismatch: "preferLocal",
			});
			const resolved = yield* run(resolve(tool), world({ global: "1.0.0", local: "1.0.0" })).effect;
			assert.strictEqual(resolved.source, "local");
		}),
	);
});

describe("ResolvedTool.argv", () => {
	it.effect("a global tool's argv is bare", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ global: "1.0.0" })).effect;
			assert.deepStrictEqual(resolved.argv("check", "--write"), ["biome", "check", "--write"]);
		}),
	);

	it.effect("a local tool's argv carries the launcher prefix", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ local: "2.0.0" })).effect;
			assert.deepStrictEqual(resolved.argv("check"), ["pnpm", "exec", "biome", "check"]);
		}),
	);
});

describe("ResolvedTool.command", () => {
	it.effect("a global tool runs bare", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ global: "1.0.0" })).effect;
			const command = resolved.command("check", ".");
			if (!ChildProcess.isStandardCommand(command)) assert.fail("expected a standard command");
			assert.deepStrictEqual([command.command, ...command.args], ["biome", "check", "."]);
		}),
	);

	it.effect("a local tool runs through the launcher prefix, in its directory", () =>
		Effect.gen(function* () {
			const resolved = yield* run(resolve(Tool.make("biome")), world({ local: "2.0.0" })).effect;
			const command = resolved.command("check");
			if (!ChildProcess.isStandardCommand(command)) assert.fail("expected a standard command");
			assert.deepStrictEqual([command.command, ...command.args], ["pnpm", "exec", "biome", "check"]);
			assert.strictEqual(command.options.cwd, "/repo");
		}),
	);
});

describe("ToolDiscovery — the option-injection guard", () => {
	it.effect("refuses an option-like tool name BEFORE any spawn", () =>
		Effect.gen(function* () {
			const harness = run(resolve(Tool.make("--version")), () => {
				throw new Error("the guard must refuse before any spawn");
			});
			const error = yield* Effect.flip(harness.effect);
			assert.instanceOf(error, ToolDiscovery.ToolRefusedError);
			assert.lengthOf(harness.spawner.spawns, 0, "nothing may be spawned for a refused name");
		}),
	);

	it.effect("refuses an empty tool name", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(run(resolve(Tool.make("")), () => ({ exit: 0 })).effect);
			assert.instanceOf(error, ToolDiscovery.ToolRefusedError);
		}),
	);
});

describe("ToolDiscovery — caching", () => {
	it.effect("a second resolve of the same tool spawns nothing", () =>
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					yield* discovery.resolve(Tool.make("biome"));
					return yield* discovery.resolve(Tool.make("biome"));
				}),
				world({ global: "1.0.0", local: "1.0.0" }),
			);
			yield* harness.effect;
			assert.lengthOf(harness.spawner.spawns, 2, "one global probe and one local probe, not four");
		}),
	);

	it.effect("two CONCURRENT resolves probe once", () =>
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					return yield* Effect.all([discovery.resolve(Tool.make("biome")), discovery.resolve(Tool.make("biome"))], {
						concurrency: "unbounded",
					});
				}),
				world({ global: "1.0.0", local: "1.0.0" }),
			);
			yield* harness.effect;
			assert.lengthOf(harness.spawner.spawns, 2, "concurrent resolves must share one probe");
		}),
	);

	it.effect("invalidate forces a re-probe", () =>
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					yield* discovery.resolve(Tool.make("biome"));
					yield* discovery.invalidate(Tool.make("biome"));
					return yield* discovery.resolve(Tool.make("biome"));
				}),
				world({ global: "1.0.0", local: "1.0.0" }),
			);
			yield* harness.effect;
			assert.lengthOf(harness.spawner.spawns, 4, "invalidation must re-probe both locations");
		}),
	);

	it.effect("invalidateAll forces a re-probe", () =>
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					yield* discovery.resolve(Tool.make("biome"));
					yield* discovery.invalidateAll;
					return yield* discovery.resolve(Tool.make("biome"));
				}),
				world({ global: "1.0.0", local: "1.0.0" }),
			);
			yield* harness.effect;
			assert.lengthOf(harness.spawner.spawns, 4);
		}),
	);

	it.effect("the cache stores EVIDENCE, so a second Tool with different constraints is answered correctly", () =>
		// v3 keyed the cache by tool name and stored the resolved answer, so a
		// second definition with different constraints silently inherited the
		// first one's policy decision. Evidence is cached; policy is applied per
		// call.
		Effect.gen(function* () {
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					const lenient = yield* discovery.resolve(Tool.make("biome"));
					const strict = yield* Effect.flip(discovery.resolve(Tool.make("biome", { source: "both" })));
					return { lenient, strict };
				}),
				world({ local: "2.0.0" }),
			);
			const { lenient, strict } = yield* harness.effect;
			assert.strictEqual(lenient.source, "local");
			assert.instanceOf(strict, ToolDiscovery.ToolNotFoundError);
			assert.lengthOf(harness.spawner.spawns, 2, "the second resolve reuses the cached evidence");
		}),
	);

	it.effect("ABSENCE is not memoized — a tool installed mid-process is found", () =>
		// "Not found" is a *successful* lookup carrying negative evidence, so a
		// naive success-TTL memoizes it and the tool stays absent for the process
		// lifetime. An action that provisions a runtime and then uses it is the
		// case that breaks. A tool that exists does not stop existing; a tool
		// that does not exist very often starts to.
		Effect.gen(function* () {
			let alive = false;
			const harness = run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					const first = yield* Effect.flip(discovery.resolve(Tool.make("biome")));
					alive = true;
					const second = yield* discovery.resolve(Tool.make("biome"));
					return { first, second };
				}),
				(command) => (alive ? { stdout: "1.0.0", exit: 0 } : ScriptedSpawner.notFound(command)),
			);
			const { first, second } = yield* harness.effect;
			assert.instanceOf(first, ToolDiscovery.ToolNotFoundError);
			assert.instanceOf(second, ToolDiscovery.ResolvedTool);
		}),
	);
});

describe("ToolDiscovery.isAvailable", () => {
	it.effect("true when the tool resolves", () =>
		Effect.gen(function* () {
			const available = yield* run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					return yield* discovery.isAvailable(Tool.make("biome"));
				}),
				world({ global: "1.0.0" }),
			).effect;
			assert.isTrue(available);
		}),
	);

	it.effect("false — never a failure — when it does not", () =>
		Effect.gen(function* () {
			const available = yield* run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					return yield* discovery.isAvailable(Tool.make("biome"));
				}),
				world({}),
			).effect;
			assert.isFalse(available);
		}),
	);

	it.effect("false for a refused name, rather than a defect", () =>
		Effect.gen(function* () {
			const available = yield* run(
				Effect.gen(function* () {
					const discovery = yield* ToolDiscovery.ToolDiscovery;
					return yield* discovery.isAvailable(Tool.make("-rf"));
				}),
				() => ({ exit: 0 }),
			).effect;
			assert.isFalse(available);
		}),
	);
});

describe("ToolDiscovery test double", () => {
	it.effect("layerTest answers stubbed members", () =>
		Effect.gen(function* () {
			const discovery = yield* ToolDiscovery.ToolDiscovery;
			const resolved = yield* discovery.resolve(Tool.make("biome"));
			assert.strictEqual(resolved.name, "stubbed");
		}).pipe(
			Effect.provide(
				ToolDiscovery.layerTest({
					resolve: () =>
						Effect.succeed(
							ToolDiscovery.ResolvedTool.make({
								name: "stubbed",
								source: "global",
								version: Option.none(),
								globalVersion: Option.none(),
								localVersion: Option.none(),
								mismatch: false,
							}),
						),
				}),
			),
		),
	);

	it.effect("an unstubbed member dies loudly rather than lying", () =>
		Effect.gen(function* () {
			const discovery = yield* ToolDiscovery.ToolDiscovery;
			const exit = yield* Effect.exit(discovery.resolve(Tool.make("biome")));
			if (exit._tag !== "Failure") {
				assert.fail("expected a defect from an unstubbed member");
			}
			assert.isTrue(exit.cause.reasons.some((reason) => reason._tag === "Die"));
		}).pipe(Effect.provide(ToolDiscovery.layerTest())),
	);
});
