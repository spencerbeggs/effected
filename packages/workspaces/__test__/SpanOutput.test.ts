// Nothing a child printed is in what a `effected.workspaces.*` span receives, on success or failure, by any rendering
// of its exit a tracer could make: the hook replay's `node`, the fetch rung's `pnpm` and `PackedInstall`'s package
// managers. The caller still receives it, on the error's message, `output` and `cause`.
//
// The hook ladder reads the real disk (the pnpm store is real even when a FileSystem is virtual), so the root here is
// a real temp directory whose `.pnpm-config/dep` is installed, beside an empty store a fetch would fill.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import { CatalogAssemblyError } from "@effected/npm";
import { SpawnFaults } from "@effected/testing";
import { Cause, Effect, Exit, Fiber, Layer, Option, Tracer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import { WorkspaceCatalogs, WorkspaceSnapshots, Workspaces } from "../src/index.js";
import { PackedInstall } from "../src/testing.js";
import type { Tree } from "./fixtures.js";
import { manifest, platform } from "./fixtures.js";

const MARK = "CHLD-MARK";
const decoder = new TextDecoder();

/** Every string reachable through own property values (symbols and non-enumerables included), map and set entries. */
const ownStrings = (root: unknown): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const seen = new WeakSet<object>();
	const stack: Array<unknown> = [root];
	while (stack.length > 0) {
		const value = stack.pop();
		if (typeof value === "string") {
			found.push(value);
			continue;
		}
		if (typeof value !== "object" || value === null || seen.has(value)) continue;
		seen.add(value);
		if (value instanceof Uint8Array) {
			found.push(decoder.decode(value));
			continue;
		}
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The renderings of `exit` that hold the marker, by name. */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) renderings.push(["pretty", Cause.pretty(exit.cause)]);
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

interface Recorded {
	readonly exit: Exit.Exit<unknown, unknown>;
	readonly spans: ReadonlyArray<Tracer.NativeSpan>;
}

/** Runs `program` under a recording tracer, driving the clock past any timeout, and answers its exit and spans. */
const record = (program: Effect.Effect<unknown, unknown>): Effect.Effect<Recorded> =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const fiber = yield* Effect.forkChild(Effect.exit(program.pipe(Effect.withTracer(tracer))));
		yield* TestClock.adjust("10 minutes");
		const exit = yield* Fiber.join(fiber);
		return { exit, spans: started };
	});

/**
 * The span named `name` ended the way the caller's run did, with the same `_tag`; no span of this package holds the
 * marker; and the caller holds it. With `message`, the caller's error renders the marker on request
 * (`messageWithOutput()`), and neither its message nor the span's names it.
 */
const assertClean = (recorded: Recorded, name: string, message = false) => {
	const named = recorded.spans.find((span) => span.name === name);
	if (named === undefined) return assert.fail(`no ${name} span`);
	if (named.status._tag !== "Ended") return assert.fail(`${name} did not end`);
	for (const span of recorded.spans) {
		if (!span.name.startsWith("effected.workspaces.")) continue;
		if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
		assert.deepStrictEqual(leaksOf(span.status.exit), [], `${span.name} holds the child's output`);
	}
	assert.strictEqual(named.status.exit._tag, recorded.exit._tag);
	const tagOf = (error: unknown) => (error as { readonly _tag?: unknown } | undefined)?._tag;
	assert.strictEqual(tagOf(failureOf(named.status.exit)), tagOf(failureOf(recorded.exit)));
	// The control: the caller still receives what the child printed.
	assert.isTrue(leaksOf(recorded.exit).includes("walk"), "what the caller receives");
	// A failure's message is a getter, so no rendering above reads it: neither the caller's nor the span's names the
	// output, and the caller's renders it on request.
	const messageOf = (error: unknown) => String((error as { readonly message?: unknown } | undefined)?.message);
	if (message) {
		const caller = failureOf(recorded.exit);
		assert.instanceOf(caller, CatalogAssemblyError);
		if (caller instanceof CatalogAssemblyError) assert.include(caller.messageWithOutput(), MARK, "the caller's output");
		assert.notInclude(messageOf(caller), MARK, "the caller's message");
		assert.notInclude(messageOf(failureOf(named.status.exit)), MARK, `${name}'s message`);
	}
};

