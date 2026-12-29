import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Schema } from "effect";
import type { BundlerBuildOptions, BundlerSeams } from "../src/Bundler.js";
import { Bundler } from "../src/Bundler.js";
import { PackageBuildConfig } from "../src/config/BuildConfig.js";
import type { BuildTargetGroupsOptions } from "../src/passes/build-target-groups.js";
import type { BundlerProgress } from "../src/report/progress.js";
import { EmittedFile } from "../src/report/schema.js";

const decodeConfig = Schema.decodeUnknownSync(PackageBuildConfig);

/** What a fake JS-and-declarations pass does with the options the orchestrator hands it. */
type FakePasses = (options: BuildTargetGroupsOptions) => Effect.Effect<void>;

/** One `js` pass over two partitions and one `dts` pass, for the `npm` group. */
const twoPartitions: FakePasses = (o) =>
	Effect.gen(function* () {
		const tracker = o.tracker;
		const collector = o.collector;
		if (tracker === undefined || collector === undefined) return assert.fail("no tracker or collector was passed");
		yield* tracker.start("npm", "js");
		collector.recordEmitted("npm", "js", EmittedFile.make({ path: "a.js", bytes: 100, gzip: 40 }));
		collector.recordPassTiming("npm", "js", 5);
		yield* tracker.start("npm", "dts");
		collector.recordEmitted("npm", "dts", EmittedFile.make({ path: "a.d.ts", bytes: 30, gzip: 10 }));
		collector.recordPassTiming("npm", "dts", 7);
		// The second partition's JS pass: the same group and pass again.
		yield* tracker.start("npm", "js");
		collector.recordEmitted("npm", "js", EmittedFile.make({ path: "b.js", bytes: 50, gzip: 20 }));
		collector.recordPassTiming("npm", "js", 3);
		yield* tracker.done("npm");
	});

const run = (input: {
	readonly passes?: FakePasses;
	readonly config?: Record<string, unknown>;
	readonly seams?: Partial<BundlerSeams>;
	readonly onProgress?: (event: BundlerProgress) => Effect.Effect<void>;
}) => {
	const events: BundlerProgress[] = [];
	const passes = input.passes ?? twoPartitions;
	const options: BundlerBuildOptions = {
		cwd: "/abs/pkg",
		config: decodeConfig({ meta: false, ...input.config }),
		bundle: undefined,
		noExe: false,
		plugins: [],
		ci: false,
		onProgress:
			input.onProgress ??
			((event) =>
				Effect.sync(() => {
					events.push(event);
				})),
		seams: {
			readPackageJson: () => ({ name: "base", version: "1.2.3", exports: { ".": "./src/index.ts" } }),
			readTsconfigJsx: () => ({}),
			writeTsconfig: () => "/fake/tsconfig.json",
			buildTargetGroups: (o) => Effect.runPromise(passes(o)),
			writeTargetsBinding: (cwd) => join(cwd, "dist", "prod", "targets.json"),
			runMetaPass: async () => {},
			runExeBuild: async () => {},
			writeIssues: (o) => `${o.cwd}/dist/prod/issues.json`,
			...input.seams,
		},
	};
	return Effect.map(
		Effect.result(Bundler.build(options).pipe(Effect.provide(MemoryFileSystem.makeSync().layer))),
		(result) => ({ result, events }),
	);
};

const tags = (events: ReadonlyArray<BundlerProgress>) =>
	events.map((event) => (event._tag === "Planned" ? "Planned" : `${event._tag}:${event.group}:${event.pass}`));

describe("Bundler.build progress", () => {
	it.effect("emits Planned once, before any PassStarted", () =>
		Effect.gen(function* () {
			const { events } = yield* run({});
			assert.strictEqual(events.filter((event) => event._tag === "Planned").length, 1);
			assert.deepStrictEqual(events[0], {
				_tag: "Planned",
				groups: [{ id: "npm", passes: ["js", "dts"] }],
				meta: false,
			});
		}),
	);

	it.effect("emits one PassStarted and one PassDone per group and pass, however many partitions ran", () =>
		Effect.gen(function* () {
			const { events } = yield* run({});
			assert.deepStrictEqual(tags(events), [
				"Planned",
				"PassStarted:npm:js",
				"PassStarted:npm:dts",
				"PassDone:npm:js",
				"PassDone:npm:dts",
			]);
		}),
	);

	it.effect("PassDone carries the sum of the pass's files, bytes and gzip", () =>
		Effect.gen(function* () {
			const { events } = yield* run({});
			assert.deepStrictEqual(
				events.find((event) => event._tag === "PassDone" && event.pass === "js"),
				{ _tag: "PassDone", group: "npm", pass: "js", ms: 8, files: 2, bytes: 150, gzip: 60, ok: true },
			);
		}),
	);

	it.effect("a pass that fails emits PassDone with ok false, and the report's pass has ok false", () =>
		Effect.gen(function* () {
			const { events, result } = yield* run({
				passes: (o) =>
					Effect.gen(function* () {
						yield* o.tracker?.start("npm", "js") ?? Effect.void;
						o.collector?.recordPassTiming("npm", "js", 4);
						o.tracker?.fail("npm", "js");
						return yield* Effect.die(new Error("tsdown failed"));
					}),
			});
			assert.deepStrictEqual(
				events.find((event) => event._tag === "PassDone"),
				{ _tag: "PassDone", group: "npm", pass: "js", ms: 4, files: 0, bytes: 0, gzip: 0, ok: false },
			);
			if (result._tag !== "Failure") return assert.fail("the build did not fail");
			const error = result.failure as {
				readonly report: {
					readonly targetGroups: ReadonlyArray<{ passes: ReadonlyArray<{ id: string; ok?: boolean }> }>;
				};
			};
			assert.strictEqual(error.report.targetGroups[0]?.passes.find((pass) => pass.id === "js")?.ok, false);
		}),
	);

	it.effect("a pass that succeeds leaves ok off its report", () =>
		Effect.gen(function* () {
			const { result } = yield* run({});
			if (result._tag !== "Success") return assert.fail("the build failed");
			assert.isUndefined(result.success.report.targetGroups[0]?.passes[0]?.ok);
		}),
	);

	it.effect('the meta pass emits one pair with group "" and lands in report.meta', () =>
		Effect.gen(function* () {
			const { events, result } = yield* run({ config: { meta: {} } });
			assert.deepStrictEqual(tags(events).slice(-2), ["PassStarted::meta", "PassDone::meta"]);
			assert.strictEqual(events[0]?._tag === "Planned" && events[0].meta, true);
			if (result._tag !== "Success") return assert.fail("the build failed");
			assert.strictEqual(result.success.report.meta?.id, "meta");
			assert.isUndefined(result.success.report.targetGroups.find((group) => group.id === ""));
		}),
	);

	it.effect("a build with no meta pass has no report.meta", () =>
		Effect.gen(function* () {
			const { result } = yield* run({});
			if (result._tag !== "Success") return assert.fail("the build failed");
			assert.isUndefined(result.success.report.meta);
		}),
	);

	it.effect("a failing onProgress does not fail the build", () =>
		Effect.gen(function* () {
			const { result } = yield* run({ onProgress: () => Effect.die("boom") });
			assert.strictEqual(result._tag, "Success");
		}),
	);

	it.effect("an onProgress that fails with a typed error does not fail the build", () =>
		Effect.gen(function* () {
			const { result } = yield* run({ onProgress: () => Effect.fail("nope") as never });
			assert.strictEqual(result._tag, "Success");
		}),
	);
});
