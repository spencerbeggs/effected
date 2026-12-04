import { assert, describe, it } from "@effect/vitest";
import type { BundlerSeams } from "@effected/bundler";
import { BuildReport, TargetGroupReport, flattenIssues, serializeIssues } from "@effected/bundler";
import { JournalWatcher } from "@effected/jsonl";
import type { MemoryFileSystemHandle, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Fiber, Layer, Metric, Stream } from "effect";
import { TestClock } from "effect/testing";
import type { BuildRunDeps } from "../../src/build/BuildRun.js";
import { BuildRun } from "../../src/build/BuildRun.js";

/**
 * The build instruments, owned by the engine.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates. The bundler runs through the same fake seams `BuildRun.test.ts`
 * uses, so no build tool starts.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const durations = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all
			.filter((entry) => entry.id === id)
			.map((entry) => {
				if (entry.type !== "Histogram") return assert.fail(`${id} is not a histogram`);
				return { outcome: entry.attributes?.outcome, count: entry.state.count, sum: entry.state.sum };
			}),
	);

const CWD = "/repo/packages/a";
const idleWatcher = Layer.succeed(JournalWatcher, { watch: () => Effect.succeed(Stream.never) });
const workspace: MemoryFileSystemSeed = {
	"/repo/package.json": JSON.stringify({ name: "root" }),
	"/repo/pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
	[`${CWD}/package.json`]: JSON.stringify({ name: "@scope/a", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
};

const seamsFor = (
	handle: MemoryFileSystemHandle,
	reports: ReadonlyArray<BuildReport> | undefined,
	overrides: Partial<BundlerSeams> = {},
): Partial<BundlerSeams> => ({
	readPackageJson: () => ({ name: "@scope/a", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
	readTsconfigJsx: () => ({}),
	writeTsconfig: () => "/fake/tsconfig.json",
	buildTargetGroups: async () => {},
	writeTargetsBinding: (cwd) => `${cwd}/dist/prod/targets.json`,
	runMetaPass: async () => {},
	writeIssues: ({ cwd, reports: own, buildOk, failure }) => {
		const path = `${cwd}/dist/prod/issues.json`;
		handle.write(
			path,
			serializeIssues(
				flattenIssues(reports ?? own, {
					target: "prod",
					generatedAt: "2026-11-06T12:00:00.000Z",
					buildOk,
					failure,
				}),
			),
		);
		return path;
	},
	...overrides,
});

const run = (
	handle: MemoryFileSystemHandle,
	reports?: ReadonlyArray<BuildReport>,
	deps: Partial<BuildRunDeps> = {},
	overrides: Partial<BundlerSeams> = {},
) =>
	BuildRun.run(
		{ noExe: false },
		{ cwd: CWD, ci: false, journalWatcher: idleWatcher, seams: seamsFor(handle, reports, overrides), ...deps },
	).pipe(Effect.provide(handle.layer));

const withIssues = BuildReport.make({
	package: "@scope/a",
	targetGroups: [
		TargetGroupReport.make({
			id: "npm",
			entries: [],
			passes: [],
			warnings: [{ source: "meta", level: "warn", text: "w" }],
			errors: [
				{ source: "meta", level: "error", text: "e1" },
				{ source: "meta", level: "error", text: "e2" },
			],
			suppressed: [{ source: "meta", level: "warn", text: "s" }],
			timings: { totalMs: 0 },
		}),
	],
});

const ID = "effected.engine.build.duration";

describe("BuildRun.run build metrics", () => {
	it.effect("times a clean build once as ok and counts no issue", () =>
		isolated(
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle(workspace);
				const result = yield* run(handle);
				assert.strictEqual(result.verdict, "ok");
				assert.deepStrictEqual(yield* durations(ID), [{ outcome: "ok", count: 1, sum: 0 }]);
				assert.deepStrictEqual(yield* series("effected.engine.build.issues"), []);
			}),
		),
	);

	it.effect("counts the final report's issues once per severity and times a failing report as failed", () =>
		isolated(
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle(workspace);
				const result = yield* run(handle, [withIssues]);
				assert.strictEqual(result.verdict, "failed");
				assert.deepStrictEqual(yield* durations(ID), [{ outcome: "failed", count: 1, sum: 0 }]);
				const all = yield* series("effected.engine.build.issues");
				const count = (severity: string) =>
					all.find((entry) => entry.attributes?.severity === severity)?.state ?? assert.fail(severity);
				assert.deepStrictEqual(count("error"), { count: 2, incremental: true });
				assert.deepStrictEqual(count("warning"), { count: 1, incremental: true });
				assert.deepStrictEqual(count("suppressed"), { count: 1, incremental: true });
				assert.strictEqual(all.length, 3);
				assert.strictEqual(all[0]?.attributes?.unit, "{issue}");
			}),
		),
	);

	it.effect("times a crashed build as failed", () =>
		isolated(
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle(workspace);
				const result = yield* run(
					handle,
					undefined,
					{},
					{
						buildTargetGroups: async () => {
							throw new Error("tsdown exploded");
						},
					},
				);
				assert.strictEqual(result.verdict, "failed");
				assert.deepStrictEqual(yield* durations(ID), [{ outcome: "failed", count: 1, sum: 0 }]);
			}),
		),
	);

	it.effect("times a run that fails with its typed error as failed", () =>
		isolated(
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle({ "/empty/README.md": "" });
				const error = yield* Effect.flip(run(handle, undefined, { cwd: "/empty" }));
				assert.strictEqual(error._tag, "NotAPackageError");
				assert.deepStrictEqual(yield* durations(ID), [{ outcome: "failed", count: 1, sum: 0 }]);
				assert.deepStrictEqual(yield* series("effected.engine.build.issues"), []);
			}),
		),
	);

	it.effect("times an interrupted build as cancelled, with its elapsed time", () =>
		isolated(
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle(workspace);
				let arrive: () => void = () => {};
				const arrived = new Promise<void>((resolve) => {
					arrive = resolve;
				});
				const fiber = yield* Effect.forkChild(
					Effect.exit(
						run(
							handle,
							undefined,
							{},
							{
								buildTargetGroups: () => {
									arrive();
									return new Promise<void>(() => {});
								},
							},
						).pipe(Effect.timeout("5 seconds")),
					),
				);
				yield* Effect.promise(() => arrived);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("5 seconds");
				assert.strictEqual((yield* Fiber.join(fiber))._tag, "Failure");
				assert.deepStrictEqual(yield* durations(ID), [{ outcome: "cancelled", count: 1, sum: 5 }]);
				assert.deepStrictEqual(yield* series("effected.engine.build.issues"), []);
			}),
		),
	);
});
