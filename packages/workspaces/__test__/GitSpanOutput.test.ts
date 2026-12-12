// Nothing git printed is in what a `effected.workspaces.*` span that encloses a git read ends with
// (`WorkspaceSnapshots.at`, every `ChangeDetector` member), by any rendering of its exit a tracer could make. The
// caller still receives it: the `GitCommandError`'s `stderr` and `detail`, and the answer itself.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Git, GitCommandError, LsTreeEntry } from "@effected/git";
import { Cause, Effect, Exit, Layer, Option, Tracer } from "effect";
import {
	ChangeDetectionOptions,
	ChangeDetector,
	ConfigDependencyHooks,
	WorkspaceDiscovery,
	WorkspaceRoot,
	WorkspaceSnapshots,
	Workspaces,
} from "../src/index.js";
import type { Tree } from "./fixtures.js";
import { manifest, platform, rootManifest } from "./fixtures.js";

const MARK = "GIT-WS-MARK";

/** git's failure as a `Git` member hands it to its caller: the real error, output and all. */
const gitFailure = GitCommandError.make({
	kind: "failed",
	args: ["show", "HEAD:./package.json"],
	cwd: "/repo",
	exitCode: 128,
	stderr: `fatal: ${MARK}`,
	detail: MARK,
	displayDetail: "git show failed (exit 128)",
});

/** Every string reachable through own property values (symbols and non-enumerables included). */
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
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The renderings of `exit` that hold the marker, by name, as `SpanOutput.test.ts` reads them. */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) {
		for (const error of Cause.prettyErrors(exit.cause)) {
			renderings.push(["prettyErrors.message", error.message], ["prettyErrors.stack", error.stack ?? ""]);
		}
		renderings.push(["pretty", Cause.pretty(exit.cause)]);
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** Runs `program` under a recording tracer: its exit, and every span that ended. */
const record = <A, E>(program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(program.pipe(Effect.withTracer(tracer)));
		return { exit: exit as Exit.Exit<unknown, unknown>, spans };
	});

/** The span named `name` was opened, no `effected.workspaces.*` span holds the marker, and the caller does. */
const assertClean = (
	recorded: { readonly exit: Exit.Exit<unknown, unknown>; readonly spans: ReadonlyArray<Tracer.NativeSpan> },
	name: string,
) => {
	const named = recorded.spans.find((span) => span.name === name);
	if (named === undefined) return assert.fail(`no ${name} span`);
	for (const span of recorded.spans) {
		if (!span.name.startsWith("effected.workspaces.")) continue;
		if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
		assert.deepStrictEqual(leaksOf(span.status.exit), [], `${span.name} holds git's output`);
		assert.notInclude(inspect([span.attributes, span.events], { depth: null }), MARK, `${span.name}'s attributes`);
	}
	if (named.status._tag === "Ended") assert.strictEqual(named.status.exit._tag, recorded.exit._tag);
	// The control: the caller still receives what git printed.
	assert.isAbove(leaksOf(recorded.exit).length, 0, "what the caller receives");
};

const assertCallerHasGitError = (exit: Exit.Exit<unknown, unknown>) => {
	const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
	if (!(error instanceof GitCommandError)) return assert.fail(`expected a GitCommandError, got ${String(error)}`);
	assert.strictEqual(error.stderr, `fatal: ${MARK}`);
	assert.notInclude(error.message, MARK);
	assert.include(error.messageWithOutput(), MARK);
};

const tree: Tree = {
	"/repo/package.json": rootManifest(["packages/*"]),
	"/repo/packages/alpha/package.json": manifest("@x/alpha"),
};