const FETCHED = "cfg-fetch";
const SPEC = `1.0.0+sha512-${"C".repeat(86)}==`;

// Made when the module loads: the cases below name paths under it as they are declared.
const root = mkdtempSync(join(tmpdir(), "effected-span-output-"));

beforeAll(() => {
	const store = join(root, "store", "v11");
	mkdirSync(store, { recursive: true });
	const dep = join(root, "node_modules", ".pnpm-config", "dep");
	mkdirSync(dep, { recursive: true });
	writeFileSync(join(dep, "package.json"), JSON.stringify({ name: "dep", version: "1.0.0" }));
	writeFileSync(join(dep, "pnpmfile.mjs"), "export const hooks = {};\n");
	writeFileSync(join(root, "node_modules", ".modules.yaml"), `"storeDir": ${JSON.stringify(store)}\n`);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

/** A workspace at the real root declaring one config dependency, as the virtual filesystem holds it. */
const treeDeclaring = (dependency: string, spec: string): Tree => ({
	[join(root, "package.json")]: manifest("root", { private: true }),
	[join(root, "pnpm-workspace.yaml")]: `packages: []\nconfigDependencies:\n  ${dependency}: "${spec}"\n`,
});

/** `spawner`, wrapped so the scope of each spawn but a `--version` probe holds one more finalizer, which dies. */
const dyingFinalizer = (spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>) =>
	SpawnFaults.dyingFinalizer(spawner, {
		when: (command) => !(ChildProcess.isStandardCommand(command) && command.args[0] === "--version"),
	});

/** The git composite with subprocess hooks over a scripted spawner and the tree. */
const workspaceOver = (tree: Tree, script: (command: string) => ScriptedSpawner.ScriptResult, dying = false) => {
	const spawner = ScriptedSpawner.make((command) => script(command)).layer;
	return Workspaces.layerWithGitAndConfigDependenciesSubprocess({ cwd: root }).pipe(
		Layer.provide(dying ? dyingFinalizer(spawner) : spawner),
		Layer.provideMerge(platform(tree)),
	);
};

/**
 * No span of this package holds the marker, the run died (a finalizer of the spawn died beside its failure), and the
 * caller holds the marker.
 */
const assertCleanWhenDying = (recorded: Recorded, name: string) => {
	if (!recorded.spans.some((span) => span.name === name)) return assert.fail(`no ${name} span`);
	for (const span of recorded.spans) {
		if (!span.name.startsWith("effected.workspaces.")) continue;
		if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
		assert.deepStrictEqual(leaksOf(span.status.exit), [], `${span.name} holds the child's output`);
	}
	if (!Exit.isFailure(recorded.exit)) return assert.fail("expected the run to fail");
	assert.isTrue(Cause.hasDies(recorded.exit.cause));
	assert.isTrue(leaksOf(recorded.exit).includes("walk"), "what the caller receives");
};

/** A read of either service the git composite provides, as the loop below runs each. */
type Read = Effect.Effect<unknown, unknown, WorkspaceCatalogs | WorkspaceSnapshots>;

const catalogsSet: Read = Effect.gen(function* () {
	return yield* (yield* WorkspaceCatalogs).set();
});
const worktree: Read = Effect.gen(function* () {
	return yield* (yield* WorkspaceSnapshots).worktree();
});

describe("no effected.workspaces span receives what a hook replay or a fetch printed", () => {
	const replays: ReadonlyArray<readonly [string, Tree, (command: string) => ScriptedSpawner.ScriptResult]> = [
		[
			"a pnpmfile that fails in the child",
			treeDeclaring("dep", "1.0.0"),
			() => ({ stdout: `${JSON.stringify({ ok: false, name: "dep", message: MARK, stack: MARK })}\n` }),
		],
		["a child that prints no payload", treeDeclaring("dep", "1.0.0"), () => ({ stdout: MARK, stderr: MARK, exit: 3 })],
		// An ESM load error, or a crash outside the script's own failure wrapper: stderr is the only account of why.
		["a child that dies writing only to stderr", treeDeclaring("dep", "1.0.0"), () => ({ stderr: MARK, exit: 1 })],
		["a signalled child", treeDeclaring("dep", "1.0.0"), () => ({ stdout: MARK, stderr: MARK, signal: "SIGKILL" })],
		["a fetch pnpm refuses", treeDeclaring(FETCHED, SPEC), () => ({ stdout: MARK, stderr: MARK, exit: 1 })],
	];
	for (const [label, tree, script] of replays) {
		const reads: ReadonlyArray<readonly [string, Read]> = [
			["effected.workspaces.WorkspaceCatalogs.set", catalogsSet],
			["effected.workspaces.WorkspaceSnapshots.worktree", worktree],
		];
		for (const [name, program] of reads) {
			it.effect(`${name}, ${label}`, () =>
				Effect.gen(function* () {
					assertClean(
						yield* record(program.pipe(Effect.provide(workspaceOver(tree, script)), Effect.scoped)),
						name,
						true,
					);
				}),
			);
			if (label === "a signalled child") {
				it.effect(`${name}, ${label} beside a finalizer that dies`, () =>
					Effect.gen(function* () {
						assertCleanWhenDying(
							yield* record(program.pipe(Effect.provide(workspaceOver(tree, script, true)), Effect.scoped)),
							name,
						);
					}),
				);
			}
		}
	}
});

describe("no effected.workspaces.PackedInstall span receives what a package manager printed", () => {
	const PKG = "/repo/packages/tool";
	const tree: Tree = {
		"/repo/package.json": manifest("root", { private: true, workspaces: ["packages/*"] }),
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		[`${PKG}/package.json`]: manifest("tool", { bin: { tool: "./bin.js" } }),
		[`${PKG}/dist/prod/npm/pkg/package.json`]: manifest("tool", { bin: { tool: "./bin.js" } }),
	};
	const runOver = (
		script: (command: string, args: ReadonlyArray<string>) => ScriptedSpawner.ScriptResult,
		dying = false,
	) =>
		PackedInstall.run({ carrier: "tool", managers: ["npm"], bins: ["tool"], env: {}, closure: "auto" }).pipe(
			Effect.provide(
				Layer.mergeAll(
					Workspaces.layer({ cwd: "/repo" }).pipe(Layer.provideMerge(platform(tree))),
					dying ? dyingFinalizer(ScriptedSpawner.make(script).layer) : ScriptedSpawner.make(script).layer,
				),
			),
			Effect.scoped,
		);
	const versioned =
		(rest: (command: string, args: ReadonlyArray<string>) => ScriptedSpawner.ScriptResult) =>
		(command: string, args: ReadonlyArray<string>): ScriptedSpawner.ScriptResult =>
			args[0] === "--version" ? { stdout: "10.0.0\n" } : rest(command, args);
	const cases: ReadonlyArray<
		readonly [string, (command: string, args: ReadonlyArray<string>) => ScriptedSpawner.ScriptResult]
	> = [
		["a pack that exits non-zero", versioned(() => ({ stdout: MARK, stderr: MARK, exit: 1 }))],
		["a pack that is signalled", versioned(() => ({ stdout: MARK, stderr: MARK, signal: "SIGKILL" }))],
	];
	for (const [label, script] of cases) {
		it.effect(`PackedInstall.run, ${label}`, () =>
			Effect.gen(function* () {
				assertClean(yield* record(runOver(script)), "effected.workspaces.PackedInstall.run");
			}),
		);
	}
	it.effect("PackedInstall.run, a pack that is signalled beside a finalizer that dies", () =>
		Effect.gen(function* () {
			const signalled = versioned(() => ({ stdout: MARK, stderr: MARK, signal: "SIGKILL" }));
			assertCleanWhenDying(yield* record(runOver(signalled, true)), "effected.workspaces.PackedInstall.run");
		}),
	);
});