describe("WorkspaceSnapshots.at withholds git's output from its span", () => {
	const snapshotsOver = (git: Layer.Layer<Git>) => {
		const core = Workspaces.layer({ cwd: "/repo" });
		const snapshots = WorkspaceSnapshots.layer({ cwd: "/repo" }).pipe(
			Layer.provide(git),
			Layer.provide(ConfigDependencyHooks.layerNoop),
			Layer.provide(core),
		);
		return snapshots.pipe(Layer.provide(core), Layer.provide(platform(tree)));
	};
	const at = Effect.gen(function* () {
		return yield* (yield* WorkspaceSnapshots).at("HEAD");
	});

	it.effect("a git read that fails", () =>
		Effect.gen(function* () {
			const git = Git.layerTest({ show: () => Effect.fail(gitFailure), lsTree: () => Effect.fail(gitFailure) });
			const recorded = yield* record(at.pipe(Effect.provide(snapshotsOver(git))));
			assertClean(recorded, "effected.workspaces.WorkspaceSnapshots.at");
			assertCallerHasGitError(recorded.exit);
		}),
	);

	it.effect("a git read whose answer holds the marker", () =>
		Effect.gen(function* () {
			const files: Readonly<Record<string, string>> = {
				"./package.json": rootManifest(["packages/*"]),
				"./packages/alpha/package.json": manifest("@x/alpha", { dependencies: { [MARK]: "1.0.0" } }),
			};
			const git = Git.layerTest({
				show: (_cwd, _ref, path) => Effect.succeed(Option.fromNullishOr(files[path])),
				lsTree: () =>
					Effect.succeed([
						LsTreeEntry.make({ mode: "100644", type: "blob", oid: "0".repeat(40), path: "package.json" }),
						LsTreeEntry.make({
							mode: "100644",
							type: "blob",
							oid: "0".repeat(40),
							path: "packages/alpha/package.json",
						}),
					]),
			});
			const recorded = yield* record(at.pipe(Effect.provide(snapshotsOver(git))));
			assert.isTrue(Exit.isSuccess(recorded.exit));
			assertClean(recorded, "effected.workspaces.WorkspaceSnapshots.at");
		}),
	);
});

describe("ChangeDetector withholds git's output from its spans", () => {
	const detectorOver = (git: Layer.Layer<Git>) => {
		const base = platform(tree);
		const roots = WorkspaceRoot.layer.pipe(Layer.provide(base));
		const discovery = WorkspaceDiscovery.layer({ cwd: "/repo" }).pipe(Layer.provide(roots), Layer.provide(base));
		return ChangeDetector.layer.pipe(Layer.provide(git), Layer.provide(discovery));
	};
	const options = ChangeDetectionOptions.make({ base: "HEAD~1", head: "HEAD" });
	const members = [
		["changedFiles", (detector: ChangeDetector["Service"]) => detector.changedFiles(options)],
		["changedPackages", (detector: ChangeDetector["Service"]) => detector.changedPackages(options)],
		["affectedPackages", (detector: ChangeDetector["Service"]) => detector.affectedPackages(options)],
	] as const;

	for (const [member, call] of members) {
		it.effect(`${member}, a git read that fails`, () =>
			Effect.gen(function* () {
				const git = Git.layerTest({ changedFiles: () => Effect.fail(gitFailure) });
				const program = Effect.gen(function* () {
					return yield* call(yield* ChangeDetector);
				});
				const recorded = yield* record(program.pipe(Effect.provide(detectorOver(git))));
				assertClean(recorded, `effected.workspaces.ChangeDetector.${member}`);
				assertCallerHasGitError(recorded.exit);
			}),
		);
	}

	it.effect("changedFiles, a git answer that holds the marker", () =>
		Effect.gen(function* () {
			const git = Git.layerTest({ changedFiles: () => Effect.succeed([`packages/alpha/${MARK}.ts`]) });
			const program = Effect.gen(function* () {
				return yield* (yield* ChangeDetector).changedFiles(options);
			});
			const recorded = yield* record(program.pipe(Effect.provide(detectorOver(git))));
			assert.deepStrictEqual(recorded.exit, Exit.succeed([`packages/alpha/${MARK}.ts`]));
			assertClean(recorded, "effected.workspaces.ChangeDetector.changedFiles");
		}),
	);
});
